'use strict';
// The administration of the family route, behind the same sign-in and the same list of administrators as everything else in /admin/kaspchem (index.js asks auth.js first). Nothing here widens who may enter.
// An administrator never sees an identity value: only whether it was provided and whether the authorization was signed.
const db = require('../db');
const { HttpError } = require('../http');
const { cleanText, cleanEmail } = require('../validate');
const offers = require('./offers');
const outbox = require('./outbox');
const identity = require('./identity');
const flow = require('./flow');
const portal = require('./portal');
const prices = require('./prices');
const { PERSON } = require('./messages');
const F = require('../../../../kaspchem/assets/family-engine.js');

const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'bad_id'); return n; };
async function audit(actor, action, entity, id, detail) { await db.query('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5::jsonb)', [actor, action, entity, String(id || ''), JSON.stringify(detail || {})]); }

const DELIVERY = "(SELECT o.state FROM case_outbox o WHERE o.kind = 'provider_referral' AND o.case_id = ci.case_id AND o.professional_id = ci.professional_id)";
async function cases(me) {
  const rows = await db.query(`SELECT c.id, c.contact_name, c.contact_phone, c.entry, c.station, c.created_at,
      (SELECT jsonb_agg(jsonb_build_object('id', ci.request_id, 'title', ci.title, 'status', ci.status, 'route', ci.route, 'provider', p.name, 'provider_id', ci.professional_id, 'delivery', ${DELIVERY}, 'start_on', ci.expected_start_on) ORDER BY ci.request_id) FROM case_items ci LEFT JOIN professionals p ON p.id = ci.professional_id WHERE ci.case_id = c.id) AS items,
      (SELECT count(*)::int FROM case_outbox o WHERE o.case_id = c.id AND o.state <> 'sent') AS unsent,
      (SELECT max(e.created_at) FROM case_item_events e JOIN case_items ci ON ci.request_id = e.request_id WHERE ci.case_id = c.id AND e.kind = 'help') AS asked_help,
      (SELECT min(o.sent_at) FROM case_outbox o WHERE o.case_id = c.id AND o.kind = 'provider_referral') AS first_sent
    FROM family_cases c ORDER BY c.id DESC LIMIT 300`);
  await audit(me.email, 'family.case.list', 'case', '', { rows: rows.length });
  return { cases: rows.map((r) => Object.assign(r, { id: Number(r.id) })), labels: flow.STAFF };
}
async function oneCase(me, id) {
  const [c] = await db.query('SELECT id, contact_name, contact_phone, contact_email, entry, station, content_version, consent_version, consent_at, created_at, answers FROM family_cases WHERE id = $1', [idOf(id)]);
  if (!c) throw new HttpError(404, 'not_found');
  const content = await offers.loadContent(), items = await outbox.itemsOf(c.id), list = [];
  for (const it of items) {
    const ready = await identity.readiness(it.request_id), o = content && content.offers.find((x) => x.key === it.offer_key);
    const events = await db.query('SELECT actor, actor_role, kind, old_status, new_status, reason, body, visibility, created_at FROM case_item_events WHERE request_id = $1 ORDER BY id DESC', [it.request_id]);
    const [req] = await db.query('SELECT service_id FROM treatment_requests WHERE id = $1', [it.request_id]);
    list.push({ id: Number(it.request_id), key: it.offer_key, title: it.title, provider: it.provider_name, route: it.route, persons: it.persons.map((p) => PERSON[p]), subtypes: it.subtypes.map((s) => s.label), flags: it.flags, facts: it.shared_facts, price: it.price_shown, prep: it.prep ? it.prep.title : null, status: it.status, label: flow.STAFF[it.status],
      next: flow.NEXT[it.status].map((s) => [s, flow.STAFF[s]]), closed: flow.CLOSED.includes(it.status), update: it.family_update, next_action: it.family_next_action, start_on: it.expected_start_on, service_id: req.service_id == null ? null : Number(req.service_id), choose_service: o && o.catalogIds.length > 1 ? o.catalogIds : null,
      identity: ready, events: events.map((e) => Object.assign(e, { from: flow.STAFF[e.old_status], to: flow.STAFF[e.new_status] })) });
  }
  const box = await db.query('SELECT o.id, o.kind, o.state, o.attempts, o.last_error, o.mail_mode, o.sent_at, p.name AS provider FROM case_outbox o LEFT JOIN professionals p ON p.id = o.professional_id WHERE o.case_id = $1 ORDER BY o.id', [c.id]);
  const readable = content ? content.questions.filter((q) => c.answers[q.id] != null).map((q) => ({ question: q.text, answer: F.say(q, c.answers[q.id]) })) : [];
  await audit(me.email, 'family.case.view', 'case', c.id, {});
  return { case: Object.assign(c, { id: Number(c.id), answers: undefined, readable }), items: list, outbox: box.map((x) => Object.assign(x, { id: Number(x.id) })), max_attempts: outbox.MAX_ATTEMPTS };
}

/* ---- the owner's decisions per offer ---- */
async function offerList() {
  const content = await offers.loadContent(); if (!content) throw new HttpError(404, 'no_content', 'תוכן השאלון עדיין לא נטען.');
  const st = await offers.states(content);
  return { offers: content.offers.map((o) => { const s = st[o.key], own = s.settings; return { key: o.key, title: o.title, module: (content.modules.find((m) => m.id === o.module) || {}).name, provider: s.provider ? s.provider.name : null, catalog: o.catalogIds, state: s.state, why: s.why, price: s.price, route_state: own.route_state || 'hold',
    prep_text: s.prep ? s.prep.text : null, prep_url: s.prep ? s.prep.url : null, prep_when: s.prep ? s.prep.when : 'always', direct_channel: own.direct_channel || null, min_fields: own.min_fields || null,
    credit: !!o.creditCheck, share_fields: own.share_fields || [], fields: (o.fields || []).map((f) => { const q = content.questions.find((x) => x.id === f); return { id: f, label: q.factLabel || q.text }; }), note: o.note || null }; }) };
}
async function saveOffer(me, key, b) {
  const content = await offers.loadContent(), o = content && content.offers.find((x) => x.key === key); if (!o) throw new HttpError(404, 'not_found');
  const t = (v, max) => (v == null || v === '' ? null : cleanText(v, 1, max) || (() => { throw new HttpError(400, 'bad_text'); })());
  const state = String(b.route_state || 'hold'); if (!['hold', 'internal', 'open'].includes(state)) throw new HttpError(400, 'bad_state');
  const prep = t(b.prep_text, 1200), url = t(b.prep_url, 400); if (url && !/^https:\/\/[^\s"<>]+$/.test(url)) throw new HttpError(400, 'bad_url', 'הקישור צריך להתחיל ב־https://');
  const when = o.creditCheck === true && b.prep_when === 'returns' ? 'returns' : 'always';
  const share = Array.isArray(b.share_fields) ? b.share_fields : []; if (!share.every((f) => (o.fields || []).includes(f))) throw new HttpError(400, 'bad_fields');
  await db.query(`INSERT INTO offer_settings (offer_key, route_state, prep_text, prep_url, prep_when, min_fields, direct_channel, share_fields, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::text[],$9)
    ON CONFLICT (offer_key) DO UPDATE SET route_state = EXCLUDED.route_state, prep_text = EXCLUDED.prep_text, prep_url = EXCLUDED.prep_url, prep_when = EXCLUDED.prep_when, min_fields = EXCLUDED.min_fields, direct_channel = EXCLUDED.direct_channel,
      share_fields = EXCLUDED.share_fields, updated_by = EXCLUDED.updated_by, updated_at = now()`,
  [key, state, prep || '', prep ? url : null, when, t(b.min_fields, 600), t(b.direct_channel, 200), share, me.email]);   // an emptied instruction is kept as empty: nothing is asked of the family
  await audit(me.email, 'family.offer.update', 'offer', key, { state, prep: !!prep, shared: share });
  return offerList();
}

/* ---- providers: invitations and raw figures ---- */
async function providers() {
  const [acc, fig, pros] = await Promise.all([db.query("SELECT a.id, a.email, a.professional_id, a.verified_at, a.revoked_at FROM portal_accounts a WHERE a.role = 'provider' ORDER BY a.id"), db.query(portal.FIGURES + ' GROUP BY ci.professional_id'), db.query('SELECT id, name FROM professionals ORDER BY name')]);
  return { providers: pros.map((p) => ({ id: Number(p.id), name: p.name, accounts: acc.filter((a) => Number(a.professional_id) === Number(p.id)).map((a) => ({ id: Number(a.id), email: a.email, entered: !!a.verified_at, revoked: !!a.revoked_at })), figures: portal.figure(fig.find((f) => Number(f.professional_id) === Number(p.id))) })) };
}
async function invite(me, b) {
  const email = cleanEmail(b.email), pid = idOf(b.professional_id); if (!email) throw new HttpError(400, 'bad_email', 'נא להזין כתובת דוא״ל תקינה');
  const [p] = await db.query('SELECT id FROM professionals WHERE id = $1', [pid]); if (!p) throw new HttpError(404, 'not_found');
  const rows = await db.query("INSERT INTO portal_accounts (role, email, professional_id, invited_by) VALUES ('provider', $1, $2, $3) ON CONFLICT (role, email) DO UPDATE SET revoked_at = NULL, invited_by = EXCLUDED.invited_by WHERE portal_accounts.professional_id = EXCLUDED.professional_id RETURNING id", [email, pid, me.email]);
  if (!rows.length) throw new HttpError(409, 'other_provider', 'הכתובת הזו כבר משויכת לנותן שירות אחר.');
  await audit(me.email, 'family.provider.invite', 'professional', pid, {});
  return { ok: true };
}
async function revoke(me, id) {
  const rows = await db.query("WITH a AS (UPDATE portal_accounts SET revoked_at = now() WHERE id = $1 AND role = 'provider' RETURNING id), s AS (DELETE FROM portal_sessions WHERE account_id IN (SELECT id FROM a)) SELECT id FROM a", [idOf(id)]);
  if (!rows.length) throw new HttpError(404, 'not_found');
  await audit(me.email, 'family.provider.revoke', 'account', id, {}); return { ok: true };
}

/* ---- actions on an item ---- */
async function changeItem(me, id, b) { const r = await flow.change(idOf(id), { email: me.email, role: 'admin' }, b); await audit(me.email, 'family.item.status', 'request', id, { to: r.status }); return r; }
async function reopenItem(me, id, b) { const r = await flow.reopen(idOf(id), me.email, b.reason); await audit(me.email, 'family.item.reopen', 'request', id, {}); return r; }
async function noteItem(me, id, b) {
  const t = flow.words(b.body, 'הערה', 2); if (!t) throw new HttpError(400, 'bad_text');
  const [it] = await db.query('SELECT 1 AS x FROM case_items WHERE request_id = $1', [idOf(id)]); if (!it) throw new HttpError(404, 'not_found');
  await flow.addEvent(idOf(id), me.email, 'admin', 'note', t, b.family === true ? 'family' : 'internal');
  if (b.family === true) await db.query('UPDATE case_items SET family_update = $2 WHERE request_id = $1', [idOf(id), t]);
  return { ok: true };
}
// Which catalog service the professional decided on, where the offer itself has two (a refinance: inside or outside the bank)
async function classify(me, id, b) {
  const content = await offers.loadContent(), [it] = await db.query('SELECT offer_key FROM case_items WHERE request_id = $1', [idOf(id)]); if (!it) throw new HttpError(404, 'not_found');
  const o = content && content.offers.find((x) => x.key === it.offer_key), sid = idOf(b.service_id); if (!o || o.catalogIds.length < 2 || !o.catalogIds.includes(sid)) throw new HttpError(400, 'bad_service');
  await db.query('UPDATE treatment_requests SET service_id = $2, updated_at = now() WHERE id = $1', [idOf(id), sid]);
  await flow.addEvent(idOf(id), me.email, 'admin', 'assign', 'הסיווג המקצועי נקבע: שירות ' + sid + '.', 'internal');
  await audit(me.email, 'family.item.classify', 'request', id, { service_id: sid }); return { ok: true };
}

async function handle(method, path, me, b, event) {
  let m;
  if (method === 'GET' && path === '/cases') return cases(me);
  if (method === 'GET' && (m = /^\/cases\/(\d+)$/.exec(path))) return oneCase(me, m[1]);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/status$/.exec(path))) return changeItem(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/reopen$/.exec(path))) return reopenItem(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/note$/.exec(path))) return noteItem(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/identity\/erase$/.exec(path))) { const n = await identity.erase(idOf(m[1])); if (!n) throw new HttpError(404, 'nothing_here'); await flow.addEvent(idOf(m[1]), me.email, 'admin', 'identity', 'פרטי הזיהוי נמחקו לבקשת המשפחה.', 'internal'); await audit(me.email, 'family.identity.erase', 'request', m[1], { persons: n }); return { ok: true }; }
  if (method === 'POST' && (m = /^\/items\/(\d+)\/service$/.exec(path))) return classify(me, m[1], b);
  if (method === 'POST' && (m = /^\/outbox\/(\d+)\/retry$/.exec(path))) { const r = await outbox.retry(idOf(m[1]), event, b.confirmed === true, b.family_asked === true); await audit(me.email, 'family.mail.retry', 'outbox', m[1], r); return r; }
  if (method === 'POST' && path === '/reminders') { const r = await outbox.remind(event); await audit(me.email, 'family.reminders', 'outbox', '', r); return r; }
  if (method === 'GET' && path === '/offers') return offerList();
  if (method === 'PUT' && (m = /^\/offers\/([a-z0-9-]{1,30})$/.exec(path))) return saveOffer(me, m[1], b);
  if (method === 'GET' && path === '/prices') return prices.list(await offers.loadContent());
  if (method === 'PUT' && (m = /^\/prices\/(s\d+-p\d+|o-[a-z0-9-]{1,30})$/.exec(path))) return prices.save(me, m[1], b, await offers.loadContent(), audit);
  if (method === 'GET' && path === '/providers') return providers();
  if (method === 'POST' && path === '/providers/invite') return invite(me, b);
  if (method === 'POST' && (m = /^\/providers\/accounts\/(\d+)\/revoke$/.exec(path))) return revoke(me, m[1]);
  throw new HttpError(404, 'not_found');
}

module.exports = { handle };

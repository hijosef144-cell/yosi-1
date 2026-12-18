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
const testMarks = require('../test-marks');
const prices = require('./prices');
const messages = require('./messages');
const drafts = require('./drafts');
const contact = require('./contact');
const board = require('./board');
const staff = require('../staff');
const { throttle } = require('./submit');
const crypto = require('crypto');
const { PERSON } = messages;
const F = require('../../../../kaspchem/assets/family-engine.js');

const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'bad_id'); return n; };
async function audit(actor, action, entity, id, detail) { await db.query('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5::jsonb)', [actor, action, entity, String(id || ''), JSON.stringify(detail || {})]); }

const DELIVERY = outbox.ITEM_DELIVERY;
const HOLD = "(SELECT h.state FROM item_holds h WHERE h.request_id = ci.request_id)";
async function cases(me) {
  const rows = await db.query(`SELECT c.id, c.contact_name, c.contact_phone, c.entry, c.station, c.created_at,
      (SELECT jsonb_agg(jsonb_build_object('id', ci.request_id, 'title', ci.title, 'status', ci.status, 'route', ci.route, 'provider', p.name, 'provider_id', ci.professional_id, 'delivery', ${DELIVERY}, 'start_on', ci.expected_start_on, 'hold', ${HOLD}) ORDER BY ci.request_id) FROM case_items ci LEFT JOIN professionals p ON p.id = ci.professional_id WHERE ci.case_id = c.id) AS items,
      (SELECT count(*)::int FROM case_outbox o WHERE o.case_id = c.id AND o.state <> 'sent') AS unsent,
      (SELECT count(*)::int FROM item_holds h JOIN case_items ci ON ci.request_id = h.request_id WHERE ci.case_id = c.id AND h.state = 'held') AS held,
      (SELECT max(e.created_at) FROM case_item_events e JOIN case_items ci ON ci.request_id = e.request_id WHERE ci.case_id = c.id AND e.kind = 'help') AS asked_help,
      (SELECT min(o.sent_at) FROM case_outbox o WHERE o.case_id = c.id AND o.kind = 'provider_referral') AS first_sent
    FROM family_cases c ORDER BY c.id DESC LIMIT 300`), marked = await testIds();
  await audit(me.email, 'family.case.list', 'case', '', { rows: rows.length });
  return { cases: rows.map((r) => Object.assign(r, { id: Number(r.id), test: (r.items || []).some((i) => marked.has(Number(i.id))) })), held: rows.reduce((n, r) => n + (r.held || 0), 0), labels: flow.STAFF };
}
async function oneCase(me, id, quiet) {
  const [c] = await db.query('SELECT id, contact_name, contact_phone, contact_email, entry, station, content_version, consent_version, consent_at, created_at, answers FROM family_cases WHERE id = $1', [idOf(id)]);
  if (!c) throw new HttpError(404, 'not_found');
  const content = await offers.loadContent(), items = await outbox.itemsOf(c.id), list = [];
  for (const it of items) {
    const ready = await identity.readiness(it.request_id), o = content && content.offers.find((x) => x.key === it.offer_key);
    const events = await db.query('SELECT actor, actor_role, kind, old_status, new_status, reason, body, visibility, created_at FROM case_item_events WHERE request_id = $1 ORDER BY id DESC', [it.request_id]);
    const [req] = await db.query('SELECT service_id FROM treatment_requests WHERE id = $1', [it.request_id]);
    const [hold] = await db.query('SELECT state, reason, held_at, decided_at, decided_by FROM item_holds WHERE request_id = $1', [it.request_id]);
    const [dl] = await db.query(`SELECT ${outbox.ITEM_DELIVERY} AS delivery FROM case_items ci WHERE ci.request_id = $1`, [it.request_id]);
    const [er] = await db.query("SELECT asked_by, asked_at FROM staff_requests WHERE request_id = $1 AND kind = 'identity_erase' AND state = 'open'", [it.request_id]).catch(() => []);
    list.push({ id: Number(it.request_id), key: it.offer_key, title: it.title, provider: it.provider_name, route: it.route, persons: it.persons.map((p) => PERSON[p]), subtypes: it.subtypes.map((s) => s.label), flags: it.flags, facts: it.shared_facts, price: it.price_shown, prep: it.prep ? it.prep.title : null, status: it.status, label: flow.STAFF[it.status], family_label: flow.familyLabel(it.status, it.route, dl && dl.delivery), erase_request: er ? { by: er.asked_by, at: er.asked_at } : null,
      next: flow.NEXT[it.status].map((s) => [s, flow.STAFF[s]]), closed: flow.CLOSED.includes(it.status), update: it.family_update, next_action: it.family_next_action, start_on: it.expected_start_on, service_id: req.service_id == null ? null : Number(req.service_id), choose_service: o && o.catalogIds.length > 1 ? o.catalogIds : null,
      hold: hold ? { state: hold.state, earlier: hold.reason.cases, by_phone: !!hold.reason.phone, by_email: !!hold.reason.email, held_at: hold.held_at, decided_at: hold.decided_at, decided_by: hold.decided_by } : null,
      identity: ready, events: events.map((e) => Object.assign(e, { from: flow.STAFF[e.old_status], to: flow.STAFF[e.new_status] })) });
  }
  const box = await db.query('SELECT o.id, o.dedupe_key, o.kind, o.state, o.attempts, o.last_error, o.mail_mode, o.sent_at, p.name AS provider FROM case_outbox o LEFT JOIN professionals p ON p.id = o.professional_id WHERE o.case_id = $1 ORDER BY o.id', [c.id]);
  const readable = content ? content.questions.filter((q) => c.answers[q.id] != null).map((q) => ({ question: q.text, answer: F.say(q, c.answers[q.id]) })) : [];
  if (!quiet) await audit(me.email, 'family.case.view', 'case', c.id, {}); const marked = await testIds();
  return { case: Object.assign(c, { id: Number(c.id), answers: undefined, readable, test: list.some((i) => marked.has(i.id)) }), items: list, outbox: box.map((x) => Object.assign(x, { id: Number(x.id) })), max_attempts: outbox.MAX_ATTEMPTS };
}

/* ---- test data (the owner, 15.12.2026): a case marked as a test is kept, and left out of every figure (test-marks.js) ---- */
async function testIds() { const [s] = await db.query('SELECT value FROM settings WHERE key = $1', [testMarks.KEY]); return new Set(s && Array.isArray(s.value) ? s.value.map(Number) : []); }
async function markTest(me, id, b) {
  const want = b.test === true, items = await db.query('SELECT request_id FROM case_items WHERE case_id = $1', [idOf(id)]); if (!items.length) throw new HttpError(404, 'not_found');
  const ids = items.map((x) => Number(x.request_id)), now = await testIds(); ids.forEach((x) => (want ? now.add(x) : now.delete(x)));
  await db.query('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()', [testMarks.KEY, JSON.stringify([...now].sort((a, b2) => a - b2)), me.email]);
  for (const x of ids) await flow.addEvent(x, me.email, 'admin', 'note', want ? 'סומנה כפניית בדיקה: לא נספרת בנתוני הפעילות.' : 'סימון הבדיקה הוסר.', 'internal');
  await audit(me.email, want ? 'family.case.test' : 'family.case.untest', 'case', id, { requests: ids });
  return { ok: true, test: want };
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
// A worker's operational update never takes the place of a provider's professional decision (the owner, 17.12): on a service of a provider, an office or a station worker may write an update
// or a note, and cancel at the family's request; every other state (received, in progress, completed, not suitable…) is the provider's to set. On Kaspchem's own services the office is the provider.
const PROVIDER_DECIDES = ['received', 'contacted', 'not_started', 'in_progress', 'waiting_for_family', 'completed', 'not_relevant'];
async function itemOf(me, id) {
  const [it] = await db.query('SELECT request_id, case_id, route, status FROM case_items WHERE request_id = $1', [idOf(id)]); if (!it) throw new HttpError(404, 'not_found');
  if (!(await staff.mayCase(me, it.case_id))) throw new HttpError(404, 'not_found');   // a station worker: only the cases assigned to them, and the others do not exist
  return it;
}
async function changeItem(me, id, b) {
  const it = await itemOf(me, id), to = String(b.status || '');
  if (me.role !== 'owner' && it.route === 'provider' && to !== it.status && PROVIDER_DECIDES.includes(to)) throw new HttpError(403, 'provider_decides', 'את המצב הזה קובע נותן השירות. אפשר לכתוב עדכון או הערה, או לבטל לבקשת המשפחה.');
  const r = await flow.change(idOf(id), { email: me.email, role: 'admin' }, b); await audit(me.email, 'family.item.status', 'request', id, { to: r.status, role: me.role }); return r;
}
async function reopenItem(me, id, b) {
  const it = await itemOf(me, id);
  if (me.role !== 'owner' && it.route === 'provider') throw new HttpError(403, 'provider_decides', 'פתיחה מחדש של שירות של נותן שירות היא החלטה של מנהל ראשי.');
  const r = await flow.reopen(idOf(id), me.email, b.reason); await audit(me.email, 'family.item.reopen', 'request', id, { role: me.role }); return r;
}
async function noteItem(me, id, b) {
  const t = flow.words(b.body, 'הערה', 2); if (!t) throw new HttpError(400, 'bad_text');
  await itemOf(me, id);
  await flow.addEvent(idOf(id), me.email, 'admin', 'note', t, b.family === true ? 'family' : 'internal');
  await audit(me.email, 'family.item.note', 'request', id, { family: b.family === true, role: me.role });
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

/* ---- a suspected duplicate (the owner's decisions t-1 to t-4, 16.12.2026): flagged in this dashboard only, no e-mail to administrators; an administrator releases it or cancels it as a duplicate ---- */
async function releaseItem(me, id, event) { const r = await outbox.release(idOf(id), 'admin:' + me.email, event); await audit(me.email, 'family.item.release', 'request', id, { state: r.state }); return r; }
async function cancelAsDuplicate(me, id, event) {
  const r = await outbox.cancelDuplicate(idOf(id), 'admin:' + me.email, event, messages.DUPLICATE_LINE);
  await audit(me.email, 'family.item.duplicate', 'request', id, { notice: r.notice }); return r;
}

async function handle(method, path, me, b, event) {
  let m;
  if (method === 'GET' && path === '/board') return board.board(me, audit, event);
  // the family route's e-mail switch: an emergency stop by the office or a main administrator, written in the journal with the role; starting again is a main administrator's (permissions.js)
  if (method === 'POST' && (path === '/mail/stop' || path === '/mail/start')) {
    const on = path === '/mail/start';
    await db.query("INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()", [offers.MAIL_SWITCH, JSON.stringify(on), me.email]);
    await audit(me.email, on ? 'family.mail.start' : 'family.mail.stop', 'setting', offers.MAIL_SWITCH, { role: me.role }); return { ok: true, on };
  }
  /* ---- the staff (a main administrator only: permissions.js lists these for no other role) ---- */
  if (method === 'GET' && path === '/staff') { const list = await staff.list(); return { staff: list || [], ready: !!list }; }
  if (method === 'POST' && path === '/staff') { const id = await staff.add(me, b); await audit(me.email, 'staff.add', 'staff', id, { role: b.role }); return { ok: true, id }; }
  if (method === 'POST' && (m = /^\/staff\/(\d+)\/revoke$/.exec(path))) { const email = await staff.revoke(me, m[1]); await audit(me.email, 'staff.revoke', 'staff', m[1], {}); return { ok: true, email }; }
  /* ---- the station worker: the families taken in or located today, and locating one with two full details ---- */
  if (method === 'GET' && path === '/station/today') { const rows = await staff.today(me.email); return { cases: rows.map((r) => Object.assign(r, { case_id: Number(r.case_id) })) }; }
  if (method === 'POST' && path === '/station/locate') {
    await throttle(crypto.createHash('sha256').update('locate|' + me.email).digest('hex').slice(0, 32), 'staff-locate', 12);   // a few tries an hour: two details, never a search
    const found = await staff.locate(me, b); await audit(me.email, 'staff.locate', 'case', found[0] || '', { found: found.length });
    if (!found.length) throw new HttpError(404, 'not_found', 'לא נמצא תיק שהטלפון וגם הדוא״ל שלו תואמים בדיוק. בדקו את הפרטים עם המשפחה.');
    return { ok: true, handle: found[0] };
  }
  /* ---- erasing identity details at the family's request: an office worker asks, a main administrator does it or declines ---- */
  if (method === 'POST' && (m = /^\/items\/(\d+)\/identity\/erase-request$/.exec(path))) {
    await itemOf(me, m[1]); const r = await staff.askErase(me, m[1], flow.words(b.reason, 'סיבה') || null);
    await flow.addEvent(idOf(m[1]), me.email, 'admin', 'identity', 'התבקשה מחיקת פרטי הזיהוי לבקשת המשפחה. ממתין לביצוע של מנהל ראשי.', 'internal');
    await audit(me.email, 'family.identity.erase_request', 'request', m[1], {}); return { ok: true, asked: !!r };
  }
  if (method === 'POST' && (m = /^\/items\/(\d+)\/identity\/erase-decline$/.exec(path))) { await staff.decide(me, m[1], 'declined'); await flow.addEvent(idOf(m[1]), me.email, 'admin', 'identity', 'בקשת המחיקה לא בוצעה.', 'internal'); await audit(me.email, 'family.identity.erase_decline', 'request', m[1], {}); return { ok: true }; }
  if (method === 'GET' && path === '/families') return board.families(me, audit);
  if (method === 'GET' && (m = /^\/families\/(\d+)$/.exec(path))) return board.file(me, m[1], (id) => oneCase(me, id, true), audit, staff);
  if (method === 'GET' && path === '/search') return board.search(me, (event && event.queryStringParameters && event.queryStringParameters.q) || new URL(event.rawUrl || 'http://x/').searchParams.get('q'), audit);
  if (method === 'GET' && path === '/cases') return cases(me);
  if (method === 'GET' && (m = /^\/cases\/(\d+)$/.exec(path))) return oneCase(me, m[1]);
  if (method === 'POST' && (m = /^\/cases\/(\d+)\/test$/.exec(path))) return markTest(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/status$/.exec(path))) return changeItem(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/reopen$/.exec(path))) return reopenItem(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/note$/.exec(path))) return noteItem(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/identity\/erase$/.exec(path))) { const n = await identity.erase(idOf(m[1])); await staff.decide(me, m[1], 'done'); if (!n) throw new HttpError(404, 'nothing_here'); await flow.addEvent(idOf(m[1]), me.email, 'admin', 'identity', 'פרטי הזיהוי נמחקו לבקשת המשפחה.', 'internal'); await audit(me.email, 'family.identity.erase', 'request', m[1], { persons: n }); return { ok: true }; }
  if (method === 'POST' && (m = /^\/items\/(\d+)\/service$/.exec(path))) return classify(me, m[1], b);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/release$/.exec(path))) return releaseItem(me, m[1], event);
  if (method === 'POST' && (m = /^\/items\/(\d+)\/duplicate$/.exec(path))) return cancelAsDuplicate(me, m[1], event);
  if (method === 'POST' && (m = /^\/outbox\/(\d+)\/retry$/.exec(path))) { const r = await outbox.retry(idOf(m[1]), event, b.confirmed === true, b.family_asked === true); await audit(me.email, 'family.mail.retry', 'outbox', m[1], r); return r; }
  if (method === 'POST' && path === '/reminders') { const r = await outbox.remind(event); await audit(me.email, 'family.reminders', 'outbox', '', r); return r; }
  if (method === 'GET' && path === '/drafts') return drafts.adminList(me, audit);
  if (method === 'GET' && (m = /^\/drafts\/(\d+)$/.exec(path))) return drafts.adminOne(me, m[1], audit);
  if (method === 'POST' && (m = /^\/drafts\/(\d+)\/contact$/.exec(path))) return contact.manual(me, m[1], event, audit);
  if (method === 'POST' && path === '/draft-reminders') { const r = await contact.remind(event); await audit(me.email, 'family.draft.reminders', 'draft', '', r); return r; }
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

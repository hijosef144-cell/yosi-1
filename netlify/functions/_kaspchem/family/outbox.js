'use strict';
// One row per message (case_outbox), created in the same statement as the case. A row is claimed by one atomic update, sent through provider-mailer.js (the only door out: live only in production with every
// condition, a mail sink everywhere else), and finished. Only a message that was certainly not taken is tried again by itself; one that may have arrived waits for a person who looked.
const db = require('../db');
const mailer = require('../provider-mailer');
const referral = require('../referral');
const { HttpError, logError, header } = require('../http');
const offers = require('./offers');
const messages = require('./messages');
const identity = require('./identity');
const flow = require('./flow');

const MAX_ATTEMPTS = 3, REMIND_AFTER_HOURS = 24;

async function context(event) {
  const s = await offers.settings(['meta.environment', offers.MAIL_SWITCH]);
  return { host: referral.hostOf(event), dbEnv: typeof s['meta.environment'] === 'string' ? s['meta.environment'] : undefined, switchOpen: s[offers.MAIL_SWITCH] === true };
}
function base(event) {   // where the personal areas live: the site the request came to
  const host = String(header(event, 'host') || 'kaspchem.com');
  return (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? 'http://' : 'https://') + host;
}
async function itemsOf(caseId, professionalId) {
  return db.query("SELECT ci.*, p.name AS provider_name FROM case_items ci LEFT JOIN professionals p ON p.id = ci.professional_id WHERE ci.case_id = $1 AND ($2::bigint IS NULL OR (ci.professional_id = $2 AND ci.route = 'provider')) ORDER BY ci.request_id", [caseId, professionalId || null]);
}

const waits = (it) => it.status === 'new' && !it.first_acknowledged_at && !(it.flags && it.flags.later);   // "remind me another time" is not waiting for anybody
async function build(row, event) {
  const [c] = await db.query('SELECT * FROM family_cases WHERE id = $1', [row.case_id]);
  if (row.kind === 'certificate') return Object.assign({ to: c.contact_email }, messages.certificate({ areas: c.areas, site: base(event), art: require('./certificate').make(c.areas) }));
  let list = await itemsOf(row.case_id, row.kind === 'family_summary' ? null : row.professional_id); const out = [];
  if (row.kind === 'provider_referral') list = list.filter((it) => !flow.CLOSED.includes(it.status));   // sent again later: what was closed meanwhile is not passed on
  if (row.kind === 'provider_reminder') list = list.filter(waits);
  if (!list.length) return null;
  const content = row.kind === 'family_summary' ? await offers.loadContent() : null;   // the family reads the professional names; a provider reads its own
  for (const it of list) {
    const ready = await identity.readiness(it.request_id);
    out.push({ title: it.title, persons: it.persons, subtypes: it.subtypes, facts: it.shared_facts, price: it.price_shown == null ? null : Number(it.price_shown), provider: content ? offers.labelOf(content, it.professional_id, it.provider_name) : it.provider_name, route: it.route, later: !!(it.flags && it.flags.later),
      prep: it.prep, identity: !!ready, identityMissing: ready ? ready.persons.filter((p) => !p.provided).map((p) => p.person) : [], identityNone: !!ready && ready.persons.every((p) => !p.provided), status: it.status });
  }
  const caseId = Number(c.id), provider = list[0] && list[0].provider_name;
  if (row.kind === 'provider_referral') {
    return Object.assign({ to: row.recipient, replyTo: c.contact_email }, messages.providerReferral({ caseId, provider, contact: { name: c.contact_name, phone: c.contact_phone, email: c.contact_email }, items: out, portal: base(event) + '/kaspchem/provider' }));
  }
  if (row.kind === 'provider_reminder') return Object.assign({ to: row.recipient }, messages.providerReminder({ caseId, provider, items: out.map((x) => x.title), portal: base(event) + '/kaspchem/provider' }));
  return Object.assign({ to: c.contact_email }, messages.familySummary({ caseId, items: out, portal: base(event) + '/kaspchem/my' }));
}

async function finish(id, patch) {
  await db.query("UPDATE case_outbox SET state = $2, last_error = $3, mail_mode = $4, message_id = $5, sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END, attempts = attempts - $6::int WHERE id = $1 AND state = 'sending'",
    [id, patch.state, patch.error || null, patch.mode || null, patch.messageId || null, patch.giveBack ? 1 : 0]);
  return patch.state;
}
const CLAIM = `UPDATE case_outbox SET state = 'sending', attempts = attempts + 1, claimed_at = now()
  WHERE id = $1 AND attempts < $2 AND (state IN ('queued','failed','blocked') OR ($3::boolean AND (state = 'unconfirmed' OR (state = 'sending' AND claimed_at < now() - interval '5 minutes')))) RETURNING *`;

// Returns the state the row ended in. Never throws: the case is already stored.
async function deliver(id, event, opts) {
  const o = opts || {};
  let handed = false;
  try {
    const ctx = await context(event);
    const [row] = await db.query(CLAIM, [id, MAX_ATTEMPTS, o.confirmed === true]);
    if (!row) { const [now] = await db.query('SELECT state FROM case_outbox WHERE id = $1', [id]); return now ? now.state : null; }
    if (!ctx.switchOpen) return await finish(id, { state: 'blocked', error: 'mail_switch_closed', giveBack: true });
    const m = await build(row, event);
    if (!m) return await finish(id, { state: 'blocked', error: 'nothing_open', giveBack: true });
    let r;
    try { r = await mailer.send(Object.assign(m, { headers: { 'X-Kaspchem-Case': String(row.case_id) } }), ctx); }
    catch (e) {
      const code = String((e && e.code) || 'unknown').slice(0, 60);
      if (code === 'mail_blocked') return await finish(id, { state: 'blocked', error: code + ':' + e.reason, giveBack: true });
      if (!e || e.delivery !== 'not_sent') return await finish(id, { state: 'unconfirmed', error: code });
      const st = await finish(id, { state: 'failed', error: code });
      return o.again ? st : deliver(id, event, { again: true });   // one immediate second try, only when nothing was taken
    }
    handed = true;
    return await finish(id, { state: 'sent', mode: r.mode, messageId: String(r.messageId || '').slice(0, 300) });
  } catch (e) { logError('family-outbox', e); return handed ? 'unconfirmed' : 'queued'; }
}
async function deliverCase(caseId, event) {
  const rows = await db.query("SELECT id, kind, professional_id FROM case_outbox WHERE case_id = $1 AND state = 'queued' ORDER BY id", [caseId]), out = {};
  await Promise.all(rows.map(async (r) => { out[r.kind === 'family_summary' ? 'family' : Number(r.professional_id)] = await deliver(r.id, event); }));
  return out;
}

// A message to a provider that goes out later than the family's own minute is a new decision to send, so what made the first one lawful is asked again: the conditions of the older referral (referral.js), in the same order.
async function stillRight(r, familyAsked) {
  const open = (await itemsOf(r.case_id, r.professional_id)).filter((it) => !flow.CLOSED.includes(it.status));
  if (!open.length) throw new HttpError(409, 'nothing_open', 'כל השירותים של הפנייה הזו כבר נסגרו. לא נשלח דבר.');
  if (r.kind === 'provider_reminder') { if (!open.some(waits)) throw new HttpError(409, 'nothing_open', 'נותן השירות כבר עדכן. אין על מה להזכיר.'); return; }
  const [c] = await db.query("SELECT (consent_at <= now() - ($2 || ' days')::interval) AS old FROM family_cases WHERE id = $1", [r.case_id, String(referral.FAMILY_FIRST_DAYS)]);
  if (c.old && !familyAsked) throw new HttpError(409, 'family_contact_required', 'עברו יותר מ־' + referral.FAMILY_FIRST_DAYS + ' ימים מההסכמה. לפני שליחה פונים קודם למשפחה. אם פניתם והמשפחה עדיין מעוניינת, אשרו את השליחה.');
  const content = await offers.loadContent(), st = content ? await offers.states(content) : {};
  for (const it of open) {
    const s = st[it.offer_key];
    if (!s || s.state !== 'open' || s.provider.id !== Number(r.professional_id)) throw new HttpError(409, 'offer_changed', 'השירות ״' + it.title + '״ כבר לא פתוח אצל נותן השירות הזה. יש לטפל ידנית.');
    if (String(s.provider.email).toLowerCase() !== String(r.recipient || '').toLowerCase()) throw new HttpError(409, 'recipient_changed', 'כתובת הדוא״ל של נותן השירות השתנתה מאז שהפנייה התקבלה. יש לטפל ידנית.');
  }
}
async function retry(id, event, confirmed, familyAsked) {
  const [r] = await db.query('SELECT * FROM case_outbox WHERE id = $1', [id]);
  if (!r) throw new HttpError(404, 'not_found');
  if (r.state === 'sent') throw new HttpError(409, 'already_sent', 'ההודעה כבר נשלחה. שליחה נוספת אינה מתבצעת.');
  if (r.attempts >= MAX_ATTEMPTS) throw new HttpError(409, 'attempts_exhausted', 'הגיעו למספר הניסיונות המרבי. יש לטפל ידנית.');
  if ((r.state === 'unconfirmed' || r.state === 'sending') && !confirmed) throw new HttpError(409, 'confirm_required', 'לא ידוע אם ההודעה הקודמת נמסרה. בדקו בתיבת ״נשלחו״ ואז אשרו שליחה נוספת.');
  if (r.kind === 'provider_referral' || r.kind === 'provider_reminder') await stillRight(r, familyAsked);
  return { state: await deliver(id, event, { confirmed: confirmed === true, again: true }) };
}

// ONE reminder per provider and case, 24 hours after the referral was really sent, while an item of it has had no update at all. A failed or blocked message is never the provider's delay, and a closed item is never
// reminded of. No second reminder: its timing was not decided.
const DUE = `INSERT INTO case_outbox (dedupe_key, kind, case_id, professional_id, recipient)
  SELECT 'rem:' || o.case_id || ':' || o.professional_id, 'provider_reminder', o.case_id, o.professional_id, o.recipient FROM case_outbox o
  WHERE o.kind = 'provider_referral' AND o.state = 'sent' AND o.sent_at <= now() - ($1 || ' hours')::interval
    AND EXISTS (SELECT 1 FROM case_items ci WHERE ci.case_id = o.case_id AND ci.professional_id = o.professional_id AND ci.route = 'provider' AND ci.status = 'new' AND ci.first_acknowledged_at IS NULL AND NOT COALESCE((ci.flags->>'later')::boolean, false))
  ON CONFLICT (dedupe_key) DO NOTHING RETURNING id, case_id, professional_id`;
async function remind(event) {
  await identity.purgeDue();   // the same run empties identity details whose time is over. Nothing runs this by itself yet: today it is a button in the administration (a schedule is a step before release)
  if (!(await context(event)).switchOpen) return { due: 0, sent: 0, stopped: true };   // a reminder that cannot go out is not used up
  await db.query(DUE, [String(REMIND_AFTER_HOURS)]);
  const due = await db.query("SELECT id, case_id, professional_id FROM case_outbox WHERE kind = 'provider_reminder' AND state IN ('queued','failed','blocked') AND last_error IS DISTINCT FROM 'nothing_open' AND attempts < $1 ORDER BY id", [MAX_ATTEMPTS]);
  let sent = 0;
  for (const r of due) {
    if ((await deliver(r.id, event)) !== 'sent') continue;
    sent++;
    for (const it of await itemsOf(r.case_id, r.professional_id)) if (waits(it)) await flow.addEvent(it.request_id, 'system:reminder', 'system', 'reminder', 'נשלחה תזכורת אחרי 24 שעות ללא עדכון.', 'internal');
  }
  return { due: due.length, sent };
}

module.exports = { context, deliver, deliverCase, retry, remind, itemsOf, base, MAX_ATTEMPTS, REMIND_AFTER_HOURS };

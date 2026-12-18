'use strict';
// Reminders and an administrator's message about a saved questionnaire (the owner's decision s-16, 15.12.2026; spec section 10). Only with the family's consent (a box never ticked in advance,
// words n-12 (approved 17.12)), withdrawn at any time in the personal area or by the link in every such mail (n-18). No answer and no personal detail in any mail: only a way back to the personal area.
// The automatic reminder: once an hour, only while the owner's switch (private.draft_reminder_enabled, off) and the mail are on; for an open draft untouched for N hours, at most M reminders, none twice
// for the same stretch of silence, and none when the account sent a request after the draft last changed. One row per message in draft_contacts, its dedupe_key unique: a second run sends nothing more.
const crypto = require('crypto');
const db = require('../db');
const mailer = require('../provider-mailer');
const { HttpError, logError } = require('../http');
const offers = require('./offers');
const outbox = require('./outbox');
const messages = require('./messages');

const CONSENT = 'draft-contact-1';   // the words of n-12
const ON = 'private.draft_reminder_enabled', HOURS = 'private.draft_reminder_hours', MAX = 'private.draft_reminder_max';
const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'not_found'); return n; };
const secret = () => process.env.KASPCHEM_HASH_SALT || 'dev-salt';
// a link that stops the messages of one account without signing in: signed, and good for 60 days
function stopToken(accountId) { const until = Math.floor(Date.now() / 1000) + 60 * 86400, body = accountId + '.' + until; return body + '.' + crypto.createHmac('sha256', secret()).update('stop|' + body).digest('hex').slice(0, 32); }
function readStop(t) {
  const m = /^(\d+)\.(\d+)\.([0-9a-f]{32})$/.exec(String(t || '')); if (!m) return null;
  const good = crypto.createHmac('sha256', secret()).update('stop|' + m[1] + '.' + m[2]).digest('hex').slice(0, 32);
  if (!crypto.timingSafeEqual(Buffer.from(good), Buffer.from(m[3])) || Number(m[2]) < Date.now() / 1000) return null;
  return Number(m[1]);
}

async function given(accountId) { const [r] = await db.query("SELECT 1 AS x FROM account_consents WHERE account_id = $1 AND kind = 'draft_contact' AND withdrawn_at IS NULL LIMIT 1", [accountId]); return !!r; }
async function view(me) { return { draft_contact: await given(me.id), version: CONSENT }; }
async function set(me, b) {
  if (b.draft_contact === true) {
    if (!(await given(me.id))) await db.query("INSERT INTO account_consents (account_id, kind, version, source) VALUES ($1, 'draft_contact', $2, $3)", [me.id, CONSENT, b.source === 'save' ? 'save' : 'personal_area']);
  } else await db.query("UPDATE account_consents SET withdrawn_at = now() WHERE account_id = $1 AND kind = 'draft_contact' AND withdrawn_at IS NULL", [me.id]);
  return view(me);
}
async function stop(b) {   // the link in the mail: no sign-in, the same answer whatever the token
  const id = readStop(b.t); if (id) await db.query("UPDATE account_consents SET withdrawn_at = now() WHERE account_id = $1 AND kind = 'draft_contact' AND withdrawn_at IS NULL", [id]);
  return { ok: true, message: 'הפסקנו את התזכורות ואת הפניות לגבי השאלונים השמורים. אפשר להפעיל אותן שוב באזור האישי.' };
}

async function send(row, kind, event) {   // claims the row in the same statement that checks the draft is still open, sends, and finishes it
  const [c] = await db.query("UPDATE draft_contacts dc SET state = 'sending', attempts = attempts + 1 FROM family_drafts d WHERE dc.id = $1 AND dc.state IN ('queued','failed') AND d.id = dc.draft_id AND d.status = 'open' RETURNING dc.id, d.account_id", [row.id]);
  if (!c) return 'skipped';
  const [a] = await db.query('SELECT email FROM portal_accounts WHERE id = $1', [c.account_id]);
  let state = 'failed';
  try {
    const ctx = await outbox.context(event || { headers: {} }); if (!ctx.switchOpen) throw Object.assign(new Error('closed'), { code: 'mail_switch_closed' });
    const base = outbox.base(event || { headers: {} }), m = kind === 'manual' ? messages.draftManual : messages.draftReminder;
    await mailer.send(Object.assign({ to: a.email }, m({ resume: base + '/kaspchem/my', stop: base + '/kaspchem/my?stop=' + stopToken(Number(c.account_id)) })), ctx);
    state = 'sent';
  } catch (e) { logError('family-contact', { code: (e && e.code) || 'mail' }); if (e && e.code === 'mail_switch_closed') state = 'blocked'; }
  await db.query("UPDATE draft_contacts SET state = $2, sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1", [row.id, state]);
  return state;
}

async function remind(event) {
  const s = await offers.settings([ON, HOURS, MAX, offers.MAIL_SWITCH]);
  if (s[ON] !== true || s[offers.MAIL_SWITCH] !== true) return { stopped: true };
  const hours = Number.isInteger(s[HOURS]) && s[HOURS] >= 1 && s[HOURS] <= 720 ? s[HOURS] : 24, max = Number.isInteger(s[MAX]) && s[MAX] >= 1 && s[MAX] <= 5 ? s[MAX] : 1;
  const due = await db.query(`INSERT INTO draft_contacts (draft_id, kind, seq, dedupe_key, template)
    SELECT d.id, 'reminder', d.reminders_sent + 1, 'remind:' || d.id || ':' || (d.reminders_sent + 1), 'n-16' FROM family_drafts d JOIN portal_accounts a ON a.id = d.account_id
    WHERE d.status = 'open' AND d.updated_at < now() - ($1 || ' hours')::interval AND d.reminders_sent < $2 AND (d.last_reminded_at IS NULL OR d.last_reminded_at < d.updated_at)
      AND a.revoked_at IS NULL AND a.email NOT LIKE 'tel:%'
      AND EXISTS (SELECT 1 FROM account_consents k WHERE k.account_id = d.account_id AND k.kind = 'draft_contact' AND k.withdrawn_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM family_cases c WHERE lower(c.contact_email) = a.email AND c.created_at > d.updated_at)
    ON CONFLICT (dedupe_key) DO NOTHING RETURNING id, draft_id`, [String(hours), max]);
  let sent = 0;
  for (const r of due) {
    if ((await send(r, 'reminder', event)) !== 'sent') continue;
    sent++; await db.query('UPDATE family_drafts SET reminders_sent = reminders_sent + 1, last_reminded_at = now() WHERE id = $1', [r.draft_id]);
  }
  return { due: due.length, sent };
}

// an administrator writes to a family about its saved questionnaire: with its consent, in the approved words (n-17), at most once a day per draft, recorded
async function manual(me, draftId, event, audit) {
  const id = idOf(draftId), [d] = await db.query("SELECT d.id, d.account_id, d.status, a.email FROM family_drafts d JOIN portal_accounts a ON a.id = d.account_id WHERE d.id = $1", [id]);
  if (!d || d.status !== 'open') throw new HttpError(404, 'not_found');
  if (String(d.email).startsWith('tel:')) throw new HttpError(409, 'no_email', 'לחשבון הזה אין כתובת דוא״ל.');
  if (!(await given(d.account_id))) throw new HttpError(409, 'no_consent', 'המשפחה לא הסכימה לפניות בנושא השאלון השמור. אי אפשר לשלוח.');
  const rows = await db.query("INSERT INTO draft_contacts (draft_id, kind, dedupe_key, sent_by, template) VALUES ($1, 'manual', $2, $3, 'n-17') ON CONFLICT (dedupe_key) DO NOTHING RETURNING id", [id, 'manual:' + id + ':' + new Date().toISOString().slice(0, 10), 'admin:' + me.email]);
  if (!rows.length) throw new HttpError(409, 'already_today', 'כבר נשלחה היום פנייה לגבי השאלון הזה.');
  const state = await send(rows[0], 'manual', event);
  await audit(me.email, 'family.draft.contact', 'draft', id, { state });
  return { ok: true, state };
}

module.exports = { CONSENT, view, set, stop, remind, manual, stopToken, readStop, given };

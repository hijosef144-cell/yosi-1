'use strict';
// Ways into an account (migration 007; the owner's decision s-17, spec section 9). One account may hold several verified ways in (e-mail, phone); an active way belongs to ONE account only.
// Adding or removing a way, or merging two accounts, needs a fresh code to a way the account already has when the last proof is older than 15 minutes: whoever finds a session left open on a shared
// computer cannot attach their own phone and take the account. Every change is told to every e-mail of the account (and of both accounts in a merge) and kept in account_events. The last way cannot
// be removed. Nothing is merged by similar details (name, a phone or address in a request): only when a code proved control of the other account's way in.
const crypto = require('crypto');
const db = require('../db');
const mailer = require('../provider-mailer');
const { HttpError, logError } = require('../http');
const { cleanEmail, normalizePhone } = require('../validate');
const outbox = require('./outbox');
const messages = require('./messages');

const FRESH_MINUTES = 15, TEL = 'tel:';
const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'not_found'); return n; };
function methodOf(b) {
  if (b.kind === 'phone') { const p = normalizePhone(b.phone || b.value); if (!p) throw new HttpError(400, 'bad_phone', 'נא להזין מספר טלפון תקין'); return { kind: 'phone', value: p }; }
  const e = cleanEmail(b.email || b.value); if (!e) throw new HttpError(400, 'bad_email', 'נא להזין כתובת דוא״ל תקינה'); return { kind: 'email', value: e };
}
const asAddress = (m) => (m.kind === 'phone' ? TEL + m.value : m.value);   // the form portal_codes and portal_accounts use
const masked = (m) => (m.kind === 'phone' ? '•••' + m.value.slice(-2) : m.value.replace(/^(.).*(@.*)$/, '$1•••$2'));

async function event(accountId, kind, detail) { await db.query('INSERT INTO account_events (account_id, kind, detail) VALUES ($1, $2, $3::jsonb)', [accountId, kind, JSON.stringify(detail || {})]); }
// the account's ways: the rows of 007, and the address it was made with (portal_accounts.email) until that one has its own row
async function list(accountId) {
  const rows = await db.query('SELECT id, kind, value, added_at FROM account_methods WHERE account_id = $1 AND removed_at IS NULL ORDER BY id', [accountId]);
  const [a] = await db.query('SELECT email FROM portal_accounts WHERE id = $1', [accountId]);
  const base = a && (a.email.startsWith(TEL) ? { kind: 'phone', value: a.email.slice(TEL.length) } : { kind: 'email', value: a.email });
  if (base && !rows.some((r) => r.kind === base.kind && r.value === base.value)) {
    const claimed = await db.query("INSERT INTO account_methods (account_id, kind, value) VALUES ($1, $2, $3) ON CONFLICT (kind, value) WHERE removed_at IS NULL DO NOTHING RETURNING id, kind, value, added_at", [accountId, base.kind, base.value]);
    if (claimed.length) rows.unshift(claimed[0]);
  }
  return rows;
}
async function tell(accountIds, words) {   // the notice to every e-mail of the accounts; a phone has no message (draft n-20)
  const rows = await db.query("SELECT DISTINCT value FROM account_methods WHERE account_id = ANY($1::bigint[]) AND kind = 'email' AND removed_at IS NULL", [accountIds]);
  for (const r of rows) { try { const ctx = await outbox.context({ headers: {} }); if (ctx.switchOpen) await mailer.send(Object.assign({ to: r.value }, messages.methodsChanged(words)), ctx); } catch (e) { logError('family-methods', { code: (e && e.code) || 'mail' }); } }
}

// Which account a proved way in opens: the account that holds it, or the one made with that address. Used by portal.verifyCode for families.
async function accountFor(address) {
  const m = address.startsWith(TEL) ? { kind: 'phone', value: address.slice(TEL.length) } : { kind: 'email', value: address };
  const [held] = await db.query('SELECT a.id, a.revoked_at FROM account_methods m JOIN portal_accounts a ON a.id = m.account_id WHERE m.kind = $1 AND m.value = $2 AND m.removed_at IS NULL', [m.kind, m.value]);
  return held || null;
}

async function fresh(me) {
  const [r] = await db.query("SELECT max(created_at) > now() - ($2 || ' minutes')::interval AS ok FROM account_events WHERE account_id = $1 AND kind = 'signin'", [me.id, String(FRESH_MINUTES)]);
  if (!r || !r.ok) throw new HttpError(403, 'reauth_required', 'לפני שינוי בדרכי הכניסה, נוודא שזה אתם. נשלח קוד לדרך כניסה קיימת.');
}
async function view(me) { return { methods: (await list(me.id)).map((m) => ({ id: Number(m.id), kind: m.kind, shown: masked(m), added_at: m.added_at })) }; }

// a new way in, proved by a code of the purpose "link" (portal.spendLink). Free: attached. Held by another account: a merge is offered, and done only when asked for explicitly.
async function add(me, proved, b) {
  await fresh(me);
  const m = proved, [other] = await db.query('SELECT account_id FROM account_methods WHERE kind = $1 AND value = $2 AND removed_at IS NULL', [m.kind, m.value]);
  if (other && Number(other.account_id) === me.id) return Object.assign({ already: true }, await view(me));
  if (other) {
    if (b.merge !== true) return { merge_offer: true, message: 'הדרך הזו כבר משמשת חשבון אחר שלכם. לאחד את שני החשבונות לחשבון אחד? השאלונים והפניות משניהם יעברו לכאן.' };
    return merge(me, Number(other.account_id));
  }
  await list(me.id);   // the account's own first address gets its row first, so the last-way rule counts it
  await db.query('INSERT INTO account_methods (account_id, kind, value) VALUES ($1, $2, $3)', [me.id, m.kind, m.value]);
  await event(me.id, 'method_added', { kind: m.kind });
  await tell([me.id], m.kind === 'phone' ? 'נוסף לחשבון שלכם מספר טלפון שמסתיים ב־' + m.value.slice(-2) + '.' : 'נוספה לחשבון שלכם כתובת דוא״ל.');
  return view(me);
}
async function remove(me, id) {
  await fresh(me);
  const ways = await list(me.id), target = ways.find((w) => Number(w.id) === idOf(id));
  if (!target) throw new HttpError(404, 'not_found');
  if (ways.length < 2) throw new HttpError(409, 'last_method', 'זו דרך הכניסה היחידה שלכם, ואי אפשר להסיר אותה. אפשר קודם להוסיף דרך אחרת.');
  await db.query('UPDATE account_methods SET removed_at = now() WHERE id = $1 AND account_id = $2 AND removed_at IS NULL', [target.id, me.id]);
  await event(me.id, 'method_removed', { kind: target.kind });
  await tell([me.id], 'הוסרה מהחשבון דרך כניסה.');
  return view(me);
}
// Everything of the other account moves here; the other account is closed and every session of it ends
async function merge(me, otherId) {
  if (otherId === me.id) throw new HttpError(400, 'same_account');
  await list(otherId);   // the address the other account was made with gets its row, so it moves too and keeps opening the merged account
  await tell([me.id, otherId], 'החשבון שלכם אוחד עם חשבון נוסף.');   // told before the move, so the e-mails of both accounts hear of it
  await db.query('UPDATE family_drafts SET account_id = $1 WHERE account_id = $2', [me.id, otherId]);
  await db.query('INSERT INTO case_links (case_id, account_id) SELECT case_id, $1 FROM case_links WHERE account_id = $2 ON CONFLICT DO NOTHING', [me.id, otherId]);
  await db.query('UPDATE account_consents SET account_id = $1 WHERE account_id = $2', [me.id, otherId]);
  await db.query('UPDATE account_methods SET account_id = $1 WHERE account_id = $2 AND removed_at IS NULL', [me.id, otherId]);
  await db.query('UPDATE portal_accounts SET revoked_at = now() WHERE id = $1', [otherId]);
  await db.query('DELETE FROM portal_sessions WHERE account_id = $1', [otherId]);
  await event(me.id, 'merged', { from: otherId }); await event(otherId, 'merged', { into: me.id });
  return Object.assign({ merged: true }, await view(me));
}
async function history(me) {
  const rows = await db.query("SELECT kind, created_at FROM account_events WHERE account_id = $1 AND kind IN ('method_added','method_removed','merged','signout_all') ORDER BY id DESC LIMIT 20", [me.id]);
  return { events: rows };
}

module.exports = { methodOf, asAddress, accountFor, list, view, add, remove, merge, history, event, fresh, FRESH_MINUTES };

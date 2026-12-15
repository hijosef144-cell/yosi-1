'use strict';
// Service 23 only: the identity number and its issue date, per person. Encrypted before they reach the database (AES-256-GCM, a key of its own), shown to the assigned agency alone, after sign-in, and each view is recorded.
// They are in no message, log line, audit detail, export, print or answer to a family: those learn only "complete / missing".
// Kept, encrypted, until the family asks to erase them (the owner, 15.12.2026: no automatic deletion after a number of days, and none when the agency confirms it received them). The erasure is done by an administrator.
const crypto = require('crypto');
const db = require('../db');
const { HttpError } = require('../http');

const CONSENT = 'identity-draft-1';   // the box of the personal area. DRAFT wording: needs a lawyer before the route is opened

function key() {
  const k = Buffer.from(String(process.env.KASPCHEM_IDENTITY_KEY || ''), 'base64');
  if (k.length !== 32) throw new HttpError(503, 'identity_not_ready', 'מסירת פרטי זיהוי אינה זמינה כרגע.');
  return k;
}
function seal(requestId, person, data) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv); c.setAAD(Buffer.from(requestId + '|' + person));
  const out = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), out].map((x) => x.toString('base64url')).join('.');
}
function open(requestId, person, text) {
  const [iv, tag, body] = String(text).split('.').map((x) => Buffer.from(x, 'base64url')), d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAAD(Buffer.from(requestId + '|' + person)); d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8'));
}
function validId(v) {
  const s = String(v || '').replace(/\D/g, ''); if (s.length < 5 || s.length > 9 || /^0+$/.test(s)) return null;
  const p = s.padStart(9, '0'); let sum = 0;
  for (let i = 0; i < 9; i++) { const n = Number(p[i]) * (i % 2 + 1); sum += n > 9 ? n - 9 : n; }
  return sum % 10 === 0 ? p : null;
}
function validDate(v) {
  const s = String(v || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + 'T12:00:00Z'); if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  return s >= '1948-01-01' && d.getTime() <= Date.now() + 43200000 ? s : null;
}
// list: [{ person, id, issued }]. Everything is checked before anything is kept; an answer never repeats a value.
function parse(list, persons) {
  if (!Array.isArray(list) || !list.length) return [];
  const seen = {};
  return list.map((x) => {
    if (!x || !persons.includes(x.person) || seen[x.person]) throw new HttpError(400, 'bad_person'); seen[x.person] = true;
    const id = validId(x.id), issued = validDate(x.issued);
    if (!id) throw new HttpError(400, 'bad_identity', 'מספר הזהות אינו תקין. בדקו את הספרות.');
    if (!issued) throw new HttpError(400, 'bad_issue_date', 'תאריך ההנפקה אינו תקין.');
    return { person: x.person, id, issued };
  });
}
async function save(requestId, list, consent) {   // consent: the version of the wording that was accepted: the one box of the form, or the box of the personal area
  for (const x of list) {
    await db.query(`UPDATE item_identity SET payload = $3, consent_version = $4, consent_at = now(), provided_at = now(), handed_over_at = NULL, purged_at = NULL, purge_after = NULL WHERE request_id = $1 AND person = $2`,
      [requestId, x.person, seal(requestId, x.person, { id: x.id, issued: x.issued }), consent || CONSENT]);
  }
}
// The state, without any value: complete / missing per person, the agency's authorization per person, and whether the contract calls it a full lead (a couple is ONE lead).
async function readiness(requestId) {
  const rows = await db.query('SELECT person, (payload IS NOT NULL) AS here, (handed_over_at IS NOT NULL) AS handed, authorization_state FROM item_identity WHERE request_id = $1 ORDER BY person', [requestId]);
  if (!rows.length) return null;
  const persons = rows.map((r) => ({ person: r.person, provided: r.here || r.handed, waiting_here: r.here, handed_over: r.handed, authorization: r.authorization_state }));
  return { persons, qualified: persons.every((p) => p.provided && p.authorization === 'signed'), leads: 1 };
}
async function purgeDue() { const r = await db.query('UPDATE item_identity SET payload = NULL, purged_at = now() WHERE payload IS NOT NULL AND purge_after <= now() RETURNING request_id'); return r.length; }   // only a date set on purpose; none is set today
async function erase(requestId) { const r = await db.query('UPDATE item_identity SET payload = NULL, purged_at = now() WHERE request_id = $1 AND payload IS NOT NULL RETURNING person', [requestId]); return r.length; }

module.exports = { CONSENT, erase, parse, save, open, readiness, purgeDue, validId, validDate };

'use strict';
// Service 23 only: the identity number, its issue date and the date of birth (the agency asked, the owner approved 17.12.2026), per person. Encrypted before they reach the database (AES-256-GCM, a key of its own), shown to the assigned agency alone, after sign-in, and each view is recorded.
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
function validBirth(v) {   // a person may be born before the state: from 1900 up to today
  const s = String(v || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + 'T12:00:00Z'); if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  return s >= '1900-01-01' && d.getTime() <= Date.now() + 43200000 ? s : null;
}
const SPEC = require('../../../../kaspchem/assets/identity-spec.js');
const GRANT_SWITCH = 'private.grant_identity_enabled';   // the work grant quick check (13): off until the legal and launch approvals; while off, 13 collects nothing
const yesNo = (v) => (v === true || v === false ? v : null);
// The details of the form, against the plan of identity-spec.js: every block a known person, every field of that block valid, nothing else kept. Throws before anything is stored; an answer never repeats a value.
function parsePlan(list, p) {
  if (!Array.isArray(list) || !list.length) return [];
  const seen = {};
  return list.map((x) => {
    const b = x && p.blocks.find((y) => y.person === x.person);
    if (!b || seen[x.person]) throw new HttpError(400, 'bad_person'); seen[x.person] = true;
    const out = { person: x.person }, empty = b.fields.every((f) => x[f] == null || x[f] === '');
    if (empty) return null;
    for (const f of b.fields) {
      if (f === 'id') { out.id = validId(x.id); if (!out.id) throw new HttpError(400, 'bad_identity', 'מספר הזהות של ' + b.label + ' אינו תקין. בדקו את הספרות.'); }
      else if (f === 'issued') { out.issued = validDate(x.issued); if (!out.issued) throw new HttpError(400, 'bad_issue_date', 'תאריך ההנפקה של ' + b.label + ' אינו תקין.'); }
      else if (f === 'born') { out.born = validBirth(x.born); if (!out.born) throw new HttpError(400, 'bad_birth_date', 'תאריך הלידה של ' + b.label + ' אינו תקין.'); }
      else { out[f] = yesNo(x[f]); if (out[f] === null) throw new HttpError(400, 'identity_partial', 'חסרה תשובה בפרטים של ' + b.label + '.'); }
    }
    return out;
  }).filter(Boolean);
}
// list: [{ person, id, issued, born }]. Everything is checked before anything is kept; an answer never repeats a value.
function parse(list, persons) {
  if (!Array.isArray(list) || !list.length) return [];
  const seen = {};
  return list.map((x) => {
    if (!x || !persons.includes(x.person) || seen[x.person]) throw new HttpError(400, 'bad_person'); seen[x.person] = true;
    const id = validId(x.id), issued = validDate(x.issued), born = validBirth(x.born);
    if (!id) throw new HttpError(400, 'bad_identity', 'מספר הזהות אינו תקין. בדקו את הספרות.');
    if (!issued) throw new HttpError(400, 'bad_issue_date', 'תאריך ההנפקה אינו תקין.');
    if (!born) throw new HttpError(400, 'bad_birth_date', 'תאריך הלידה אינו תקין.');
    return { person: x.person, id, issued, born };
  });
}
async function save(requestId, list, consent) {   // consent: the version of the wording that was accepted: the one box of the form, or the box of the personal area
  for (const x of list) {
    await db.query(`UPDATE item_identity SET payload = $3, consent_version = $4, consent_at = now(), provided_at = now(), handed_over_at = NULL, purged_at = NULL, purge_after = NULL WHERE request_id = $1 AND person = $2`,
      [requestId, x.person, seal(requestId, x.person, { id: x.id, issued: x.issued, born: x.born }), consent || CONSENT]);
  }
}
async function saveGrant(requestId, list, consent) {   // 13: all four details, per person; the rows were made with the item (submit.js), and nothing is ever completed later (t-7: required in the form)
  for (const x of list) {
    await db.query('UPDATE grant_identity SET payload = $3, consent_version = $4, consent_at = now(), provided_at = now(), purged_at = NULL WHERE request_id = $1 AND person = $2',
      [requestId, x.person, seal(requestId, x.person, { id: x.id, issued: x.issued, passport: x.passport, abroad3: x.abroad3 }), consent]);
  }
}
// The values for the provider of the item (portal.js decides who that is): from the table of the service, decrypted here only
async function values(requestId) {
  const own = await db.query('SELECT person, payload FROM item_identity WHERE request_id = $1 AND payload IS NOT NULL ORDER BY person', [requestId]);
  const rows = own.length ? own : await db.query('SELECT person, payload FROM grant_identity WHERE request_id = $1 AND payload IS NOT NULL ORDER BY person', [requestId]);
  return rows.map((x) => Object.assign({ person: x.person }, open(String(requestId), x.person, x.payload)));
}
// The state, without any value: complete / missing per person, the agency's authorization per person, and whether the contract calls it a full lead (a couple is ONE lead).
async function readiness(requestId) {
  const rows = await db.query('SELECT person, (payload IS NOT NULL) AS here, (handed_over_at IS NOT NULL) AS handed, authorization_state FROM item_identity WHERE request_id = $1 ORDER BY person', [requestId]);
  if (!rows.length) {   // the work grant: no authorization, and full only when every person gave everything
    const g = await db.query('SELECT person, (payload IS NOT NULL) AS here FROM grant_identity WHERE request_id = $1 ORDER BY person', [requestId]);
    if (!g.length) return null;
    const persons = g.map((r) => ({ person: r.person, provided: r.here, waiting_here: r.here, handed_over: false, authorization: null }));
    return { kind: 'grant', persons, qualified: persons.every((p) => p.provided), leads: 1 };
  }
  const persons = rows.map((r) => ({ person: r.person, provided: r.here || r.handed, waiting_here: r.here, handed_over: r.handed, authorization: r.authorization_state }));
  return { kind: 'insurance', persons, qualified: persons.every((p) => p.provided && p.authorization === 'signed'), leads: 1 };
}
async function erase(requestId) {
  const a = await db.query('UPDATE item_identity SET payload = NULL, purged_at = now() WHERE request_id = $1 AND payload IS NOT NULL RETURNING person', [requestId]);
  const b = await db.query('UPDATE grant_identity SET payload = NULL, purged_at = now() WHERE request_id = $1 AND payload IS NOT NULL RETURNING person', [requestId]);
  return a.length + b.length;
}

module.exports = { CONSENT, GRANT_SWITCH, SPEC, erase, parse, parsePlan, save, saveGrant, values, open, readiness, validId, validDate, validBirth };

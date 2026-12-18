'use strict';
// Who is signed in to the administration, and in which role (the owner's decisions, 17.12.2026): a main administrator, an office worker or a station worker.
// The main administrators are KASPCHEM_ADMIN_EMAILS, exactly as before (auth.js). Office and station staff are rows of staff_members (migration 008), added and revoked by a main administrator.
// The role is asked again on every request, never kept in the session: a member who is revoked or changed is refused at once, also with a session that is still open.
// Without migration 008 (the table is not there) only the main administrators can enter: nothing opens by itself.
const db = require('./db');
const { HttpError } = require('./http');
const { authorizeAdmin } = require('./auth');
const { cleanEmail, normalizePhone } = require('./validate');

const ROLES = ['owner', 'office', 'station'];
const ROLE_NAMES = { owner: 'מנהל ראשי', office: 'עובד משרד', station: 'עובד חפ״ק' };
const missing = (e) => e && (e.code === '42P01' || /does not exist/.test(String(e.message)));

async function member(email) {
  try { const [r] = await db.query('SELECT id, role FROM staff_members WHERE lower(email) = $1 AND revoked_at IS NULL', [String(email).toLowerCase()]); return r || null; }
  catch (e) { if (missing(e)) return null; throw e; }
}
// the person of a request: { email, role }; 401 without a sign-in, 403 for anyone who is neither a main administrator nor an active member
async function resolve(user) {
  if (!user || !user.email) throw new HttpError(401, 'unauthenticated');
  try { return Object.assign(authorizeAdmin(user), { role: 'owner' }); } catch (e) { if (e.status !== 403) throw e; }
  const m = await member(user.email); if (!m) throw new HttpError(403, 'forbidden');
  return { email: String(user.email).toLowerCase(), role: m.role };
}

/* ---- the staff list, kept by a main administrator only (permissions.js lets no one else reach these) ---- */
async function list() {
  try { return (await db.query('SELECT id, email, role, added_by, added_at, revoked_by, revoked_at FROM staff_members ORDER BY revoked_at IS NOT NULL, added_at DESC LIMIT 300')).map((r) => Object.assign(r, { id: Number(r.id) })); }
  catch (e) { if (missing(e)) return null; throw e; }
}
async function add(me, b) {
  const email = cleanEmail(b.email), role = String(b.role || ''); if (!email) throw new HttpError(400, 'bad_email', 'נא להזין כתובת דוא״ל תקינה.');
  if (!['office', 'station'].includes(role)) throw new HttpError(400, 'bad_role', 'יש לבחור תפקיד: עובד משרד או עובד חפ״ק.');
  const owners = (process.env.KASPCHEM_ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase());
  if (owners.includes(email)) throw new HttpError(409, 'is_owner', 'הכתובת הזו היא של מנהל ראשי.');
  const rows = await db.query('INSERT INTO staff_members (email, role, added_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [email, role, me.email]);
  if (!rows.length) throw new HttpError(409, 'exists', 'הכתובת הזו כבר ברשימת הצוות. כדי לשנות תפקיד, יש לשלול ולהוסיף מחדש.');
  return Number(rows[0].id);
}
async function revoke(me, id) {
  const rows = await db.query('UPDATE staff_members SET revoked_at = now(), revoked_by = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING email', [Number(id), me.email]);
  if (!rows.length) throw new HttpError(404, 'not_found');
  await db.query('UPDATE staff_assignments SET ended_at = now() WHERE lower(staff_email) = $1 AND ended_at IS NULL', [rows[0].email.toLowerCase()]).catch(() => {});
  return rows[0].email;
}

/* ---- the cases a station worker may open: taken in or located by them, until the end of that day in Israel ---- */
const IL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });
function endOfDay() {   // 23:59:59 of today in Israel, as an instant (the offset is read from the zone, summer or winter)
  const day = IL.format(new Date()), probe = new Date(day + 'T23:59:59Z');
  const local = new Date(probe.toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' })), utc = new Date(probe.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(probe.getTime() - (local - utc));
}
async function assign(email, caseId, source, by) {
  await db.query('INSERT INTO staff_assignments (staff_email, case_id, source, assigned_by, expires_at) VALUES ($1, $2, $3, $4, $5)', [String(email).toLowerCase(), Number(caseId), source, by, endOfDay().toISOString()]);
}
async function cases(email) {
  try { return (await db.query('SELECT DISTINCT case_id FROM staff_assignments WHERE lower(staff_email) = $1 AND ended_at IS NULL AND expires_at > now()', [String(email).toLowerCase()])).map((r) => Number(r.case_id)); }
  catch (e) { if (missing(e)) return []; throw e; }
}
// may this person open this case? A main administrator and an office worker: every case. A station worker: only the cases assigned to them now.
async function mayCase(me, caseId) { return me.role !== 'station' || (await cases(me.email)).includes(Number(caseId)); }
async function mayItem(me, requestId) {
  if (me.role !== 'station') return true;
  const [r] = await db.query('SELECT case_id FROM case_items WHERE request_id = $1', [Number(requestId)]); return !!r && mayCase(me, r.case_id);
}
async function today(email) {
  return db.query(`SELECT a.case_id, a.source, a.created_at, c.contact_name, c.contact_phone,
      (SELECT count(*)::int FROM case_items ci WHERE ci.case_id = a.case_id) AS services,
      (SELECT count(*)::int FROM case_items ci WHERE ci.case_id = a.case_id AND ci.status NOT IN ('completed','not_relevant','cancelled')) AS open
    FROM staff_assignments a JOIN family_cases c ON c.id = a.case_id WHERE lower(a.staff_email) = $1 AND a.ended_at IS NULL AND a.expires_at > now() ORDER BY a.created_at DESC`, [String(email).toLowerCase()]);
}
// Locating a family that came back: the full phone AND the full e-mail of one of its requests, both. A partial or single detail finds nothing (no list, no hint).
async function locate(me, b) {
  const phone = normalizePhone(b.phone), email = cleanEmail(b.email);
  if (!phone || !email) throw new HttpError(400, 'two_details', 'יש להזין מספר טלפון מלא וכתובת דוא״ל מלאה, כפי שהמשפחה מסרה.');
  const rows = await db.query("SELECT id FROM family_cases WHERE regexp_replace(contact_phone, '[^0-9]', '', 'g') = $1 AND lower(trim(contact_email)) = $2 ORDER BY id DESC LIMIT 20", [phone.replace(/[^0-9]/g, ''), email]);
  for (const r of rows) await assign(me.email, r.id, 'located', me.email);
  return rows.map((r) => Number(r.id));
}

/* ---- an office worker asks; a main administrator decides ---- */
async function askErase(me, requestId, reason) {
  const rows = await db.query("INSERT INTO staff_requests (kind, request_id, asked_by, reason) VALUES ('identity_erase', $1, $2, $3) ON CONFLICT DO NOTHING RETURNING id", [Number(requestId), me.email, reason || null]);
  return rows.length ? Number(rows[0].id) : null;
}
async function openRequests() {
  try { return await db.query("SELECT r.id, r.kind, r.request_id, r.asked_by, r.reason, r.asked_at, ci.case_id, ci.title FROM staff_requests r JOIN case_items ci ON ci.request_id = r.request_id WHERE r.state = 'open' ORDER BY r.asked_at"); }
  catch (e) { if (missing(e)) return []; throw e; }
}
async function decide(me, requestId, state) {
  try { await db.query("UPDATE staff_requests SET state = $2, decided_by = $3, decided_at = now() WHERE request_id = $1 AND kind = 'identity_erase' AND state = 'open'", [Number(requestId), state, me.email]); }
  catch (e) { if (!missing(e)) throw e; }
}

module.exports = { resolve, list, add, revoke, assign, cases, mayCase, mayItem, today, locate, askErase, openRequests, decide, endOfDay, ROLES, ROLE_NAMES };

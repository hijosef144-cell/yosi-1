'use strict';
// The treatment state of a service item: which steps are possible, what each one needs, and the one statement that changes it. All three areas (family, provider, administration) read the same row.
const db = require('../db');
const { HttpError } = require('../http');
const { cleanText } = require('../validate');
const closure = require('../request-closure');

const LABELS = { new: 'הבקשה התקבלה בכספכם', received: 'הפנייה התקבלה אצל נותן השירות', contacted: 'נותן השירות יצר קשר', not_started: 'ממתין לתחילת טיפול', in_progress: 'בטיפול', waiting_for_family: 'ממתין לפעולה מצדכם', completed: 'הטיפול הסתיים', not_relevant: 'השירות אינו מתאים', cancelled: 'הטיפול בוטל' };
const STAFF = { new: 'חדשה', received: 'התקבלה', contacted: 'נוצר קשר', not_started: 'טרם התחיל', in_progress: 'בטיפול', waiting_for_family: 'ממתין למשפחה', completed: 'הסתיים', not_relevant: 'לא מתאים', cancelled: 'בוטל' };
const NEXT = {
  new: ['received', 'contacted', 'not_started', 'in_progress', 'waiting_for_family', 'not_relevant', 'cancelled'],
  received: ['contacted', 'not_started', 'in_progress', 'waiting_for_family', 'not_relevant', 'cancelled'],
  contacted: ['not_started', 'in_progress', 'waiting_for_family', 'completed', 'not_relevant', 'cancelled'],
  not_started: ['contacted', 'in_progress', 'waiting_for_family', 'not_relevant', 'cancelled'],
  in_progress: ['waiting_for_family', 'completed', 'not_relevant', 'cancelled'],
  waiting_for_family: ['in_progress', 'completed', 'not_relevant', 'cancelled'], completed: [], not_relevant: [], cancelled: []
};
const CLOSED = ['completed', 'not_relevant', 'cancelled'];
const DATE = /\b\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\b/g, LONG_DIGITS = /(?:\d[\s-]?){8,}/;   // an identity number (or a phone or card number) has no place in a text that others read

const bad = (code, message) => new HttpError(400, code, message);
function words(v, what, min) {
  if (v == null || v === '') return null;
  const t = cleanText(v, min || 2, 400); if (!t) throw bad('bad_text', 'נא לכתוב ' + what + ' (עד 400 תווים)');
  if (LONG_DIGITS.test(t.replace(DATE, ' '))) throw bad('no_numbers', 'אין לכתוב כאן מספר זהות, טלפון או מספר ארוך אחר.');
  return t;
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());

// who: { email, role: 'provider'|'admin', professionalId? }. A provider's own id is part of the WHERE clause: an item of someone else is "not found", not "forbidden".
// `dry`: only says whether the change is possible (several items together: all are checked before the first is touched)
async function change(requestId, who, b, dry) {
  const to = String(b.status || ''), own = who.role === 'provider' ? ' AND professional_id = ' + Number(who.professionalId) + " AND route = 'provider'" : '';
  const [cur] = await db.query('SELECT * FROM case_items WHERE request_id = $1' + own, [requestId]);
  if (!cur) throw new HttpError(404, 'not_found');
  const same = to === cur.status && !CLOSED.includes(to);   // the same state with a new update for the family
  if (!same && !(NEXT[cur.status] || []).includes(to)) throw new HttpError(409, 'bad_step', 'אי אפשר לעבור מ״' + STAFF[cur.status] + '״ ל״' + (STAFF[to] || to) + '״.');
  const reason = words(b.reason, 'סיבה', 3), next = words(b.next_action, 'מה המשפחה צריכה לעשות', 3), update = words(b.family_update, 'עדכון למשפחה'), note = words(b.internal_note, 'הערה פנימית');
  let start = null;
  if (['not_started', 'not_relevant', 'cancelled'].includes(to) && !reason) throw bad('reason_required', 'יש לכתוב סיבה.');
  if (to === 'not_started') {
    start = String(b.expected_start_on || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start)) || start < today()) throw bad('start_required', 'יש לציין מתי הטיפול צפוי להתחיל.');
  }
  if (to === 'waiting_for_family' && !next && !(same && cur.family_next_action)) throw bad('next_action_required', 'יש לכתוב מה המשפחה צריכה לעשות.');
  if (dry) return { status: to };
  const closing = to === 'cancelled' || to === 'not_relevant' ? 'סגירה (' + closure.KINDS[to] + '): ' + reason : null;
  const rows = await db.query(
    `WITH u AS (
       UPDATE case_items SET status = $2, status_changed_at = CASE WHEN status = $2 THEN status_changed_at ELSE now() END,
         first_acknowledged_at = CASE WHEN $8 = 'provider' THEN COALESCE(first_acknowledged_at, now()) ELSE first_acknowledged_at END,
         first_contacted_at = CASE WHEN $2 = 'contacted' THEN COALESCE(first_contacted_at, now()) ELSE first_contacted_at END,
         family_next_action = CASE WHEN $2 = 'waiting_for_family' THEN COALESCE($3, family_next_action) ELSE NULL END,
         expected_start_on = CASE WHEN $2 = 'not_started' THEN $4::date ELSE NULL END,
         family_update = COALESCE($5, family_update)
       WHERE request_id = $1 AND status = $6 RETURNING request_id),
     e AS (INSERT INTO case_item_events (request_id, actor, actor_role, kind, old_status, new_status, reason, visibility) SELECT request_id, $7, $8, 'status', $6, $2, $9, 'internal' FROM u WHERE $6 <> $2),
     f AS (INSERT INTO case_item_events (request_id, actor, actor_role, kind, body, visibility) SELECT request_id, $7, $8, 'note', $5, 'family' FROM u WHERE $5::text IS NOT NULL),
     n AS (INSERT INTO case_item_events (request_id, actor, actor_role, kind, body, visibility) SELECT request_id, $7, $8, 'note', $10, 'internal' FROM u WHERE $10::text IS NOT NULL),
     c AS (INSERT INTO request_notes (request_id, author, body) SELECT request_id, $7, $11 FROM u WHERE $11::text IS NOT NULL)
     SELECT request_id FROM u`,
    [requestId, to, next, start, update, cur.status, who.email, who.role, reason, note, closing]);
  if (!rows.length) throw new HttpError(409, 'changed_meanwhile', 'המצב השתנה בינתיים. רעננו ונסו שוב.');
  return { status: to };
}
// Reopening is the administration's alone, with a reason. Nothing is sent again.
async function reopen(requestId, email, why) {
  const reason = words(why, 'סיבה', 3); if (!reason) throw bad('reason_required', 'יש לכתוב סיבה.');
  const rows = await db.query(`WITH o AS (SELECT request_id, status FROM case_items WHERE request_id = $1 AND status = ANY($4::text[])), u AS (UPDATE case_items ci SET status = 'in_progress', status_changed_at = now() FROM o WHERE ci.request_id = o.request_id RETURNING ci.request_id),
     e AS (INSERT INTO case_item_events (request_id, actor, actor_role, kind, old_status, new_status, reason, visibility) SELECT o.request_id, $2, 'admin', 'status', o.status, 'in_progress', $3, 'internal' FROM o) SELECT request_id FROM u`, [requestId, email, reason, CLOSED]);
  if (!rows.length) throw new HttpError(409, 'not_closed', 'אפשר לפתוח מחדש רק טיפול שנסגר.');
  return { status: 'in_progress' };
}
async function addEvent(requestId, actor, role, kind, body, visibility) {
  await db.query('INSERT INTO case_item_events (request_id, actor, actor_role, kind, body, visibility) VALUES ($1,$2,$3,$4,$5,$6)', [requestId, actor, role, kind, body, visibility]);
}

// An action of the provider that is not a status (looking at the identity details, recording an authorization) is an update too: no reminder says "nothing was done" after it.
async function acknowledge(requestId) { await db.query('UPDATE case_items SET first_acknowledged_at = COALESCE(first_acknowledged_at, now()) WHERE request_id = $1', [requestId]); }

// What the family reads about a service. "new" with a provider means the message left; it never claims that the provider has it.
function familyLabel(status, route, delivery) { return status !== 'new' ? LABELS[status] : route === 'internal' ? 'התקבלה בכספכם. נחזור אליכם' : delivery === 'sent' ? 'הפנייה נשלחה לנותן השירות' : 'הפנייה נשמרה. נטפל בהעברה לנותן השירות'; }
module.exports = { acknowledge, LABELS, STAFF, NEXT, CLOSED, change, reopen, addEvent, words, familyLabel };

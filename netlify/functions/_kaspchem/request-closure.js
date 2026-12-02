'use strict';
// 2.12 (owner): "cancelled" and "not relevant" are final statuses of a request, and each carries a written reason (required).
// They are stored with what already exists, so no database change and no new permission is needed: the request's status is 'closed', and ONE statement also writes a
// closing note ("סגירה (בוטל): <reason>") to request_notes. The status shown to the staff is derived from the latest closing note of a closed request; a request that was closed
// before this (status 'closed' with no closing note) is shown as "closed, no reason" and stays as it is. Moving a request out of 'closed' needs nothing: the note is then ignored.
const { HttpError } = require('./http');
const { cleanText } = require('./validate');
const db = require('./db');

const KINDS = { cancelled: 'בוטל', not_relevant: 'לא רלוונטי' };
const isClosingStatus = (s) => Object.prototype.hasOwnProperty.call(KINDS, s);
const notePrefix = (kind) => 'סגירה (' + KINDS[kind] + '): ';
const isReserved = (body) => /^\s*סגירה \(/.test(String(body == null ? '' : body));   // ordinary notes cannot imitate a closing note
function parse(body) {
  const m = /^סגירה \((בוטל|לא רלוונטי)\): ([\s\S]+)$/.exec(String(body == null ? '' : body));
  return m ? { kind: m[1] === 'בוטל' ? 'cancelled' : 'not_relevant', reason: m[2] } : null;
}
const KIND_SQL = (a) => `(SELECT CASE WHEN n.body LIKE 'סגירה (בוטל): %' THEN 'cancelled' WHEN n.body LIKE 'סגירה (לא רלוונטי): %' THEN 'not_relevant' END
  FROM request_notes n WHERE n.request_id = ${a}.id AND n.body LIKE 'סגירה (%): %' ORDER BY n.id DESC LIMIT 1)`;
// The status as the staff see it (and filter by): the stored status, except that a closed request shows its closing kind when it has one.
const SHOWN_STATUS = (a) => `(CASE WHEN ${a}.status = 'closed' THEN coalesce(${KIND_SQL(a)}, 'closed') ELSE ${a}.status END)`;

function reasonOf(v) {
  const t = cleanText(v, 3, 300);
  if (!t) throw new HttpError(400, 'reason_required', 'יש לכתוב סיבה (3 עד 300 תווים)');
  return t;
}
async function latest(requestId) {
  const rows = await db.query("SELECT body FROM request_notes WHERE request_id = $1 AND body LIKE 'סגירה (%): %' ORDER BY id DESC LIMIT 1", [requestId]);
  return rows.length ? parse(rows[0].body) : null;
}
// Validates a change to "cancelled" / "not relevant" and says which closing note to write (null = the request is already closed in exactly this way: nothing new to record).
async function prepare(requestId, kind, rawReason) {
  const reason = reasonOf(rawReason);
  const [cur] = await db.query('SELECT status FROM treatment_requests WHERE id = $1', [requestId]);
  if (!cur) throw new HttpError(404, 'not_found');
  const was = cur.status === 'closed' ? await latest(requestId) : null;
  return { note: was && was.kind === kind && was.reason === reason ? null : notePrefix(kind) + reason };
}
// The plain status "closed" is no longer something to choose: it only stays as it is on a request that is already closed (the staff form sends the current status back unchanged).
async function refuseBareClosed(requestId) {
  const [cur] = await db.query('SELECT status FROM treatment_requests WHERE id = $1', [requestId]);
  if (!cur) throw new HttpError(404, 'not_found');
  if (cur.status !== 'closed') throw new HttpError(400, 'reason_required', 'כדי לסגור בקשה יש לבחור "בוטל" או "לא רלוונטי" ולכתוב סיבה');
}

module.exports = { KINDS, isClosingStatus, isReserved, parse, SHOWN_STATUS, KIND_SQL, reasonOf, prepare, refuseBareClosed, latest };

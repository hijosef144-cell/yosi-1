'use strict';
// Saved questionnaires (migration 006; the owner's decisions s-1 to s-14, 15.12.2026). A draft is not a request: nothing here makes a case, an item or a message to a provider.
// What is kept: the answers, the services taken out, the follow-up answers and where the family stopped. Never a name, phone, e-mail, identity detail or grant answer, and nothing of the form (s-3).
// Ownership is part of every statement (account_id = the signed-in account); a draft of someone else is "not found". The server's version wins: a write carries the version it was based on,
// and an older one is refused with the current version, so nothing is silently overwritten (s-4). Nothing deletes a draft by date (s-7): the family discards it.
const db = require('../db');
const { HttpError } = require('../http');
const offers = require('./offers');

const LIMIT_KEY = 'private.family_draft_limit', LIMIT_DEFAULT = 10, MAX_BYTES = 16 * 1024;   // s-14: the owner changes the limit in the dashboard (1 to 50)
const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'not_found'); return n; };
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const STAGES = ['start', 'areas', 'q', 'result', 'intake', 'form', 'done'];
const FORM_KEYS = /^(name|phone|email|identity|consent|id|issued|born|passport|abroad3|website)$/i;   // what a form would send: refused outright, so a page that tries to keep it learns at once

async function limit() { const v = Number((await offers.settings([LIMIT_KEY]))[LIMIT_KEY]); return Number.isInteger(v) && v >= 1 && v <= 50 ? v : LIMIT_DEFAULT; }

// Only the shape that a draft may hold, and nothing bigger than 16 KB
function body(b) {
  const d = {
    entry: b.entry === 'focus' ? 'focus' : b.entry === 'family' ? 'family' : null, areas: Array.isArray(b.areas) ? b.areas : [], answers: isObj(b.answers) ? b.answers : null, off: Array.isArray(b.off) ? b.off : [],
    intake: isObj(b.intake) ? b.intake : {}, stage: STAGES.includes(b.stage) ? b.stage : 'start', step: Number.isInteger(b.step) && b.step >= 0 && b.step < 500 ? b.step : 0, contentVersion: typeof b.contentVersion === 'string' ? b.contentVersion.slice(0, 60) : null
  };
  if (!d.entry || !d.answers || !d.contentVersion) throw new HttpError(400, 'bad_draft', 'לא הצלחנו לשמור את השאלון. נסו שוב.');
  if (!d.areas.every((a) => typeof a === 'string' && a.length <= 30) || !d.off.every((k) => typeof k === 'string' && k.length <= 30)) throw new HttpError(400, 'bad_draft');
  if ([d.answers, d.intake].some((o) => Object.keys(o).some((k) => FORM_KEYS.test(k)))) throw new HttpError(400, 'not_in_draft', 'פרטים אישיים ופרטי זיהוי לא נשמרים בשאלון.');
  if (Buffer.byteLength(JSON.stringify([d.answers, d.off, d.intake, d.areas])) > MAX_BYTES) throw new HttpError(413, 'draft_too_big');
  return d;
}
const out = (r) => r && { id: Number(r.id), entry: r.entry, areas: r.areas, answers: r.answers, off: r.off, intake: r.intake, stage: r.stage, step: r.step, contentVersion: r.content_version, rev: r.rev, status: r.status, created_at: r.created_at, updated_at: r.updated_at };
const COLS = 'id, entry, areas, answers, off, intake, stage, step, content_version, rev, status, created_at, updated_at';

async function list(me) {
  const rows = await db.query(`SELECT id, entry, areas, stage, rev, created_at, updated_at FROM family_drafts WHERE account_id = $1 AND status = 'open' ORDER BY updated_at DESC LIMIT 50`, [me.id]);
  return { drafts: rows.map((r) => ({ id: Number(r.id), entry: r.entry, areas: r.areas, stage: r.stage, rev: r.rev, created_at: r.created_at, updated_at: r.updated_at })), limit: await limit() };
}
// A new draft never replaces another one (s-9: no silent overwrite): at the limit the family is told, and chooses what to discard
async function create(me, b) {
  const d = body(b), max = await limit();
  const rows = await db.query(`INSERT INTO family_drafts (account_id, entry, areas, answers, off, intake, stage, step, content_version, origin)
    SELECT $1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10 WHERE (SELECT count(*) FROM family_drafts WHERE account_id = $1 AND status = 'open') < $11 RETURNING ${COLS}`,
  [me.id, d.entry, JSON.stringify(d.areas), JSON.stringify(d.answers), JSON.stringify(d.off), JSON.stringify(d.intake), d.stage, d.step, d.contentVersion, b.station === true ? 'station' : 'home', max]);
  if (!rows.length) throw new HttpError(409, 'draft_limit', 'שמורים אצלכם כבר ' + max + ' שאלונים שלא הושלמו. כדי לשמור עוד אחד, המשיכו או מחקו אחד מהם באזור האישי.');
  return { draft: out(rows[0]) };
}
async function get(me, id) {
  const [r] = await db.query(`SELECT ${COLS} FROM family_drafts WHERE id = $1 AND account_id = $2 AND status = 'open'`, [idOf(id), me.id]);
  if (!r) throw new HttpError(404, 'not_found', 'השאלון הזה כבר לא שמור.'); return { draft: out(r) };
}
async function put(me, id, b) {
  const d = body(b), rev = Number(b.rev); if (!Number.isInteger(rev)) throw new HttpError(400, 'bad_draft');
  const rows = await db.query(`UPDATE family_drafts SET entry = $3, areas = $4::jsonb, answers = $5::jsonb, off = $6::jsonb, intake = $7::jsonb, stage = $8, step = $9, content_version = $10, rev = rev + 1, updated_at = now()
    WHERE id = $1 AND account_id = $2 AND status = 'open' AND rev = $11 RETURNING ${COLS}`,
  [idOf(id), me.id, d.entry, JSON.stringify(d.areas), JSON.stringify(d.answers), JSON.stringify(d.off), JSON.stringify(d.intake), d.stage, d.step, d.contentVersion, rev]);
  if (rows.length) return { draft: out(rows[0]) };
  const cur = await get(me, id);   // not found -> 404; found -> it changed elsewhere meanwhile (another device): the newer version wins, and the page says so
  throw Object.assign(new HttpError(409, 'draft_conflict', 'השאלון עודכן בינתיים במכשיר אחר. הצגנו את הגרסה העדכנית.'), { extra: cur });
}
async function discard(me, id) {
  const rows = await db.query("UPDATE family_drafts SET status = 'discarded', discarded_at = now() WHERE id = $1 AND account_id = $2 AND status = 'open' RETURNING id", [idOf(id), me.id]);
  if (!rows.length) throw new HttpError(404, 'not_found'); return { ok: true };
}
// After a request was sent from a draft: the draft is closed and points at its case. Only the owner's own open draft; a draft of someone else changes nothing.
async function submitted(accountId, draftId, caseId) {
  await db.query("UPDATE family_drafts SET status = 'submitted', submitted_at = now(), case_id = $3 WHERE id = $1 AND account_id = $2 AND status = 'open'", [idOf(draftId), accountId, caseId]);
}

/* ---- the administration: "questionnaires in progress" (s-6), apart from the requests; every list and every look is recorded ---- */
async function adminList(me, audit) {
  const rows = await db.query(`SELECT d.id, d.entry, d.areas, d.stage, d.origin, d.created_at, d.updated_at, a.email FROM family_drafts d JOIN portal_accounts a ON a.id = d.account_id WHERE d.status = 'open' ORDER BY d.updated_at DESC LIMIT 300`);
  await audit(me.email, 'family.draft.list', 'draft', '', { rows: rows.length });
  return { drafts: rows.map((r) => ({ id: Number(r.id), entry: r.entry, areas: r.areas, stage: r.stage, origin: r.origin, created_at: r.created_at, updated_at: r.updated_at, who: r.email })), limit: await limit() };
}
async function adminOne(me, id, audit) {
  const [r] = await db.query(`SELECT d.*, a.email FROM family_drafts d JOIN portal_accounts a ON a.id = d.account_id WHERE d.id = $1`, [idOf(id)]);
  if (!r) throw new HttpError(404, 'not_found');
  await audit(me.email, 'family.draft.view', 'draft', r.id, {});
  const content = await offers.loadContent(), F = require('../../../../kaspchem/assets/family-engine.js');   // the answers as words, like a case
  const readable = content ? content.questions.filter((q) => r.answers[q.id] != null).map((q) => ({ question: q.text, answer: F.say(q, r.answers[q.id]) })) : [];
  const [k] = await db.query("SELECT 1 AS x FROM account_consents WHERE account_id = $1 AND kind = 'draft_contact' AND withdrawn_at IS NULL", [r.account_id]);
  return { draft: Object.assign(out(r), { origin: r.origin, who: r.email, readable, consent: !!k, case_id: r.case_id == null ? null : Number(r.case_id) }) };
}

module.exports = { list, create, get, put, discard, submitted, adminList, adminOne, limit, LIMIT_KEY, LIMIT_DEFAULT, MAX_BYTES };

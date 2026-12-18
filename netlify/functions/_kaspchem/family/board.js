'use strict';
// The administration's daily work, phase A of the owner's new structure (17.12.2026): the control centre's tasks, the families (cases grouped for the eye only), one family's file, and one search.
// Everything here only reads. Nothing is merged, deleted or linked: a "family" is the cases whose phone (digits) AND e-mail (lower case) are both the same. Where only one of them is the same,
// the file says "may be related" and groups nothing (the owner: when the identity is not certain, nothing is grouped automatically). Grouping widens no one's access: the same administrators
// see the same cases as before. Every list and file view is written to the audit log; a search records its length only, never what was typed.
const db = require('../db');
const { HttpError } = require('../http');
const outbox = require('./outbox');
const flow = require('./flow');
const testMarks = require('../test-marks');

const DELIVERY = outbox.ITEM_DELIVERY;
const HOLD = '(SELECT h.state FROM item_holds h WHERE h.request_id = ci.request_id)';
const CLOSED = flow.CLOSED;
const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'bad_id'); return n; };
const IL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });
const ilDay = (d) => IL.format(new Date(d));

async function testIds() { const [s] = await db.query('SELECT value FROM settings WHERE key = $1', [testMarks.KEY]); return new Set(s && Array.isArray(s.value) ? s.value.map(Number) : []); }
// every case with its items, newest first (the same facts the list of cases shows), and the phone and e-mail as they are compared
async function rows() {
  return db.query(`SELECT c.id, c.contact_name, c.contact_phone, c.contact_email, c.entry, c.station, c.created_at,
      regexp_replace(c.contact_phone, '[^0-9]', '', 'g') AS ph, lower(trim(c.contact_email)) AS em,
      (SELECT jsonb_agg(jsonb_build_object('id', ci.request_id, 'title', ci.title, 'status', ci.status, 'route', ci.route, 'provider', p.name, 'delivery', ${DELIVERY}, 'start_on', ci.expected_start_on, 'hold', ${HOLD}, 'changed', ci.status_changed_at) ORDER BY ci.request_id) FROM case_items ci LEFT JOIN professionals p ON p.id = ci.professional_id WHERE ci.case_id = c.id) AS items,
      (SELECT min(o.sent_at) FROM case_outbox o WHERE o.case_id = c.id AND o.kind = 'provider_referral') AS first_sent,
      (SELECT max(e.created_at) FROM case_item_events e JOIN case_items ci ON ci.request_id = e.request_id WHERE ci.case_id = c.id) AS last_event,
      (SELECT array_agg(DISTINCT l.account_id ORDER BY l.account_id) FROM case_links l WHERE l.case_id = c.id) AS accounts
    FROM family_cases c ORDER BY c.id DESC LIMIT 3000`);
}
const isOpen = (i) => !CLOSED.includes(i.status);
// late, as the list of cases says it: sent and no first answer from the provider for a day, or the start date the provider gave has passed
function isLate(c, i) {
  if (!isOpen(i)) return false;
  if (i.status === 'new' && i.route === 'provider' && i.delivery === 'sent' && c.first_sent && Date.now() - Date.parse(c.first_sent) > 864e5) return true;
  return i.status === 'not_started' && !!i.start_on && String(i.start_on).slice(0, 10) < ilDay(Date.now());
}
// Contradicting accounts are never grouped: where cases of the same phone and e-mail are linked to two different personal-area accounts, each account's cases stay a family of their own
// (and the cases linked to no account stay apart from both), "may be related" to each other. Grouping never decides who may see what: access is per case, as before.
function groupAll(list) {
  const by = new Map(), accountsOf = new Map();
  for (const c of list) { const k = c.ph + '|' + c.em, a = accountsOf.get(k) || new Set(); (c.accounts || []).forEach((x) => a.add(String(x))); accountsOf.set(k, a); }
  for (const c of list) {
    const base = c.ph + '|' + c.em, key = accountsOf.get(base).size > 1 ? base + '|' + ((c.accounts || []).map(String).join(',') || 'none') : base; let g = by.get(key);
    if (!g) by.set(key, (g = { key, ph: c.ph, em: c.em, handle: Number(c.id), name: c.contact_name, phone: c.contact_phone, email: c.contact_email, cases: [], items: [], last: c.created_at, station: false }));
    g.cases.push(Number(c.id)); if (c.station) g.station = true;
    for (const i of c.items || []) g.items.push(Object.assign({}, i, { id: Number(i.id), case: Number(c.id), late: isLate(c, i) }));
    for (const t of [c.created_at, c.last_event].concat((c.items || []).map((i) => i.changed))) if (t && Date.parse(t) > Date.parse(g.last)) g.last = t;
  }
  const groups = [...by.values()], phones = new Map(), mails = new Map();
  for (const g of groups) { (phones.get(g.ph) || phones.set(g.ph, []).get(g.ph)).push(g); (mails.get(g.em) || mails.set(g.em, []).get(g.em)).push(g); }
  for (const g of groups) {   // "may be related": the same phone or the same e-mail, never both (both is the same family)
    const near = new Map(); for (const x of (phones.get(g.ph) || []).concat(mails.get(g.em) || [])) if (x !== g) near.set(x.key, { handle: x.handle, name: x.name, how: x.ph === g.ph && x.em === g.em ? 'accounts' : x.ph === g.ph ? 'phone' : 'email' });
    g.related = [...near.values()];
  }
  return groups;
}

/* ---- the tasks: everything that waits for someone in the office, from what the system already keeps ---- */
const TASK = { erase: 1, held: 1, unsent: 1, late: 2, help: 2, internal: 2, identity: 3, waiting: 3, draft: 4, prices: 4 };
async function taskList(groups) {
  const byCase = new Map(); groups.forEach((g) => g.cases.forEach((c) => byCase.set(c, g)));
  const out = [], push = (t) => { const g = t.case ? byCase.get(t.case) : null; out.push(Object.assign(t, g ? { family: g.name, handle: g.handle } : {})); };
  for (const g of groups) for (const i of g.items) {
    if (i.hold === 'held') push({ kind: 'held', case: i.case, item: i.id, title: i.title, since: i.changed });
    if (i.late) push({ kind: 'late', case: i.case, item: i.id, title: i.title, provider: i.provider, since: i.changed });
    if (i.route === 'internal' && i.status === 'new') push({ kind: 'internal', case: i.case, item: i.id, title: i.title, since: i.changed });
    if (i.status === 'waiting_for_family' && i.changed && Date.now() - Date.parse(i.changed) > 7 * 864e5) push({ kind: 'waiting', case: i.case, item: i.id, title: i.title, since: i.changed });
  }
  const [box, help, ids, grant, drafts, ask, erase] = await Promise.all([
    db.query("SELECT o.id, o.case_id, o.kind, o.state, o.created_at, p.name AS provider FROM case_outbox o LEFT JOIN professionals p ON p.id = o.professional_id WHERE o.state IN ('failed','unconfirmed','blocked') OR (o.state IN ('queued','sending') AND o.created_at < now() - interval '30 minutes') ORDER BY o.id"),
    // the family asked for help, and nobody from the office or the provider has written on that service since
    db.query("SELECT e.request_id, ci.case_id, ci.title, max(e.created_at) AS at FROM case_item_events e JOIN case_items ci ON ci.request_id = e.request_id WHERE e.kind = 'help' AND NOT EXISTS (SELECT 1 FROM case_item_events x WHERE x.request_id = e.request_id AND x.actor_role IN ('admin','provider') AND x.created_at > e.created_at) GROUP BY e.request_id, ci.case_id, ci.title"),
    db.query(`SELECT ci.request_id, ci.case_id, ci.title, count(*)::int AS n, min(ci.status_changed_at) AS since FROM item_identity ii JOIN case_items ci ON ci.request_id = ii.request_id WHERE ii.payload IS NULL AND ii.handed_over_at IS NULL AND ci.status NOT IN ('completed','not_relevant','cancelled') GROUP BY ci.request_id, ci.case_id, ci.title`),
    db.query(`SELECT ci.request_id, ci.case_id, ci.title, count(*)::int AS n, min(ci.status_changed_at) AS since FROM grant_identity gi JOIN case_items ci ON ci.request_id = gi.request_id WHERE gi.payload IS NULL AND ci.status NOT IN ('completed','not_relevant','cancelled') GROUP BY ci.request_id, ci.case_id, ci.title`),
    // a saved questionnaire whose family agreed to be contacted, untouched for two days
    db.query("SELECT d.id, d.updated_at, a.email FROM family_drafts d JOIN portal_accounts a ON a.id = d.account_id WHERE d.status = 'open' AND d.updated_at < now() - interval '2 days' AND EXISTS (SELECT 1 FROM account_consents k WHERE k.account_id = d.account_id AND k.kind = 'draft_contact' AND k.withdrawn_at IS NULL) ORDER BY d.updated_at"),
    db.query("SELECT count(*)::int AS n FROM price_list WHERE COALESCE(open_question, '') <> ''").catch(() => [{ n: 0 }]),
    require('../staff').openRequests()   // an office worker asked to erase identity details: a main administrator decides
  ]);
  erase.forEach((r) => push({ kind: 'erase', case: Number(r.case_id), item: Number(r.request_id), title: r.title, by: r.asked_by, since: r.asked_at }));
  box.forEach((o) => push({ kind: 'unsent', case: Number(o.case_id), outbox: Number(o.id), state: o.state, mail: o.kind, provider: o.provider, since: o.created_at }));
  help.forEach((h) => push({ kind: 'help', case: Number(h.case_id), item: Number(h.request_id), title: h.title, since: h.at }));
  ids.concat(grant).forEach((x) => push({ kind: 'identity', case: Number(x.case_id), item: Number(x.request_id), title: x.title, persons: x.n, since: x.since }));
  drafts.forEach((d) => out.push({ kind: 'draft', draft: Number(d.id), who: d.email, since: d.updated_at }));
  if (ask[0] && ask[0].n) out.push({ kind: 'prices', count: ask[0].n });
  return out.sort((a, b) => TASK[a.kind] - TASK[b.kind] || Date.parse(a.since || 0) - Date.parse(b.since || 0));
}

/* ---- the control centre ---- */
async function mailState(event) {
  const offers = require('./offers'), mailer = require('../provider-mailer'), referral = require('../referral');
  const s = await offers.settings([offers.GATE, offers.MAIL_SWITCH]); let mode = null;
  try { mode = mailer.decide(await referral.mailContext(event)).mode; } catch (e) { mode = null; }
  return { gate: s[offers.GATE] === true ? 'open' : s[offers.GATE] === 'admins' ? 'admins' : 'closed', on: s[offers.MAIL_SWITCH] === true, mode };
}
async function board(me, audit, event) {
  const list = await rows(), groups = groupAll(list), marked = await testIds(), tasks = await taskList(groups), today = ilDay(Date.now()), month = today.slice(0, 7);
  const live = groups.flatMap((g) => g.items).filter((i) => !marked.has(i.id));   // a case marked as a test is left out of every figure
  const figures = { fresh: list.filter((c) => ilDay(c.created_at) === today && (c.items || []).some((i) => !marked.has(Number(i.id)))).length,
    open: live.filter(isOpen).length, late: live.filter((i) => i.late).length, done: live.filter((i) => i.status === 'completed' && i.changed && ilDay(i.changed).slice(0, 7) === month).length };
  await audit(me.email, 'family.board.view', 'board', '', { tasks: tasks.length });
  return { tasks: tasks.filter((t) => t.kind !== 'erase' || me.role === 'owner').map((t) => Object.assign(t, { test: !!t.item && marked.has(t.item) })), figures, mail: await mailState(event), labels: flow.STAFF };
}

/* ---- the families ---- */
function summary(g, tasks, marked) {
  const open = g.items.filter(isOpen), need = tasks.filter((t) => t.case && g.cases.includes(t.case));
  const worst = need.length ? need[0].kind : open.some((i) => i.status === 'waiting_for_family') ? 'family' : open.length ? 'open' : g.items.length ? 'done' : 'none';
  return { handle: g.handle, name: g.name, phone: g.phone, email: g.email, cases: g.cases.length, services: g.items.length, open: open.length, done: g.items.filter((i) => i.status === 'completed').length,
    needs: need.length, state: worst, last: g.last, station: g.station, related: g.related.length, test: g.items.length > 0 && g.items.every((i) => marked.has(i.id)) };
}
async function families(me, audit) {
  const groups = groupAll(await rows()), marked = await testIds(), tasks = await taskList(groups);
  await audit(me.email, 'family.family.list', 'family', '', { rows: groups.length });
  return { families: groups.map((g) => summary(g, tasks, marked)).sort((a, b) => (b.needs > 0) - (a.needs > 0) || Date.parse(b.last) - Date.parse(a.last)), labels: flow.STAFF };
}
// one family's file: every case of the group (each with all it holds, as the case view), its saved questionnaires, its tasks, and the "may be related" others
async function file(me, handle, caseView, audit, staff) {
  const list = await rows(), first = list.find((c) => Number(c.id) === idOf(handle)); if (!first) throw new HttpError(404, 'not_found');
  const groups = groupAll(list), g = groups.find((x) => x.cases.includes(Number(first.id)));
  if (me.role === 'station') return stationFile(me, g, caseView, audit, staff);
  const tasks = (await taskList(groups)).filter((t) => t.case && g.cases.includes(t.case));
  const cases = []; for (const id of g.cases) cases.push(await caseView(id));
  // saved questionnaires: of the accounts this family's cases are linked to, or of an account with this very e-mail (shown, never moved)
  const drafts = await db.query(`SELECT d.id, d.entry, d.areas, d.stage, d.origin, d.created_at, d.updated_at, a.email FROM family_drafts d JOIN portal_accounts a ON a.id = d.account_id
    WHERE d.status = 'open' AND (d.account_id IN (SELECT l.account_id FROM case_links l WHERE l.case_id = ANY($1::bigint[])) OR (a.role = 'family' AND lower(a.email) = $2)) ORDER BY d.updated_at DESC`, [g.cases, g.em]);
  const account = (await db.query('SELECT count(DISTINCT l.account_id)::int AS n FROM case_links l WHERE l.case_id = ANY($1::bigint[])', [g.cases]))[0].n > 0;
  await audit(me.email, 'family.file.view', 'family', g.handle, { cases: g.cases });
  return { family: { handle: g.handle, name: g.name, phone: g.phone, email: g.email, account, station: g.station, related: g.related, basis: g.cases.length > 1 ? 'phone_and_email' : null }, tasks, cases,
    drafts: drafts.map((d) => ({ id: Number(d.id), entry: d.entry, areas: d.areas, stage: d.stage, origin: d.origin, updated_at: d.updated_at, who: d.email })), labels: flow.STAFF };
}

// A station worker's file: only the cases assigned to them today (taken in or located), and of those only what the work needs: who, the services, their state, and the way to update.
// No answers, no messages, no internal history, no saved questionnaires, no other cases of the family. Cut by the server: the page never receives the rest.
async function stationFile(me, g, caseView, audit, staff) {
  const mine = await staff.cases(me.email), visible = g.cases.filter((c) => mine.includes(c)); if (!visible.length) throw new HttpError(404, 'not_found');
  const cases = []; for (const id of visible) { const v = await caseView(id); cases.push({ case: { id: v.case.id, created_at: v.case.created_at, station: v.case.station }, items: v.items.map((i) => ({ id: i.id, title: i.title, provider: i.provider, route: i.route, persons: i.persons, status: i.status, label: i.label, family_label: i.family_label, closed: i.closed, next: i.next })) }); }
  await audit(me.email, 'family.file.view', 'family', g.handle, { cases: visible, role: 'station' });
  return { restricted: true, family: { handle: g.handle, name: g.name, phone: g.phone }, cases, labels: flow.STAFF };
}

/* ---- one search for the whole administration: families by name, phone, e-mail, case or request number; providers by name ---- */
async function search(me, q, audit) {
  const t = String(q || '').trim().slice(0, 80); if (t.length < 2 && !/^\d+$/.test(t)) return { families: [], providers: [] };   // a case number may be one digit
  const digits = t.replace(/[^0-9]/g, ''), low = t.toLowerCase(), groups = groupAll(await rows());
  const hit = (g) => (digits.length >= 3 && g.ph.includes(digits)) || (/^\d+$/.test(t) && (g.cases.includes(Number(t)) || g.items.some((i) => i.id === Number(t)))) || g.em.includes(low) || String(g.name).toLowerCase().includes(low);
  const fams = groups.filter(hit).slice(0, 10).map((g) => ({ handle: g.handle, name: g.name, phone: g.phone, email: g.email, cases: g.cases.length, services: g.items.length, open: g.items.filter(isOpen).length }));
  const pros = /^\d+$/.test(t) ? [] : await db.query('SELECT id, name FROM professionals WHERE name ILIKE $1 ORDER BY name LIMIT 8', ['%' + t.replace(/[%_\\]/g, '') + '%']);
  await audit(me.email, 'family.search', 'search', '', { length: t.length, found: fams.length + pros.length });
  return { families: fams, providers: pros.map((p) => ({ id: Number(p.id), name: p.name })) };
}

module.exports = { board, families, file, search, groupAll, isLate };

'use strict';
const db = require('./db');
const engine = require('../../../kaspchem/assets/engine.js');
const deepLint = require('../../../kaspchem/assets/engine-deep-lint.js');
let seed = require('../../../kaspchem/content/topics.json');
// Entry routes (stage 4: the quick check; later the deep check) live in their own file, never in topics.json: topics.json is the ten check topics and may be
// replaced wholesale (e.g. by a V6 publish); routes.json is separate so nothing that regenerates topics.json can drop a route.
const routes = require('../../../kaspchem/content/routes.json');
const routeNotes = require('./route-notes.json'); // working notes of the deep check: for the owners' screens only, never part of what the public receives
const setSeed = (s) => { seed = s; module.exports.seed = s; }; // used ONLY by the local test server to preview drafts

const allSeed = () => seed.topics.concat(routes.topics);
const seedTopic = (id) => allSeed().find((t) => t.id === id);

// A route points at topics by id (finding.topic). Returns the list of problems (empty = fine) for a topics file and a routes file.
// A mismatch (e.g. a topics file that no longer has a topic a route points at) must be reported loudly by whoever replaces one of the files.
function routeProblems(topicsFile, routesFile) {
  const ids = new Set((topicsFile.topics || []).map((t) => t.id)), out = [];
  (routesFile.topics || []).forEach((r) => {
    if (ids.has(r.id)) out.push('route ' + r.id + ' has the same id as a topic');
    (r.rules || []).forEach((rule) => { const t = rule.finding && rule.finding.topic; if (!t) out.push(r.id + '.' + rule.id + ' has no finding.topic'); else if (!ids.has(t)) out.push(r.id + '.' + rule.id + ' points at topic "' + t + '" which is not in the topics file'); });
  });
  return out;
}

routeProblems(seed, routes).forEach((p) => console.error('[kaspchem] ROUTE PROBLEM: ' + p)); // loud in the function log; the tests fail on any problem

// Published questionnaire per topic: DB version when one is published, otherwise the bundled seed.
// A DB outage must never take down the public questionnaires.
async function loadTopics() {
  let rows = [];
  if (db.configured()) {
    try { rows = await db.query("SELECT id, topic, version, content FROM questionnaire_versions WHERE status = 'published'"); }
    catch (e) { console.error('[kaspchem] content fallback to seed'); }
  }
  const byTopic = {};
  rows.forEach((r) => { byTopic[r.topic] = r; });
  return allSeed().map((s) => {
    const r = byTopic[s.id];
    if (!r) return Object.assign({}, s, { versionLabel: 'seed:' + seed.version, questionnaireId: null });
    return Object.assign({}, s, r.content, { id: s.id, slug: s.slug, icon: s.icon, order: s.order, versionLabel: 'v' + r.version, questionnaireId: Number(r.id) });
  });
}

async function loadTopic(id) {
  return (await loadTopics()).find((t) => t.id === id) || null;
}

// What ONE topic's own check is made of. Questions and rules marked deepOnly (the spouse module) exist only inside the deep check: the topic check never asks them and never
// shows their findings. The browser applies the same filter (wizard.js, and the preview in the admin).
function standalone(topic) {
  if (!topic || topic.kind === 'router' || topic.kind === 'deep' || !Array.isArray(topic.questions)) return topic;
  const rules = Array.isArray(topic.rules) ? topic.rules : [];
  if (!topic.questions.some((q) => q && q.deepOnly) && !rules.some((r) => r && r.deepOnly)) return topic;
  return Object.assign({}, topic, { questions: topic.questions.filter((q) => !(q && q.deepOnly)), rules: rules.filter((r) => !(r && r.deepOnly)) });
}

// What a questionnaire must satisfy before it is published: the topic check on its own is sound, and — when it carries deep-only items, which only make sense inside the
// deep check — putting it into the deep check adds no new problem there. While the deep check cannot run at all on the published content (a part it requires is still
// missing) there is nothing to compare with; the whole is checked when the last part arrives.
async function contentErrors(topicId, draft) {
  const alone = standalone(draft);
  const errors = engine.lint(alone);
  if (errors.length || alone === draft) return errors;
  const all = await loadTopics();
  const route = all.find((t) => t.kind === 'deep');
  if (!route) return errors;
  const served = all.filter((t) => t.kind !== 'router' && t.kind !== 'deep');
  try {
    const check = (list) => deepLint.lintDeep(route, list, { noStats: true });
    const after = check(served.map((t) => (t.id === topicId ? Object.assign({}, t, draft, { id: t.id }) : t)));
    if (after.cfg.unavailable) return errors;
    const before = check(served);
    const known = new Set(before.cfg.unavailable ? [] : before.errors);
    return after.errors.filter((e) => !known.has(e));
  } catch (e) { return ['לא ניתן להרכיב את הבדיקה המעמיקה עם התוכן הזה']; }
}

// Stage 5, the deep check. It ships gated OFF: nothing about it is served, and no lead for it is accepted, unless the public setting `deep_enabled` is true.
// An unreadable setting or no database means "off".
async function deepEnabled() {
  if (!db.configured()) return false;
  try { const r = await db.query("SELECT value FROM settings WHERE key = 'public.deep_enabled'"); return r.length > 0 && r[0].value === true; }
  catch (e) { return false; }
}

// The deep route composed with the topics that are served right now (the ten, or whatever replaced them). Same builder as in the browser.
// `ignoreRequires` is only for READING stored requests in the dashboard; a visitor-facing path never passes it, so a missing required part means "not available", never a reduced check.
async function loadDeepConfig(opts) {
  const all = await loadTopics();
  const route = all.find((t) => t.kind === 'deep');
  if (!route) return null;
  const served = all.filter((t) => t.kind !== 'router' && t.kind !== 'deep');
  const cfg = engine.buildDeep(route, served, { ignoreRequires: !!(opts && opts.ignoreRequires) });
  cfg.versionLabel = ('deep:' + route.versionLabel + '+' + Array.from(new Set(served.map((t) => t.versionLabel))).sort().join(',')).slice(0, 60);
  return cfg;
}

// Is the deep check ready to be switched on? Three conditions, all read from the content (nothing is stored): the content the route requires is served, no rule of the
// route is still listed as not professionally verified, and the owners approved the wording (route.approved, changed only by editing the route as an explicit change).
// Switching it OFF never depends on this.
async function deepReadiness() {
  const all = await loadTopics();
  const route = all.find((t) => t.kind === 'deep');
  let contentOk = false;
  if (route) { try { const d = await loadDeepConfig(); contentOk = !!d && !d.unavailable; } catch (e) { contentOk = false; } }
  const unverified = route ? (route.unverified || []) : [];
  const items = [
    { id: 'content', ok: contentOk, label: 'תוכן V6 מפורסם והתחומים הנדרשים זמינים' },
    { id: 'verified', ok: !!route && unverified.length === 0, label: 'כל כללי V6 הרלוונטיים אומתו מקצועית', detail: unverified.map((u) => (routeNotes.unverified[u.id] ? u.id + ': ' + routeNotes.unverified[u.id] : u.id)) },
    { id: 'approved', ok: !!route && route.approved === true, label: 'נוסח הבדיקה אושר על ידי הבעלים' }
  ];
  return { ready: items.every((i) => i.ok), items, on: await deepEnabled() };
}

module.exports = { loadTopics, loadTopic, seed, routes, seedTopic, setSeed, routeProblems, standalone, contentErrors, deepEnabled, loadDeepConfig, deepReadiness };

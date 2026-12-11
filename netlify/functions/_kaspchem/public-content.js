'use strict';
// What the PUBLIC may receive of the questionnaires: only what the browser needs in order to ask, evaluate and show. An allow-list, on purpose: a field added to the content
// later stays private until it is added here. Never sent: working notes (adminNote, basis, source, readiness, heldBy and the like), candidate links not yet approved,
// the reasoning behind the person classification, why a rule is unverified, and the wording of a rule that is switched off.
// The engine in the browser computes the same results from this as the server computes from the full content (tests/public-content.test.js).

const pick = (o, keys) => {
  const out = {};
  if (o) for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
};
const list = (v, fn) => (Array.isArray(v) ? v.map(fn) : v);

const TOPIC = ['id', 'name', 'title', 'kind', 'icon', 'order', 'slug', 'tagline', 'intro', 'messages', 'questionnaireId', 'versionLabel'];
const QUESTION = ['id', 'text', 'help', 'explain', 'encourage', 'multi', 'showIf', 'noGate', 'subject', 'deepOnly', 'display', 'sensitive'];
const OPTION = ['id', 'label', 'exclusive', 'unknown', 'pna', 'icon', 'helpLabel', 'more', 'skip'];
const RULE = ['id', 'when', 'status', 'weak', 'serviceTag', 'subject', 'deepOnly'];
const FINDING = ['title', 'why', 'step', 'refer', 'section', 'intro', 'group', 'groupTitle', 'groupIntro', 'groupStep', 'topic', 'needsInfo', 'weakNote', 'until', 'print'];
const LINK = ['url', 'label', 'checked'];

const question = (q) => Object.assign(pick(q, QUESTION), { options: list(q.options, (o) => pick(o, OPTION)) });

function finding(f) {
  const out = pick(f, FINDING);
  for (const k of ['official', 'officialMore']) if (f && f[k] !== undefined) out[k] = Array.isArray(f[k]) ? f[k].map((x) => pick(x, LINK)) : pick(f[k], LINK);
  return out;
}

// A rule that is switched off keeps its place (the deep check's per-person groups and its weak signs refer to rules by id) but none of its wording.
const rule = (r) => Object.assign(pick(r, RULE), { finding: r.status === 'inactive' ? {} : finding(r.finding) });

function route(t, out) {
  Object.assign(out, pick(t, ['phases', 'topics', 'requires', 'lanes', 'maxPath', 'approved', 'tune']));
  if (t.profile) out.profile = { questions: list(t.profile.questions, question) };
  if (t.facts) out.facts = t.facts.map((f) => pick(f, ['id', 'from', 'map', 'needs']));
  if (t.gates) out.gates = t.gates.map((g) => pick(g, ['id', 'topic', 'questions', 'needs', 'show']));
  if (t.weak) out.weak = t.weak.map((w) => pick(w, ['id', 'like', 'needs', 'when', 'note', 'status']));
  if (t.persons) {
    const persons = Object.assign({}, t.persons);
    delete persons.classes;
    out.persons = persons;
  }
  if (t.unverified) out.unverified = t.unverified.map((u) => ({ id: u.id }));
  return out;
}

function publicTopic(t) {
  const out = pick(t, TOPIC);
  if (t.questions) out.questions = t.questions.map(question);
  if (t.rules) out.rules = t.rules.map(rule);
  return t.kind === 'deep' ? route(t, out) : out;
}

module.exports = { publicTopic, publicTopics: (topics) => topics.map(publicTopic) };

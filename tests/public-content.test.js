'use strict';
// The public receives only what it needs: no working notes, no wording of a rule that is switched off, no reasoning. And what it receives gives exactly the same results
// as the full content the server holds (the engine runs on both sides).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const engine = require('../kaspchem/assets/engine.js');
const lint = require('../kaspchem/assets/engine-deep-lint.js');
const { publicTopic, publicTopics } = require('../netlify/functions/_kaspchem/public-content');
const seed = require('../kaspchem/content/topics.json');
const routes = require('../kaspchem/content/routes.json');

const V6F = path.join(__dirname, '..', 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json'); // private, never committed
const V6 = fs.existsSync(V6F) ? JSON.parse(fs.readFileSync(V6F, 'utf8')) : null;
const NEVER = ['adminNote', 'basis', 'basisNote', 'readiness', 'heldBy', 'mergedFrom', 'needsFollowUp', 'source', 'officialCandidate', 'draftOnly', 'classes', 'reason'];

function keysOf(value, found) {
  if (Array.isArray(value)) value.forEach((x) => keysOf(x, found));
  else if (value && typeof value === 'object') for (const k of Object.keys(value)) { found.add(k); keysOf(value[k], found); }
  return found;
}
// answers that walk a questionnaire: every visible question gets an option, chosen by a small fixed generator
function walk(visible, seedNo) {
  let s = seedNo; const next = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); };
  const answers = {};
  for (let i = 0; i < 300; i++) {
    const q = visible(answers).find((x) => answers[x.id] === undefined);
    if (!q) break;
    const o = q.options[next(q.options.length)];
    if (!q.multi) answers[q.id] = o.id;
    else { const more = q.options.filter((x) => !x.exclusive && x.id !== o.id && next(3) === 0).map((x) => x.id); answers[q.id] = o.exclusive ? [o.id] : [o.id].concat(more); }
  }
  return answers;
}
const slim = (r) => JSON.parse(JSON.stringify(r));

for (const [name, topics] of [['built-in', seed.topics], ['extended (private)', V6 && V6.topics]]) {
  const all = topics && topics.concat(routes.topics);
  test(name + ': nothing internal is in what the public receives', { skip: !topics }, () => {
    const out = publicTopics(all);
    const keys = keysOf(out, new Set());
    assert.deepEqual(NEVER.filter((k) => keys.has(k)), []);
    out.forEach((t) => (t.rules || []).filter((r) => r.status === 'inactive').forEach((r) => assert.deepEqual(r.finding, {}, t.id + '.' + r.id)));
    const deep = out.find((t) => t.kind === 'deep');
    deep.unverified.forEach((u) => assert.deepEqual(Object.keys(u), ['id']));
    (deep.gates || []).forEach((g) => assert.ok(!('why' in g)));
  });

  test(name + ': each topic check gives the same results from the public copy', { skip: !topics }, () => {
    for (const t of all.filter((x) => x.kind !== 'deep')) {
      const full = t, pub = publicTopic(t);
      for (let i = 1; i <= 60; i++) {
        const answers = walk((a) => engine.visibleQuestions(full, a), i * 7919);
        assert.deepEqual(engine.visibleQuestions(pub, answers).map((q) => q.id), engine.visibleQuestions(full, answers).map((q) => q.id), t.id);
        const a = slim(engine.evaluate(pub, answers)), b = slim(engine.evaluate(full, answers));
        // links carry only url, label and check date in the public copy
        assert.deepEqual(a, b, t.id + ' #' + i);
      }
    }
  });

  test(name + ': the deep check composed from the public copy gives the same results', { skip: !topics }, () => {
    const served = all.filter((x) => x.kind !== 'router' && x.kind !== 'deep'), route = all.find((x) => x.kind === 'deep');
    const full = engine.buildDeep(route, served), pub = engine.buildDeep(publicTopic(route), served.map(publicTopic));
    assert.equal(pub.unavailable, full.unavailable);
    assert.deepEqual(pub.skipped, full.skipped);
    assert.deepEqual(pub.questions.map((q) => q.id), full.questions.map((q) => q.id));
    assert.deepEqual(pub.rules.map((r) => [r.id, r.status]), full.rules.map((r) => [r.id, r.status]));
    if (full.unavailable) return;
    for (let i = 1; i <= 200; i++) {
      const answers = walk((a) => { const e = engine.deepEffective(full, a); return full.questions.filter((q) => e.visible[q.id] && e.answers[q.id] === undefined); }, i * 104729);
      assert.deepEqual(slim(engine.evaluateDeep(pub, answers)), slim(engine.evaluateDeep(full, answers)), '#' + i);
    }
    assert.deepEqual(lint.lintDeep(route, served, { noStats: true }).errors, []);
  });
}

test('the Kaspchem home carries its own content policy (it also answers at "/" of kaspchem.com) and holds no inline script that the policy would block', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'kaspchem', 'index.html'), 'utf8');
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'self'/);
  assert.ok(html.indexOf('http-equiv="Content-Security-Policy"') < html.indexOf('<script'), 'the policy comes before the first script');
  const inline = (html.match(/<script[^>]*>/g) || []).filter((tag) => !tag.includes('src=') && !tag.includes('application/ld+json'));
  assert.deepEqual(inline, []);
});

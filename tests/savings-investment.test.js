'use strict';
// The savings and investment questionnaire (owner, 11.12.2026): its own questions, branching by the family, results with something to do, and its own tile on the
// home page (no longer the lost funds questionnaire).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const E = require('../kaspchem/assets/engine.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const topic = JSON.parse(read('kaspchem/content/topics.json')).topics.find((t) => t.id === 'savings-investment');

const found = (answers) => E.evaluate(topic, E.pruneAnswers(topic, answers)).findings.map((f) => f.id).sort();
const asked = (answers) => E.visibleQuestions(topic, answers).map((q) => q.id);

test('it exists, lints clean, and asks about every subject the owner named', () => {
  assert.ok(topic, 'savings-investment is in topics.json');
  assert.deepEqual(E.lint(topic), []);
  assert.equal(topic.slug, 'savings-investment');
  const ids = topic.questions.map((q) => q.id);
  ['wedding', 'weddingplan', 'childsave', 'siidle', 'gemel', 'hishtalmut', 'market', 'plan', 'goal'].forEach((id) => assert.ok(ids.includes(id), id));
  topic.questions.forEach((q) => assert.ok(q.options.some((o) => o.skip), q.id + ' can be skipped'));
});

test('a family with no children at home is not asked about weddings or the savings of a child', () => {
  const ids = asked({ sikids: 'none' });
  ['wedding', 'weddingplan', 'childsave'].forEach((id) => assert.ok(!ids.includes(id), id));
  const withKids = asked({ sikids: 'small', wedding: 'none' });
  ['wedding', 'weddingplan', 'childsave'].forEach((id) => assert.ok(withKids.includes(id), id));
  assert.ok(!asked({ sikids: 'soon', wedding: 'plan' }).includes('weddingplan'), 'a family with an orderly plan is not offered to build one');
});

test('a young family with nothing arranged gets the wedding plan, the child savings, the gemel and the plan', () => {
  assert.deepEqual(found({ sikids: 'small', wedding: 'none', weddingplan: 'yes', childsave: 'unsure', siidle: 'no', gemel: 'new', hishtalmut: 'na', market: 'no', plan: 'none', goal: ['wed'] }),
    ['si-childsave', 'si-gemel', 'si-plan', 'si-wedding']);
});

test('idle money, loans, a missing study fund and the capital market each get their own result', () => {
  assert.deepEqual(found({ sikids: 'none', siidle: 'yes', gemel: 'yes', hishtalmut: 'no', market: 'want', plan: 'yes', goal: ['debt'] }),
    ['si-debt', 'si-hishtalmut', 'si-idle', 'si-market']);
});

test('everything arranged: nothing to do; everything skipped: we say that information is missing', () => {
  const done = { sikids: 'soon', wedding: 'plan', childsave: 'done', siidle: 'no', gemel: 'yes', hishtalmut: 'yes', market: 'no', plan: 'yes', goal: ['cushion'] };
  assert.deepEqual(found(done), []);
  assert.equal(E.evaluate(topic, done).outcome, 'none');
  const skipped = {};
  ['sikids', 'siidle', 'gemel', 'hishtalmut', 'market', 'plan'].forEach((id) => { skipped[id] = 'unk'; });
  skipped.goal = ['unk'];
  assert.equal(E.evaluate(topic, skipped).outcome, 'insufficient');
});

test('the page of the areas leads to the eight area pages (SEO L3, owner 16.12), no longer to this questionnaire; lost funds stay hidden from the public (owner, 15.12) but the questionnaires are kept', () => {
  const home = read('kaspchem/topics.html');
  assert.ok(!home.includes('/kaspchem/check/savings-investment') && home.includes('<a class="tile" href="/kaspchem/topics/child-savings">'), 'savings: the card of the area page');
  assert.ok(!home.includes('/kaspchem/check/lost-funds'), 'lost funds: hidden');
  assert.ok(JSON.parse(read('kaspchem/content/topics.json')).topics.some((t) => t.id === 'lost-funds'), 'the questionnaires themselves stay');
  assert.ok(read('kaspchem/assets/icons.js').includes("'savings-investment':"), 'the topic has a picture');
});

'use strict';
// Questions and rules marked deepOnly (the spouse module) belong to the deep check only: a topic check neither asks them nor is blocked by them at publication.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const engine = require('../kaspchem/assets/engine.js');
const content = require('../netlify/functions/_kaspchem/content');

const clone = (x) => JSON.parse(JSON.stringify(x));
const V6F = path.join(__dirname, '..', 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json'); // private, never committed

test('standalone drops deep-only questions and rules and leaves everything else as it is', () => {
  const plain = content.seedTopic('household');
  assert.strictEqual(content.standalone(plain), plain);
  const t = clone(plain);
  t.questions.push({ id: 'x_sp', deepOnly: true, text: 'x', options: [{ id: 'yes', label: 'כן' }] });
  t.rules.push({ id: 'r-sp', deepOnly: true, when: { q: 'x_sp', in: ['yes'] }, finding: { title: 't', why: 'w' } });
  const alone = content.standalone(t);
  assert.deepEqual(alone.questions.map((q) => q.id), plain.questions.map((q) => q.id));
  assert.deepEqual(alone.rules.map((r) => r.id), plain.rules.map((r) => r.id));
  assert.strictEqual(content.standalone(content.seedTopic('quick')).id, 'quick');
});

test('publication check: a condition that only makes sense inside the deep check does not block the topic; a broken topic check still does', async () => {
  const plain = content.seedTopic('household');
  assert.deepEqual(await content.contentErrors('household', plain), []);
  const t = clone(plain);
  t.questions.push({ id: 'x_sp', deepOnly: true, text: 'שאלה לבדיקה המעמיקה בלבד?', showIf: { q: 'kind@spouse', in: ['yes'] }, options: [{ id: 'yes', label: 'כן' }, { id: 'no', label: 'לא' }] });
  assert.ok(engine.lint(t).length, 'the whole content on its own is refused by the topic check');
  assert.deepEqual(await content.contentErrors('household', t), []);
  const broken = clone(t); broken.rules[0].when = { q: 'ghost', in: ['x'] };
  assert.ok((await content.contentErrors('household', broken)).some((e) => e.includes('ghost')));
});

test('the private extended questionnaire passes the publication check topic by topic, and its topic checks are sound', { skip: !fs.existsSync(V6F) }, async () => {
  const v6 = JSON.parse(fs.readFileSync(V6F, 'utf8'));
  for (const t of v6.topics) assert.deepEqual(await content.contentErrors(t.id, t), [], t.id + ' over the built-in content');
  const seed = content.seed;
  content.setSeed(v6);
  try {
    for (const t of v6.topics) {
      assert.deepEqual(await content.contentErrors(t.id, t), [], t.id + ' over the extended content');
      assert.deepEqual(engine.lint(content.standalone(t)), [], t.id);
    }
    // with everything published, a deep-only item that breaks the deep check is refused
    const tax = clone(v6.topics.find((t) => t.id === 'tax-refunds'));
    tax.questions.push({ id: 'ghost_sp', deepOnly: true, text: 'שאלה עם תנאי שבור?', showIf: { q: 'nobody@spouse', in: ['yes'] }, options: [{ id: 'yes', label: 'כן' }, { id: 'no', label: 'לא' }] });
    assert.ok((await content.contentErrors('tax-refunds', tax)).length, 'a condition on something that does not exist is refused by the deep check');
  } finally { content.setSeed(seed); }
});

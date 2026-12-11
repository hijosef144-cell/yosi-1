'use strict';
// The ten published topics. 1.1 (owner, 7.12.2026) restyled every question (short titles, family-like answers with icons, a "skip" way past each one), gave the kollel avrech
// answers of his own and added the two renewal findings, so the texts are no longer compared word by word with what was first published. What is held fixed:
// (1) nothing published disappeared, and the only rules added are the two renewals; (2) every answer path of the first published version still gets the same findings;
// (3) no promise of personal help came back; (4) the content is exactly the recorded one, so it never changes silently.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('../kaspchem/assets/engine.js');
const GM = require('../scripts/golden-master.js');

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const FILE = path.join(__dirname, '..', 'kaspchem', 'content', 'topics.json');
const ORIGINAL = read(path.join(__dirname, 'fixtures', 'golden', 'published-v1.content.json'));
const CURRENT = read(FILE);
require('./fixtures/removed-1.1.js').withoutRemoved(ORIGINAL);   // what 1.1 removed on purpose; anything else that disappears still fails

const ADDED_RULES = { housing: ['hs-disc-renew', 'hs-rent-renew'] };
const ADDED_TOPICS = ['savings-investment'];   // the owner's decision of 11.12; tests/savings-investment.test.js

test('nothing published disappeared: same topics, questions, answers and rules, in the same order; the only added rules are the two renewals', () => {
  assert.deepEqual(CURRENT.topics.map((t) => t.id), ORIGINAL.topics.map((t) => t.id).concat(ADDED_TOPICS));
  CURRENT.topics.filter((t) => !ADDED_TOPICS.includes(t.id)).forEach((t, i) => {
    const was = ORIGINAL.topics[i];
    assert.deepEqual(t.questions.map((q) => q.id), was.questions.map((q) => q.id), t.id + ' questions');
    assert.deepEqual(t.rules.map((r) => r.id), was.rules.map((r) => r.id).concat(ADDED_RULES[t.id] || []), t.id + ' rules');
    was.questions.forEach((q, j) => q.options.forEach((o) => {
      const now = t.questions[j].options.find((x) => x.id === o.id);
      assert.ok(now, t.id + '.' + q.id + ' lost the answer ' + o.id);
      assert.equal(!!now.unknown, !!o.unknown, t.id + '.' + q.id + '.' + o.id); assert.equal(!!now.exclusive, !!o.exclusive, t.id + '.' + q.id + '.' + o.id);
    }));
  });
});

test('every answer path of the first published version still validates and gets the same findings', () => {
  let n = 0;
  ORIGINAL.topics.forEach((was) => {
    const t = CURRENT.topics.find((x) => x.id === was.id);
    (function go(ans) {
      const q = E.nextQuestion(was, ans);
      if (q) { GM.choices(q).forEach((c) => go(Object.assign({}, ans, { [q.id]: c }))); return; }
      const a = E.pruneAnswers(t, ans); n++;
      assert.ok(E.validateAnswers(t, a), was.id + ' ' + JSON.stringify(ans));
      assert.deepEqual(E.evaluate(t, a).findings.map((f) => f.id), E.evaluate(was, ans).findings.map((f) => f.id), was.id + ' ' + JSON.stringify(ans));
    })({});
  });
  assert.ok(n > 700, String(n));
});

test('no promise of personal help came back, and no text claims an entitlement', () => {
  const text = JSON.stringify(CURRENT);
  ['ונעזור להשלים', 'ואנחנו נעזור', 'נעזור לכוון', 'שוחררים זכאים', 'להשקעה שמתאימה'].forEach((s) => assert.ok(!text.includes(s), s));
  CURRENT.topics.forEach((t) => t.rules.forEach((r) => assert.doesNotMatch([r.finding.title, r.finding.why].join(' '), /(מגיע|מגיעים|מגיעות) (לכם|לך)|אתם זכאים|בוודאות|מובטח/, t.id + '.' + r.id)));
});

test('the published content is exactly the recorded one (a change is recorded on purpose: node scripts/golden-master.js record kaspchem/content/topics.json tests/fixtures/golden/published-1.1.json)', () => {
  const snap = read(path.join(__dirname, 'fixtures', 'golden', 'published-1.1.json'));
  assert.equal(CURRENT.version, 4, 'requests record seed:<version>');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(FILE)).digest('hex'), snap.contentSha256);
});

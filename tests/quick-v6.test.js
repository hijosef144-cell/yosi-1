'use strict';
// 1.1: the quick check that goes with the V6 package (private, git-ignored). It asks the same questions as the site's quick check; what differs is what a recommendation promises.
// Every recommendation must be able to reach a finding in the V6 questionnaire it points at. The site's own quick check is held to the site's own topics by quick-alignment.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const E = require('../kaspchem/assets/engine.js');
const content = require('../netlify/functions/_kaspchem/content.js');

const ROOT = path.join(__dirname, '..');
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const QF = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'quick-v6.draft.json');
const SKIP = fs.existsSync(V6F) && fs.existsSync(QF) ? false : 'V6 draft not available in this checkout (the private research folder is not linked)';
const load = () => ({ topics: JSON.parse(fs.readFileSync(V6F, 'utf8')).topics, quick: JSON.parse(fs.readFileSync(QF, 'utf8')).topics[0] });
const SITE = require('../kaspchem/content/routes.json').topics.find((t) => t.id === 'quick');

// rule of the quick check -> [topic, answers of the topic that fit the signal, a finding they must reach]
const OLD = { kind: ['emp'], events: ['jobs'], letters: 'never' };
const RENT = { status: 'renter', household: ['income_low'] }, OWN = { status: 'owner', household: ['income_low'] };
const SLIP = { emp: 'now', sen: 's2', slip: 'all', lines: ['none'] };
const REACH = {
  'q-lf-jobs': ['lost-funds', { events: ['jobs'] }, 'lf-savings'], 'q-lf-forgot': ['lost-funds', { events: ['policy'] }, 'lf-savings'],
  'q-lf-inherit': ['lost-funds', { events: ['death'], deathorder: 'notyet' }, 'lf-inherit-open'], 'q-lf-acc': ['lost-funds', { events: ['bank'] }, 'lf-bank'],
  'q-tx-nofile': ['tax-refunds', OLD, 'tx-jobs'], 'q-tx-unk': ['tax-refunds', OLD, 'tx-jobs'], 'q-tx-past': ['tax-refunds', OLD, 'tx-jobs'],
  'q-tx-family': ['tax-refunds', { kind: ['emp'], events: ['family'], letters: 'all' }, 'tx-family'],
  'q-ni-birth': ['national-insurance', { now: ['birth'], birthfacts: ['ok'] }, 'ni-birth'], 'q-ni-job': ['national-insurance', { now: ['stopped'], stopfacts: ['emp_noreg'] }, 'ni-unemp'],
  'q-ni-health': ['national-insurance', { now: ['health'], healthfacts: ['inj_noclaim'] }, 'ni-workinjury'], 'q-ni-ret': ['national-insurance', { now: ['retire'], retirefacts: ['nopension'] }, 'ni-oldage'],
  'q-mg-refi': ['mortgage', { has: 'yes', change: 'no', when: 'old' }, 'mg-review'],
  'q-ip-review': ['insurance-pension', { healthcov: ['hmo', 'private'], funds: 'many' }, 'ip-dup'], 'q-ip-unk': ['insurance-pension', { funds: 'many' }, 'ip-fees'],
  'q-hh-bills': ['household', { billing: ['dup'], homeins: 'old' }, 'hh-dup'],
  'q-hs-rent': ['housing', Object.assign({ rentaid: 'no' }, RENT), 'hs-rentaid'], 'q-hs-rent-unk': ['housing', Object.assign({ rentaid: 'unk' }, RENT), 'hs-rentaid'],
  'q-hs-rent-renew': ['housing', Object.assign({ rentaid: 'renew' }, RENT), 'hs-rent-renew'],
  'q-hs-own': ['housing', Object.assign({ discount: 'no' }, OWN), 'hs-disc'], 'q-hs-own-unk': ['housing', Object.assign({ discount: 'unk' }, OWN), 'hs-disc'],
  'q-hs-own-renew': ['housing', Object.assign({ discount: 'renew' }, OWN), 'hs-disc-renew'],
  'q-ps-monthly': ['payslip-rights', SLIP, 'ps-pen'], 'q-ps-unk': ['payslip-rights', SLIP, 'ps-bal'], 'q-ps-ended': ['payslip-rights', { emp: 'past', lastslip: 'no' }, 'ps-lastslip'],
  'q-ed-study': ['education-work', { ew: ['study'], studykind: 'degree' }, 'ed-aid'], 'q-ed-income': ['education-work', { ew: ['income'] }, 'ed-income']
};

// walk the topic as a visitor would: the given answers, and for every other question an answer that adds nothing
function walk(topic, given) {
  const ans = {}; let q;
  while ((q = E.nextQuestion(topic, ans))) {
    let v = given[q.id];
    if (v === undefined) {
      const o = ['none', 'no', 'skip', 'unk'].map((id) => q.options.find((x) => x.id === id)).find(Boolean) || q.options[q.options.length - 1];
      v = q.multi ? [o.id] : o.id;
    }
    ans[q.id] = v;
  }
  Object.keys(given).forEach((id) => assert.ok(ans[id] !== undefined, topic.id + '.' + id + ' is never asked on this path'));
  return ans;
}

test('the V6 quick check asks the same questions as the site\'s, passes the publication checks, and points only at V6 topics', { skip: SKIP }, () => {
  const { topics, quick } = load();
  assert.deepEqual(quick.questions, SITE.questions);
  assert.deepEqual(E.lint(quick), []);
  assert.deepEqual(content.routeProblems({ topics }, { topics: [quick] }), []);
  assert.ok(JSON.stringify(quick).length < 120000, 'the admin accepts it as one draft');
});

test('every recommendation of the V6 quick check can reach a finding in the questionnaire it points at', { skip: SKIP }, () => {
  const { topics, quick } = load();
  assert.deepEqual(quick.rules.map((r) => r.id).sort(), Object.keys(REACH).sort());
  quick.rules.forEach((r) => {
    const [tid, given, expected] = REACH[r.id];
    assert.equal(r.finding.topic, tid, r.id);
    const full = content.standalone(topics.find((t) => t.id === tid));
    const topic = Object.assign({}, full, { rules: full.rules.filter((x) => x.status !== 'inactive') });
    const found = E.evaluate(topic, walk(topic, given)).findings.map((f) => f.id);
    assert.ok(found.includes(expected), r.id + ' leads to ' + tid + ' which does not reach ' + expected + ': ' + found.join(','));
  });
});

test('an avrech with nobody employed at home is not told there is a refund: the tax card waits for the answer about earlier salary work', { skip: SKIP }, () => {
  const { quick } = load();
  const base = { home: 'other', events: ['birth'], lost: ['none'], cover: 'recent', bills: 'recent', taxfile: 'no' };
  const alone = E.evaluate(quick, walk(quick, Object.assign({ work: 'kollel', homework: 'no' }, base)));
  assert.ok(!alone.cards.some((c) => c.topic === 'tax-refunds'));
  assert.ok(alone.infoCards.some((c) => c.topic === 'tax-refunds'));
  const withSalary = E.evaluate(quick, walk(quick, Object.assign({ work: 'kollel', homework: 'yes', payslip: 'yes' }, base)));
  assert.ok(withSalary.cards.some((c) => c.topic === 'tax-refunds'));
});

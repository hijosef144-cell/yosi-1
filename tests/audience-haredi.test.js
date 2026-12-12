'use strict';
// The site is for the Haredi public (owner, 7.12.2026). A kollel avrech is a status of his own, never "not working", and the branching fits him;
// army, national service and retirement are not main answers. The V6 part runs where the private package is present and is skipped, never faked, where it is not.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const E = require('../kaspchem/assets/engine.js');

const root = path.join(__dirname, '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const ROUTES = read('kaspchem/content/routes.json').topics;
const QUICK = ROUTES.find((t) => t.id === 'quick');
const DEEP = ROUTES.find((t) => t.id === 'deep');
const TEN = read('kaspchem/content/topics.json').topics;
const V6F = 'docs/research/drafts-v6/PUBLISHABLE-v6.draft.json';
const SKIP_V6 = fs.existsSync(path.join(root, V6F)) ? false : 'V6 draft not available in this checkout (the private research folder is not linked)';
const V6 = SKIP_V6 ? null : read(V6F).topics;

const main = (q) => q.options.filter((o) => !o.more && !o.skip && !o.pna).map((o) => o.id);
const rare = (q) => q.options.filter((o) => o.more).map((o) => o.id);
const qn = (t, id) => t.questions.find((q) => q.id === id);
const topic = (list, id) => list.find((t) => t.id === id);

// answers the given questions; every other one is skipped with its own hidden answer, or takes the calm one
function walk(cfg, given, next) {
  const ans = {}, asked = []; let q;
  while ((q = next(cfg, ans))) {
    const quiet = q.options.find((o) => o.skip) || q.options.find((o) => o.id === 'none' || o.id === 'no') || q.options[q.options.length - 1];
    const v = given[q.id] !== undefined ? given[q.id] : quiet.id;
    ans[q.id] = q.multi ? [].concat(v) : v;
    asked.push(q.id);
    assert.ok(asked.length < 300, 'the check ends');
  }
  return { asked, ans };
}
const quickRun = (given) => { const w = walk(QUICK, given, E.nextQuestion); return Object.assign(w, { found: E.evaluate(QUICK, w.ans).findings.map((f) => f.id) }); };

test('the employment question of the quick and the extended check: kollel first, the owner\'s five and yeshiva in front; retirement and service sit behind "more situations"', () => {
  const quick = qn(QUICK, 'work'), deep = DEEP.profile.questions.find((q) => q.id === 'worknow');
  assert.deepEqual(main(quick), ['kollel', 'employee', 'self', 'combo', 'seeking', 'yeshiva']);
  assert.deepEqual(main(deep), ['kollel', 'employee', 'self', 'combo', 'notworking', 'yeshiva']);
  [quick, deep].forEach((q) => {
    assert.deepEqual(rare(q), ['retired', 'student']);
    assert.equal(q.options[0].label, 'אברך כולל');
    assert.ok(!q.options.some((o) => /אברך|תלמיד ישיבה/.test(o.label) && /לא עובד/.test(o.label)), 'an avrech is not "not working"');
  });
});

test('quick check, avrech: asked whether someone at home works; the payslip only then; the tax question either way; never the cards of a person out of work', () => {
  const home = quickRun({ work: 'kollel', homework: 'yes', payslip: 'no', taxfile: 'no' });
  assert.ok(home.asked.includes('homework') && home.asked.includes('taxfile') && home.asked.includes('payslip'));
  assert.ok(home.found.includes('q-tx-nofile') && home.found.includes('q-ps-monthly'));
  const alone = quickRun({ work: 'kollel', homework: 'no', taxfile: 'yes' });
  assert.ok(alone.asked.includes('taxfile') && !alone.asked.includes('payslip'));
  assert.ok(!alone.found.some((id) => /^q-(ps|ed|ni-ret)/.test(id)), alone.found.join());
  assert.ok(!quickRun({ work: 'employee' }).asked.includes('homework'), 'asked of an avrech only');
});

test('quick check: someone who combines study and work is asked like a worker; a job that ended is looked at for every status', () => {
  const c = quickRun({ work: 'combo', taxfile: 'no', payslip: 'no' });
  assert.ok(c.found.includes('q-tx-nofile') && c.found.includes('q-ps-monthly'));
  ['kollel', 'combo', 'yeshiva', 'employee', 'seeking'].forEach((w) => assert.ok(quickRun({ work: w, events: ['job'] }).found.includes('q-ps-ended'), w));
});

test('single checks: avrech is an answer of its own in the employment questions, and what follows fits', () => {
  const ps = topic(TEN, 'payslip-rights'), ni = topic(TEN, 'national-insurance'), tax = topic(TEN, 'tax-refunds'), ed = topic(TEN, 'education-work');
  [qn(ps, 'emp'), qn(ni, 'work'), qn(tax, 'work')].forEach((q) => assert.equal(q.options[0].id, 'kollel'));
  assert.deepEqual(rare(qn(ni, 'work')), ['both', 'retired']);
  assert.deepEqual(walk(ps, { emp: 'kollel' }, E.nextQuestion).asked, ['emp', 'ended']);
  assert.deepEqual(walk(ps, { emp: 'combo' }, E.nextQuestion).asked, walk(ps, { emp: 'employee' }, E.nextQuestion).asked);
  // the household of an avrech may have a salary: the tax report is asked, the "how many employers" question is not
  assert.deepEqual(walk(tax, { work: 'kollel' }, E.nextQuestion).asked, ['work', 'filed', 'family', 'deposits']);
  assert.match(qn(ps, 'emp').help, /בן\/בת הזוג/);
  assert.ok(walk(ed, { who: 'kollel' }, E.nextQuestion).asked.includes('train'));
  assert.deepEqual(rare(qn(ed, 'who')), ['soldier']);
});

test('extended check on the public topics (test-only reduced mode): an avrech\'s status reaches the topics without being asked twice, and never as "no work"', () => {
  const cfg = E.buildDeep(Object.assign(clone(DEEP), { requires: [] }), clone(TEN));
  const w = walk(cfg, { 'profile.worknow': 'kollel', 'profile.workhist': ['none'] }, E.deepNext);
  const eff = E.deepEffective(cfg, w.ans).merged;
  assert.equal(eff['national-insurance.work'], 'kollel');
  assert.ok(!w.asked.includes('national-insurance.work'));
  // the reduced mode has no payslip gate (the public topic has no "now" answer): the one question left is whether a job ended
  assert.deepEqual(w.asked.filter((id) => id.indexOf('payslip-rights.') === 0), ['payslip-rights.ended']);
});

test('extended check, full package: no payslip questions for an avrech with no past as an employee; with one, they are asked; an avrech spouse asks nothing more about them', { skip: SKIP_V6 }, () => {
  const cfg = E.buildDeep(clone(DEEP), clone(V6));
  const never = walk(cfg, { 'profile.worknow': 'kollel', 'profile.workhist': ['none'], 'profile.spouseworks': 'other' }, E.deepNext);
  assert.ok(!never.asked.some((id) => id.indexOf('payslip-rights.') === 0), never.asked.join(' '));
  const was = walk(cfg, { 'profile.worknow': 'kollel', 'profile.workhist': ['emp'] }, E.deepNext);
  assert.ok(was.asked.includes('payslip-rights.emp'));
  const sp = walk(cfg, { 'profile.worknow': 'employee', 'profile.workhist': ['emp'], 'profile.spouseworks': 'kollel' }, E.deepNext);
  assert.ok(!sp.asked.some((id) => /_sp$/.test(id)), sp.asked.join(' '));
});

test('no main answer anywhere is about the army, national service or retirement; those sit behind "more situations" or follow one that was chosen there', () => {
  const ARMY = /צבא|צה״ל|חייל|שוחרר|שירות לאומי|לאומי-אזרחי|מילואים|גמלאי|פנסיונר|בפנסיה$/;
  const bad = [];
  const check = (set, t) => t.questions.forEach((q) => {
    const cond = JSON.stringify(q.showIf || {});
    if (/"vet"|"soldier"|"reserve"/.test(cond) || /^who_|reservefacts|vetlen|vetdep/.test(q.id)) return;   // follow-ups of an answer chosen under "more situations"
    q.options.forEach((o) => { if (!o.more && !o.skip && !o.pna && ARMY.test(o.label)) bad.push(set + ' ' + (t.id || '') + '.' + q.id + '.' + o.id + ': ' + o.label); });
  });
  check('quick', QUICK); check('profile', DEEP.profile); TEN.forEach((t) => check('public', t)); (V6 || []).forEach((t) => check('v6', t));
  assert.deepEqual(bad, []);
});

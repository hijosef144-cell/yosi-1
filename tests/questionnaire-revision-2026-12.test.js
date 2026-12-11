'use strict';
// The questionnaire revision of 3.12.2026 (the owner's review of the visual simulation), for tax-refunds and national-insurance ONLY:
// plainer wording, "לא יודע/ת" instead of "לא בטוח/ה", an explanation behind "מה הכוונה?", and one new answer to the employment question: "גם שכיר/ה וגם עצמאי/ת" (id both).
// What this file proves: nothing that existed before changed its meaning. Every answer path that was possible before still validates and gives EXACTLY the same result as before
// (fixture published-pre-2026-12.content.json = topics.json at commit 51a2251, before the revision), answer and question ids are stable, and
// the new answer behaves as an employee who is also self-employed. 1.1 (7.12.2026) added on top: short titles, a "skip" way past every question, the kollel answers and the renewal
// answers; so what is proven here is MEANING (every older answer set reads the same), not identity of the file. The new wording itself is a draft for the owner's accountant (docs/research/raw/KASPCHEM-QUESTIONNAIRE-UX-CHANGES-2026-12-03.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const E = require('../kaspchem/assets/engine.js');
const L = require('../kaspchem/assets/engine-deep-lint.js');
const GM = require('../scripts/golden-master.js');

const root = path.join(__dirname, '..');
const OLD = require('./fixtures/removed-1.1.js').withoutRemoved(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'golden', 'published-pre-2026-12.content.json'), 'utf8')));
const NEW = JSON.parse(fs.readFileSync(path.join(root, 'kaspchem', 'content', 'topics.json'), 'utf8'));
const REVISED = ['tax-refunds', 'national-insurance'];
const byId = (c, id) => c.topics.find((t) => t.id === id);
const paths = (t, accept) => { const out = []; (function go(ans) { const q = E.nextQuestion(t, ans); if (!q) { out.push(ans); return; } GM.choices(q).forEach((c) => go(Object.assign({}, ans, { [q.id]: c }))); })({}); return out; };

// what a family could have seen before: the firm part of a result
const firm = (r) => ({ outcome: r.outcome, ids: r.findings.map((f) => f.id), count: r.count, unknown: r.unknown });

test('the other eight topics: every answer set from before still validates and gives the same findings', () => {
  // savings and investment was added on 11.12 (tests/savings-investment.test.js): it had no answers "from before"
  assert.deepEqual(NEW.topics.map((t) => t.id), OLD.topics.map((t) => t.id).concat(['savings-investment']));
  let n = 0;
  OLD.topics.filter((t) => REVISED.indexOf(t.id) === -1).forEach((o) => {
    const t = byId(NEW, o.id);
    paths(o).forEach((ans) => { n++; assert.ok(E.validateAnswers(t, E.pruneAnswers(t, ans)), o.id + ' ' + JSON.stringify(ans)); assert.deepEqual(firm(E.evaluate(t, E.pruneAnswers(t, ans))), firm(E.evaluate(o, ans)), o.id + ' ' + JSON.stringify(ans)); });
  });
  assert.ok(n > 400, String(n));
});

test('every answer path that existed before still validates and gives exactly the same result (findings, steps, links, cards, unknown questions)', () => {
  REVISED.forEach((id) => {
    const o = byId(OLD, id), n = byId(NEW, id), old = paths(o);
    old.forEach((ans) => {
      assert.ok(E.validateAnswers(n, ans), id + ': an answer set from before no longer validates: ' + JSON.stringify(ans));
      assert.deepEqual(E.evaluate(n, ans), E.evaluate(o, ans), id + ' ' + JSON.stringify(ans));
      assert.deepEqual(E.visibleQuestions(n, ans).map((q) => q.id), E.visibleQuestions(o, ans).map((q) => q.id), id + ' visible questions ' + JSON.stringify(ans));
    });
    assert.ok(paths(n).length > old.length);
  });
});

test('answers saved by a family before the change (browser storage, stored requests, with "unk") are still accepted and read the same', () => {
  const saved = { work: 'part', multi: 'no', filed: 'unk', family: 'unk', deposits: 'unk' };
  const o = byId(OLD, 'tax-refunds'), n = byId(NEW, 'tax-refunds');
  assert.ok(E.validateAnswers(n, saved)); assert.deepEqual(E.evaluate(n, saved), E.evaluate(o, saved));
  assert.deepEqual(E.evaluate(n, saved).unknown, ['filed', 'family', 'deposits']);
  const ni = { work: 'retired', event: 'none', kids: 'yes', asked: 'unk' };
  assert.ok(E.validateAnswers(byId(NEW, 'national-insurance'), ni)); assert.deepEqual(E.evaluate(byId(NEW, 'national-insurance'), ni), E.evaluate(byId(OLD, 'national-insurance'), ni));
});

test('ids are stable: no question, answer or rule id was renamed or removed; new answers are only "both", the kollel ones and "skip"', () => {
  const added = { 'tax-refunds.work': ['kollel', 'both', 'skip'], 'tax-refunds.multi': ['skip'], 'national-insurance.work': ['kollel', 'combo', 'yeshiva', 'both', 'skip'], 'national-insurance.event': ['skip'], 'national-insurance.kids': ['skip'] };
  REVISED.forEach((id) => {
    const o = byId(OLD, id), n = byId(NEW, id);
    assert.deepEqual(n.questions.map((q) => q.id), o.questions.map((q) => q.id)); assert.deepEqual(n.rules.map((r) => r.id), o.rules.map((r) => r.id));
    o.questions.forEach((q, i) => {
      const nq = n.questions[i], newOpts = nq.options.map((x) => x.id).filter((x) => q.options.every((y) => y.id !== x));
      newOpts.forEach((x) => assert.ok((added[id + '.' + q.id] || []).includes(x), id + '.' + q.id + ' unexpected new answer ' + x));
      q.options.forEach((oo) => { const no = nq.options.find((x) => x.id === oo.id); assert.ok(no, id + '.' + q.id + '.' + oo.id); assert.equal(!!no.unknown, !!oo.unknown, 'the unknown flag stays'); assert.equal(!!no.exclusive, !!oo.exclusive); });
    });
  });
  assert.equal(OLD.version, 1); assert.equal(NEW.version, 4, 'requests record seed:<version>: version 2 marked the revision of 3.12, versions 3 and 4 mark 1.1');
});

test('the unknown answer is "לא יודע/ת" or the skip link in the two topics (messages included): "לא בטוח/ה" does not come back', () => {
  REVISED.forEach((id) => {
    const t = byId(NEW, id), unknown = [];
    t.questions.forEach((q) => q.options.forEach((o) => { assert.notEqual(o.label, 'לא בטוח/ה', id + '.' + q.id); if (o.unknown) { unknown.push(q.id); assert.ok(['לא יודע/ת', 'דלג על השאלה'].includes(o.label), id + '.' + q.id + ' ' + o.label); assert.equal(o.skip, true, 'shown as the skip link, not as an answer card'); } }));
    assert.ok(unknown.length >= 1); assert.ok(t.messages.insufficientBody.includes('״לא יודע/ת״') && !t.messages.insufficientBody.includes('לא בטוח/ה'), id + ' insufficientBody');
  });
});

test('the new answer "גם שכיר/ה וגם עצמאי/ת" (both) behaves as an employee who is also self-employed, and it is a single answer: contradictory states cannot be selected together', () => {
  const tax = byId(NEW, 'tax-refunds'), ni = byId(NEW, 'national-insurance');
  const workOpts = (t) => t.questions.find((q) => q.id === 'work').options;
  assert.equal(workOpts(tax).find((o) => o.id === 'both').label, 'גם שכיר/ה וגם עצמאי/ת'); assert.equal(workOpts(ni).find((o) => o.id === 'both').label, 'גם שכיר/ה וגם עצמאי/ת');
  assert.ok(!tax.questions.find((q) => q.id === 'work').multi && !ni.questions.find((q) => q.id === 'work').multi, 'still single-select: one state at a time');
  // contradictory or invented states are refused by the same validation the server uses
  [{ work: ['self', 'full'] }, { work: 'self,full' }, { work: 'both,none' }, { work: ['both'] }, { work: 'self+employee' }].forEach((a) => assert.ok(!E.validateAnswers(tax, Object.assign({ multi: 'no', filed: 'no', family: 'no', deposits: 'no' }, a)), JSON.stringify(a)));
  // like an employee: the question about several employers is asked; like a self-employed: the question about the annual report is asked
  assert.deepEqual(E.visibleQuestions(tax, { work: 'both' }).map((q) => q.id), ['work', 'multi', 'filed', 'family', 'deposits']);
  assert.deepEqual(E.visibleQuestions(tax, { work: 'none' }).map((q) => q.id), ['work', 'family', 'deposits']);
  const all = (extra) => Object.assign({ work: 'both', multi: 'no', filed: 'yes', family: 'no', deposits: 'no' }, extra);
  const ids = (a) => E.evaluate(tax, a).findings.map((f) => f.id);
  assert.deepEqual(ids(all({})), [], 'both alone is no finding');
  assert.deepEqual(ids(all({ filed: 'no' })), ['tx-nofile'], 'no annual report and no refund: the same finding as for an employee or a self-employed');
  assert.deepEqual(ids(all({ multi: 'yes' })), ['tx-multi'], 'more than one employer: asked and counted');
  assert.deepEqual(ids(all({ multi: 'yes', filed: 'no', family: 'yes', deposits: 'yes' })), ['tx-multi', 'tx-nofile', 'tx-family', 'tx-dep']);
  assert.equal(E.evaluate(tax, all({ filed: 'unk' })).outcome, 'insufficient', 'an unknown answer is still "not enough information", never a finding');
  // changing the answer later drops the answers that no longer apply (the wizard prunes with this)
  assert.deepEqual(E.pruneAnswers(tax, Object.assign(all({ filed: 'no' }), { work: 'none' })), { work: 'none', family: 'no', deposits: 'no' });
  // national insurance: the employment answer decides nothing but "retired", so both reads like employee/self
  paths(ni).filter((a) => a.work === 'both').forEach((a) => { assert.ok(E.validateAnswers(ni, a)); assert.deepEqual(E.evaluate(ni, a).findings.map((f) => f.id), E.evaluate(ni, Object.assign({}, a, { work: 'employee' })).findings.map((f) => f.id)); });
  // every path that uses it validates and evaluates without error; every rule list that named an employment value now also names both
  paths(tax).filter((a) => a.work === 'both').forEach((a) => { assert.ok(E.validateAnswers(tax, a)); E.evaluate(tax, a); });
  assert.deepEqual(tax.rules.find((r) => r.id === 'tx-nofile').when.all[0].in, ['kollel', 'full', 'part', 'self', 'both']);
});

test('the new texts: lint accepts the explanation field, every text is short, nothing promises money or states an entitlement, the payslip text assumes no income', () => {
  REVISED.forEach((id) => assert.deepEqual(E.lint(byId(NEW, id)), [], id));
  const BAD = /(מגיע|מגיעים|מגיעות) (לכם|לך)|אתם זכאים|את\/ה זכאי|(?<![֐-׿])(תקבלו|תקבל\/י|בוודאות|מובטח|ללא ספק)/;
  const tax = byId(NEW, 'tax-refunds'), q = (id) => tax.questions.find((x) => x.id === id);
  ['work', 'multi', 'filed', 'family', 'deposits'].forEach((id) => {
    ['text', 'help', 'explain'].forEach((k) => { const s = q(id)[k]; if (s == null) return; assert.equal(typeof s, 'string'); assert.ok(s.length > 10 && s.length <= 700, id + '.' + k + ' length ' + s.length); assert.doesNotMatch(s, BAD, id + '.' + k); });
  });
  ['filed', 'family', 'deposits'].forEach((id) => assert.ok(q(id).explain, id + ' has "מה הכוונה?"'));
  // No guidance about payslips without actual work, an inactive self-employed file or a second employer is shipped: it could not be checked with a professional. The employment question and the
  // second-employer question carry no help and no explanation; the employment question keeps its text and the answer "both employee and self-employed".
  assert.equal(q('work').help, undefined); assert.equal(q('work').explain, undefined); assert.equal(q('multi').help, undefined); assert.equal(q('multi').explain, undefined);
  const wm = JSON.stringify([q('work'), q('multi')]); assert.doesNotMatch(wm, /תלוש|תיק עצמאי|הכנסה מדווחת/, 'no payslip or self-employed-file guidance in the employment questions');
  assert.ok(q('work').options.some((o) => o.id === 'both' && o.label === 'גם שכיר/ה וגם עצמאי/ת'), 'the new answer stays');
  assert.match(q('deposits').help, /קרן השתלמות אינה קיימת אצל כולם/); assert.doesNotMatch(q('family').explain + q('family').text, /גיל/, 'no age is mentioned: nothing verified about it');
  // 1.1: short titles; the period stays in the title and the substance in the answers
  assert.match(q('filed').text, /דוח שנתי.*בשנים האחרונות/); assert.match(q('family').text, /בשנים האחרונות/); assert.match(q('family').options[0].label, /ילד, חתונה, גירושין/); assert.match(q('deposits').options[0].label, /בשנה האחרונה/);
});

test('deep check (published ten): the same seeded answers from before give the same result on the revised content', () => {
  // golden-deep draws complete paths with a seeded generator; the draw is made on the OLD composition (so no answer from the new option appears) and read by BOTH compositions
  const route = JSON.parse(fs.readFileSync(path.join(root, 'kaspchem', 'content', 'routes.json'), 'utf8')).topics.find((t) => t.id === 'deep'); route.requires = [];
  // a "this general answer IS that topic answer" mapping that needs an answer which did not exist before is left out on BOTH sides, so both ask the same questions
  const has = (target, v) => { const [t, q] = target.split('.'); const x = (byId(OLD, t) || { questions: [] }).questions.find((y) => y.id === q); return !!x && [].concat(v).every((id) => x.options.some((o) => o.id === id)); };
  route.facts.forEach((f) => Object.keys(f.map).forEach((k) => { if (Object.keys(f.map[k]).some((target) => /^(housing|mortgage|payslip-rights|national-insurance)\./.test(target) && !has(target, f.map[k][target]))) delete f.map[k]; }));
  const cfgOld = E.buildDeep(route, OLD.topics), cfgNew = E.buildDeep(route, NEW.topics), rand = L.rng(20261203);
  let n = 0;
  for (let i = 0; i < 1500; i++) {
    const a = {}; let q;
    while ((q = E.deepNext(cfgOld, a))) {
      const unk = q.options.filter((o) => o.unknown), plain = q.options.filter((o) => !o.unknown);
      if (unk.length && rand() < 0.1) a[q.id] = q.multi ? [unk.filter((o) => o.exclusive).concat(unk)[0].id] : unk[0].id;
      else if (!q.multi) a[q.id] = plain[Math.floor(rand() * plain.length)].id;
      else { const c = plain.filter((o) => !o.exclusive && rand() < 0.3).map((o) => o.id); const ex = plain.filter((o) => o.exclusive); a[q.id] = c.length ? c : [(ex.length ? ex : plain)[0].id]; }
    }
    assert.ok(E.deepValidate(cfgNew, a), 'a deep answer set from before no longer validates');
    const ro = E.evaluateDeep(cfgOld, a), rn = E.evaluateDeep(cfgNew, a);
    assert.equal(rn.outcome + '|' + E.deepFindingIds(rn).sort().join(','), ro.outcome + '|' + E.deepFindingIds(ro).sort().join(','));
    n++;
  }
  assert.equal(n, 1500);
});

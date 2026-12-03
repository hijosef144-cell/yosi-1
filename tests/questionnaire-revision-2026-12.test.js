'use strict';
// The questionnaire revision of 3.12.2026 (the owner's review of the visual simulation), for tax-refunds and national-insurance ONLY:
// plainer wording, "לא יודע/ת" instead of "לא בטוח/ה", an explanation behind "מה הכוונה?", and one new answer to the employment question: "גם שכיר/ה וגם עצמאי/ת" (id both).
// What this file proves: nothing that existed before changed its meaning. Every answer path that was possible before still validates and gives EXACTLY the same result as before
// (fixture published-pre-2026-12.content.json = topics.json at commit 51a2251, before the revision), the other eight topics are identical, answer and question ids are stable, and
// the new answer behaves as an employee who is also self-employed. The new wording itself is a draft for the owner's accountant (docs/research/raw/KASPCHEM-QUESTIONNAIRE-UX-CHANGES-2026-12-03.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const E = require('../kaspchem/assets/engine.js');
const L = require('../kaspchem/assets/engine-deep-lint.js');
const GM = require('../scripts/golden-master.js');

const root = path.join(__dirname, '..');
const OLD = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'golden', 'published-pre-2026-12.content.json'), 'utf8'));
const NEW = JSON.parse(fs.readFileSync(path.join(root, 'kaspchem', 'content', 'topics.json'), 'utf8'));
const REVISED = ['tax-refunds', 'national-insurance'];
const byId = (c, id) => c.topics.find((t) => t.id === id);
const paths = (t, accept) => { const out = []; (function go(ans) { const q = E.nextQuestion(t, ans); if (!q) { out.push(ans); return; } GM.choices(q).forEach((c) => go(Object.assign({}, ans, { [q.id]: c }))); })({}); return out; };

test('the other eight topics are exactly as they were before the revision', () => {
  OLD.topics.filter((t) => REVISED.indexOf(t.id) === -1).forEach((t) => assert.deepEqual(byId(NEW, t.id), t, t.id));
  assert.deepEqual(NEW.topics.map((t) => t.id), OLD.topics.map((t) => t.id));
});

test('every answer path that existed before still validates and gives exactly the same result (findings, steps, links, cards, unknown questions)', () => {
  const counts = {};
  REVISED.forEach((id) => {
    const o = byId(OLD, id), n = byId(NEW, id), old = paths(o);
    old.forEach((ans) => {
      assert.ok(E.validateAnswers(n, ans), id + ': an answer set from before no longer validates: ' + JSON.stringify(ans));
      assert.deepEqual(E.evaluate(n, ans), E.evaluate(o, ans), id + ' ' + JSON.stringify(ans));
      assert.deepEqual(E.visibleQuestions(n, ans).map((q) => q.id), E.visibleQuestions(o, ans).map((q) => q.id), id + ' visible questions ' + JSON.stringify(ans));
    });
    counts[id] = [old.length, paths(n).length];
  });
  // the only new paths are the ones that use the new answer (tax: work=both opens multi and filed; national insurance: one more answer for work)
  assert.deepEqual(counts, { 'tax-refunds': [counts['tax-refunds'][0], counts['tax-refunds'][0] + paths(byId(NEW, 'tax-refunds')).filter((a) => a.work === 'both').length], 'national-insurance': [counts['national-insurance'][0], counts['national-insurance'][0] + paths(byId(NEW, 'national-insurance')).filter((a) => a.work === 'both').length] });
  assert.ok(counts['tax-refunds'][1] > counts['tax-refunds'][0] && counts['national-insurance'][1] > counts['national-insurance'][0]);
});

test('answers saved by a family before the change (browser storage, stored requests, with "unk") are still accepted and read the same', () => {
  const saved = { work: 'part', multi: 'no', filed: 'unk', family: 'unk', deposits: 'unk' };
  const o = byId(OLD, 'tax-refunds'), n = byId(NEW, 'tax-refunds');
  assert.ok(E.validateAnswers(n, saved)); assert.deepEqual(E.evaluate(n, saved), E.evaluate(o, saved));
  assert.deepEqual(E.evaluate(n, saved).unknown, ['filed', 'family', 'deposits']);
  const ni = { work: 'retired', event: 'none', kids: 'yes', asked: 'unk' };
  assert.ok(E.validateAnswers(byId(NEW, 'national-insurance'), ni)); assert.deepEqual(E.evaluate(byId(NEW, 'national-insurance'), ni), E.evaluate(byId(OLD, 'national-insurance'), ni));
});

test('ids are stable: no question, answer or rule id was renamed or removed; the only new answer is "both" on the two employment questions', () => {
  REVISED.forEach((id) => {
    const o = byId(OLD, id), n = byId(NEW, id);
    assert.deepEqual(n.questions.map((q) => q.id), o.questions.map((q) => q.id)); assert.deepEqual(n.rules.map((r) => r.id), o.rules.map((r) => r.id));
    o.questions.forEach((q, i) => {
      const nq = n.questions[i], newOpts = nq.options.map((x) => x.id).filter((x) => q.options.every((y) => y.id !== x));
      assert.deepEqual(newOpts, q.id === 'work' ? ['both'] : [], id + '.' + q.id);
      q.options.forEach((oo) => { const no = nq.options.find((x) => x.id === oo.id); assert.ok(no, id + '.' + q.id + '.' + oo.id); assert.equal(!!no.unknown, !!oo.unknown, 'the unknown flag stays'); assert.equal(!!no.exclusive, !!oo.exclusive); });
    });
  });
  assert.equal(OLD.version, 1); assert.equal(NEW.version, 2, 'requests record seed:<version>: version 2 marks what a family saw after the revision');
});

test('the unknown answer reads "לא יודע/ת" everywhere in the two topics (messages included); the other topics keep their wording', () => {
  REVISED.forEach((id) => {
    const t = byId(NEW, id), unknown = [];
    t.questions.forEach((q) => q.options.forEach((o) => { assert.notEqual(o.label, 'לא בטוח/ה', id + '.' + q.id); if (o.unknown) { unknown.push(q.id); assert.equal(o.label, 'לא יודע/ת'); } }));
    assert.ok(unknown.length >= 1); assert.ok(t.messages.insufficientBody.includes('ב״לא יודע/ת״') && !t.messages.insufficientBody.includes('לא בטוח/ה'), id + ' insufficientBody');
  });
  assert.ok(JSON.stringify(NEW.topics.filter((t) => REVISED.indexOf(t.id) === -1)).includes('לא בטוח/ה'), 'the other topics are out of this revision');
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
  assert.deepEqual(tax.rules.find((r) => r.id === 'tx-nofile').when.all[0].in, ['full', 'part', 'self', 'both']);
});

test('the new texts: lint accepts the explanation field, every text is short, nothing promises money or states an entitlement, the payslip text assumes no income', () => {
  REVISED.forEach((id) => assert.deepEqual(E.lint(byId(NEW, id)), [], id));
  const BAD = /(מגיע|מגיעים|מגיעות) (לכם|לך)|אתם זכאים|את\/ה זכאי|(?<![֐-׿])(תקבלו|תקבל\/י|בוודאות|מובטח|ללא ספק)/;
  const tax = byId(NEW, 'tax-refunds'), q = (id) => tax.questions.find((x) => x.id === id);
  ['work', 'multi', 'filed', 'family', 'deposits'].forEach((id) => {
    ['text', 'help', 'explain'].forEach((k) => { const s = q(id)[k]; if (s == null) return; assert.equal(typeof s, 'string'); assert.ok(s.length > 10 && s.length <= 700, id + '.' + k + ' length ' + s.length); assert.doesNotMatch(s, BAD, id + '.' + k); });
  });
  ['work', 'filed', 'family', 'deposits'].forEach((id) => assert.ok(q(id).explain, id + ' has "מה הכוונה?"'));
  // payslips issued without actual work may still mean reported income: the text must NOT send such a person to "I did not work", must tell payslip, actual work and a registered self-employed file apart, and must not assert income
  const wx = q('work').explain; assert.match(wx, /ולא רק לפי עבודה בפועל/); assert.match(wx, /הונפקו על שמכם תלושי שכר, גם אם לא עבדתם בפועל: ייתכן שנרשמה על שמכם הכנסה/); assert.match(wx, /בחרו לפי התלושים/);
  assert.doesNotMatch(wx, /הונפקו[^\n]*בחרו ״לא עבדתי״/, 'a payslip holder is not sent to "I did not work"'); assert.match(wx, /לא היו תלושי שכר, ולא היה עסק או תיק עצמאי: ״לא עבדתי״/); assert.match(wx, /תיק עצמאי, גם אם אינו פעיל כעת/); assert.match(wx, /״גם שכיר\/ה וגם עצמאי\/ת״/);
  assert.doesNotMatch(wx, /אינו אומר שהייתה הכנסה|אנחנו לא מניחים/, 'no sentence that decides there was no income'); assert.match(q('work').help, /עשויים להיחשב הכנסה מדווחת/);
  assert.match(q('multi').help, /ייתכן שנרשמה על שמכם הכנסה/); assert.doesNotMatch(q('multi').help, /אינו נחשב/);
  assert.match(q('deposits').help, /קרן השתלמות אינה קיימת אצל כולם/); assert.doesNotMatch(q('family').explain + q('family').text, /גיל/, 'no age is mentioned: nothing verified about it');
  assert.match(q('filed').text, /^האם בשנים האחרונות הוגש עבורכם דוח שנתי/); assert.match(q('family').text, /נולד לכם ילד, התחתנתם, התגרשתם/); assert.match(q('deposits').text, /הפקדתם, או שהופקדו עבורכם/);
});

test('deep check (published ten): the same seeded answers from before give the same result on the revised content', () => {
  // golden-deep draws complete paths with a seeded generator; the draw is made on the OLD composition (so no answer from the new option appears) and read by BOTH compositions
  const route = JSON.parse(fs.readFileSync(path.join(root, 'kaspchem', 'content', 'routes.json'), 'utf8')).topics.find((t) => t.id === 'deep'); route.requires = [];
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

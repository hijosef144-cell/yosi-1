'use strict';
// The eight focused areas (the approved and locked mapping table, 16.12.2026) on the private content: for each area, answers -> the services, for whom, the approved reason, and "nothing came up" in the approved words.
// And the family questionnaire: the same results as before on 4,000 random walks, except the two rules the owner approved explicitly (h3: 1 and 5 together; 2-g: 5 for who worked only as self-employed).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const F = require('../kaspchem/assets/family-engine.js');
const { privateDir } = require('./family-demo-server');
const dir = privateDir(), skip = dir ? false : 'the private wording is not in this checkout';
const C = dir ? JSON.parse(fs.readFileSync(path.join(dir, 'family-content.json'), 'utf8')) : null;
const all = () => ({ available: Object.fromEntries(C.offers.map((o) => [o.key, true])) });
const area = (id) => Object.assign(all(), { modules: [id] });
function run(id, answers) {   // answers in order; each must be a question the area asks at that point
  const v = area(id); let a = {};
  for (const [q, val] of answers) { const nx = F.next(C, a, v); assert.ok(nx, 'a question was expected before ' + q); assert.equal(nx.id, q, 'asked ' + nx.id + ' instead of ' + q); a[q] = val; a = F.prune(C, a, v); }
  assert.equal(F.next(C, a, v), null, 'nothing more is asked'); assert.equal(F.validate(C, a, v), true);
  return { a, found: F.evaluate(C, a, v).offers, none: F.noneOf(C, a, v) };
}
const keys = (r) => r.found.map((o) => o.key + (o.persons.length ? '[' + o.persons.join('+') + ']' : '') + (o.subtypes.length ? '{' + o.subtypes.map((s) => s.id).join(',') + '}' : '')).sort();

test('lint: the content with the eight areas is sound; area questions never appear in the family questionnaire', { skip }, () => {
  assert.deepEqual(F.lint(C), []);
  const fam = F.visible(C, {}, all()).map((q) => q.id); assert.ok(!fam.some((id) => C.questions.find((q) => q.id === id).focus));
  assert.deepEqual(C.modules.filter((m) => m.focus).map((m) => m.id), ['tax-refunds', 'business', 'national-insurance', 'gov-areas', 'mortgage', 'insurance-pension', 'child-savings', 'withdrawals']);
});

test('area 1: refund for an employee; employee and self-employed -> 1 and 5; "does not remember" -> 1; the grant to whoever chose it; coordination even without work; the full check', { skip }, () => {
  let r = run('tax-refunds', [['f1', ['refund']], ['f1w_refund', 'me'], ['fwork', ['emp']], ['fhist', ['none']]]); assert.deepEqual(keys(r), ['1[me]']);   // 2-a: asked to everyone who is not employed and self-employed today assert.match(r.found[0].reason, /עבודה כשכיר/);
  r = run('tax-refunds', [['f1', ['refund']], ['f1w_refund', 'me'], ['fwork', ['both']]]); assert.deepEqual(keys(r), ['1[me]', '5[me]{refund-mixed}']);
  r = run('tax-refunds', [['f1', ['refund']], ['f1w_refund', 'me'], ['fwork', ['kollel']], ['fhist', ['unk']]]); assert.deepEqual(keys(r), ['1[me]']); assert.match(r.found[0].reason, /ייתכן שעבדתם/);
  r = run('tax-refunds', [['f1', ['refund']], ['f1w_refund', 'me'], ['fwork', ['emp']], ['fhist', ['self']]]); assert.deepEqual(keys(r), ['1[me]', '5[me]{refund-mixed}'], 'employed today, self-employed in the six years (round 1, item 4)');
  r = run('tax-refunds', [['f1', ['refund']], ['f1w_refund', 'me'], ['fwork', ['none']], ['fhist', ['self']]]); assert.deepEqual(keys(r), ['5[me]{review}'], 'a closed business (item 15)');
  r = run('tax-refunds', [['f1', ['refund']], ['f1w_refund', 'me'], ['fwork', ['none']], ['fhist', ['none']]]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /בדיקת החזר מס מתאימה/);
  r = run('tax-refunds', [['f1', ['grant']], ['f1w_grant', 'sp'], ['fspwork', ['kollel']]]); assert.deepEqual(keys(r), ['13[sp]'], 'b1-4: the grant to whoever chose it');
  r = run('tax-refunds', [['f1', ['tax', 'ni']], ['f1w_tax', 'both'], ['f1w_ni', 'me'], ['fwork', ['none']], ['fspwork', ['emp']]]); assert.deepEqual(keys(r), ['8[me+sp]', '9[me]'], 'b1-1: coordination whatever the work');
  r = run('tax-refunds', [['f1', ['all']], ['f1w_all', 'me'], ['fwork', ['kollel']], ['fhist', ['none']]]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /ניתן לבחור בשירותים אלו ישירות/);
  r = run('tax-refunds', [['f1', ['all']], ['f1w_all', 'me'], ['fwork', ['emp']], ['fhist', ['none']]]); assert.deepEqual(keys(r), ['13[me]', '1[me]'].sort()); assert.match(r.found.find((o) => o.key === '13').reason, /השנים שבהן עדיין ניתן להגיש/);
  assert.ok(!keys(r).some((k) => k.startsWith('8') || k.startsWith('9')), 'no coordination in the full check of area 1');
});

test('area 1: conflicting work answers are refused', { skip }, () => {
  const q = C.questions.find((x) => x.id === 'fwork'); assert.equal(F.clash(q, ['emp', 'both']), true); assert.equal(F.clash(q, ['self', 'kollel']), false);
  assert.equal(F.validate(C, { f1: ['refund'], f1w_refund: 'me', fwork: ['emp', 'both'] }, area('tax-refunds')), false);
});

test('area 2: chosen directly, no questions; the full check: self-employed now or in the six years -> 5; nobody -> the approved words', { skip }, () => {
  let r = run('business', [['f2', ['open', 'annual']], ['f2w_open', 'me'], ['f2w_annual', 'both']]); assert.deepEqual(keys(r), ['2[me]', '3[me+sp]']);
  r = run('business', [['f2', ['all']], ['f2w_all', 'me'], ['fwork', ['self']], ['fhist', ['none']]]); assert.deepEqual(keys(r), ['5[me]{review}']);
  r = run('business', [['f2', ['all']], ['f2w_all', 'me'], ['fwork', ['emp']], ['fhist', ['self']]]); assert.deepEqual(keys(r), ['5[me]{review}']); assert.match(r.found[0].reason, /בשש השנים האחרונות/);
  r = run('business', [['f2', ['all']], ['f2w_all', 'me'], ['fwork', ['emp']], ['fhist', ['none']]]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /מתאימה למי שעובד כעצמאי/);
});

test('area 3: maternity for the family with no questions; unemployment and coordination for whom; the full check with the coordination rule and "who stopped working"', { skip }, () => {
  let r = run('national-insurance', [['f3', ['birth']]]); assert.deepEqual(keys(r), ['15']);
  r = run('national-insurance', [['f3', ['unemp', 'ni']], ['f3w_unemp', 'me'], ['f3w_ni', 'sp'], ['fwork', ['emp']], ['fspwork', ['retired', 'emp']]]); assert.deepEqual(keys(r), ['16[me]', '9[sp]'].sort());
  r = run('national-insurance', [['f3', ['all']], ['f3w_all', 'both'], ['fwork', ['both']], ['fspwork', ['none']], ['f3events', ['stop']], ['f3stopped', 'sp']]); assert.deepEqual(keys(r), ['16[sp]', '9[me]'].sort());
  r = run('national-insurance', [['f3', ['all']], ['f3w_all', 'me'], ['fwork', ['kollel', 'emp']], ['f3events', ['none']]]); assert.deepEqual(keys(r), [], 'kollel with a payslip is not the coordination rule'); assert.match(r.none.text, /יותר ממקור הכנסה אחד/);
});

test('area 4: three services, each on its own; the full check offers what there is no access to', { skip }, () => {
  let r = run('gov-areas', [['f4', ['tax']], ['f4w_tax', 'both']]); assert.deepEqual(keys(r), ['6[me+sp]']); assert.equal(r.found.length, 1, 'no automatic 24 (it is no prerequisite)');
  r = run('gov-areas', [['f4', ['all']], ['f4w_all', 'me'], ['f4have', ['gov', 'ni']]]); assert.deepEqual(keys(r), ['6[me]']); assert.match(r.found[0].reason, /עדיין אין גישה/);
  r = run('gov-areas', [['f4', ['all']], ['f4w_all', 'me'], ['f4have', ['gov', 'tax', 'ni']]]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /כבר יש גישה לכל שלושת/);
});

test('area 5: refinancing needs a mortgage; renovation and financing are never refused for no owned home; purchase asks nothing', { skip }, () => {
  let r = run('mortgage', [['f5', ['buy']]]); assert.deepEqual(keys(r), ['17']);
  r = run('mortgage', [['f5', ['repair', 'consolidate']], ['f5home', 'rent']]); assert.deepEqual(keys(r), ['18', 'financing{consolidate}'].sort());
  r = run('mortgage', [['f5', ['refi']], ['f5home', 'owned'], ['f5mort', 'old']]); assert.deepEqual(keys(r), ['refi']);
  r = run('mortgage', [['f5', ['refi']], ['f5home', 'rent']]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /בדיקת מיחזור מתאימה/);
  r = run('mortgage', [['f5', ['all']], ['f5home', 'owned'], ['f5mort', 'no']]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /אפשר לבחור אותם ישירות/);
});

test('area 6: one service with its topics, marital status for the identity blocks', { skip }, () => {
  let r = run('insurance-pension', [['f6', ['pension']], ['f6spouse', 'yes']]); assert.deepEqual(keys(r), ['23{pension}']); assert.deepEqual(F.idPersons(r.a), ['husband', 'wife']);
  r = run('insurance-pension', [['f6', ['all']], ['f6spouse', 'no']]); assert.deepEqual(keys(r), ['23{fees,insurance,pension}'.replace('fees,insurance,pension', 'insurance,pension,fees')]);
});

test('areas 7 and 8: doubling needs a child under 18; moving is never refused; withdrawal from child savings for whom (also kids), with the short facts; the full checks', { skip }, () => {
  const kids = (minor, adult) => F.countValue(C.questions.find((q) => q.id === 'fkids'), { minor, adult });
  let r = run('child-savings', [['f7', ['double']], ['fkids', kids(0, 2)]]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /מקצבת הילדים/);
  r = run('child-savings', [['f7', ['move']], ['fkids', kids(0, 1)]]); assert.deepEqual(keys(r), ['11']);
  r = run('child-savings', [['f7', ['withdraw']], ['fcwho', ['me', 'kids']], ['fkids', kids(0, 3)]]); assert.deepEqual(keys(r), ['12[me+kids]{child}']);
  assert.match(C.questions.find((q) => q.id === 'fcwho').info.lines.join(' '), /באישור ההורה/); assert.match(C.questions.find((q) => q.id === 'fcwho').info.lines.join(' '), /ללא עלות/);
  r = run('child-savings', [['f7', ['all']], ['fkids', kids(2, 0)], ['f7state', ['noadd', 'unchecked']]]); assert.deepEqual(keys(r), ['10', '11']);
  assert.equal(F.validate(C, Object.assign({}, r.a, { f7state: ['adds', 'noadd'] }), area('child-savings')), false, 'no contradictions');
  r = run('withdrawals', [['f8', ['his']], ['f8w_his', 'both']]); assert.deepEqual(keys(r), ['12[me+sp]{his}']);
  r = run('withdrawals', [['f8', ['all']], ['f8interest', ['no']]]); assert.deepEqual(keys(r), []); assert.match(r.none.text, /אינכם מתכננים למשוך/);
  r = run('withdrawals', [['f8', ['all']], ['f8interest', ['gem']], ['f8w_igem', 'me']]); assert.deepEqual(keys(r), ['12[me]{gem}'], 'only on expressed interest (8-3)');
});

test('the family questionnaire: on 4,000 random walks the results are those of before, except the two rules approved explicitly (h3, 2-g)', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(path.join(dir, 'family-content-before-focus.json'), 'utf8')), v = all();
  let seed = 11; const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
  let differ = 0;
  for (let w = 0; w < 4000; w++) {
    let a = {}, steps = 0, q;
    while ((q = F.next(before, a, v)) && steps++ < 60) { const o = q.options[rnd(q.options.length)]; a[q.id] = q.type === 'count' ? F.countValue(q, { minor: rnd(4), adult: rnd(3) }) : q.multi ? [o.id] : o.id; a = F.prune(before, a, v); }
    const was = F.evaluate(before, a, v).offers.filter((o) => !['1', '5'].includes(o.key)), now = F.evaluate(C, F.prune(C, a, v), v).offers.filter((o) => !['1', '5'].includes(o.key));
    assert.deepEqual(now, was, 'walk ' + w); if (JSON.stringify(F.evaluate(before, a, v).offers) !== JSON.stringify(F.evaluate(C, F.prune(C, a, v), v).offers)) differ++;
  }
  assert.ok(differ > 0, 'h3 and 2-g do change some results (1 and 5 only)');
});

// The independent audit of 17.12 against the mapping table, and its fixes
test('audit 17.12: 5 in area 1 says "self-employed now" to who is self-employed now, and "in the past" only to who was', { skip }, () => {
  const ALL = C.questions.find((q) => q.id === 'f1').options.find((o) => o.exclusive || /מקיפה/.test(o.label)).id, v = area('tax-refunds');
  const why = (a) => (F.evaluate(C, Object.assign({ f1: [ALL], f1w_all: 'me' }, a), v).offers.find((o) => o.key === '5') || {}).reason;
  assert.match(why({ fwork: ['both'] }), /יש עבודה כעצמאי/); assert.match(why({ fwork: ['self'], fhist: ['emp'] }), /יש עבודה כעצמאי/); assert.match(why({ fwork: ['emp'], fhist: ['self'] }), /בשש השנים האחרונות/);
});
test('audit 17.12: the names in a focused area (6, 7, 24), the explanation in area 7, and area 3 asks for whom, then work, then events', { skip }, () => {
  const t = (k) => C.offers.find((o) => o.key === k).focusTitle;
  assert.deepEqual([t('6'), t('7'), t('24')], ['פתיחת אזור אישי למס הכנסה', 'פתיחת אזור אישי בביטוח לאומי', 'פתיחת אזור אישי ממשלתי במערכת ההזדהות הלאומית']);
  assert.equal(C.questions.find((q) => q.id === 'f7').info.title, 'מאיפה מגיע הכסף, ולמה זה כדאי?');
  const ALL = C.questions.find((q) => q.id === 'f3').options.find((o) => o.exclusive || /מקיפה/.test(o.label)).id;
  assert.deepEqual(F.visible(C, { f3: [ALL], f3w_all: 'both' }, area('national-insurance')).map((q) => q.id), ['f3', 'f3w_all', 'fwork', 'fspwork', 'f3events']);
});

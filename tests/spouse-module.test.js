'use strict';
// The SPOUSE MODULE of the extended check (short form: the spouse's tax-refund check and the employer pension line in the spouse's current payslip).
// Content only: the engine is untouched. The route carries the one profile question, the derived fact, the classification, the sensitivity marks and the unverified entry;
// the private V6 file carries the questions and rules (scripts/add-spouse-module.js). Run with the V6 file present: without it the V6 tests are skipped, never faked.
//
// Scope the owner set (2026-12-07): employed couple, single earner, single parent and reserve duty are covered below; self-employed spouses are NOT part of this module;
// no card may appear twice for one person; rules no one has read stay unverified (1.1: the two work-grant cards) and the deep check stays OFF (approved: false).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const E = require('../kaspchem/assets/engine.js');
const L = require('../kaspchem/assets/engine-deep-lint.js');
const S = require('../kaspchem/assets/station.js');
const SPM = require('../scripts/add-spouse-module.js');

const root = path.join(__dirname, '..');
const NOTES = require('../netlify/functions/_kaspchem/route-notes.json');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const ROUTE = read(path.join(root, 'kaspchem', 'content', 'routes.json')).topics.find((t) => t.id === 'deep');
const TEN = read(path.join(root, 'kaspchem', 'content', 'topics.json')).topics;
const V6F = path.join(root, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const SKIP_V6 = fs.existsSync(V6F) ? false : 'V6 draft not available in this checkout (the private research folder is not linked)';
const V6 = SKIP_V6 ? null : read(V6F).topics;
const TAX_EVENTS = ['jobs', 'gap', 'retire', 'family', 'newstat', 'pay'];
const SP_Q = ['tax-refunds.kind_sp', 'tax-refunds.events_sp', 'tax-refunds.letters_sp', 'payslip-rights.emp_sp', 'payslip-rights.sen_sp', 'payslip-rights.slip_sp', 'payslip-rights.lines_sp'];
const SP_ASKED = ['tax-refunds.events_sp', 'tax-refunds.letters_sp', 'payslip-rights.sen_sp', 'payslip-rights.slip_sp', 'payslip-rights.lines_sp'];   // kind_sp and emp_sp are derived, never asked

// ---------- helpers ----------
const cfgOf = (route, topics) => E.buildDeep(clone(route), clone(topics));
function walk(cfg, given) {   // answers the given ones, the rest by a calm default; returns { asked, ans, res }
  const ans = {}, asked = []; let q, n = 0;
  while ((q = E.deepNext(cfg, ans))) {
    const g = given[q.id];
    if (g !== undefined) ans[q.id] = g;
    else { const o = q.options.map((x) => x.id), pick = ['none', 'no', 'never', 'ok', 'nosav', 'unk'].find((x) => o.includes(x)) || o[o.length - 1]; ans[q.id] = q.multi ? [pick] : pick; }
    asked.push(q.id); if (++n > 300) throw new Error('no termination');
  }
  return { asked, ans, res: E.evaluateDeep(cfg, ans) };
}
const BASE = { 'profile.home': 'renter', 'profile.mortgage': 'no', 'profile.worknow': 'employee', 'profile.workhist': ['emp'], 'profile.family': ['none'],
  'tax-refunds.events': ['none'], 'payslip-rights.sen': 's2', 'payslip-rights.slip': 'all', 'payslip-rights.lines': ['bal'], 'payslip-rights.hours': ['none'], 'household.homeins': 'new' };
const WIFE = { 'profile.spouseworks': 'now', 'tax-refunds.events_sp': ['jobs'], 'tax-refunds.letters_sp': 'never', 'payslip-rights.sen_sp': 's2', 'payslip-rights.slip_sp': 'all', 'payslip-rights.lines_sp': ['bal'] };
const RES_SPOUSE = { 'profile.family': ['reserve'], 'profile.who_reserve': ['spouse'], 'tax-refunds.kind@spouse': ['emp'], 'tax-refunds.letters@spouse': 'never' };
const run = (cfg, over) => walk(cfg, Object.assign({}, BASE, over));
const ids = (list) => list.map((f) => f.id).sort();
const spAsked = (r) => r.asked.filter((x) => /_sp$|spouseworks/.test(x));

// =====================================================================================================================================================================
test('route: the one profile question, the derived fact, classification, sensitivity marks, the unverified list, the claim lane; the wording is approved and the longest path limit stays 90', () => {
  const pq = ROUTE.profile.questions.find((q) => q.id === 'spouseworks');
  // 1.1: an avrech with no salary in those years is an answer of its own, and there is the skip link
  assert.deepEqual(pq.options.map((o) => o.id), ['kollel', 'now', 'past', 'other', 'skip']);
  assert.ok(pq.options[4].skip && pq.options[4].unknown);
  assert.equal(ROUTE.profile.questions.findIndex((q) => q.id === 'spouseworks'), ROUTE.profile.questions.findIndex((q) => q.id === 'workhist') + 1, 'asked right after the respondent\'s own work history');
  // the self-employed spouse is out of this module, and the user is told so, plainly, before answering; so is what is and is not checked for the spouse
  assert.match(pq.help, /בן\/בת זוג עצמאי\/ת אינו נבדק בשלב זה/);
  assert.match(pq.help, /רק החזר מס ושורת הפנסיה בתלוש/);
  assert.match(pq.help, /אם אין בן\/בת זוג, בחרו ״אחר״/);
  assert.match(pq.options.find((o) => o.id === 'other').label, /עצמאי\/ת/);
  const f = ROUTE.facts.find((x) => x.id === 'f-spouse-work');
  assert.equal(f.from, 'profile.spouseworks');
  assert.deepEqual(Object.keys(f.map).sort(), ['kollel', 'now', 'other', 'past', 'skip']);
  assert.deepEqual(f.map.kollel, f.map.other); assert.deepEqual(f.map.skip, f.map.other);
  assert.deepEqual(f.map.now, { 'tax-refunds.kind_sp': ['emp'], 'payslip-rights.emp_sp': 'now' });
  assert.deepEqual(f.map.other, { 'tax-refunds.kind_sp': ['none'], 'payslip-rights.emp_sp': 'other' });
  ['tax-refunds.tx-jobs-sp', 'payslip-rights.ps-pen-sp'].forEach((id) => assert.equal(ROUTE.persons.classes[id].class, 'other-person', id));
  SP_ASKED.forEach((id) => assert.ok(ROUTE.tune[id] && ROUTE.tune[id].sensitive && ROUTE.tune[id].sensitive.why.length > 10, id + ' is marked sensitive (it is about another person)'));
  // 1.1: the spouse tax card was read against the tax guide and its wording fixed, so neither spouse card is flagged
  assert.ok(!ROUTE.unverified.some((u) => /-sp$/.test(u.id)) && !NOTES.unverified['tax-refunds.tx-jobs-sp']);
  assert.ok(ROUTE.lanes.claim.includes('tax-refunds.tx-jobs-sp') && !ROUTE.lanes.claim.includes('payslip-rights.ps-pen-sp'));
  assert.equal(ROUTE.approved, true, 'the owner approved the wording on 2026-12-11; the admin setting still decides whether it is shown');
  assert.equal(ROUTE.maxPath, 90, 'the longest path limit is unchanged');
  assert.equal(ROUTE.gates.length, 1, 'no gate was added or changed');
});

test('V6: the module is in the file, every item is about the spouse and deep-only, nothing but the module differs from the standalone topics, and add + strip is exactly reversible', { skip: SKIP_V6 }, () => {
  const items = []; V6.forEach((t) => { t.questions.concat(t.rules).forEach((o) => { if (SPM.isSpouseItem(o)) items.push(t.id + '.' + o.id); }); });
  assert.deepEqual(items.sort(), ['payslip-rights.emp_sp', 'payslip-rights.lines_sp', 'payslip-rights.ps-pen-sp', 'payslip-rights.sen_sp', 'payslip-rights.slip_sp', 'tax-refunds.events_sp', 'tax-refunds.kind_sp', 'tax-refunds.letters_sp', 'tax-refunds.tx-jobs-sp'].sort(),
    'this V6 file does not carry the spouse module: run node scripts/add-spouse-module.js on it');
  V6.forEach((t) => t.questions.concat(t.rules).forEach((o) => { if (/_sp$|-sp$/.test(o.id)) { assert.equal(o.subject, 'spouse', o.id); assert.equal(o.deepOnly, true, o.id); } else assert.ok(!o.deepOnly, o.id + ' is not deep-only'); }));
  // payslip questions about the spouse are not hidden by the respondent's own payslip gate; the tax ones can be hidden by the reserve rule below
  V6.find((t) => t.id === 'payslip-rights').questions.filter((q) => /_sp$/.test(q.id)).forEach((q) => assert.equal(q.noGate, true, q.id));
  // reversible
  const again = read(V6F), withMod = JSON.stringify(SPM.addModule(clone(again)), null, 2);   // the whole file, not only its topics
  assert.equal(withMod, JSON.stringify(SPM.addModule(SPM.addModule(clone(again))), null, 2), 'adding twice gives the same file');
  const stripped = JSON.stringify(SPM.stripModule(JSON.parse(withMod)), null, 2);
  const snap = read(path.join(__dirname, 'fixtures', 'golden', 'v6-draft.json'));
  assert.equal(require('crypto').createHash('sha256').update(stripped).digest('hex'), snap.contentSha256, 'stripping the module gives exactly the V6 file that was recorded before it existed');
});

test('V6: the route builds with no part skipped except the three old "v1" facts, nothing missing, lint clean, longest path within 90 and only a few steps longer than before', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6);
  assert.equal(cfg.unavailable, false); assert.deepEqual(cfg.requiresMissing, []);
  assert.deepEqual(cfg.skipped.map((s) => s.id).sort(), ['f-home-v1', 'f-work-ni-v1', 'f-work-payslip-v1'], 'the same three skipped facts as before (they belong to the older published content)');
  SP_Q.concat(['profile.spouseworks']).forEach((id) => assert.ok(cfg.questions.find((q) => q.id === id), id + ' exists'));
  assert.deepEqual(cfg.derive.find((d) => d.id === 'f-spouse-work').targets.sort(), ['payslip-rights.emp_sp', 'tax-refunds.kind_sp']);
  const lint = L.lintDeep(clone(ROUTE), clone(V6), { noStats: true });
  assert.deepEqual(lint.errors, []);
  const st = L.pathStats(cfg, 50, 1, undefined, ROUTE), old = cfgOf(withoutModule(ROUTE), SPM.stripModule(clone({ topics: V6 })).topics), so = L.pathStats(old, 50, 1, undefined, withoutModule(ROUTE));
  assert.ok(st.exactMax <= 90, 'longest path ' + st.exactMax);
  assert.ok(st.exactMax - so.exactMax <= 6, 'longest path grew from ' + so.exactMax + ' to ' + st.exactMax);
  console.log('   longest path ' + so.exactMax + ' -> ' + st.exactMax + ' (limit 90); shortest ' + so.exactMin + ' -> ' + st.exactMin);
});

// ---------- the scenarios ----------
test('employed couple: the spouse gets both cards, labelled, neither marked unverified, personal at the stand; 5 questions on top of the profile one', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6), r = run(cfg, WIFE);
  assert.deepEqual(spAsked(r), ['profile.spouseworks'].concat(SP_ASKED));
  const tx = r.res.high.find((f) => f.id === 'tax-refunds.tx-jobs-sp'), pen = r.res.high.find((f) => f.id === 'payslip-rights.ps-pen-sp');
  assert.ok(tx && pen);
  [tx, pen].forEach((f) => { assert.equal(f.subject, 'spouse'); assert.equal(f.subjectLabel, 'בן/בת הזוג'); assert.ok(S.cardSensitive(cfg, f), f.id + ' is personal at the stand (hidden on the shared screen)'); });
  assert.ok(!tx.unverified && !pen.unverified);
  assert.ok(tx.title.startsWith('כדאי לבדוק') && pen.title.startsWith('כדאי לבדוק') && (tx.title + pen.title).includes('בן/בת הזוג'), 'the cards start with the approved phrase and name the spouse');   // the full titles are private wording (docs/research), not repeated in this public file
  assert.match(tx.why, /תיק מס אחד/);
  // the respondent's own cards are exactly what they were (the respondent's own payslip answers give their own pension card)
  assert.deepEqual(ids(r.res.high.filter((f) => !f.subject || f.subject === 'me')), ['payslip-rights.ps-pen']);
  // the cards of the two people are separate, never merged into one
  assert.equal(new Set(r.res.high.map((f) => f.id)).size, r.res.high.length);
});

test('employed couple, other answers: a filed refund removes the tax card, a pension line removes the pension card; a spouse who stopped working keeps only the tax check', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6);
  const filed = run(cfg, Object.assign({}, WIFE, { 'tax-refunds.letters_sp': 'all', 'payslip-rights.lines_sp': ['pen'] }));
  assert.ok(!filed.res.high.some((f) => f.subject === 'spouse'), 'nothing for the spouse when every year was filed and the pension line is there');
  const past = run(cfg, { 'profile.spouseworks': 'past', 'tax-refunds.events_sp': ['gap'], 'tax-refunds.letters_sp': 'some' });
  assert.deepEqual(spAsked(past), ['profile.spouseworks', 'tax-refunds.events_sp', 'tax-refunds.letters_sp'], 'a past employee is asked about the tax years only: no payslip question can change a card');
  assert.deepEqual(ids(past.res.high.filter((f) => f.subject === 'spouse')), ['tax-refunds.tx-jobs-sp']);
  ['sen_sp', 'slip_sp', 'lines_sp'].forEach((q) => assert.ok(!past.asked.includes('payslip-rights.' + q), q));
  ['gap', 'newstat', 'family', 'retire', 'pay', 'jobs'].forEach((ev) => assert.ok(ids(run(cfg, Object.assign({}, WIFE, { 'tax-refunds.events_sp': [ev], 'payslip-rights.lines_sp': ['pen'] })).res.high).includes('tax-refunds.tx-jobs-sp'), 'event ' + ev + ' gives the tax card'));
  const none = run(cfg, Object.assign({}, WIFE, { 'tax-refunds.events_sp': ['none'], 'payslip-rights.lines_sp': ['pen'] }));
  assert.ok(!none.asked.includes('tax-refunds.letters_sp') && !none.res.high.some((f) => f.subject === 'spouse'));
});

test('single earner and single parent: the spouse question is the only addition (+1), nothing is asked or shown about a spouse, and the parent\'s own cards are untouched', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6), old = cfgOf(withoutModule(ROUTE), SPM.stripModule(clone({ topics: V6 })).topics);
  const single = { 'profile.spouseworks': 'other' };
  const parent = { 'profile.family': ['kids'], 'tax-refunds.grantfam': ['single'], 'tax-refunds.grantyrs': ['y24', 'y25'], 'tax-refunds.inc': 'i2', 'tax-refunds.todyr': ['none'], 'profile.spouseworks': 'other' };
  [['single earner', single], ['single parent', parent]].forEach(([name, over]) => {
    const r = run(cfg, over), o = walk(old, Object.assign({}, BASE, Object.keys(over).reduce((a, k) => (k === 'profile.spouseworks' ? a : Object.assign(a, { [k]: over[k] })), {})));
    assert.equal(r.asked.length, o.asked.length + 1, name + ': exactly one more question');
    assert.deepEqual(spAsked(r), ['profile.spouseworks'], name);
    assert.ok(!r.res.high.concat(r.res.missing).some((f) => f.subject === 'spouse'), name + ': nothing about a spouse');
    assert.deepEqual(ids(r.res.high), ids(o.res.high), name + ': the same cards as without the module'); assert.deepEqual(ids(r.res.missing), ids(o.res.missing), name + ': the same missing-information cards');
  });
  // the single parent still gets the work grants (the family part is untouched)
  assert.ok(ids(run(cfg, parent).res.high).includes('tax-refunds.tx-grant-2024'));
});

test('a self-employed spouse is NOT part of this module: choosing "other" asks nothing and shows nothing about the spouse, even if the respondent would tick events', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6), r = run(cfg, { 'profile.spouseworks': 'other', 'tax-refunds.events_sp': ['jobs'], 'tax-refunds.letters_sp': 'never' });
  assert.deepEqual(spAsked(r), ['profile.spouseworks']);
  assert.ok(!('tax-refunds.events_sp' in r.ans), 'a stale answer about the spouse is dropped, not used');
  assert.ok(!r.res.high.concat(r.res.missing).some((f) => f.subject === 'spouse'));
  // and the help of the question says so, in words
  assert.match(cfg.questions.find((q) => q.id === 'profile.spouseworks').help, /עצמאי\/ת אינו נבדק/);
});

test('the spouse module does not depend on the respondent\'s own work: a self-employed or retired respondent with an employed spouse still gets the spouse cards', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6);
  [{ 'profile.worknow': 'self', 'profile.workhist': ['self'] }, { 'profile.worknow': 'retired', 'profile.workhist': ['none'] }].forEach((resp) => {
    const r = run(cfg, Object.assign({}, WIFE, resp));
    assert.deepEqual(ids(r.res.high.filter((f) => f.subject === 'spouse')), ['payslip-rights.ps-pen-sp', 'tax-refunds.tx-jobs-sp'], JSON.stringify(resp));
    assert.ok(r.asked.includes('payslip-rights.sen_sp'), 'the topic gate on the respondent\'s status does not hide the spouse\'s payslip questions');
  });
});

// ---------- reserve duty: no second tax card, no second question ----------
test('reserve duty of the SPOUSE: the reserve group raises the spouse\'s tax card, the module stays out of the tax part (no events_sp, no letters_sp, no second card); the pension line is separate and stays', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6);
  const one = run(cfg, Object.assign({}, WIFE, RES_SPOUSE)), two = run(cfg, Object.assign({}, WIFE, RES_SPOUSE, { 'tax-refunds.events_sp': ['jobs', 'gap', 'family'] }));   // "two": other tax events too (the rare double case)
  [one, two].forEach((r, i) => {
    const sp = r.res.high.filter((f) => f.subject === 'spouse');
    assert.deepEqual(ids(sp.filter((f) => f.base.indexOf('tx-jobs') !== -1)), ['tax-refunds.tx-jobs@spouse'], (i ? 'double case' : 'reserve only') + ': ONE tax card for the spouse, the one of the reserve group');
    assert.ok(!r.asked.includes('tax-refunds.events_sp') && !r.asked.includes('tax-refunds.letters_sp'), 'the filing question about the spouse is not asked twice');
    assert.ok(r.asked.includes('tax-refunds.letters@spouse'));
    assert.ok(sp.some((f) => f.id === 'payslip-rights.ps-pen-sp'), 'the pension line check is a different check and stays');
  });
  // only the respondent served: the module applies as usual; both served: the spouse is covered by the group
  assert.ok(ids(run(cfg, Object.assign({}, WIFE, { 'profile.family': ['reserve'], 'profile.who_reserve': ['me'] })).res.high).includes('tax-refunds.tx-jobs-sp'));
  const both = run(cfg, Object.assign({}, WIFE, RES_SPOUSE, { 'profile.who_reserve': ['me', 'spouse'] }));
  assert.ok(!both.res.high.some((f) => f.id === 'tax-refunds.tx-jobs-sp') && both.res.high.some((f) => f.id === 'tax-refunds.tx-jobs@spouse'));
  // "prefer not to answer" about who served: the module still covers an employed spouse; the group's own spouse card is open (missing), never a second HIGH card
  const pna = run(cfg, Object.assign({}, WIFE, { 'profile.family': ['reserve'], 'profile.who_reserve': ['pna'] }));
  assert.ok(pna.res.high.some((f) => f.id === 'tax-refunds.tx-jobs-sp') && !pna.res.high.some((f) => f.id === 'tax-refunds.tx-jobs@spouse'));
});

// ---------- properties over many sampled paths ----------
function drawPath(cfg, rand, pUnknown) {
  const ans = {}; let q, n = 0;
  while ((q = E.deepNext(cfg, ans))) {
    const unk = q.options.filter((o) => o.unknown), plain = q.options.filter((o) => !o.unknown);
    if (unk.length && rand() < pUnknown) ans[q.id] = q.multi ? [unk.filter((o) => o.exclusive).concat(unk)[0].id] : unk[Math.floor(rand() * unk.length)].id;
    else if (!q.multi) ans[q.id] = plain[Math.floor(rand() * plain.length)].id;
    else { const c = plain.filter((o) => !o.exclusive && rand() < 0.35).map((o) => o.id), ex = plain.filter((o) => o.exclusive); ans[q.id] = c.length ? c : [(ex.length ? ex : plain)[0].id]; }
    if (++n > 400) throw new Error('no termination');
  }
  return ans;
}
const has = (m, id, vals) => [].concat(m[id] || []).some((x) => vals.indexOf(x) !== -1);

test('property (4000 sampled paths, no unknown answer): the spouse cards are high exactly when their conditions hold on the answers; never two tax cards for one person; nothing for a spouse who is not an employee; the module never asks twice', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6), rand = L.rng(20261207);
  let withSpouse = 0, taxCards = 0, penCards = 0, reserveCovered = 0;
  for (let i = 0; i < 4000; i++) {
    const ans = drawPath(cfg, rand, 0), e = E.deepEffective(cfg, ans), r = E.evaluateDeep(cfg, ans), m = e.merged;
    assert.ok(E.deepValidate(cfg, ans));
    const tx = has(m, 'tax-refunds.kind_sp', ['emp']) && has(m, 'tax-refunds.events_sp', TAX_EVENTS) && has(m, 'tax-refunds.letters_sp', ['some', 'never']);
    const pen = has(m, 'payslip-rights.emp_sp', ['now']) && has(m, 'payslip-rights.sen_sp', ['s0p', 's1', 's2']) && has(m, 'payslip-rights.slip_sp', ['all', 'some']) && !has(m, 'payslip-rights.lines_sp', ['pen', 'unk']);
    const high = ids(r.high);
    assert.equal(high.includes('tax-refunds.tx-jobs-sp'), tx, 'path ' + i + ': tx-jobs-sp'); assert.equal(high.includes('payslip-rights.ps-pen-sp'), pen, 'path ' + i + ': ps-pen-sp');
    const sw = ans['profile.spouseworks'];
    if (sw === 'other') assert.equal(Object.keys(ans).filter((k) => /_sp$/.test(k)).length, 0, 'path ' + i + ': nothing is asked about a spouse who is not an employee');
    if (sw !== 'now') assert.ok(!high.includes('payslip-rights.ps-pen-sp'));
    if (sw === 'other') assert.ok(!high.includes('tax-refunds.tx-jobs-sp'));
    // one tax card per person: the spouse's tax cards are the reserve group's or the module's, never both, and the module's questions are not asked when the group asked about the spouse as an employee
    const spTax = r.high.filter((f) => f.subject === 'spouse' && /tx-jobs/.test(f.id));
    assert.ok(spTax.length <= 1, 'path ' + i + ': two tax cards for the spouse: ' + ids(spTax));
    if (has(m, 'tax-refunds.kind@spouse', ['emp'])) { reserveCovered++; assert.ok(!e.visible['tax-refunds.events_sp'] && !e.visible['tax-refunds.letters_sp'], 'path ' + i + ': the filing question is asked twice'); }
    // every card id appears once
    assert.equal(new Set(r.high.map((f) => f.id)).size, r.high.length);
    if (sw === 'now' || sw === 'past') withSpouse++; if (tx) taxCards++; if (pen) penCards++;
  }
  assert.ok(withSpouse > 1500 && taxCards > 200 && penCards > 100 && reserveCovered > 20, `coverage: spouse paths ${withSpouse}, tax ${taxCards}, pension ${penCards}, reserve-covered ${reserveCovered}`);
  console.log('   4000 paths: ' + withSpouse + ' with an employed or past-employed spouse, ' + taxCards + ' tax cards, ' + penCards + ' pension cards, ' + reserveCovered + ' covered by the reserve group; no duplicate on any path');
});

test('unknown answers: "prefer not to answer" about the spouse is unknown (never "no"): the card is open (missing information that names the question), never high; and a declined profile question gives nothing', { skip: SKIP_V6 }, () => {
  const cfg = cfgOf(ROUTE, V6);
  const a = run(cfg, Object.assign({}, WIFE, { 'tax-refunds.events_sp': ['pna'] }));
  assert.ok(!a.res.high.some((f) => f.id === 'tax-refunds.tx-jobs-sp'));
  const m = a.res.missing.find((f) => f.id === 'tax-refunds.tx-jobs-sp'); assert.ok(m && m.missing.some((x) => x.id === 'tax-refunds.events_sp' && x.sensitive));
  const b = run(cfg, Object.assign({}, WIFE, { 'payslip-rights.lines_sp': ['unk'] }));
  assert.ok(!b.res.high.some((f) => f.id === 'payslip-rights.ps-pen-sp'), 'a payslip the respondent cannot read is not "no pension line"');
  const rand = L.rng(77);   // sampled, with unknowns: a spouse card is never high unless the conditions hold on KNOWN answers, and open cards always name a question
  for (let i = 0; i < 1500; i++) {
    const ans = drawPath(cfg, rand, 0.25), r = E.evaluateDeep(cfg, ans);
    r.high.filter((f) => f.subject === 'spouse').forEach((f) => assert.ok(!f.missing));
    r.missing.filter((f) => f.subject === 'spouse').forEach((f) => assert.ok(f.missing.length > 0));
  }
});

test('nothing that was there before changes: for 1500 sampled answer sets drawn on the composition WITHOUT the module, adding the module (spouse = "other") gives the same cards and the same missing-information cards', { skip: SKIP_V6 }, () => {
  const oldCfg = cfgOf(withoutModule(ROUTE), SPM.stripModule(clone({ topics: V6 })).topics), newCfg = cfgOf(ROUTE, V6), rand = L.rng(5150);
  for (let i = 0; i < 1500; i++) {
    const ans = drawPath(oldCfg, rand, 0.15), neu = Object.assign({}, ans, { 'profile.spouseworks': 'other' });
    assert.ok(E.deepValidate(newCfg, neu), 'path ' + i + ': an old path is still a valid path (plus the one new answer)');
    const o = E.evaluateDeep(oldCfg, ans), n = E.evaluateDeep(newCfg, neu);
    assert.deepEqual(ids(n.high), ids(o.high), 'path ' + i + ': high'); assert.deepEqual(ids(n.missing), ids(o.missing), 'path ' + i + ': missing');
    assert.deepEqual(n.outcome, o.outcome);
  }
});

// ---------- the module is absent when its content is absent; texts ----------
test('against the published ten (no V6): the route is not available as before, and in the test-only reduced mode the spouse question is simply not asked (no crash, no change)', () => {
  assert.equal(E.buildDeep(ROUTE, TEN).unavailable, true);
  const red = E.buildDeep(Object.assign({}, ROUTE, { requires: [] }), TEN);
  assert.ok(!red.questions.some((q) => q.id === 'profile.spouseworks'), 'a profile question nothing uses is not asked');
  assert.ok(red.skipped.some((s) => s.kind === 'fact' && s.id === 'f-spouse-work'));
});

test('wording: the new questions, answers, cards and route texts promise nothing (no entitlement, no approval, no time), cards start with "כדאי לבדוק", and the spouse is named', { skip: SKIP_V6 }, () => {
  const FORBID = /מגיע(ים|ות)? לכם|(?<![א-ת])(זכאים|זכאית|זכאי|זכאות)(?![א-ת])|(?<![א-ת])(מאושר|אושר)(?![א-ת])|זכיתם|הוענק|בוודאות|בטוח שיש|מובטח|תקבלו/, MINUTES = /(?<![א-ת])(דקות|דקה|שעה|שעות|שניות)(?![א-ת])/;
  const texts = [];
  const pq = ROUTE.profile.questions.find((q) => q.id === 'spouseworks'); texts.push(pq.text, pq.help); pq.options.forEach((o) => texts.push(o.label));
  SP_ASKED.concat(['tax-refunds.tx-jobs-sp']).forEach((id) => { if (ROUTE.tune[id]) texts.push(ROUTE.tune[id].sensitive.why); });
  texts.push(NOTES.classes['tax-refunds.tx-jobs-sp'], NOTES.classes['payslip-rights.ps-pen-sp']);
  V6.forEach((t) => { t.questions.filter((q) => /_sp$/.test(q.id)).forEach((q) => { texts.push(q.text, q.help || ''); q.options.forEach((o) => texts.push(o.label)); });
    t.rules.filter((r) => /-sp$/.test(r.id)).forEach((r) => { assert.match(r.finding.title, /^כדאי לבדוק/); assert.match(r.finding.title, /בן\/בת הזוג/); texts.push(r.finding.title, r.finding.step, r.finding.refer); if (r.id === 'tx-jobs-sp') texts.push(r.finding.why); }); });
  assert.ok(texts.length > 40);
  assert.deepEqual(texts.filter((s) => FORBID.test(s) || MINUTES.test(s)), []);
  // the pension card's "why" repeats the approved card's own sentence (it names who is "זכאי" to employer contributions, as the official page does); it is the same sentence as ps-pen's
  const ps = V6.find((t) => t.id === 'payslip-rights'), why = ps.rules.find((r) => r.id === 'ps-pen').finding.why, whySp = ps.rules.find((r) => r.id === 'ps-pen-sp').finding.why;
  assert.ok(whySp.indexOf('מי שכבר היה מבוטח בפנסיה כשהתחיל לעבוד זכאי להפרשות מהיום הראשון') !== -1 && why.indexOf('מי שכבר היה מבוטח בפנסיה כשהתחיל לעבוד זכאי להפרשות מהיום הראשון') !== -1);
});

test('legal content is the approved content: the two spouse rules have the same official links and referral text as the rules they copy, and the same conditions on the same facts (reserve and the spouse\'s own id aside)', { skip: SKIP_V6 }, () => {
  [['tax-refunds', 'tx-jobs'], ['payslip-rights', 'ps-pen']].forEach(([tid, rid]) => {
    const t = V6.find((x) => x.id === tid), a = t.rules.find((r) => r.id === rid), b = t.rules.find((r) => r.id === rid + '-sp');
    assert.deepEqual(b.finding.official, a.finding.official); assert.deepEqual(b.finding.officialMore, a.finding.officialMore); assert.equal(b.finding.refer, a.finding.refer);
    assert.equal(b.serviceTag, a.serviceTag); assert.equal(b.basis, a.basis); assert.deepEqual(b.source, a.source);
    // the condition, with the spouse ids put back and the reserve option put back, is the original condition
    const back = JSON.stringify(b.when).replace(/(kind|events|letters|emp|sen|slip|lines)_sp/g, '$1').replace('"jobs","gap","retire","family","newstat","pay"', '"jobs","gap","reserve","retire","family","newstat","pay"');
    assert.equal(back, JSON.stringify(a.when), rid);
  });
});

// the composition WITHOUT the module, reconstructed from the route (used by the tests above)
function withoutModule(route) {
  const r = clone(route);
  r.profile.questions = r.profile.questions.filter((q) => q.id !== 'spouseworks');
  r.facts = r.facts.filter((f) => f.id !== 'f-spouse-work');
  SP_ASKED.forEach((k) => { delete r.tune[k]; });
  r.unverified = r.unverified.filter((u) => u.id !== 'tax-refunds.tx-jobs-sp');
  delete r.persons.classes['tax-refunds.tx-jobs-sp']; delete r.persons.classes['payslip-rights.ps-pen-sp'];
  r.lanes.claim = r.lanes.claim.filter((id) => id !== 'tax-refunds.tx-jobs-sp');
  return r;
}

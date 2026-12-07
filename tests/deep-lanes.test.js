'use strict';
// The result screen of the extended check as a view: domain map, four lanes, "why it came up". The pure parts, proven in node. The screen itself is in tests/e2e/deep-results.spec.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const L = require('../kaspchem/assets/deep-lanes.js');
const E = require('../kaspchem/assets/engine.js');
const ROUTE = require('../kaspchem/content/routes.json').topics.find((t) => t.kind === 'deep');
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const SKIP_V6 = fs.existsSync(V6F) ? false : 'V6 draft not available in this checkout (the private research folder is not linked)';
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const card = (o) => Object.assign({ id: 'x.y', base: 'x.y', topicId: 'x', title: 'T' }, o);
const OFF = { url: 'https://www.gov.il/x', label: 'L' };
const PRICES = [{ id: 7, topic: 'x', label: 'S', price: 100, provider: 'P' }];

test('a card is "alone" only with an official https address; "claim" only when the route lists it; per-person copies follow their base rule', () => {
  const o = { claim: L.claimSet({ lanes: { claim: ['x.y'] } }) };
  assert.equal(L.tagsOf(card({ official: OFF }), o).alone, true);
  assert.equal(L.tagsOf(card({ official: { url: 'http://insecure.example/' } }), o).alone, false);
  assert.equal(L.tagsOf(card({}), o).alone, false);
  assert.equal(L.tagsOf(card({}), o).claim, true);
  assert.equal(L.tagsOf(card({ id: 'x.y@spouse', base: 'x.y' }), o).claim, true, 'a copy for another person is the same kind of card');
  assert.equal(L.tagsOf(card({ id: 'x.z', base: 'x.z' }), o).claim, false);
  const folded = { group: 'g', topicId: 'x', title: 'G', parts: [card({ id: 'x.a', base: 'x.a' }), card({ id: 'x.y', base: 'x.y', official: OFF })] };
  const t = L.tagsOf(folded, o); assert.equal(t.alone, true); assert.equal(t.claim, true);
  assert.deepEqual(L.laneList({ alone: true, claim: false, pro: true }), ['all', 'alone', 'pro']);
});

test('the professional lane exists only when the gate is open AND the topic has a real public price AND the card has a service tag AND it is not the shared stand screen', () => {
  const c = card({ serviceTag: 'pension-review' });
  const open = { proOpen: true, prices: PRICES, station: false };
  assert.equal(L.tagsOf(c, open).pro, true);
  assert.equal(L.tagsOf(c, Object.assign({}, open, { proOpen: false })).pro, false, 'gate closed: no professional lane');
  assert.equal(L.tagsOf(c, Object.assign({}, open, { proOpen: undefined })).pro, false);
  assert.equal(L.tagsOf(c, Object.assign({}, open, { prices: [] })).pro, false, 'no price: nothing is promised');
  assert.equal(L.tagsOf(c, Object.assign({}, open, { prices: [{ id: 1, topic: 'other' }] })).pro, false, 'a price of another topic does not count');
  assert.equal(L.tagsOf(card({}), open).pro, false, 'no service tag: no professional lane');
  assert.equal(L.tagsOf(c, Object.assign({}, open, { station: true })).pro, false, 'never on the stand');
  assert.equal(L.tagsOf(c, Object.assign({}, open, { proOpen: 'true' })).pro, false, 'only the real boolean opens it');
});

test('the lane bar shows only lanes that have a card; with only "all" there is no bar; counts are per lane', () => {
  const o = { claim: { 'x.b': true }, proOpen: false };
  const cards = [card({ id: 'x.a', base: 'x.a', official: OFF }), card({ id: 'x.b', base: 'x.b' }), card({ id: 'x.c', base: 'x.c', official: OFF })];
  const bar = L.laneBar(cards, o);
  assert.deepEqual(bar.map((b) => b.id + ':' + b.n), ['all:3', 'alone:2', 'claim:1']);
  assert.equal(bar.some((b) => b.id === 'pro'), false, 'no professional lane while no service is active');
  assert.deepEqual(L.laneBar([card({})], { claim: {} }), [], 'nothing to switch between');
  assert.deepEqual(L.laneBar([], {}), []);
});

test('the domain map: a domain appears when the visitor was asked about it or something came up; the chip text is calm and has no score', () => {
  assert.equal(L.tileText({ state: 'none' }), 'לא עלה נושא מיוחד לפי התשובות');
  assert.equal(L.tileText({ state: 'found', nFound: 1, nMissing: 0 }), 'נושא אחד לבדיקה');
  assert.equal(L.tileText({ state: 'found', nFound: 3, nMissing: 1 }), '3 נושאים לבדיקה · חסר מידע');
  assert.equal(L.tileText({ state: 'missing', nFound: 0, nMissing: 2 }), 'חסר מידע');
  for (const d of [{ state: 'none' }, { state: 'found', nFound: 2, nMissing: 0 }, { state: 'missing', nFound: 0, nMissing: 1 }]) assert.doesNotMatch(L.tileText(d), /ציון|אחוז|%|מצב כללי|בסדר/);
});

test('the claim tags in the route are a list of strings, no repeats, each in the form topic.rule', () => {
  const claim = ROUTE.lanes && ROUTE.lanes.claim;
  assert.ok(Array.isArray(claim) && claim.length >= 10);
  assert.equal(new Set(claim).size, claim.length);
  claim.forEach((id) => assert.match(id, /^[a-z-]+\.[a-z0-9-]+$/, id));
  assert.equal(Object.keys(ROUTE.lanes).join(), 'claim', 'only the claim lane is content; alone and pro are derived');
});

test('on the real V6 deep check: every claim tag names a real rule; claim cards are about a request or a claim and have an official address', { skip: SKIP_V6 }, () => {
  const V6 = JSON.parse(fs.readFileSync(V6F, 'utf8')).topics;
  const cfg = E.buildDeep(ROUTE, V6), ids = new Set(cfg.rules.map((r) => r.id)), by = {}; cfg.rules.forEach((r) => { by[r.id] = r; });
  ROUTE.lanes.claim.forEach((id) => {
    assert.ok(ids.has(id), 'a claim tag with no rule: ' + id);
    assert.ok(by[id].finding.official && /^https:\/\//.test(by[id].finding.official.url), 'a claim card needs an official address: ' + id);
  });
});

test('on real V6 paths: every card has a reason made of the visitor\'s own answers; the map matches the result; the lanes only hold real cards', { skip: SKIP_V6 }, () => {
  const V6 = JSON.parse(fs.readFileSync(V6F, 'utf8')).topics;
  const cfg = E.buildDeep(ROUTE, V6), names = {}; V6.forEach((t) => { names[t.id] = t.name; });
  const qById = {}; cfg.questions.forEach((q) => { qById[q.id] = q; });
  let seed = 23; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let cardsSeen = 0, withReason = 0, claimSeen = 0;
  const o = { claim: L.claimSet(ROUTE), proOpen: false, prices: [], station: false };
  for (let run = 0; run < 40; run++) {
    const answers = {};
    for (let i = 0; i < 130; i++) { const q = E.deepNext(cfg, answers); if (!q) break; const ops = q.options.filter((x) => !x.unknown); const p = ops[Math.floor(rnd() * ops.length)]; answers[q.id] = q.multi ? [(ops.filter((x) => !x.exclusive)[0] || p).id] : p.id; }
    const res = E.evaluateDeep(cfg, answers), merged = E.deepEffective(cfg, answers).merged;
    const map = L.domainMap(E, cfg, answers, res, ROUTE.topics, names);
    // the map agrees with the result
    assert.equal(map.reduce((n, d) => n + d.nFound, 0), res.highCards.length, 'every card is counted in exactly one domain');
    assert.equal(map.reduce((n, d) => n + d.nMissing, 0), res.missingCards.length);
    map.forEach((d) => { assert.ok(ROUTE.topics.includes(d.id)); assert.equal(d.state, d.nFound ? 'found' : (d.nMissing ? 'missing' : 'none')); });
    assert.deepEqual(map.map((d) => d.id), ROUTE.topics.filter((id) => map.some((d) => d.id === id)), 'the order of the route');
    // reasons
    res.highCards.forEach((c) => {
      cardsSeen++;
      const reason = L.reasonOf(E, cfg, merged, c);
      assert.ok(reason.length <= 4);
      if (reason.length) withReason++;
      assert.equal(new Set(reason.map((r) => r.q)).size, reason.length, 'one line per question');
      reason.forEach((r) => {
        // short titles (1.1) may repeat: a general question and the topic question it fills in
        const same = cfg.questions.filter((x) => x.text === r.q); assert.ok(same.length, 'the question is a real one');
        const given = [].concat(...same.map((q) => [].concat(merged[q.id] || []).map((id) => (q.options.find((x) => x.id === id) || {}).label)));
        r.a.split('، ').forEach((lab) => assert.ok(given.includes(lab), 'the answer shown (' + lab + ') is one the visitor gave'));
      });
      const t = L.tagsOf(c, o); if (t.claim) claimSeen++;
      assert.equal(t.pro, false, 'no professional lane without a price');
    });
    assert.deepEqual(L.laneBar(res.highCards, o).filter((b) => b.id === 'pro'), []);
  }
  assert.ok(cardsSeen > 20, 'real cards were checked (' + cardsSeen + ')');
  assert.ok(withReason / cardsSeen > 0.9, 'almost every card has a reason: ' + withReason + '/' + cardsSeen);
  assert.ok(claimSeen > 0, 'the claim lane is reached on real paths');
});

test('the lane code touches nothing but the page: no request, no storage, no outside address; the engine is not edited', () => {
  const src = read('kaspchem/assets/deep-lanes.js');
  assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.cookie|https?:\/\//);
  assert.doesNotMatch(src, /\bscore\b|percent|rating/i, 'no score, no percentage, no rating');
});

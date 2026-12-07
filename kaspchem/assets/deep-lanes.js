/*
 * The result screen of the extended check, as a VIEW over the existing result (nothing here changes a rule, a question or the engine):
 *   - the domain map: one tile per domain the visitor was asked about, with what came up in it;
 *   - the four action lanes over the same cards: all / do it yourself / file a claim or request / a professional;
 *   - for every card, "why it came up": the visitor's OWN answers that made the rule true (never an invented claim).
 * Pure functions (unit-tested in node); deep.js draws them. The wording is a DRAFT for the owner's approval.
 *
 * Rules of the lanes (owner decision 2026-12-06):
 *   - "alone": the card has an official https address the family can act on itself;
 *   - "claim": the rule is listed in the route's `lanes.claim` (a content tag, reviewed by hand; unknown ids are harmless);
 *   - "pro": offered ONLY when the lead gate is open AND a real public price (approved, public, active provider) exists for the card's topic AND the card has a
 *     service tag, and never on the shared screen of the stand. While no service is active the lane does not exist: nothing promises a professional.
 */
(function (root, factory) {
  var core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core; else root.KaspLanes = core;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LANES = [
    { id: 'all', label: 'הכול' },
    { id: 'alone', label: 'לעשות לבד', sub: 'לכל נושא כאן יש כתובת רשמית שאפשר להתחיל ממנה בעצמכם.' },
    { id: 'claim', label: 'להגשה', sub: 'נושאים שבהם מגישים תביעה או בקשה. בכל כרטיס הצעדים והכתובת הרשמית.' },
    { id: 'pro', label: 'לבעל מקצוע', sub: 'שירותים מקצועיים שפעילים כרגע דרך כספכם. הבחירה שלכם: הבדיקה אינה קובעת שאתם זקוקים לשירות.' }
  ];
  var TAGS = { alone: 'אפשר לבד', claim: 'להגשה', pro: 'יש שירות מקצועי' };
  var MAX_REASON = 4;

  function arr(a) { return Array.isArray(a) ? a : (a == null ? [] : [a]); }
  function safeUrl(u) { return /^https:\/\//.test(String(u || '')) ? u : null; }
  function partsOf(card) { return card.parts || [card]; }
  function baseOf(f) { return f.base || f.id; }

  // The set of rule ids tagged "claim" in the route.
  function claimSet(route) {
    var set = {}; ((route && route.lanes && route.lanes.claim) || []).forEach(function (id) { set[id] = true; });
    return set;
  }

  // Public prices of one topic (approved, public, backed by an active provider: the config API returns nothing else).
  function topicPrices(prices, topicId) { return (prices || []).filter(function (p) { return p && p.topic === topicId; }); }
  // Is the professional lane available for this screen at all?
  function proAvailable(o) { return !!(o && o.proOpen === true && !o.station); }

  // The lanes a card belongs to. A card (single finding or folded group) can be in several; "all" always.
  function tagsOf(card, o) {
    o = o || {};
    var parts = partsOf(card), claim = o.claim || {}, t = { alone: false, claim: false, pro: false };
    t.alone = !!(safeUrl(card.official && card.official.url) || parts.some(function (f) { return !!safeUrl(f.official && f.official.url); }));
    t.claim = parts.some(function (f) { return !!claim[baseOf(f)] || !!claim[f.id]; });
    t.pro = proAvailable(o) && parts.some(function (f) { return !!f.serviceTag; }) && topicPrices(o.prices, card.topicId || parts[0].topicId).length > 0;
    return t;
  }
  function laneList(t) { var l = ['all']; if (t.alone) l.push('alone'); if (t.claim) l.push('claim'); if (t.pro) l.push('pro'); return l; }

  // Which lanes to show, with how many cards each. A lane with no card is not shown (nothing is promised that is not there); with only "all", no bar at all.
  function laneBar(cards, o) {
    var n = { all: cards.length, alone: 0, claim: 0, pro: 0 };
    cards.forEach(function (c) { var t = tagsOf(c, o); ['alone', 'claim', 'pro'].forEach(function (k) { if (t[k]) n[k]++; }); });
    var shown = LANES.filter(function (l) { return l.id === 'all' || n[l.id] > 0; }).map(function (l) { return { id: l.id, label: l.label, sub: l.sub || '', n: n[l.id] }; });
    return shown.length > 1 ? shown : [];
  }

  // The domain map: for every route topic the visitor was asked about, what came up. { id, name, state: found|missing|none, nFound, nMissing }.
  // "Asked about" = at least one visible, non-derived question of that topic. A domain the visitor was not asked about is not shown at all.
  function domainMap(E, cfg, answers, res, routeTopics, names, skip) {
    var e = E.deepEffective(cfg, answers), asked = {};
    cfg.questions.forEach(function (q) { if (q.topicId && e.visible[q.id] && !e.derived[q.id]) asked[q.topicId] = true; });
    var out = [];
    (routeTopics || []).forEach(function (id) {
      var nF = res.highCards.filter(function (c) { return c.topicId === id; }).length, nM = res.missingCards.filter(function (c) { return c.topicId === id; }).length;
      if (skip && skip[id] && !nF && !nM) return; // the domain holds only findings that are not shown on this screen: it is not described at all
      if (!asked[id] && !nF && !nM) return;
      out.push({ id: id, name: (names && names[id]) || id, state: nF ? 'found' : (nM ? 'missing' : 'none'), nFound: nF, nMissing: nM });
    });
    return out;
  }
  function tileText(d) {
    if (d.state === 'none') return 'לא עלה נושא מיוחד לפי התשובות';
    var f = d.nFound ? (d.nFound === 1 ? 'נושא אחד לבדיקה' : d.nFound + ' נושאים לבדיקה') : '';
    return f + (d.nMissing ? (f ? ' · ' : '') + 'חסר מידע' : '');
  }

  // Why a card came up: the visitor's own answers that made the rule true. [{ q: question text, a: answer label(s) }], at most MAX_REASON, no repeated question.
  function satisfied(E, cfg, merged, cond, out) {
    if (!cond) return;
    if (cond.all) cond.all.forEach(function (c) { satisfied(E, cfg, merged, c, out); });
    else if (cond.any) cond.any.forEach(function (c) { if (E.check3(c, cfg, merged).value === true) satisfied(E, cfg, merged, c, out); });
    else if (cond.q && Array.isArray(cond['in'])) {
      var picks = arr(merged[cond.q]).filter(function (x) { return cond['in'].indexOf(x) !== -1; });
      if (picks.length) out.push({ q: cond.q, picks: picks });
    } // "not" is a statement about what is absent: it is never shown as a reason
  }
  function reasonOf(E, cfg, merged, card) {
    var byQ = {}, byRule = {}, seen = {}, out = [];
    cfg.questions.forEach(function (q) { byQ[q.id] = q; });
    cfg.rules.forEach(function (r) { byRule[r.id] = r; });
    partsOf(card).forEach(function (f) {
      var r = byRule[f.id]; if (!r) return;
      var list = []; satisfied(E, cfg, merged, r.when, list);
      list.forEach(function (x) {
        var q = byQ[x.q]; if (!q || !q.text || seen[x.q]) return;
        var labels = x.picks.map(function (id) { var o = (q.options || []).filter(function (op) { return op.id === id; })[0]; return o && !o.unknown ? o.label : ''; }).filter(Boolean);
        if (!labels.length) return;
        seen[x.q] = true; out.push({ q: q.text, a: labels.join('، ') });
      });
    });
    return out.slice(0, MAX_REASON);
  }

  return { LANES: LANES, TAGS: TAGS, claimSet: claimSet, topicPrices: topicPrices, proAvailable: proAvailable, tagsOf: tagsOf, laneList: laneList, laneBar: laneBar, domainMap: domainMap, tileText: tileText, reasonOf: reasonOf };
});

/*
 * The deep check: its question screens and its result screen. Loaded on demand by wizard.js (only for /kaspchem/check/deep, and only when the check is switched on),
 * so no other page pays for it. The flow itself is the shared wizard (answers, back/forward, resume); the questions, facts, gates and three-valued
 * evaluation are the shared engine (engine.js: buildDeep / deepNext / evaluateDeep). Every class here starts with dp-.
 *
 * Wording rule: nothing on these screens says that anything is granted or owed. Results are "worth checking", ordered by likelihood, and "initial results only".
 */
(function () {
  'use strict';
  var C = null, E = null, esc = null, reduce = false;
  var shown = { profile: 0, topics: 0 }; // the segments never shrink while the visitor moves forward through branching questions
  var lastCount = null, res = null;
  var CAP = 4; // cards shown first in each tier; the rest are on the page, behind an expander (nothing is dropped)

  function msgs() { return C.topic().messages || {}; }
  function M(k, d) { return msgs()[k] || d; }
  function topicName(id) { var t = C.topics().filter(function (x) { return x.id === id; })[0]; return t ? t.name : ''; }
  function phaseLabels() { var p = C.topic().phases; return p && p.length === 3 ? p : [{ id: 'profile', label: 'פרופיל' }, { id: 'topics', label: 'תחומים' }, { id: 'summary', label: 'סיכום' }]; }
  function pct(x) { return Math.round(Math.max(0, Math.min(1, x)) * 100); }
  function frac(p) { return p.total ? p.done / p.total : 1; }

  function init(ctx) { C = ctx; E = ctx.E; esc = ctx.esc; reduce = ctx.reduce; }

  /* ------------------------------------------------------------------ question screen ------------------------------------------------------------------ */

  function phaseStrip(cur) {
    var ph = phaseLabels(), idx = ph.map(function (p) { return p.id; }).indexOf(cur);
    return '<ol class="dp-phases" aria-label="שלבי הבדיקה">' + ph.map(function (p, i) {
      return '<li class="dp-ph' + (i < idx ? ' dp-ph-done' : i === idx ? ' dp-ph-cur' : '') + '"' + (i === idx ? ' aria-current="step"' : '') + '><span class="dp-ph-n" aria-hidden="true">' + (i + 1) + '</span>' + esc(p.label) + '</li>';
    }).join('') + '</ol>';
  }
  function bar(p, summary) {
    var overall = overallOf(p, summary);
    return '<div class="progress segs dp-segs" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct(overall) + '" aria-valuetext="' + pct(overall) + ' אחוז מהבדיקה" aria-label="התקדמות בבדיקה" data-frac="' + overall.toFixed(3) + '">' +
      '<span class="dp-seg"><i style="--w:' + pct(shown.profile) + '%"></i></span><span class="dp-seg"><i style="--w:' + pct(shown.topics) + '%"></i></span><span class="dp-seg"><i style="--w:' + (summary ? 100 : 0) + '%"></i></span></div>';
  }
  function overallOf(p, summary) {
    if (summary) return 1;
    var hasP = p.phases.profile.total > 0, wP = hasP ? 0.2 : 0, wT = hasP ? 0.75 : 0.95;
    return Math.min(1, wP * shown.profile + wT * shown.topics);
  }

  // The running line: how many topics are already certain enough to be worth checking, from the answers so far. No amounts, no promise.
  function runningLine(answers) {
    var n = R().current(E.evaluateDeep(C.cfg(), answers).highCards, R().today(), C.cfg().rules).length;
    if (n === 0) return { n: 0, text: M('runningNone', 'עוד לא זיהינו נושא לבדיקה') };
    return { n: n, text: n === 1 ? M('runningOne', 'כרגע נושא אחד שכדאי לבדוק') : M('running', 'כרגע {n} נושאים שכדאי לבדוק').replace('{n}', n) };
  }

  function groupsOf(q) {
    var order = [], map = {}, rest = [];
    q.options.forEach(function (o) { if (o.group) { if (!map[o.group]) { map[o.group] = []; order.push(o.group); } map[o.group].push(o); } else rest.push(o); });
    return { order: order, map: map, rest: rest };
  }
  function optHtml(q, o, answers, n) {
    var on = q.multi ? [].concat(answers[q.id] || []).indexOf(o.id) !== -1 : answers[q.id] === o.id, hid = 'dh-' + n;
    var pic = C.cards.picture(o); // a picture is decoration only: the label is the answer
    return '<button type="button" class="opt' + (q.multi ? ' chk' : '') + (pic ? ' dp-picopt' : '') + '" role="' + (q.multi ? 'checkbox' : 'radio') + '" aria-checked="' + on + '" data-q="' + esc(q.id) + '" data-o="' + esc(o.id) + '"' + (o.exclusive ? ' data-x="1"' : '') + (C.cards.hidden(o) ? ' hidden' : '') + (o.hint ? ' aria-describedby="' + hid + '"' : '') + '>' + pic + '<span class="dp-lbl">' + esc(C.cards.label(q, o)) + (o.hint ? '<small class="dp-hint" id="' + hid + '" aria-hidden="true">' + esc(o.hint) + '</small>' : '') + '</span></button>';
  }
  function optionsHtml(q, answers) {
    var g = groupsOf({ options: q.options.filter(function (o) { return !o.more; }) }), n = 0, h = '';
    g.order.forEach(function (name, gi) {
      h += '<div class="dp-group" role="group" aria-labelledby="dg-' + gi + '"><p class="dp-gl" id="dg-' + gi + '">' + esc(name) + '</p>' + g.map[name].map(function (o) { return optHtml(q, o, answers, n++); }).join('') + '</div>';
    });
    h += g.rest.map(function (o) { return optHtml(q, o, answers, n++); }).join('');
    return C.cards.wrap(q, q.options, function (o) { return optHtml(q, o, answers, n++); }, h);
  }
  /* A scale: an ordered single choice shown as a slider. Under it the ordinary option buttons stay (hidden, not focusable): the slider only presses the one it stands on,
     so the answer, the engine and "skip" are exactly what they are for every other question. Nothing is answered until the visitor moves it and presses "continue". */
  function scaleOpts(q) { return q.options.filter(function (o) { return !o.unknown && !o.pna; }); }
  function scaleHtml(q, answers) {
    var opts = scaleOpts(q), cur = answers[q.id], idx = -1, last = opts.length - 1, hint = M('scaleHint', 'הזיזו את הסרגל כדי לבחור');
    opts.forEach(function (o, i) { if (o.id === cur) idx = i; });
    return '<div class="dp-scale"><output class="dp-scale-val" id="dps-val" for="dps" aria-live="polite">' + esc(idx >= 0 ? opts[idx].label : hint) + '</output>' +
      '<input type="range" class="dp-range" id="dps" min="0" max="' + last + '" step="1" value="' + (idx >= 0 ? idx : Math.floor(last / 2)) + '" aria-labelledby="qt" aria-valuetext="' + esc(idx >= 0 ? opts[idx].label : hint) + '">' +
      '<div class="dp-ends" aria-hidden="true"><span>' + esc(opts[0].short || opts[0].label) + '</span><span>' + esc(opts[last].short || opts[last].label) + '</span></div>' +
      '<div class="multi-go"><button type="button" class="btn" id="dps-go"' + (idx >= 0 ? '' : ' disabled') + '>המשך</button></div></div>';
  }
  function wireScale(q) {
    var opts = scaleOpts(q), rg = document.getElementById('dps'), out = document.getElementById('dps-val'), go = document.getElementById('dps-go'); if (!rg || !go) return;
    function pick() { var o = opts[+rg.value]; if (!o) return; out.textContent = o.label; rg.setAttribute('aria-valuetext', o.label); go.disabled = false; }
    ['input', 'change', 'pointerup'].forEach(function (ev) { rg.addEventListener(ev, pick); });
    go.addEventListener('click', function () { var o = opts[+rg.value], btn = o && C.app.querySelector('.dp-scale-opts .opt[data-o="' + o.id + '"]'); if (btn) btn.click(); });
    [].forEach.call(C.app.querySelectorAll('.dp-scale-opts .opt'), function (b) { b.setAttribute('tabindex', '-1'); });
  }
  function step() {
    var cfg = C.cfg(), answers = C.answers(), order = C.order(), app = C.app;
    var q = E.deepNext(cfg, answers);
    if (!q) return result();
    var p = E.deepProgress(cfg, answers), back = C.goingBack();
    if (back) { shown.profile = frac(p.phases.profile); shown.topics = frac(p.phases.topics); }
    else { shown.profile = Math.max(shown.profile, frac(p.phases.profile)); shown.topics = Math.max(shown.topics, frac(p.phases.topics)); }
    var run = runningLine(answers), bump = lastCount !== null && run.n !== lastCount && !reduce;
    lastCount = run.n;
    var first = p.done === 0;
    var where = q.phase === 'profile' ? 'שאלות על המצב שלכם' : 'תחום: ' + topicName(q.topicId);
    var top = C.topic(), scale = q.display === 'scale' && !q.multi && scaleOpts(q).length >= 3;
    app.innerHTML =
      C.crumb() + phaseStrip(q.phase) + bar(p, false) +
      '<div class="pmeta"><span class="dp-where">' + esc(where) + '</span><span class="dp-qn">שאלה ' + (p.done + 1) + '</span></div>' +
      '<p class="dp-count' + (bump ? ' dp-bump' : '') + '" id="dp-count" role="status" aria-live="polite" data-n="' + run.n + '">' + esc(run.text) + '</p>' +
      '<section class="q dp-q ' + (reduce ? '' : 'slide-in') + '" aria-labelledby="qt">' + (first ? '<p class="help" style="margin-bottom:1rem">' + esc(top.intro) + '</p>' : '') +
      (q.subject && q.subject !== 'me' ? '<p class="dp-subj dp-subj-q"><span class="dp-chip">' + esc(M('subjectLine', 'עבור: {s}').replace('{s}', (((cfg.subjects || {})[q.subject] || {}).label) || q.subject)) + '</span></p>' : '') + '<h1 id="qt">' + esc(q.text) + '</h1>' + (q.help ? '<p class="help">' + esc(q.help) + '</p>' : '') +
      (q.explain ? '<details class="explain"><summary>מה הכוונה?</summary><p>' + esc(q.explain) + '</p></details>' : '') +   // the same as in the topic check; it never answers the question
      (q.sensitive ? '<p class="dp-why" id="dp-why"><b>למה שואלים?</b> ' + esc(q.sensitiveWhy || '') + ' ' + esc(M('sensitiveNote', 'אפשר לדלג על השאלה ונמשיך. אז נציין בתוצאה שחסר מידע.')) + '</p>' : '') +
      (q.multi ? '<p class="multihint">אפשר לבחור יותר מתשובה אחת</p>' : '') +
      (scale ? scaleHtml(q, answers) : '') + '<div class="opts dp-opts' + (scale ? ' dp-scale-opts' : C.cards.cls(q, q.options)) + '" role="' + (q.multi ? 'group' : 'radiogroup') + '" aria-labelledby="qt"' + (scale ? ' aria-hidden="true"' : '') + (q.sensitive ? ' aria-describedby="dp-why"' : '') + '>' + optionsHtml(q, answers) + '</div>' +
      (q.multi ? '<div class="multi-go"><button type="button" class="btn" id="mgo"' + ([].concat(answers[q.id] || []).length ? '' : ' disabled') + '>המשך</button></div>' : '') +
      C.cards.nav(q) + '</section>';
    app.querySelector('.opts').addEventListener('click', q.multi ? C.onToggle : C.onPick);
    if (scale) wireScale(q);
    var go = document.getElementById('mgo'); if (go) go.addEventListener('click', function () { C.commitMulti(q); });
    var b = document.getElementById('back'); if (b) b.addEventListener('click', function () { C.back(); });
    C.cards.wireSkip(q);
    var ps = { profile: shown.profile, topics: shown.topics };
    window.KaspProgress.set(overallOf(p, false), { back: back });
    C.focusMain();
    return ps;
  }

  /* ------------------------------------------------------------------ result ------------------------------------------------------------------ */
  /* 1.1, item 14: the number first, where to start (one open card), the rest closed, one card for what is missing. The cards are drawn by assets/results-view.js. */

  var R = function () { return window.KaspResults; };
  /* ---- the view over the result (assets/deep-lanes.js, optional): the filters and "why it came up". Without that file the cards are the same, without them. ---- */
  var lx = null, flt = { lane: 'all', topic: null }, claim = {};
  function laneCtx() {
    var L = window.KaspLanes; if (!L || !C.prices) return null;
    var st = document.documentElement.classList.contains('kst'), S = window.KaspStation;
    return { L: L, claim: L.claimSet(C.topic()), proOpen: (C.settings() || {}).legal_approved === true, prices: C.prices(), station: st, merged: E.deepEffective(C.cfg(), C.answers()).merged,
      personal: function (c) { return !!(st && (!S || S.cardSensitive(C.cfg(), c))); } }; // on the shared screen of the stand a personal finding is never counted or described outside its own (hidden) card
  }
  function isClaim(c) { return (c.parts || [c]).some(function (f) { return !!claim[f.base || f.id] || !!claim[f.id]; }); }
  function cidOf(c) { return c.id || (c.group ? 'group:' + (c.topicId || '') + '/' + c.group : ''); }
  function tagsFor(c) { return lx ? lx.L.tagsOf(c, lx) : null; }
  function laneAttr(c, tier) {
    var t = tier === 'high' && tagsFor(c);
    return ' data-topic="' + esc(c.topicId || '') + '" data-lanes="' + esc(t ? lx.L.laneList(t).join(' ') : 'all') + '"';
  }
  // Why it came up: the visitor's own answers that made the rule true, one line per question. Nothing is claimed beyond them.
  function becauseHtml(c) {
    if (!lx) return '';
    var list = lx.L.reasonOf(E, C.cfg(), lx.merged, c); if (!list.length) return '';
    return '<div class="dp-because"><h3 class="dp-bt">' + esc(M('partBecause', 'למה זה עלה אצלכם')) + '</h3><ul>' + list.map(function (r) { return '<li><span class="dp-bq">' + esc(r.q) + '</span> <b class="dp-ba">' + esc(r.a) + '</b></li>'; }).join('') + '</ul></div>';
  }
  // The professional way: only when it exists for this card (gate open, a real public price for the topic, a service for the card; never on the stand).
  function proHtml(c) {
    var t = tagsFor(c); if (!t || !t.pro) return '';
    return '<p class="dl-pro"><b>' + esc(M('proTitle', 'עם בעל מקצוע')) + '</b> ' + esc(M('proLine', 'יש בתחום הזה שירות מקצועי שפעיל כרגע דרך כספכם. הבחירה שלכם, והבדיקה אינה קובעת שאתם זקוקים לו.')) + ' <a class="btn link" href="/kaspchem/check/' + esc(c.topicId) + '">' + esc(M('proGo', 'לפרטים ולמחיר')) + '</a></p>';
  }
  // Whom a finding is about. Always named when the finding comes from a per-person rule; for another person the card also says that it is about that person, not about the respondent.
  function chipHtml(c) { if (c.also) return ' <span class="dp-chip">' + esc(M('bothLine', 'לך ולבן/בת הזוג')) + '</span>'; return c.subject && c.subjectLabel ? ' <span class="dp-chip">' + esc(M('subjectLine', 'עבור: {s}').replace('{s}', c.subjectLabel)) + '</span>' : ''; }
  function noteHtml(c) {
    if (c.also || !c.subject || !c.subjectLabel || c.subject === 'me') return '';
    var meta = ((C.cfg() || {}).subjects || {})[c.subject] || {};
    return '<p class="dp-subjnote">' + esc(M('subjectNote', 'ההתאמה נבדקה לפי התשובות שלכם על {to}, ולא לפי מצבכם.').replace('{to}', meta.to || c.subjectLabel)) + '</p>';
  }
  function iconOf(topicId) { var t = C.topics().filter(function (x) { return x.id === topicId; })[0]; return t && window.KaspIcon ? window.KaspIcon(t.icon, 24) : ''; }
  function cardHtml(c, i, tier, open) {
    var weak = tier === 'low' ? (c.parts ? c.parts[0] : c).weakNote : '';
    var claimed = tier === 'high' && isClaim(c);
    return R().cardHtml({
      cls: 'dp-card dp-card-' + tier + (c.subject ? ' dp-card-for' : ''), cid: cidOf(c),
      attrs: laneAttr(c, tier) + ' style="animation-delay:' + (reduce ? 0 : 300 + i * 140) + 'ms"', open: open,
      icon: iconOf(c.topicId), domain: topicName(c.topicId), title: c.title, chip: chipHtml(c),
      tag: tier !== 'high' ? '' : claimed ? 'להגשה' : 'לבדיקה', tagKind: claimed ? 'claim' : 'check',
      body: noteHtml(c) + (weak ? '<p class="dp-weak">' + esc(weak) + '</p>' : '') + R().bodyHtml(c, { because: tier === 'high' ? becauseHtml(c) : '', alsoBecause: tier === 'high' && c.also ? becauseHtml(c.also) : '', after: tier === 'high' ? proHtml(c) : '', doTitle: 'מה עושים' })
    });
  }

  /* ---- what is missing ---- */
  function missingOf(c) {
    var seen = {}, out = [];
    (c.parts || [c]).forEach(function (f) { (f.missing || []).forEach(function (m) { if (!seen[m.id]) { seen[m.id] = true; out.push(m); } }); });
    return out;
  }
  function askButton(m, label, cls) { return '<button type="button" class="btn ' + cls + ' dp-fill" data-ask="' + esc(m.ask || m.id || '') + '">' + esc(label) + '</button>'; }
  function questionList(list) {
    return '<ul class="dp-miss">' + list.map(function (m) { return '<li><span class="dp-mq">' + esc(M('missingLine', 'חסר מידע:')) + ' ' + esc(m.text) + '</span> ' + askButton(m, M('completeAnswer', 'להשלמת התשובה'), 'link') + '</li>'; }).join('') + '</ul>';
  }
  // One card for everything that waits for an answer: how many answers, one button, and (folded) which answers and how to find out. Nothing is claimed about the visitor.
  function missingCard(items) {
    var seen = {}, qs = [], how = [];
    items.forEach(function (it) {
      var list = it.folded ? it.missing : missingOf(it.card || it);
      list.forEach(function (m) { if (!seen[m.id]) { seen[m.id] = true; qs.push(m); } });
      if (!it.folded) { // a single right: where to find out by oneself (a folded item lists no rights)
        var c = it.card || it, parts = c.parts || [c], links = R().linksOf([c].concat(c.parts ? parts : []));
        var steps = parts.map(function (f) { return R().stepsHtml(f.step); }).join('');
        if (steps || links.length) how.push('<details class="rs-more rs-how"><summary>' + esc(c.title) + '</summary>' + chipHtml(c) + steps + R().goHtml(links.slice(0, 1)) + '</details>');
      }
    });
    if (!qs.length) return '';
    return '<li class="find rs-card dp-card dp-card-missing rs-miss" data-cid="" data-topic="" data-lanes="all"><div><b class="rs-t">' + esc(R().missingCount(qs.length)) + '</b>' +
      '<p>' + (qs.length === 1 ? 'בלעדיה' : 'בלעדיהן') + ' אי אפשר לומר אם יש מה לבדוק.</p>' + askButton(qs[0], 'להשלים עכשיו', 'dp-fill-main') +
      '<details class="rs-more rs-which"><summary>' + (qs.length === 1 ? 'איזו תשובה חסרה' : 'אילו תשובות חסרות') + '</summary>' + questionList(qs) + (how.length ? '<h3 class="rs-h">איך לברר לבד</h3>' + how.join('') : '') + '</details></div></li>';
  }
  // On the shared screen of the stand a personal one stays a card of its own, so that it can be covered.
  function privateMissing(c, i) {
    return R().cardHtml({ cls: 'dp-card dp-card-missing', cid: cidOf(c), attrs: laneAttr(c, 'missing') + ' style="animation-delay:' + (reduce ? 0 : 300 + i * 140) + 'ms"', open: true,
      domain: topicName(c.topicId), title: c.title, chip: chipHtml(c), body: questionList(missingOf(c)) + R().moreHtml(R().linksOf([c]), '') });
  }
  function missingSection(items) {
    if (!items.length) return '';
    var priv = [], rest = [];
    items.forEach(function (it) { if (!it.folded && lx && lx.station && lx.personal(it.card || it)) priv.push(it.card || it); else rest.push(it); });
    return '<section class="dp-tier dp-missing" id="dp-sec-missing" aria-labelledby="dp-missing-h"><h2 class="sr" id="dp-missing-h">' + esc(M('missingTitle', 'חסר מידע — כדאי להשלים בדיקה')) + '</h2><ul class="finds">' +
      missingCard(rest) + priv.map(privateMissing).join('') + '</ul></section>';
  }

  /* ---- the likely findings ---- */
  function filterHtml(hi) { // ONE row: a chip per domain (a domain that holds only covered findings is not named at the stand), then the claim / professional lanes when they filter something
    if (!lx) return '';
    var shownCards = hi.filter(function (c) { return !lx.personal(c); }), ids = [], n = {};
    shownCards.forEach(function (c) { if (!n[c.topicId]) { n[c.topicId] = 0; ids.push(c.topicId); } n[c.topicId]++; });
    var count = function (k) { return lx.station ? '' : ' <span class="dp-n">' + k + '</span>'; };
    var h = '';
    if (ids.length > 1) h += '<button type="button" class="rs-chip" data-topic="" aria-pressed="true">הכול' + count(hi.length) + '</button>' +
      ids.map(function (id) { return '<button type="button" class="rs-chip" data-topic="' + esc(id) + '" aria-pressed="false"><span aria-hidden="true">' + iconOf(id) + '</span>' + esc(topicName(id)) + count(n[id]) + '</button>'; }).join('');
    var bar = lx.L.laneBar(shownCards, lx).filter(function (b) { return b.id !== 'all'; });
    h += bar.map(function (b) { return '<button type="button" class="rs-chip dl-lane" data-lane="' + esc(b.id) + '" aria-pressed="false">' + esc(b.label) + count(b.n) + '</button>'; }).join('');
    return h ? '<div class="rs-filter" role="group" aria-label="סינון">' + h + '</div><div id="rs-body"></div>' + (bar.length ? '<p class="dl-sub" id="dl-sub" hidden></p>' : '') : '';
  }
  function highSection(hi) {
    if (!hi.length) return '';
    var first = hi[0], next = hi.slice(1, CAP), more = hi.slice(CAP);
    return '<section class="dp-tier dp-high" id="dp-sec-high" aria-labelledby="dp-high-h"><h2 class="rs-start" id="dp-high-h">מאיפה להתחיל</h2><ul class="finds rs-first">' + cardHtml(first, 0, 'high', true) + '</ul>' +
      filterHtml(hi) + (next.length ? '<ul class="finds dp-top">' + next.map(function (c, i) { return cardHtml(c, i + 1, 'high'); }).join('') + '</ul>' : '') +
      (more.length ? '<ul class="finds dp-rest" id="dp-high-more" hidden>' + more.map(function (c, i) { return cardHtml(c, i + CAP, 'high'); }).join('') + '</ul>' +
        '<div class="dp-tog-row"><button type="button" class="btn dp-tog" id="dp-high-tog" aria-expanded="false" aria-controls="dp-high-more" data-n="' + more.length + '">' + esc(R().moreLabel(more.length)) + '</button></div>' : '') + '</section>';
  }
  function lowSection(lo) { // off in the content; if it is ever switched on it stays folded
    if (!lo.length) return '';
    return '<details class="dp-tier dp-low" id="dp-low"><summary class="dp-tier-h"><span class="dp-tt">' + esc(M('lowTitle', 'סבירות נמוכה')) + '</span> <span class="dp-n">(' + lo.length + ')</span></summary><p class="dp-tier-sub">' + esc(M('lowSub', '')) + '</p><ul class="finds">' + lo.map(function (c, i) { return cardHtml(c, i, 'low'); }).join('') + '</ul></details>';
  }

  function result() {
    var cfg = C.cfg(), answers = C.answers(), p = E.deepProgress(cfg, answers);
    if (E.deepNext(cfg, answers)) return step(); // never a result from answers that are not complete for this flow
    shown.profile = 1; shown.topics = 1;
    res = E.evaluateDeep(cfg, answers);
    C.app.innerHTML = C.crumb() + phaseStrip('summary') + bar(p, true) + '<div style="height:1.2rem"></div>' +
      '<section class="result dp-result" id="result" aria-labelledby="rt"><div class="scan" id="scan"><div class="ring" aria-hidden="true"></div><p>מסכמים את התשובות שלכם…</p></div></section>';
    window.KaspProgress.set(1);
    C.focusMain();
    setTimeout(reveal, reduce ? 0 : 1000);
  }

  // The filter over the cards already on the page (nothing is dropped from the page; the printed summary of the stand does not depend on it).
  function applyFilter(box) {
    var active = flt.lane !== 'all' || !!flt.topic, left = 0;
    [].forEach.call(box.querySelectorAll('li.dp-card'), function (li) {
      var okT = !flt.topic || li.getAttribute('data-topic') === flt.topic, okL = flt.lane === 'all' || (' ' + (li.getAttribute('data-lanes') || '') + ' ').indexOf(' ' + flt.lane + ' ') !== -1;
      li.hidden = !(okT && okL); if (!li.hidden) left++;
    });
    [].forEach.call(box.querySelectorAll('.dp-rest'), function (ul) { var tog = document.getElementById(ul.id.replace('-more', '-tog')); ul.hidden = active ? false : !(tog && tog.getAttribute('aria-expanded') === 'true'); });
    [].forEach.call(box.querySelectorAll('.dp-tog-row'), function (r) { r.hidden = active; });
    var missing = document.getElementById('dp-sec-missing'); if (missing) missing.hidden = active;
    [].forEach.call(box.querySelectorAll('.rs-chip[data-topic]'), function (b) { var id = b.getAttribute('data-topic'); b.setAttribute('aria-pressed', String(id ? flt.topic === id : !active)); });
    [].forEach.call(box.querySelectorAll('.dl-lane'), function (b) { b.setAttribute('aria-pressed', String(flt.lane === b.getAttribute('data-lane'))); });
    var body = document.getElementById('rs-body'); if (body) body.innerHTML = R().badge(flt.topic); // 1.1 item 13: at the head of one public body's group
    var sub = document.getElementById('dl-sub'), lane = lx && lx.L.LANES.filter(function (l) { return l.id === flt.lane; })[0];
    if (sub) { sub.textContent = lane && lane.sub || ''; sub.hidden = !(lane && lane.sub); }
    var empty = document.getElementById('dl-empty'); if (empty) empty.hidden = !(active && !left);
    var live = document.getElementById('dl-live'); if (live) live.textContent = active ? (left ? M('filterShown', 'מוצגים {n} נושאים').replace('{n}', left) : M('filterNone', 'אין נושאים בבחירה הזו')) : '';
  }
  function wireView(box) {
    [].forEach.call(box.querySelectorAll('.rs-chip[data-topic]'), function (b) {
      b.addEventListener('click', function () { var id = b.getAttribute('data-topic'); if (!id) flt.lane = 'all'; flt.topic = id && flt.topic !== id ? id : null; applyFilter(box); });
    });
    [].forEach.call(box.querySelectorAll('.dl-lane'), function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-lane'); flt.lane = flt.lane === id ? 'all' : id; applyFilter(box); }); });
    var reset = document.getElementById('dl-reset'); if (reset) reset.addEventListener('click', function () { flt.lane = 'all'; flt.topic = null; applyFilter(box); });
  }

  function reveal() {
    var box = document.getElementById('result'); if (!box) return;
    lx = laneCtx(); flt = { lane: 'all', topic: null };
    claim = {}; ((C.topic().lanes || {}).claim || []).forEach(function (id) { claim[id] = true; });
    // a finding whose last day passed is not shown; what has a last day comes first, then what is filed as a claim
    var day = R().today(), open_ = function (list) { return R().current(list, day, C.cfg().rules); };
    var hi = R().order(open_(res.highCards), isClaim), lo = open_(res.lowCards);
    // the same finding for both spouses is one card; at the stand they stay apart, so that what concerns the other person can be covered
    if (!document.documentElement.classList.contains('kst')) hi = R().pairSpouses(hi);
    var mi = res.missingItems.filter(function (it) { return open_(it.folded ? it.cards : [it.card || it]).length; });
    var n = hi.length, dated = R().withDate(hi), asked = {}, open = 0, html = '';
    mi.forEach(function (it) { (it.folded ? it.missing : missingOf(it.card || it)).forEach(function (m) { if (!asked[m.id]) { asked[m.id] = true; open++; } }); });
    // the number first; the page heading stays neutral and the line under the number says what it counts
    html += '<div class="head rs-head"><p class="prelim">תוצאות ראשוניות בלבד</p><h1 id="rt">' + esc(M('resultTitle', 'תוצאות הבדיקה המעמיקה')) + '</h1>' +
      (n ? '<p class="sub dp-resultsub"><b class="rs-big">' + n + '</b> <span>' + (n === 1 ? 'דבר שכדאי לבדוק' : 'דברים שכדאי לבדוק') + '</span></p>'
        : '<p class="sub dp-resultsub">' + esc(mi.length ? M('insufficient', 'חסר לנו מידע כדי להצביע על הזדמנות לבדיקה') + '. ' + M('insufficientBody', '') : M('none', 'לא עלה נושא מיוחד לבדיקה כרגע') + '. ' + M('noneBody', '')) + '</p>') +
      (dated || open ? '<p class="rs-counts">' + (dated ? '<span>' + dated + ' עם מועד</span>' : '') + (open ? '<span>' + esc(R().missingCount(open)) + '</span>' : '') + '</p>' : '') +
      (n ? '<p class="rs-caveat">' + esc(M('highSub', '')) + '</p>' : '') + '</div>';
    if (n || mi.length || lo.length) html += '<div class="rs-sheet">' + highSection(hi) + (lx ? '<p class="sr" role="status" id="dl-live"></p><p class="dl-empty" id="dl-empty" hidden>' + esc(M('filterNone', 'אין נושאים בבחירה הזו')) + '. <button type="button" class="btn link" id="dl-reset">' + esc(M('filterReset', 'חזרה לכל הנושאים')) + '</button></p>' : '') + missingSection(mi) + lowSection(lo) + '</div>';
    html += '<div class="cta-row dp-cta">' + (n ? '<button type="button" class="btn" id="rs-print">הדפסת הסיכום</button>' : '<button type="button" class="btn link" id="fix">לחזור ולתקן תשובות</button>') + '<a class="btn link" href="/kaspchem">לבדוק תחום אחר</a></div>';
    html += '<p class="brand-sign">כספכם · אל תוותרו על שלכם.</p>';   // the official slogan, as plain text, at the foot of every result
    box.innerHTML = html;
    if (n) box.classList.add('found');
    var rt = document.getElementById('rt'); rt.setAttribute('tabindex', '-1'); rt.focus({ preventScroll: true });
    C.wireFix(function () { C.fixLast(); });
    if (C.wirePrint) C.wirePrint(box);
    // 1.1 item 16: several services together, the fields that came up as likely first (nothing happens while the switch is off)
    if (n && C.offerServices) C.offerServices(box, box.querySelector('.dp-cta'), hi.map(function (c) { return c.topicId; }), { title: 'בתחומים שעלו בבדיקה' });
    // where no field that came up has an active provider, the family may still ask to be called back
    if ((n || mi.length) && C.offerAsk) C.offerAsk(box.querySelector('.dp-cta'), hi.map(function (c) { return c.topicId; }));
    [].forEach.call(box.querySelectorAll('.dp-tog'), function (tog) {
      tog.addEventListener('click', function () {
        var more = document.getElementById(tog.getAttribute('aria-controls')), open = tog.getAttribute('aria-expanded') === 'true';
        more.hidden = open; tog.setAttribute('aria-expanded', String(!open));
        tog.textContent = open ? R().moreLabel(Number(tog.dataset.n)) : 'הצגת פחות';
      });
    });
    [].forEach.call(box.querySelectorAll('.dp-fill'), function (b) { b.addEventListener('click', function () { C.goTo(b.dataset.ask); }); });
    if (lx) wireView(box);
  }

  window.KaspDeep = { init: init, step: step, result: result };
})();

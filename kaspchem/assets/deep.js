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
    var n = E.evaluateDeep(C.cfg(), answers).counts.highCards;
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
    var pic = q.display === 'cards' && window.KaspArt && !o.pna ? window.KaspArt.icon(o.icon) : ''; // a picture is decoration only: the label is the answer
    return '<button type="button" class="opt' + (q.multi ? ' chk' : '') + (o.pna ? ' dp-pna' : '') + (pic ? ' dp-picopt' : '') + '" role="' + (q.multi ? 'checkbox' : 'radio') + '" aria-checked="' + on + '" data-q="' + esc(q.id) + '" data-o="' + esc(o.id) + '"' + (o.exclusive ? ' data-x="1"' : '') + (o.hint ? ' aria-describedby="' + hid + '"' : '') + '><span class="dot"></span>' + pic + '<span class="dp-lbl">' + esc(o.label) + (o.hint ? '<small class="dp-hint" id="' + hid + '" aria-hidden="true">' + esc(o.hint) + '</small>' : '') + '</span></button>';
  }
  function optionsHtml(q, answers) {
    var g = groupsOf(q), n = 0, h = '';
    g.order.forEach(function (name, gi) {
      h += '<div class="dp-group" role="group" aria-labelledby="dg-' + gi + '"><p class="dp-gl" id="dg-' + gi + '">' + esc(name) + '</p>' + g.map[name].map(function (o) { return optHtml(q, o, answers, n++); }).join('') + '</div>';
    });
    return h + g.rest.map(function (o) { return optHtml(q, o, answers, n++); }).join('');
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
  // The option a visitor means by "skip": "prefer not to answer" when the question has it, otherwise its "don't know" option.
  function skipOption(q) {
    var pna = q.options.filter(function (o) { return o.pna; })[0];
    return pna || q.options.filter(function (o) { return o.unknown; })[0] || null;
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
    var skip = skipOption(q), first = p.done === 0;
    var where = q.phase === 'profile' ? 'שאלות על המצב שלכם' : 'תחום: ' + topicName(q.topicId);
    var top = C.topic(), scale = q.display === 'scale' && !q.multi && scaleOpts(q).length >= 3, pics = q.display === 'cards' && !!window.KaspArt;
    app.innerHTML =
      C.crumb() + phaseStrip(q.phase) + bar(p, false) +
      '<div class="pmeta"><span class="dp-where">' + esc(where) + '</span><span class="dp-qn">שאלה ' + (p.done + 1) + '</span></div>' +
      '<p class="dp-count' + (bump ? ' dp-bump' : '') + '" id="dp-count" role="status" aria-live="polite" data-n="' + run.n + '">' + esc(run.text) + '</p>' +
      '<section class="q dp-q ' + (reduce ? '' : 'slide-in') + '" aria-labelledby="qt">' + (first ? '<p class="help" style="margin-bottom:1rem">' + esc(top.intro) + '</p>' : '') +
      (q.subject && q.subject !== 'me' ? '<p class="dp-subj dp-subj-q"><span class="dp-chip">' + esc(M('subjectLine', 'עבור: {s}').replace('{s}', (((cfg.subjects || {})[q.subject] || {}).label) || q.subject)) + '</span></p>' : '') + '<h1 id="qt">' + esc(q.text) + '</h1>' + (q.help ? '<p class="help">' + esc(q.help) + '</p>' : '') +
      (q.sensitive ? '<p class="dp-why" id="dp-why"><b>למה שואלים?</b> ' + esc(q.sensitiveWhy || '') + ' ' + esc(M('sensitiveNote', 'אפשר לבחור ״מעדיפ/ה לא לענות״ ונמשיך. אז נציין בתוצאה שחסר מידע.')) + '</p>' : '') +
      (q.multi ? '<p class="multihint">אפשר לבחור יותר מתשובה אחת</p>' : '') +
      (scale ? scaleHtml(q, answers) : '') + '<div class="opts dp-opts' + (scale ? ' dp-scale-opts' : (pics ? ' dp-opts-cards' : '')) + '" role="' + (q.multi ? 'group' : 'radiogroup') + '" aria-labelledby="qt"' + (scale ? ' aria-hidden="true"' : '') + (q.sensitive ? ' aria-describedby="dp-why"' : '') + '>' + optionsHtml(q, answers) + '</div>' +
      (q.multi ? '<div class="multi-go"><button type="button" class="btn" id="mgo"' + ([].concat(answers[q.id] || []).length ? '' : ' disabled') + '>המשך</button></div>' : '') +
      '<div class="nav-row dp-nav">' + (order.length ? '<button type="button" class="btn link" id="back">חזרה לשאלה הקודמת</button>' : '<span></span>') +
      (skip ? '<button type="button" class="btn link dp-skip" id="dp-skip" data-o="' + esc(skip.id) + '">דילוג על השאלה</button>' : '') + '</div></section>';
    app.querySelector('.opts').addEventListener('click', q.multi ? C.onToggle : C.onPick);
    if (scale) wireScale(q);
    var go = document.getElementById('mgo'); if (go) go.addEventListener('click', function () { C.commitMulti(q); });
    var b = document.getElementById('back'); if (b) b.addEventListener('click', function () { C.back(); });
    var sk = document.getElementById('dp-skip');
    if (sk) sk.addEventListener('click', function () { // skipping IS answering with the "not known / prefer not to answer" option
      var btn = app.querySelector('.opt[data-o="' + sk.dataset.o + '"]'); if (!btn) return;
      btn.click();
      if (q.multi) { var g2 = document.getElementById('mgo'); if (g2 && !g2.disabled) g2.click(); }
    });
    var ps = { profile: shown.profile, topics: shown.topics };
    window.KaspProgress.set(overallOf(p, false), { back: back });
    C.focusMain();
    return ps;
  }

  /* ------------------------------------------------------------------ result ------------------------------------------------------------------ */

  function safeUrl(u) { return /^https:\/\//.test(String(u || '')) ? u : null; }
  function heDate(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? m[3] + '.' + m[2] + '.' + m[1] : ''; }

  // The three parts of a right: what it is (the finding's reason), how it works (its practical step), who can help (official link + referral text).
  function help(f) {
    var h = '', url = f.official && safeUrl(f.official.url);
    if (url) h += '<p class="dp-link"><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.official.label || 'לבדיקה עצמית באתר הרשמי') + '</a>' + (f.official.checked ? ' <small>(הקישור נבדק ' + esc(heDate(f.official.checked)) + ')</small>' : '') + '</p>';
    if (f.refer) h += '<p>' + esc(f.refer) + '</p>';
    return h;
  }
  /* ---- the view over the result (assets/deep-lanes.js, optional): domain map, action lanes, "why it came up". Without that file the result is exactly the three tiers. ---- */
  var lx = null, flt = { lane: 'all', topic: null };
  function laneCtx() {
    var L = window.KaspLanes; if (!L || !C.prices) return null;
    var st = document.documentElement.classList.contains('kst'), S = window.KaspStation;
    return { L: L, claim: L.claimSet(C.topic()), proOpen: (C.settings() || {}).legal_approved === true, prices: C.prices(), station: st, merged: E.deepEffective(C.cfg(), C.answers()).merged,
      personal: function (c) { return !!(st && (!S || S.cardSensitive(C.cfg(), c))); } }; // on the shared screen of the stand a personal finding is never counted or described outside its own (hidden) card
  }
  function tagsFor(c) { return lx ? lx.L.tagsOf(c, lx) : null; }
  function laneAttr(c, tier) {
    var t = tier === 'high' && tagsFor(c);
    return ' data-topic="' + esc(c.topicId || '') + '" data-lanes="' + esc(t ? lx.L.laneList(t).join(' ') : 'all') + '"';
  }
  function tagsHtml(c, tier) {
    var t = tier === 'high' && lx && lx.bar && lx.bar.length ? tagsFor(c) : null; if (!t) return '';
    var chips = ['alone', 'claim', 'pro'].filter(function (k) { return t[k]; }).map(function (k) { return '<span class="dl-tag dl-tag-' + k + '">' + esc(lx.L.TAGS[k]) + '</span>'; });
    return chips.length ? '<p class="dl-tags">' + chips.join('') + '</p>' : '';
  }
  // Why it came up: the visitor's own answers that made the rule true, one line per question. Nothing is claimed beyond them.
  function becauseHtml(c) {
    if (!lx) return '';
    var list = lx.L.reasonOf(E, C.cfg(), lx.merged, c); if (!list.length) return '';
    return '<div class="dp-part dp-because"><h3 class="dp-bt">' + esc(M('partBecause', 'למה זה עלה אצלכם')) + '</h3><ul>' + list.map(function (r) { return '<li><span class="dp-bq">' + esc(r.q) + '</span> <b class="dp-ba">' + esc(r.a) + '</b></li>'; }).join('') + '</ul></div>';
  }
  // The professional way: only when the lane exists for this card (gate open, a real public price for the topic, a service for the card; never on the stand).
  function proHtml(c) {
    var t = tagsFor(c); if (!t || !t.pro) return '';
    return '<p class="dp-part dl-pro"><b>' + esc(M('proTitle', 'עם בעל מקצוע')) + '</b> ' + esc(M('proLine', 'יש בתחום הזה שירות מקצועי שפעיל כרגע דרך כספכם. הבחירה שלכם, והבדיקה אינה קובעת שאתם זקוקים לו.')) + ' <a class="btn link" href="/kaspchem/check/' + esc(c.topicId) + '">' + esc(M('proGo', 'לפרטים ולמחיר')) + '</a></p>';
  }
  function partsHtml(c, tier) {
    var items = c.parts || [c], get = [], how = [];
    items.forEach(function (f) {
      var label = c.parts ? '<b>' + esc(f.section || f.title) + '</b> ' : '';
      if (f.why) get.push('<p>' + label + esc(f.why) + '</p>');
      if (f.step) how.push('<p>' + label + esc(f.step) + '</p>');
    });
    var helpH = help(c.parts ? { official: c.official || items[0].official, refer: c.refer || items[0].refer } : c);
    var P = function (k, d) { return M(k, d); };
    if (tier === 'missing') { // no claim about the visitor: only how to find out
      var more = (how.join('') + (helpH ? '<div class="dp-help">' + helpH + '</div>' : ''));
      return more ? '<details class="dp-part dp-det"><summary>איך לברר</summary>' + more + '</details>' : '';
    }
    return (get.length ? '<div class="dp-part"><h3 class="dp-pt">' + esc(P('partGet', 'מה כדאי לבדוק')) + '</h3>' + get.join('') + '</div>' : '') + (tier === 'high' ? becauseHtml(c) : '') +
      (how.length ? '<details class="dp-part dp-det"><summary>' + esc(P('partHow', 'איך זה עובד')) + '</summary>' + how.join('') + '</details>' : '') +
      (helpH ? '<details class="dp-part dp-det"><summary>' + esc(P('partHelp', 'מי יכול לעזור')) + '</summary><div class="dp-help">' + helpH + '</div></details>' : '') + (tier === 'high' ? proHtml(c) : '');
  }
  function missingLine(c, given) {
    var items = c ? (c.parts || [c]) : [], seen = {}, list = given || [];
    if (!given) { list = []; items.forEach(function (f) { (f.missing || []).forEach(function (m) { if (!seen[m.id]) { seen[m.id] = true; list.push(m); } }); }); }
    return '<ul class="dp-miss">' + list.map(function (m) {
      return '<li><span class="dp-mq">' + esc(M('missingLine', 'חסר מידע:')) + ' ' + esc(m.text) + '</span> <button type="button" class="btn link dp-fill" data-ask="' + esc(m.ask || m.id) + '">' + esc(M('completeAnswer', 'להשלמת התשובה')) + '</button></li>';
    }).join('') + '</ul>';
  }
  // Several rights that wait for the same unanswered question are shown as ONE item: the question, a button to answer it, and the list of what depends on it.
  function groupHtml(g, i) {
    // ONE calm card per missing answer: what is missing (one sentence), a neutral line that it touches several areas, and the action. No list of rights.
    var m = g.missing[0] || {};
    return '<li class="find dp-card dp-card-missing dp-group-card" data-topic="" data-lanes="all" style="animation-delay:' + (reduce ? 0 : 300 + i * 140) + 'ms"><i class="mk" aria-hidden="true"></i><div><b>' + esc(M('missingGroupTitle', 'חסרה תשובה אחת, והיא משפיעה על כמה תחומים בבדיקה')) + '</b>' +
      '<p class="dp-mq dp-mq-one">' + esc(M('missingLine', 'חסר מידע:')) + ' ' + esc(m.text || '') + '</p>' +
      '<p class="dp-note">' + esc(M('missingGroupNote', 'תשובה זו משפיעה על כמה תחומים בבדיקה.')) + '</p>' +
      '<button type="button" class="btn dp-fill dp-fill-main" data-ask="' + esc(m.ask || m.id || '') + '">' + esc(M('completeAnswer', 'להשלמת התשובה')) + '</button></div></li>';
  }
  function itemHtml(it, i, tier) { return it.folded ? groupHtml(it, i) : cardHtml(it.card || it, i, tier); }
  // Whom a finding is about. Always named when the finding comes from a per-person rule; for another person the card also says that it is about that person, not about the respondent.
  function subjectHtml(c) {
    if (!c.subject || !c.subjectLabel) return '';
    var meta = ((C.cfg() || {}).subjects || {})[c.subject] || {};
    var chip = '<p class="dp-subj"><span class="dp-chip">' + esc(M('subjectLine', 'עבור: {s}').replace('{s}', c.subjectLabel)) + '</span></p>';
    return chip + (c.subject !== 'me' ? '<p class="dp-subjnote">' + esc(M('subjectNote', 'ההתאמה נבדקה לפי התשובות שלכם על {to}, ולא לפי מצבכם.').replace('{to}', meta.to || c.subjectLabel)) + '</p>' : '');
  }
  function cardHtml(c, i, tier) {
    var title = c.parts ? c.title : c.title;
    var weak = tier === 'low' ? (c.parts ? c.parts[0] : c).weakNote : '';
    return '<li class="find dp-card dp-card-' + tier + (c.subject ? ' dp-card-for' : '') + '"data-cid="' + esc(c.id || (c.group ? 'group:' + (c.topicId || '') + '/' + c.group : '')) + '"' + laneAttr(c, tier) + ' style="animation-delay:' + (reduce ? 0 : 300 + i * 140) + 'ms"><i class="mk" aria-hidden="true"></i><div><b>' + esc(title) + '</b>' + tagsHtml(c, tier) + subjectHtml(c) +
      (tier === 'missing' ? missingLine(c) : '') + (weak ? '<p class="dp-weak">' + esc(weak) + '</p>' : '') + partsHtml(c, tier) + '</div></li>';
  }
  function tierHtml(tier, cards, title, sub) {
    if (!cards.length) return '';
    var top = cards.slice(0, CAP), more = cards.slice(CAP), id = 'dp-' + tier;
    var body = '<ul class="finds dp-top">' + top.map(function (c, i) { return itemHtml(c, i, tier); }).join('') + '</ul>' +
      (more.length ? '<ul class="finds dp-rest" id="' + id + '-more" hidden>' + more.map(function (c, i) { return itemHtml(c, i, tier); }).join('') + '</ul>' +
        '<div class="dp-tog-row"><button type="button" class="btn dp-tog" id="' + id + '-tog" aria-expanded="false" aria-controls="' + id + '-more" data-n="' + more.length + '">הצגת כל הנושאים (' + more.length + ')</button></div>' : '');
    if (tier === 'low') { // collapsed by default
      return '<details class="dp-tier dp-low" id="dp-low"><summary class="dp-tier-h"><span class="dp-tt">' + esc(title) + '</span> <span class="dp-n">(' + cards.length + ')</span></summary><p class="dp-tier-sub">' + esc(sub) + '</p>' + body + '</details>';
    }
    return '<section class="dp-tier dp-' + tier + '" id="dp-sec-' + tier + '" aria-labelledby="' + id + '-h"><div class="dp-tier-h"><h2 class="dp-tt" id="' + id + '-h">' + esc(title) + '</h2> <span class="dp-n" aria-label="' + cards.length + ' פריטים">(' + cards.length + ')</span></div><p class="dp-tier-sub">' + esc(sub) + '</p>' + body + '</section>';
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

  function mapHtml() {
    if (!lx) return '';
    var L = lx.L, names = {}; C.topics().forEach(function (t) { names[t.id] = t.name; });
    var vis = { highCards: res.highCards.filter(function (c) { return !lx.personal(c); }), missingCards: res.missingCards.filter(function (c) { return !lx.personal(c); }) };
    var hidden = {}; res.highCards.concat(res.missingCards).forEach(function (c) { if (lx.personal(c)) hidden[c.topicId] = true; });
    var tiles = L.domainMap(E, C.cfg(), C.answers(), vis, C.topic().topics, names, hidden);
    if (!tiles.some(function (d) { return d.state !== 'none'; })) return '';
    return '<section class="dm-map" aria-labelledby="dm-h"><h2 id="dm-h">' + esc(M('mapTitle', 'מפת התחומים')) + '</h2><p class="dm-sub">' + esc(M('mapSub', 'מה עלה בכל תחום שנבדק. אפשר ללחוץ על תחום כדי לראות רק אותו.')) + '</p><ul class="dm-tiles">' +
      tiles.map(function (d) {
        var inner = '<b>' + esc(d.name) + '</b><span>' + esc(L.tileText(d)) + '</span>';
        return '<li>' + (d.state === 'none' ? '<div class="dm-tile dm-none">' + inner + '</div>' : '<button type="button" class="dm-tile dm-' + d.state + '" data-topic="' + esc(d.id) + '" aria-pressed="false">' + inner + '</button>') + '</li>';
      }).join('') + '</ul></section>';
  }
  function laneBarHtml() {
    if (!lx || !lx.bar || !lx.bar.length) return '';
    return '<div class="dl-lanes" role="group" aria-label="' + esc(M('lanesLabel', 'מסלולי פעולה')) + '">' + lx.bar.map(function (b) {
      return '<button type="button" class="dl-lane" data-lane="' + esc(b.id) + '" aria-pressed="' + (b.id === 'all') + '">' + esc(b.label) + (lx.station ? '' : ' <span class="dp-n">(' + b.n + ')</span>') + '</button>';
    }).join('') + '</div><p class="dl-sub" id="dl-sub" hidden></p>';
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
    [].forEach.call(box.querySelectorAll('.dp-tier'), function (t) { t.hidden = active && !t.querySelector('li.dp-card:not([hidden])'); });
    [].forEach.call(box.querySelectorAll('.dm-tile[data-topic]'), function (b) { b.setAttribute('aria-pressed', String(flt.topic === b.getAttribute('data-topic'))); });
    [].forEach.call(box.querySelectorAll('.dl-lane'), function (b) { b.setAttribute('aria-pressed', String(flt.lane === b.getAttribute('data-lane'))); });
    var sub = document.getElementById('dl-sub'), lane = lx && lx.L.LANES.filter(function (l) { return l.id === flt.lane; })[0];
    if (sub) { sub.textContent = lane && lane.sub || ''; sub.hidden = !(lane && lane.sub); }
    var empty = document.getElementById('dl-empty'); if (empty) empty.hidden = !(active && !left);
    var live = document.getElementById('dl-live'); if (live) live.textContent = active ? (left ? M('filterShown', 'מוצגים {n} נושאים').replace('{n}', left) : M('filterNone', 'אין נושאים בבחירה הזו')) : '';
  }
  function wireView(box) {
    [].forEach.call(box.querySelectorAll('.dm-tile[data-topic]'), function (b) {
      b.addEventListener('click', function () {
        flt.topic = flt.topic === b.getAttribute('data-topic') ? null : b.getAttribute('data-topic'); applyFilter(box);
        var sec = document.getElementById('dp-sec-high') || box.querySelector('.dp-tier:not([hidden])'); if (flt.topic && sec) sec.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      });
    });
    [].forEach.call(box.querySelectorAll('.dl-lane'), function (b) { b.addEventListener('click', function () { flt.lane = b.getAttribute('data-lane'); applyFilter(box); }); });
    var reset = document.getElementById('dl-reset'); if (reset) reset.addEventListener('click', function () { flt.lane = 'all'; flt.topic = null; applyFilter(box); });
  }

  function reveal() {
    var box = document.getElementById('result'); if (!box) return;
    lx = laneCtx(); flt = { lane: 'all', topic: null };
    if (lx) lx.bar = lx.L.laneBar(res.highCards.filter(function (c) { return !lx.personal(c); }), lx);
    var hi = res.highCards, mi = res.missingItems, lo = res.lowCards, n = hi.length, html = '';
    // The page heading is neutral; the tier names are the section titles. The count (or the reason for no result) is the line under the heading.
    var sub = n ? (n === 1 ? M('foundOne', 'נושא אחד בסבירות גבוהה שכדאי לבדוק') : M('found', '{n} נושאים בסבירות גבוהה שכדאי לבדוק').replace('{n}', n))
      : mi.length ? M('insufficient', 'חסר לנו מידע כדי להצביע על הזדמנות לבדיקה') + '. ' + M('insufficientBody', '') : M('none', 'לא עלה נושא מיוחד לבדיקה כרגע') + '. ' + M('noneBody', '');
    html += '<div class="head"><div class="goldline" aria-hidden="true"></div><h1 id="rt">' + esc(M('resultTitle', 'תוצאות הבדיקה המעמיקה')) + '</h1>' +
      '<p class="sub dp-resultsub">' + esc(sub) + '</p><p class="prelim">תוצאות ראשוניות בלבד</p></div>';
    html += mapHtml() + laneBarHtml() + (lx ? '<p class="sr" role="status" id="dl-live"></p><p class="dl-empty" id="dl-empty" hidden>' + esc(M('filterNone', 'אין נושאים בבחירה הזו')) + '. <button type="button" class="btn link" id="dl-reset">' + esc(M('filterReset', 'חזרה לכל הנושאים')) + '</button></p>' : '');
    html += tierHtml('high', hi, M('highTitle', 'סבירות גבוהה'), M('highSub', ''));
    html += tierHtml('missing', mi, M('missingTitle', 'חסר מידע — כדאי להשלים בדיקה'), M('missingSub', ''));
    html += tierHtml('low', lo, M('lowTitle', 'סבירות נמוכה'), M('lowSub', ''));
    html += '<div class="cta-row dp-cta">' +
      (!n ? '<button type="button" class="btn link" id="fix">לחזור ולתקן תשובות</button>' : '') + '<a class="btn link" href="/kaspchem">לבדוק תחום אחר</a></div>';
    html += '<p class="brand-sign">כספכם · אל תוותרו על שלכם.</p>';   // the official slogan, as plain text, at the foot of every result
    box.innerHTML = html;
    if (n) box.classList.add('found');
    var rt = document.getElementById('rt'); rt.setAttribute('tabindex', '-1'); rt.focus({ preventScroll: true });
    C.wireFix(function () { C.fixLast(); });
    // 1.1 item 16: several services together, the fields that came up as likely first (nothing happens while the switch is off)
    if (n && C.offerServices) C.offerServices(box, box.querySelector('.dp-cta'), hi.map(function (c) { return c.topicId; }), { title: 'בתחומים שעלו בבדיקה' });
    [].forEach.call(box.querySelectorAll('.dp-tog'), function (tog) {
      tog.addEventListener('click', function () {
        var more = document.getElementById(tog.getAttribute('aria-controls')), open = tog.getAttribute('aria-expanded') === 'true';
        more.hidden = open; tog.setAttribute('aria-expanded', String(!open));
        tog.textContent = open ? 'הצגת כל הנושאים (' + tog.dataset.n + ')' : 'הצגת פחות';
      });
    });
    [].forEach.call(box.querySelectorAll('.dp-fill'), function (b) { b.addEventListener('click', function () { C.goTo(b.dataset.ask); }); });
    if (lx) wireView(box);
  }

  window.KaspDeep = { init: init, step: step, result: result };
})();

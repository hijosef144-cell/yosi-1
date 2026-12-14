(function () {
  'use strict';
  var E = window.KaspchemEngine;
  var app = document.getElementById('app');
  var main = document.getElementById('main');
  var PREVIEW = window.KASPCHEM_PREVIEW_TOPIC || '';   // set only by the administrators' preview page (admin/kaspchem/preview.js)
  var topicId = PREVIEW || (location.pathname.match(/\/kaspchem\/check\/([a-z-]+)/) || [])[1];
  var claims = []; // the ids of findings that are filed as a claim (from the config)
  var settings = {}, prices = [], busy = false, topics = [], topic = null, answers = {}, order = [], enc = '', goingBack = false, selected = null, several = [];
  var dcfg = null, D = null; // the deep check (kind "deep") only: its composed config, and its screens (assets/deep.js, loaded on demand). Both stay null for every other check.
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var STORE = (PREVIEW ? 'kaspchem-preview:' : 'kaspchem:') + topicId;
  var GENERIC_ENC = ['מצוין, ממשיכים.', 'עוד קצת ואנחנו שם.', 'כמעט סיימנו.'];

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function save() { try { sessionStorage.setItem(STORE, JSON.stringify({ a: answers, o: order })); } catch (e) {} }
  function load() { try { var d = JSON.parse(sessionStorage.getItem(STORE) || 'null'); if (d && d.a) { answers = d.a; order = d.o || []; } } catch (e) {} }
  function focusMain() { main.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); }

  /* ---------- data ---------- */
  var LOAD_MS = 15000; // a request that takes longer than this counts as failed
  function fetchJson(u) {
    return new Promise(function (resolve, reject) {
      var ctl = window.AbortController ? new AbortController() : null, done = false;
      var timer = setTimeout(function () { if (!done) { done = true; if (ctl) { try { ctl.abort(); } catch (e) {} } reject(new Error('timeout')); } }, LOAD_MS);
      fetch(u, ctl ? { signal: ctl.signal } : undefined).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (j) { if (!done) { done = true; clearTimeout(timer); resolve(j); } }, function (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } });
    });
  }
  // The content did not load (error, timeout, malformed answer, or a part the check needs is missing): say so, offer to try again, and show nothing partial.
  function loadFail(deep, unavailable) {
    document.title = (deep ? 'בדיקה מעמיקה' : 'בדיקה') + ' – כספכם';
    var m = (topic && topic.messages) || {}, title = unavailable ? (m.unavailableTitle || 'הבדיקה המעמיקה אינה זמינה כרגע') : (deep ? (m.loadFailTitle || 'לא הצלחנו לטעון את הבדיקה') : 'לא הצלחנו לטעון את השאלון');
    var body = unavailable ? (m.unavailableBody || 'חלק מהתוכן שהבדיקה זקוקה לו אינו זמין כרגע, ולכן לא נריץ אותה בצורה חלקית. נסו שוב מאוחר יותר.') : 'נסו שוב בעוד רגע. אם זה חוזר, אפשר לחזור לדף הראשי.';
    app.innerHTML = '<div class="dp-fail" id="load-fail" role="alert"><h1>' + esc(title) + '</h1><p>' + esc(body) + '</p><div class="cta-row"><button type="button" class="btn" id="retry">נסו שוב</button>' +
      (unavailable ? '<a class="btn link" href="/kaspchem/family">לבדיקה מקצועית ומקיפה</a>' : '') + '<a class="btn link" href="/kaspchem">חזרה לדף הראשי</a></div></div>';
    document.getElementById('retry').addEventListener('click', boot);
    var h = app.querySelector('h1'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
  function boot() {
    topic = null; dcfg = null; answers = {}; order = []; busy = false;
    app.innerHTML = '<p>טוענים את השאלון…</p>';
    var api = fetchJson('/api/kaspchem/config').then(function (c) { if (!c || !Array.isArray(c.topics)) throw new Error('malformed'); return c; });
    (topicId === 'deep' ? api : api.catch(function () { // fallback when the API is down: the ten topics and the entry routes (quick check), both static files. Never for the deep check: its switch would be unknown.
      return Promise.all([fetchJson('/kaspchem/content/topics.json'), fetchJson('/kaspchem/content/routes.json').catch(function () { return { topics: [] }; })])
        .then(function (r) { return { topics: r[0].topics.concat((r[1].topics || []).filter(function (t) { return t.kind !== 'deep'; })) }; }); // API down: the deep check is never shown (its switch is unknown)
    }))
    .then(function (c) {
      topics = c.topics; settings = c.settings || {}; prices = c.prices || []; claims = c.claim || [];
      topic = topics.filter(function (t) { return t.id === topicId; })[0];
      if (!topic && topicId === 'deep') { // switched off (or unknown): a friendly page, nothing about the check itself is loaded or computed
        document.title = 'בדיקה מעמיקה – בקרוב – כספכם';
        app.innerHTML = '<div class="dp-soon"><h1>הבדיקה המעמיקה תיפתח בקרוב</h1><p>אנחנו עדיין מכינים אותה. בינתיים אפשר לעשות בדיקה מקצועית ומקיפה, או לבדוק תחום מסוים.</p><div class="cta-row dp-soon-row"><a class="btn" href="/kaspchem/family">לבדיקה מקצועית ומקיפה</a><a class="btn link" href="/kaspchem/topics">לכל התחומים</a></div></div>';
        return;
      }
      if (!topic) { app.innerHTML = '<h1>התחום לא נמצא</h1><p><a href="/kaspchem/topics">לכל התחומים</a></p>'; return; }
      document.title = topic.kind === 'router' ? topic.name + ' – כספכם' : topic.name + ' – בדיקה בכספכם';
      return withStation(function () { // station mode (?station=1) loads its own script first; every other visit goes straight on
        if (topic.kind === 'deep') return startDeep();
        topic = alone(topic);
        load();
        answers = E.pruneAnswers(topic, answers);
        Object.keys(answers).forEach(function (k) { var qd = topic.questions.filter(function (x) { return x.id === k; })[0]; if (!qd || !!qd.multi !== Array.isArray(answers[k]) || [].concat(answers[k]).some(function (id) { return !qd.options.some(function (o) { return o.id === id; }); })) delete answers[k]; }); // stale shape or a removed option after a questionnaire edit
        answers = E.pruneAnswers(topic, answers); // an answer dropped above may have been what made a later question visible
        order = order.filter(function (id) { return answers[id] != null; });
        history.replaceState({ n: order.length }, '');
        step();
      });
    })
    .catch(function () { loadFail(topicId === 'deep', false); });
  }

  // A topic's own check leaves out what exists only for the deep check (questions and rules marked deepOnly). Same filter as the server (content.js: standalone).
  function alone(t) {
    function keep(x) { return !x.deepOnly; }
    return t.kind === 'router' || !t.questions.concat(t.rules || []).some(function (x) { return x.deepOnly; }) ? t
      : Object.assign({}, t, { questions: t.questions.filter(keep), rules: (t.rules || []).filter(keep) });
  }

  /* ---------- station mode: the stand at a synagogue event (assets/station.js, loaded only when the address says so) ---------- */
  var STATION = /(?:^|[?&])station=1(?:&|$)/.test(location.search), stationOn = false;
  function withStation(next) {
    if (!STATION || stationOn) return next();
    stationOn = true;
    var sc = document.createElement('script'); sc.src = '/kaspchem/assets/station.js';
    sc.onload = function () { try { window.KaspStation.init(ctx); } catch (e) {} next(); };
    sc.onerror = function () { stationOn = false; next(); };
    document.head.appendChild(sc);
  }

  /* ---------- the deep check: composed here from the route and the served topics; its screens live in assets/deep.js ---------- */
  function findQ(id) { return (dcfg || topic).questions.filter(function (x) { return x.id === id; })[0]; }
  function prune(a) { return dcfg ? E.deepPrune(dcfg, a) : E.pruneAnswers(topic, a); }
  function startDeep() {
    // a malformed route or a missing part the route requires is NOT run in a reduced form: it is the "not available" state
    if (!topic.profile || !Array.isArray(topic.profile.questions) || !Array.isArray(topic.requires)) throw new Error('malformed route');
    dcfg = E.buildDeep(topic, topics);
    if (dcfg.unavailable) { dcfg = null; return loadFail(true, true); }
    if (window.KaspDeep) return deepReady(); // loaded on an earlier try
    // one optional file first: the result view (map, lanes, reasons). If it does not load, the result is simply the three tiers.
    var pre = ['/kaspchem/assets/deep-lanes.js'];
    (function nextPre() { var src = pre.shift(); if (!src) return loadDeep(); var ps = document.createElement('script'); ps.src = src; ps.onload = ps.onerror = nextPre; document.head.appendChild(ps); })();
    function loadDeep() {
      var sc = document.createElement('script');
      sc.src = '/kaspchem/assets/deep.js';
      sc.onload = deepReady;
      sc.onerror = function () { dcfg = null; loadFail(true, false); };
      document.head.appendChild(sc);
    }
    function deepReady() {
      D = window.KaspDeep; D.init(ctx);
      load();
      answers = prune(answers);
      Object.keys(answers).forEach(function (k) { var qd = findQ(k); if (!qd || !!qd.multi !== Array.isArray(answers[k]) || [].concat(answers[k]).some(function (id) { return !qd.options.some(function (o) { return o.id === id; }); })) delete answers[k]; }); // stale shape or a removed option
      answers = prune(answers);
      order = order.filter(function (id) { return answers[id] != null; });
      history.replaceState({ n: order.length }, '');
      step();
    }
  }
  // what the deep screens may use of this file (they never touch the lead form or the stored answers except through these)
  var ctx = {
    app: app, E: E, esc: esc, reduce: reduce,
    topic: function () { return topic; }, cfg: function () { return dcfg; }, topics: function () { return topics; }, settings: function () { return settings; }, prices: function () { return prices; },
    answers: function () { return answers; }, order: function () { return order; }, goingBack: function () { var g = goingBack; goingBack = false; return g; },
    onPick: function (ev) { return onPick(ev); }, onToggle: function (ev) { return onToggle(ev); }, commitMulti: function (q) { return commitMulti(q); },
    crumb: function () { return crumb(); }, focusMain: function () { return focusMain(); }, findingExtras: function (f) { return findingExtras(f); },
    offerServices: function (box, before, first, o) { return offerServices(box, before, first, o); },   // 1.1 item 16
    offerAsk: function (before, ids) { offerAsk(before, ids); },
    cards: { html: cardHtml, wrap: answerCards, cls: cardsClass, label: labelOf, hidden: isHidden, picture: pictureOf, nav: navRow, wireSkip: wireSkip },
    back: function () { history.back(); },
    fixLast: function () { var last = order.pop(); delete answers[last]; save(); goingBack = true; step(); },
    goTo: function (id) { // complete an earlier answer: only that answer is taken back (and whatever depended on it is dropped by pruning); every other answer is kept
      if (answers[id] == null) return false;
      delete answers[id]; answers = prune(answers); order = order.filter(function (k) { return answers[k] != null; });
      save(); goingBack = true; history.pushState({ n: order.length }, ''); step(); return true;
    },
    wireFix: function (onFix) { // the "fix my answers" button on a result screen
      var fix = document.getElementById('fix'); if (fix && onFix) fix.addEventListener('click', onFix);
    },
    wirePrint: function (box) { return wirePrint(box); }
  };
  // "print the summary": everything that is folded is opened for the paper and folded back afterwards. Nothing leaves the device.
  function wirePrint(box) {
    var b = box.querySelector('#rs-print'); if (!b) return;
    b.addEventListener('click', function () {
      var closed = [].slice.call(box.querySelectorAll('details:not([open])')), hidden = [].slice.call(box.querySelectorAll('.dp-rest[hidden], #rs-more[hidden], li.dp-card[hidden], .dp-tier[hidden]'));
      closed.forEach(function (d) { d.open = true; }); hidden.forEach(function (h) { h.hidden = false; });
      var done = function () { window.removeEventListener('afterprint', done); closed.forEach(function (d) { d.open = false; }); hidden.forEach(function (h) { h.hidden = true; }); };
      window.addEventListener('afterprint', done);
      window.print();
    });
  }

  /* ---------- question screen ---------- */
  function crumb() { return '<div class="crumb">' + KaspIcon(topic.icon, 28) + '<span>' + esc(topic.name) + '</span><span class="kp-mini" aria-hidden="true">' + KaspProgress.miniHtml() + '</span></div>'; }

  function sparks() {
    var h = '';
    for (var i = 0; i < 10; i++) h += '<i style="--a:' + (i * 36) + 'deg;--d:' + (3.2 + (i % 3) * 0.9) + 'rem"></i>';
    return h;
  }

  var CHECK = '<svg class="ck" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><path d="M3 7.4l2.7 2.7L11 4.6"/></svg>';   // a finished step: a small check inside the step
  function segs(p) {
    var h = '';
    for (var i = 0; i < p.total; i++) h += '<span class="' + (i < p.done ? 'done' + (i === p.done - 1 ? ' new' : '') : i === p.done ? 'cur' : '') + '">' + (i < p.done ? CHECK : '') + '</span>';
    return h;
  }

  /* ---------- answers as cards (1.1): a drawing and a plain sentence, no dot. "Skip the question" picks an answer that is not shown; a rarer situation sits under "more situations". ---------- */
  function isHidden(o) { return !!(o.skip || o.pna); }
  function isOn(q, o) { return q.multi ? [].concat(answers[q.id] || []).indexOf(o.id) !== -1 : answers[q.id] === o.id; }
  function skipOption(q) { // "prefer not to answer" when the question has it, otherwise the answer marked for skipping, otherwise its "not known"
    var o = q.options;
    return o.filter(function (x) { return x.pna; })[0] || o.filter(function (x) { return x.skip; })[0] || o.filter(function (x) { return x.unknown; })[0] || null;
  }
  // a wording that asks for help is used only where there is help to give: the lead gate is open and the subject of the question has an approved public price
  function labelOf(q, o) {
    if (!o.helpLabel || STATION || !leadOpen()) return o.label;
    var subjects = q.topicId ? [q.topicId] : topic.kind !== 'router' ? [topic.id] : topic.rules.filter(function (r) { return JSON.stringify(r.when).indexOf('"q":"' + q.id + '"') !== -1; }).map(function (r) { return r.finding.topic; });
    return prices.some(function (p) { return p && subjects.indexOf(p.topic) !== -1; }) ? o.helpLabel : o.label;
  }
  function pictureOf(o) { return window.KaspArt && o.icon && !isHidden(o) ? window.KaspArt.icon(o.icon) : ''; } // decoration only: the sentence is the answer
  function cardsClass(q, options) {
    var shown = options.filter(function (o) { return !isHidden(o) && !o.more; });
    if (!shown.some(pictureOf)) return '';
    return ' dp-opts-cards' + (shown.length <= 3 && shown.every(function (o) { return labelOf(q, o).length <= 44 && !o.group; }) ? ' opts-few opts-n' + shown.length : '');
  }
  function cardHtml(q, o) {
    var pic = pictureOf(o);
    return '<button type="button" class="opt' + (q.multi ? ' chk' : '') + (pic ? ' dp-picopt' : '') + '" role="' + (q.multi ? 'checkbox' : 'radio') + '" aria-checked="' + isOn(q, o) + '" data-q="' + esc(q.id) + '" data-o="' + esc(o.id) + '"' + (o.exclusive ? ' data-x="1"' : '') + (isHidden(o) ? ' hidden' : '') + '>' + pic + '<span class="dp-lbl">' + esc(labelOf(q, o)) + '</span></button>';
  }
  function answerCards(q, options, one, mainHtml) {
    var main = options.filter(function (o) { return !o.more; }), more = options.filter(function (o) { return o.more; });
    return (mainHtml != null ? mainHtml : main.map(one).join('')) +
      (more.length ? '<details class="opts-more"' + (more.some(function (o) { return isOn(q, o); }) ? ' open' : '') + '><summary>עוד מצבים</summary><div class="opts-more-in">' + more.map(one).join('') + '</div></details>' : '');
  }
  function navRow(q) {
    var skip = skipOption(q);
    if (!order.length && !skip) return '';
    return '<div class="nav-row dp-nav">' + (order.length ? '<button type="button" class="btn link" id="back">חזרה לשאלה הקודמת</button>' : '<span></span>') +
      (skip ? '<button type="button" class="btn link dp-skip" id="dp-skip" data-o="' + esc(skip.id) + '">דלג על השאלה</button>' : '') + '</div>';
  }
  function wireSkip(q) { // skipping IS answering, with the answer that is not shown
    var sk = document.getElementById('dp-skip'); if (!sk) return;
    sk.addEventListener('click', function () {
      var btn = app.querySelector('.opt[data-o="' + sk.dataset.o + '"]'); if (!btn) return;
      if (q.multi && btn.getAttribute('aria-checked') === 'true') btn.setAttribute('aria-checked', 'false');
      btn.click();
      if (q.multi) { var go = document.getElementById('mgo'); if (go && !go.disabled) go.click(); }
    });
  }

  function step() {
    busy = false;
    if (D) return D.step(); // the deep check draws its own screens
    var q = E.nextQuestion(topic, answers);
    if (!q) return result();
    var p = E.progress(topic, answers);
    var pct = Math.round(p.done / p.total * 100);
    var intro = p.done === 0 ? window.KaspResults.badge(topic.id) + '<p class="help" style="margin-bottom:1rem">' + esc(topic.intro) + '</p>' : '';
    app.innerHTML =
      crumb() +
      '<div class="progress segs" role="progressbar" aria-valuemin="0" aria-valuemax="' + p.total + '" aria-valuenow="' + p.done + '" aria-label="התקדמות בשאלון">' + segs(p) + '</div>' +
      '<div class="pmeta"><span class="pct"><b>' + pct + '%</b> מהשאלון הושלם</span><span class="sr">שאלה ' + (p.done + 1) + ' מתוך ' + p.total + '</span><span class="enc" aria-live="polite">' + esc(enc) + '</span></div>' +
      '<section class="q ' + (reduce ? '' : 'slide-in') + '" aria-labelledby="qt">' + intro +
      '<h1 id="qt">' + esc(q.text) + '</h1>' + (q.help ? '<p class="help">' + esc(q.help) + '</p>' : '') +
      (q.explain ? '<details class="explain"><summary>מה הכוונה?</summary><p>' + esc(q.explain) + '</p></details>' : '') +   // optional: a longer explanation behind one tap; it never answers the question ("I do not know" stays a separate answer)
      (q.multi ? '<p class="multihint">אפשר לבחור יותר מתשובה אחת</p>' : '') +
      '<div class="opts' + cardsClass(q, q.options) + '" role="' + (q.multi ? 'group' : 'radiogroup') + '" aria-labelledby="qt">' + answerCards(q, q.options, function (o) { return cardHtml(q, o); }) + '</div>' +
      (q.multi ? '<div class="multi-go"><button type="button" class="btn" id="mgo"' + ([].concat(answers[q.id] || []).length ? '' : ' disabled') + '>המשך</button></div>' : '') +
      navRow(q) + '</section>';
    app.querySelector('.opts').addEventListener('click', q.multi ? onToggle : onPick);
    var go = document.getElementById('mgo'); if (go) go.addEventListener('click', function () { commitMulti(q); });
    var b = document.getElementById('back'); if (b) b.addEventListener('click', function () { history.back(); });
    wireSkip(q);
    KaspProgress.set(p.done / p.total, { back: goingBack }); goingBack = false;
    focusMain();
  }

  function onPick(ev) {
    var btn = ev.target.closest('.opt'); if (!btn || busy) return;
    busy = true; // ignore taps during the short transition so a double-tap can't answer the next question
    var q = btn.dataset.q, o = btn.dataset.o;
    [].forEach.call(app.querySelectorAll('.opt'), function (x) { x.setAttribute('aria-checked', x === btn); });
    var changed = JSON.stringify(answers[q]) !== JSON.stringify(o);
    answers[q] = o;
    if (order.indexOf(q) === -1) order.push(q);
    if (changed) { answers = prune(answers); order = order.filter(function (id) { return answers[id] != null; }); }
    var qdef = findQ(q);
    enc = dcfg ? '' : (qdef.encourage || GENERIC_ENC[Math.min(order.length - 1, GENERIC_ENC.length - 1)]);
    save();
    history.pushState({ n: order.length }, '');
    setTimeout(step, reduce ? 0 : 180); // brief confirmation of the tap before moving on
  }

  // Multi-select: toggling never advances; the explicit "continue" button commits. Exclusive options ("none of these", "not sure") clear the rest.
  function onToggle(ev) {
    var btn = ev.target.closest('.opt'); if (!btn || busy) return;
    var wasOn = btn.getAttribute('aria-checked') === 'true';
    var all = [].slice.call(app.querySelectorAll('.opt'));
    if (btn.dataset.x) all.forEach(function (x) { x.setAttribute('aria-checked', x === btn ? String(!wasOn) : 'false'); });
    else { all.forEach(function (x) { if (x.dataset.x) x.setAttribute('aria-checked', 'false'); }); btn.setAttribute('aria-checked', String(!wasOn)); }
    var any = all.some(function (x) { return x.getAttribute('aria-checked') === 'true'; });
    var go = document.getElementById('mgo'); if (go) go.disabled = !any;
  }

  function commitMulti(q) {
    if (busy) return;
    var picked = [].slice.call(app.querySelectorAll('.opt')).filter(function (x) { return x.getAttribute('aria-checked') === 'true'; }).map(function (x) { return x.dataset.o; });
    if (!picked.length) return;
    busy = true;
    var changed = JSON.stringify(answers[q.id]) !== JSON.stringify(picked);
    answers[q.id] = picked;
    if (order.indexOf(q.id) === -1) order.push(q.id);
    if (changed) { answers = prune(answers); order = order.filter(function (id) { return answers[id] != null; }); }
    enc = dcfg ? '' : (q.encourage || GENERIC_ENC[Math.min(order.length - 1, GENERIC_ENC.length - 1)]);
    save();
    history.pushState({ n: order.length }, '');
    step();
  }

  window.addEventListener('popstate', function () {
    if (!topic) return;
    if (order.length) { var last = order.pop(); delete answers[last]; enc = ''; save(); goingBack = true; step(); }
  });

  /* ---------- result ---------- */
  var res = null;
  var PRELIM = '<p class="prelim">תוצאות ראשוניות בלבד</p>'; // the only caveat on the result screen
  function result() {
    if (D) return D.result();
    res = E.evaluate(topic, answers);
    enc = '';
    app.innerHTML = crumb() + '<div class="progress segs" aria-hidden="true">' + segs({ done: E.progress(topic, answers).total, total: E.progress(topic, answers).total }) + '</div><div style="height:1.2rem"></div>' +
      '<section class="result" id="result" aria-labelledby="rt"><div class="scan" id="scan"><div class="ring" aria-hidden="true"></div><p>מסכמים את התשובות שלכם…</p></div></section>';
    KaspProgress.set(1);
    focusMain();
    setTimeout(reveal, reduce ? 0 : 1300);
  }

  function reveal() {
    var box = document.getElementById('result'); if (!box) return;
    var m = topic.messages, n = res.cardCount != null ? res.cardCount : res.count, html = '';
    var routerTwoTier = topic.kind === 'router' && (res.outcome === 'found' || (res.outcome === 'insufficient' && res.infoCardCount > 0));
    var R = window.KaspResults, outcome = res.outcome, cards = [];
    if (!routerTwoTier && outcome === 'found') { // a finding whose last day passed is not shown
      cards = R.order(R.current(res.cards || res.findings, R.today(), topic.rules), isClaim);
      n = cards.length; if (!n) outcome = 'none';
    }
    var ask = askReady() && (outcome === 'found' || outcome === 'insufficient');
    if (routerTwoTier) {
      html += routerResult(res, m);
    } else if (outcome === 'found') {
      html += '<div class="head"><div class="big" id="num">' + (reduce ? n : 0) + '</div><div class="bigcap">נושאים שכדאי לברר</div><div class="goldline" aria-hidden="true"></div>' +
        (referralMode() ? warmHeadline(n) : '<h1 id="rt">' + esc(n === 1 ? 'זיהינו נושא אחד שכדאי לבדוק' : m.found.replace('{n}', n)) + ' ב' + esc(topic.name) + '</h1>') +
        PRELIM + '</div>' +
        '';
      var list = resultList(cards);
      var pathsPart = referralReady() ? pathsHtml() : ask ? askHtml(NO_PROVIDER) : '';
      var ctaRow = '<div class="cta-row"><button type="button" class="btn' + (referralReady() || multiOn() || ask ? ' link' : '') + '" id="rs-print">הדפסת הסיכום</button><a class="btn link" href="/kaspchem">לבדוק תחום אחר</a></div>';
      html += referralMode() ? summaryFirst(cards, list, pathsPart, ctaRow) : list + pathsPart + ctaRow;   // 3.12: with the automatic route the screen is short: what came up, the way on, and the long explanations folded below
    } else if (outcome === 'insufficient') {
      html += '<div class="head"><h1 id="rt">' + esc(m.insufficient) + '</h1><p class="sub">' + esc(m.insufficientBody) + '</p>' + PRELIM + '</div>' + (ask ? askHtml(NO_PROVIDER) : '') +
        '<div class="cta-row" style="margin-top:1.6rem"><button type="button" class="btn ghost" id="fix" style="color:#fff">לחזור ולתקן תשובות</button><a class="btn link" href="/kaspchem">לבדוק תחום אחר</a></div>';
    } else {
      html += '<div class="head"><h1 id="rt">' + esc(m.none) + '</h1><p class="sub">' + esc(m.noneBody) + '</p>' + PRELIM + '</div>' +
        '<div class="cta-row" style="margin-top:1.6rem"><a class="btn" href="/kaspchem">לבדוק תחום אחר</a><button type="button" class="btn link" id="fix">לחזור ולתקן תשובות</button></div>';
    }
    if (referralReady() && outcome === 'found') html += '<div id="lead-slot"></div>';
    html += '<p class="brand-sign">כספכם · אל תוותרו על שלכם.</p>';   // the official slogan, as plain text, at the foot of every result
    box.innerHTML = html;
    if (outcome === 'found' && n > 0) box.classList.add('found');
    if (outcome === 'found' && !reduce && n > 0 && document.getElementById('num')) countUp(document.getElementById('num'), n);
    wirePrint(box); wireList(box);
    document.getElementById('rt').setAttribute('tabindex', '-1'); document.getElementById('rt').focus({ preventScroll: true });
    if (routerTwoTier) wireRouter();
    var cta = document.getElementById('cta'); if (cta) cta.addEventListener('click', openForm);
    wireChooser(box);
    wireAsk();
    // 1.1 item 16: after a topic check, or after a quick check that pointed at topics (which establishes nothing, and the list says so)
    if (outcome === 'found') offerServices(box, box.querySelector('.cta-row'), routerTwoTier ? (res.cards || []).map(function (c) { return c.topic || c.group; }) : [topic.id],
      { quick: topic.kind === 'router', title: topic.kind === 'router' ? 'בתחומים שהבדיקה הצביעה עליהם' : 'בתחום שבדקתם' });
    var fix = document.getElementById('fix'); if (fix) fix.addEventListener('click', function () { var last = order.pop(); delete answers[last]; save(); goingBack = true; step(); });
  }

  // which findings are filed as a claim (a content tag of the extended check, sent on its own): the card then says so
  function isClaim(f) {
    return (f.parts || [f]).some(function (p) { var id = String(p.base || p.id || ''); return claims.indexOf(id) !== -1 || claims.indexOf(topic.id + '.' + id) !== -1; });
  }
  var CAP = 4;
  function resultList(cards) {
    var R = window.KaspResults;
    var one = function (f, i) {
      var c = isClaim(f);
      return R.cardHtml({ cid: f.id || '', open: i === 0, title: f.title, tag: c ? 'להגשה' : 'לבדיקה', tagKind: c ? 'claim' : 'check', icon: KaspIcon(topic.icon, 24),
        attrs: ' style="animation-delay:' + (reduce ? 0 : 500 + i * 160) + 'ms"', body: R.bodyHtml(f) });
    };
    var top = cards.slice(0, CAP), more = cards.slice(CAP);
    return '<div class="rs-sheet">' + R.badge(topic.id) + (cards.length > 1 ? '<h2 class="rs-start">מאיפה להתחיל</h2>' : '') + '<ul class="finds rs-list">' + top.map(one).join('') + '</ul>' +
      (more.length ? '<ul class="finds rs-list" id="rs-more" hidden>' + more.map(function (f, i) { return one(f, i + CAP); }).join('') + '</ul>' +
        '<div class="rs-tog-row"><button type="button" class="btn rs-tog" id="rs-tog" aria-expanded="false" aria-controls="rs-more" data-n="' + more.length + '">' + R.moreLabel(more.length) + '</button></div>' : '') + '</div>';
  }
  function wireList(box) {
    var tog = box.querySelector('#rs-tog'); if (!tog) return;
    tog.addEventListener('click', function () {
      var more = box.querySelector('#rs-more'), open = tog.getAttribute('aria-expanded') === 'true';
      more.hidden = open; tog.setAttribute('aria-expanded', String(!open));
      tog.textContent = open ? window.KaspResults.moreLabel(Number(tog.dataset.n)) : 'הצגת פחות';
    });
  }

  /* ---- the way on from a result: act yourself, or ask for a professional. Shown ONLY while the lead gate is open (public.legal_approved = true, set by an
     administrator after the legal texts are approved). While it is closed the result screen is exactly the self-help screen of version 1.0. ---- */
  // Owner decision of 3.11: the professional option appears ONLY when a service is defined, a provider fits and the price is approved. Here that is: the lead gate is
  // open AND this topic has at least one price that an administrator approved AND made public (the config returns only those; no internal price, cost or commission).
  function leadOpen() { return settings.legal_approved === true; }
  function topicPrices() { return prices.filter(function (p) { return p && p.topic === topic.id; }); }   // approved AND public rows only (the config returns nothing else)
  function referralReady() { return !multiOn() && leadOpen() && topicPrices().length > 0; }
  /* ---- no active provider in this field (owner, 12.12): the family may still ask Kaspchem to call back. No service is chosen and nothing is passed to anyone: the server stores a request without a
     provider, and the consent is the contact consent the lawyer approved (never the transfer one). Not on the stand, and not on the quick check (its fields have pages of their own). ---- */
  var NO_PROVIDER = 'כרגע אין באתר נותן שירות בתחום הזה. ';
  function askReady() { return leadOpen() && !STATION && topic.kind !== 'router' && topic.kind !== 'deep' && topicPrices().length === 0; }
  function askHtml(lead) {
    return '<section class="paths ask-way" aria-labelledby="ask-h"><h2 id="ask-h">רוצים שנחזור אליכם?</h2><div class="path path-pro"><p>' + lead + 'אפשר להשאיר פרטים ונחזור אליכם בנושא הבדיקה. הפרטים לא יועברו לנותן שירות בלי אישורכם.</p>' +
      '<button type="button" class="btn" id="ask" aria-expanded="false">אני רוצה שיחזרו אליי</button></div><div id="ask-slot"></div></section>';
  }
  function wireAsk() { var b = document.getElementById('ask'); if (b) b.addEventListener('click', function () { openForm(true); }); }
  // the extended check covers several fields: offered only when none of the fields that came up has an active provider (a field that has one keeps its own way on, from its card)
  function offerAsk(before, ids) {
    if (!leadOpen() || STATION || !before || ids.some(function (id) { return prices.some(function (p) { return p && p.topic === id; }); })) return;
    before.insertAdjacentHTML('beforebegin', askHtml(ids.length ? 'כרגע אין באתר נותן שירות בתחומים שעלו. ' : ''));
    var print = document.getElementById('rs-print'); if (print) print.classList.add('link');
    wireAsk();
  }
  function shekel(n) { var v = Number(n); return isFinite(v) ? v.toLocaleString('he-IL', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₪' : ''; }   // an approved 250.50 is shown as 250.50, never rounded
  /* ---- 3.12: the automatic route. When every offered service of this topic carries its provider and the automatic referral is open (private.referral_email_enabled), the family CHOOSES one service,
     confirms in the form that its details go to THAT provider, and the request is e-mailed to the provider with no administrator in between. Otherwise the card is exactly the one that was approved before. ---- */
  function referable(p) { return !!(p && p.referral === true && p.service_id && p.provider); }
  function referralMode() { var tp = topicPrices(); return !multiOn() && tp.length > 0 && tp.every(referable); }
  /* ---- 1.1 item 16: several services together. Only while the gate is open and the owner switched it on (public.multi_service_enabled), when there is more than one service to choose from, and never
     on the stand. It takes the place of the single choice. The list is assets/service-picker.js; the form, the consent and the sending are here. While the switch is off, nothing changes. ---- */
  function offered() { return prices.filter(function (p) { return referable(p) && p.topic; }); }
  function multiOn() { return leadOpen() && settings.multi_service_enabled === true && !STATION && offered().length > 1 && topicPrices().every(referable); }
  function offerServices(box, before, first, o) {
    if (!multiOn() || !before) return;
    var host = document.createElement('div'); host.id = 'svm';
    var slot = document.createElement('div'); slot.id = 'lead-slot';
    before.parentNode.insertBefore(host, before); before.parentNode.insertBefore(slot, before);
    several = [];
    function mount() {
      window.KaspPicker.mount(host, {
        offers: offered(), first: first, firstTitle: o.title, quick: o.quick, esc: esc, shekel: shekel,
        topicName: function (id) { var t = topicById(id); return t ? t.name : ''; },
        onChange: function (list) { several = list; renderMultiConsent(); },
        onContinue: function (list) { several = list; openForm(); }
      });
    }
    if (window.KaspPicker) return mount();
    var sc = document.createElement('script'); sc.src = '/kaspchem/assets/service-picker.js';
    sc.onload = mount; sc.onerror = function () { host.remove(); slot.remove(); };
    document.head.appendChild(sc);
  }
  /* CONSENT-MULTI-BEGIN (the wording is pinned by tests/referral-consent-pin.test.js: a change here needs a new version in referral.js and the lawyer's approval) */
  // Several services: ONE box, the lawyer's own of 04.12.2026, word for word, and it covers every service and provider the family chose (owner, 7.12: no box per provider; the wording is legally approved).
  // The choice is not repeated on the form (owner, 7.12). Who gives each service and what is passed on are said on the selection screen (assets/service-picker.js).
  var SHOWN_MULTI = 'multi-2026-12-v3';
  function multiConsentHtml() {
    return '<label class="check consent-one"><input type="checkbox" id="c-consent" aria-describedby="e-consent"><span id="consent-text">' + consentText() + '</span></label>';
  }
  /* CONSENT-MULTI-END */
  function renderMultiConsent() {   // a changed choice: the box is given again, unticked
    var el = document.getElementById('multi-consent'); if (el) { el.innerHTML = multiConsentHtml(); setErr('e-consent', '', null); }
  }
  function pathsChooseHtml() {   // the content of the second way (a professional): the services of the topic, the price statement, the next step
    var opts = topicPrices().map(function (p) { return '<label class="svc"><input type="radio" name="svc" value="' + esc(p.id) + '"><span class="svc-t"><b>' + esc(p.label) + '</b><small>נותן השירות: ' + esc(p.provider) + '</small></span><span class="svc-p">' + (p.price != null ? esc(shekel(p.price)) : '') + '</span></label>'; }).join('');
    return '<p>מעדיפים שבעל מקצוע עצמאי יטפל בזה? זו בחירה שלכם, והבדיקה אינה קובעת שאתם זקוקים לשירות מסוים. ' + payLine() + '</p>' +
      '<fieldset class="svc-list"><legend class="sr">בחירת שירות</legend>' + opts + '</fieldset>' +
      '<button type="button" class="btn" id="cta" aria-expanded="false" disabled>המשך לפרטים</button><p class="reassure">בחירת השירות והשארת הפרטים אינן מחייבות בתשלום. בשלב הבא תראו אילו פרטים יועברו ולמי, והם יישלחו רק אחרי שתאשרו.</p>';
  }
  /* CONSENT-TRANSFER-BEGIN (the wording is pinned by tests/referral-consent-pin.test.js: a change here needs a new version in referral.js and the lawyer's approval) */
  // The lawyer's answers of 04.12.2026: on the automatic route ONE box. Its text is the lawyer's own (only the spelling of "שיווקיים" fixed and "!!!" written as "!"); the last sentence is bold on the lawyer's note.
  var SHOWN_CONSENT = 'single-2026-12-v1';   // sent with the request: the server stores a consent only for the wording it knows the family was shown
  function consentText() { return 'אני מאשר/ת שכספכם או נותן השירות מטעמם הפועל כעצמאי, ייצור איתי קשר בנושאים שהוצגו לי, בהתאם ל<a href="/kaspchem/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a>. <b class="no-mkt">אנחנו לא שולחים מיילים שיווקיים כלל!</b>'; }
  // Not part of the consent: what is passed on, said next to the chosen service. The sentence under the choice promises it ("בשלב הבא תראו אילו פרטים יועברו ולמי").
  var SENT_LINE = 'יועברו לנותן השירות: שם, טלפון, דוא״ל, השירות שבחרתם וכותרות הממצאים מהבדיקה.';
  /* CONSENT-TRANSFER-END */
  function payLine() { return topicPrices().every(function (p) { return p.price != null; }) ? 'המחיר שמוצג הוא המחיר המוסכם לשירות, והתשלום הוא ישירות אליו.' : 'המחיר נקבע מול נותן השירות, והתשלום הוא ישירות אליו.'; }
  // 3.12 (owner's review of the screens): the headline is warm but hedged ("it may be"), and the chip under it still says the results are preliminary.
  function warmHeadline(n) { return '<h1 id="rt">' + esc(n === 1 ? 'יפה! מצאנו נושא אחד שכדאי לכם לבדוק' : 'יפה! מצאנו ' + n + ' נושאים שכדאי לכם לבדוק') + '</h1><p class="warm">ייתכן שמגיעים לכם כספים או הטבות שלא ניצלתם!</p>'; }
  // The result screen of the automatic route: what came up (titles only) with one honest line, then TWO ways on. Neither is open at first, so nothing long is forced on the family:
  // the first opens every next step and official link, the second opens the services, the prices and the way to the form.
  function summaryFirst(cards, list, pathsPart, ctaRow) {
    return '<section class="summary" aria-labelledby="sum-h"><h2 id="sum-h">בקצרה: מה עלה בבדיקה</h2><ul class="sumlist">' + cards.map(function (f) { return '<li>' + esc(f.title) + '</li>'; }).join('') + '</ul>' +
      '<p class="sum-note">אלה ממצאים כלליים מתוך התשובות שלכם. הם אינם אבחון, ואינם קובעים זכאות או צורך בשירות.</p></section>' +
      '<section class="paths ways" aria-labelledby="paths-h"><h2 id="paths-h">איך תרצו להמשיך?</h2><div class="way-btns">' +
      '<button type="button" class="way" id="wb-self" aria-expanded="false" aria-controls="way-self"><b>אני רוצה לבדוק ולטפל בעצמי</b><small>הצעדים הבאים והקישורים הרשמיים</small></button>' +
      '<button type="button" class="way way-pro" id="wb-pro" aria-expanded="false" aria-controls="way-pro"><b>אני רוצה עזרה מנותן שירות מקצועי</b><small>השירותים, המחירים וההמשך לטופס</small></button></div>' +
      '<div class="way-panel" id="way-self" role="region" aria-labelledby="wb-self" hidden>' + list + '</div>' +
      '<div class="way-panel path-pro" id="way-pro" role="region" aria-labelledby="wb-pro" hidden>' + pathsPart + '</div></section>' + ctaRow;
  }
  function wireChooser(box) {   // the chooser's own wiring: the two ways on; choosing a service enables the next step and names the provider in the consent
    if (!referralMode()) return;
    var ways = [['wb-self', 'way-self'], ['wb-pro', 'way-pro']];
    ways.forEach(function (w) {
      var b = document.getElementById(w[0]); if (!b) return;
      b.addEventListener('click', function () {
        var wasOpen = b.getAttribute('aria-expanded') === 'true';
        ways.forEach(function (x) { var xb = document.getElementById(x[0]), xp = document.getElementById(x[1]), on = x === w && !wasOpen; if (xb) { xb.setAttribute('aria-expanded', String(on)); xp.hidden = !on; } });
        if (!wasOpen) document.getElementById(w[1]).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
      });
    });
    var go = document.getElementById('cta'); if (!go) return;
    [].forEach.call(box.querySelectorAll('input[name=svc]'), function (r) { r.addEventListener('change', function () { selected = topicPrices().filter(function (p) { return String(p.id) === r.value; })[0] || null; go.disabled = !selected; renderSelection(); }); });
  }
  function selectionSummary() { return selected ? '<b>השירות שבחרתם:</b> ' + esc(selected.label) + '<br><span>' + (selected.price != null ? '<span class="nowrap">' + esc(shekel(selected.price)) + ' (מחיר מוסכם)</span> · ' : '') + 'נותן השירות: ' + esc(selected.provider) + '</span><br><small class="sent-line">' + SENT_LINE + '</small>' : ''; }
  function renderSelection() {   // a changed choice: the summary names the new service and provider, and the consent must be given again
    var sum = document.getElementById('sel-sum'), cs = document.getElementById('c-consent');
    if (sum) sum.innerHTML = selectionSummary(); if (cs) { cs.checked = false; setErr('e-consent', '', cs); }
  }
  function pathsHtml() {
    if (referralMode()) return pathsChooseHtml();
    var list = topicPrices().map(function (p) { return '<li><span>' + esc(p.label) + '</span><b>' + (p.price != null ? esc(shekel(p.price)) : 'המחיר נקבע לאחר בדיקה') + '</b></li>'; }).join('');
    return '<section class="paths" aria-labelledby="paths-h"><h2 id="paths-h">איך ממשיכים מכאן?</h2><div class="paths-grid">' +
      '<div class="path"><b>לפעול בעצמכם</b><p>בכל נושא שלמעלה מופיעים הצעד הבא וקישור לאתר הרשמי, כדי שתוכלו להתחיל כבר עכשיו.</p></div>' +
      '<div class="path path-pro"><b>שירות מקצועי דרך כספכם</b><p>מעדיפים שבעל מקצוע יטפל בזה? אלה השירותים שאפשר לקבל בתחום, והמחיר שסוכם:</p><ul class="pro-prices">' + list + '</ul>' +
      '<button type="button" class="btn" id="cta" aria-expanded="false">אני רוצה שיחזרו אליי</button><p class="reassure">השארת פרטים אינה מחייבת. נחזור אליכם כדי לבדוק יחד אם השירות מתאים לכם.</p></div>' +
      '</div></section>';
  }

  /* ---- the quick check (kind "router"): a personal heading + ONE sentence, then one card per recommended topic that links to that topic's own check ---- */
  function topicById(id) { return topics.filter(function (t) { return t.id === id && t.kind !== 'router'; })[0] || null; }
  var QK_CAP = 4; // firm cards shown at first; the rest is in the page, hidden until the user expands it
  function qkCard(x, i, label, cls) {
    var c = x.card, parts = c.parts || [c];
    return '<li class="find' + (cls ? ' ' + cls : '') + '" style="animation-delay:' + (reduce ? 0 : 400 + i * 180) + 'ms"><i class="mk" aria-hidden="true"></i><div><b>' + esc(c.title) + '</b>' +
      '<ul class="qk-reasons">' + parts.map(function (p) { return '<li>' + esc(p.why) + '</li>'; }).join('') + '</ul>' +
      (x.topic ? '<a class="btn qk-go" href="/kaspchem/check/' + esc(x.topic.id) + '">' + label + ': ' + esc(x.topic.name) + '</a>' : '') + '</div></li>';
  }
  function qkItems(cards) { return cards.map(function (c) { var t = topicById(c.topic || c.group); return { card: c, topic: t, name: t ? t.name : c.title }; }); }
  function routerResult(r, m) {
    var firm = qkItems(r.cards || []), info = qkItems(r.infoCards || []), n = firm.length;
    var html = '';
    if (n) {
      var names = firm.slice(0, 3).map(function (x) { return 'ב' + x.name; });
      var list = names.length === 1 ? names[0] : names.length === 2 ? names[0] + ' ו' + names[1] : names[0] + ', ' + names[1] + ' ו' + names[2];
      var rest = n - names.length;
      var sentence = 'לפי התשובות שלכם, כדאי להתחיל ' + list + (rest > 0 ? ', ויש עוד ' + (rest === 1 ? 'תחום אחד' : rest + ' תחומים') + ' ברשימה' : '') + '.';
      html += '<div class="head"><div class="goldline" aria-hidden="true"></div><h1 id="rt">' + esc(n === 1 ? 'זיהינו תחום אחד שכדאי להתחיל בו' : m.found.replace('{n}', n)) + '</h1>' +
        '<p class="qk-sentence">' + esc(sentence) + '</p>' + PRELIM + '</div>';
      var top = firm.slice(0, QK_CAP), more = firm.slice(QK_CAP);
      html += '<ul class="finds qk-top">' + top.map(function (x, i) { return qkCard(x, i, 'לבדיקה מלאה'); }).join('') + '</ul>';
      if (more.length) {
        html += '<ul class="finds qk-rest" id="qk-more" hidden>' + more.map(function (x, i) { return qkCard(x, i, 'לבדיקה מלאה'); }).join('') + '</ul>' +
          '<div class="qk-tog-row"><button type="button" class="btn qk-tog" id="qk-tog" aria-expanded="false" aria-controls="qk-more" data-n="' + more.length + '">הצגת כל התחומים שזוהו (' + more.length + ')</button></div>';
      }
    } else {
      // only needs-info items: nothing was "identified", so nothing here says so
      html += '<div class="head"><div class="goldline" aria-hidden="true"></div><h1 id="rt">חסר לנו מידע — כדאי להמשיך לבדיקה בתחומים הבאים</h1>' + PRELIM + '</div>';
    }
    if (info.length) {
      html += '<section class="qk-info" aria-labelledby="qk-info-h">' + (n ? '<h2 id="qk-info-h">חסר מידע — כדאי להמשיך לבדיקה</h2>' : '<h2 id="qk-info-h" class="sr">חסר מידע — כדאי להמשיך לבדיקה</h2>') +
        '<p class="qk-info-sub">בתחומים האלה אין לנו די מידע כדי לומר אם יש מה למצוא. אפשר להמשיך לבדיקה המלאה כדי לברר.</p>' +
        '<ul class="finds qk-infolist">' + info.map(function (x, i) { return qkCard(x, i, 'להמשך הבדיקה', 'qk-infocard'); }).join('') + '</ul></section>';
    }
    html += '<div class="cta-row">' +
      (n ? '' : '<button type="button" class="btn link" id="fix">לחזור ולתקן תשובות</button>') + '<a class="btn link" href="/kaspchem">לבדוק תחום אחר</a></div>';
    return html;
  }
  function wireRouter() {
    var tog = document.getElementById('qk-tog'); if (!tog) return;
    tog.addEventListener('click', function () {
      var box = document.getElementById('qk-more'), open = tog.getAttribute('aria-expanded') === 'true';
      box.hidden = open; tog.setAttribute('aria-expanded', String(!open));
      tog.textContent = open ? 'הצגת כל התחומים שזוהו (' + tog.dataset.n + ')' : 'הצגת פחות';
    });
  }

  function safeUrl(u) { return /^https:\/\//.test(String(u || '')) ? u : null; }
  function heDate(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? m[3] + '.' + m[2] + '.' + m[1] : ''; }
  // One finding can serve more than one situation (an employee and a self-employed person, an illness and a work injury): the step then has one line per
  // situation (separated by a line break) and `officialMore` adds one more official link per situation, each labelled with who it is for.
  function linkHtml(o, first) {
    var url = o && safeUrl(o.url); if (!url) return '';
    return '<span class="fx">' + (first ? '<b>איפה:</b> ' : '') + '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(o.label || 'לבדיקה עצמית באתר הרשמי') + '</a>' + (o.checked ? ' <small>(הקישור נבדק ' + esc(heDate(o.checked)) + ')</small>' : '') + '</span>';
  }
  function stepHtml(step) {
    var paras = String(step).split(String.fromCharCode(10));
    if (paras.length === 1) return '<span class="fx"><b>הצעד הבא:</b> ' + esc(paras[0]) + '</span>';
    return '<span class="fx"><b>הצעד הבא:</b>' + paras.map(function (p) {
      var m = /^([^:]{3,70}):\s+([\s\S]*)$/.exec(p);
      return '<span class="fx-line">' + (m ? '<b>' + esc(m[1]) + ':</b> ' + esc(m[2]) : esc(p)) + '</span>';
    }).join('') + '</span>';
  }
  // The simple way to show the official links (the automatic route): one clear action per link, e.g. "לבדיקה באתר רשות המסים". The long label (with form numbers) and the date the link was checked are kept, in a details block below.
  function authorityOf(label) { var m = /\s*\(([^()]+)\)\s*$/.exec(label || ''); return m && !/^(gov\.il|[\d.\/]+|כרטיסי אשראי)$/.test(m[1]) ? m[1] : ''; }
  function linkSimple(o, multi) {
    var url = o && safeUrl(o.url); if (!url) return '';
    var label = String(o.label || ''), who = label.replace(/\s*\([^()]+\)\s*$/, '');
    return '<span class="fx"><a class="go-official" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc('לבדיקה באתר ' + (authorityOf(label) || 'הרשמי')) + '</a>' + (multi && who ? ' <small class="go-who">' + esc(who) + '</small>' : '') + '</span>';
  }
  function linksDetail(list) {
    return '<details class="fx fxd links-more"><summary>פרטי הקישורים והטפסים</summary><ul>' + list.map(function (o) { return '<li>' + esc(o.label || '') + (o.checked ? ' <small>(הקישור נבדק ' + esc(heDate(o.checked)) + ')</small>' : '') + '</li>'; }).join('') + '</ul></details>';
  }
  function findingExtras(f, simple) {
    var h = '';
    if (f.step) h += stepHtml(f.step);
    if (simple) {
      var all = [f.official].concat(f.officialMore || []).filter(function (o) { return o && safeUrl(o.url); });
      all.forEach(function (o) { h += linkSimple(o, all.length > 1); });
      if (all.length) h += linksDetail(all);
    } else {
      h += linkHtml(f.official, true);
      (f.officialMore || []).forEach(function (o) { h += linkHtml(o, false); });
    }
    if (f.refer) h += '<details class="fx fxd"><summary>להמשך טיפול ועלויות</summary>' + esc(f.refer) + '</details>';
    return h;
  }

  /* ---------- the request form (opens inside the result screen; only while the lead gate is open) ----------
     Owner decisions of 10.11 (binding spec, decisions 1, 2 and 4): name, phone and e-mail are required; one consent, for handling the request (no marketing box,
     nothing is sent for marketing); the family's details go to a provider only after the family agrees to that referral. The summary e-mail (decision 3)
     is not built yet, so the form does not promise one. */
  function openForm(from) {
    var plain = from === true;   // the request without a provider has a place of its own (the buttons of the other ways pass something else, or nothing)
    var multi = !plain && multiOn();
    if (multi ? !several.length : (referralMode() && !selected)) return;   // the chooser: a service must be chosen first
    var slot = document.getElementById(plain ? 'ask-slot' : 'lead-slot'); if (!slot) return;
    var other = document.getElementById(plain ? 'lead-slot' : 'ask-slot'); if (other && other.querySelector('form')) other.innerHTML = '';   // one form at a time: the field names are the same
    if (slot.firstChild) { var i = slot.querySelector('input'); if (i) i.focus(); return; }
    slot.innerHTML =
      '<form class="lead" id="lead" novalidate aria-labelledby="lt"><h2 id="lt">' + (multi ? 'ממלאים פרטים פעם אחת' : 'נחזור אליכם בנושא הבדיקה') + '</h2>' +
      '<p class="lead-sub">' + (multi ? 'שם, טלפון ודוא״ל. לכל שירות שבחרתם תיפתח בקשה נפרדת.' : 'השאירו שם, טלפון ודוא״ל. נשתמש בהם רק לטיפול בבקשה שלכם.') + '</p>' + (referralMode() && !multi ? '<div class="sel-sum" id="sel-sum">' + selectionSummary() + '</div>' : '') +
      '<div class="field"><label for="f-name">שם מלא</label><input id="f-name" name="name" type="text" autocomplete="name" required aria-describedby="e-name"><p class="err" id="e-name"></p></div>' +
      '<div class="field"><label for="f-phone">טלפון</label><input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" style="text-align:right" required aria-describedby="e-phone"><p class="err" id="e-phone"></p></div>' +
      '<div class="field"><label for="f-email">דוא״ל</label><input id="f-email" name="email" type="email" autocomplete="email" dir="ltr" style="text-align:right" required aria-describedby="h-email e-email">' +
      '<p class="hint" id="h-email">נשתמש בכתובת האימייל רק לתקשורת הנוגעת לטיפול בבקשתכם ולנותן השירות שיטפל בה, ככל שתאשרו הפניה אליו. לא נשלח הודעות פרסומת או דיוור שיווקי.</p><p class="err" id="e-email"></p></div>' +
      '<div class="hp" aria-hidden="true"><label>אל תמלאו שדה זה<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>' +
      (multi ? '<div id="multi-consent">' + multiConsentHtml() + '</div>' : referralMode()
        ? '<label class="check consent-one"><input type="checkbox" id="c-consent" aria-describedby="e-consent"><span id="consent-text">' + consentText() + '</span></label>'
        // without an automatic transfer the wording the lawyer approved earlier stays word for word
        : '<label class="check"><input type="checkbox" id="c-contact" aria-describedby="e-consent"><span>אני מאשר/ת שכספכם יחזרו אליי בנושא הבדיקה וישמרו את הפרטים שלי לצורך הטיפול בבקשה, בהתאם ל<a href="/kaspchem/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a>. הפרטים שלי יועברו לנותן שירות רק אחרי שאאשר זאת.</span></label>') +
      '<p class="err" id="e-consent"></p>' +
      '<div id="form-err" role="alert"></div>' +
      '<button class="btn" type="submit" id="send">שליחה</button></form>';
    var cta = document.getElementById(plain ? 'ask' : 'cta'); if (cta) cta.setAttribute('aria-expanded', 'true');
    document.getElementById('lead').addEventListener('submit', submitLead);
    if (multi) document.getElementById('multi-consent').addEventListener('change', function (e) { setErr('e-consent', '', e.target); });
    [['f-name', 'e-name'], ['f-phone', 'e-phone'], ['f-email', 'e-email'], ['c-contact', 'e-consent'], ['c-consent', 'e-consent']].forEach(function (p) {
      var el = document.getElementById(p[0]); if (!el) return;
      el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', function () { setErr(p[1], '', el); });
    });
    document.getElementById('f-name').focus();
    slot.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }
  function setErr(id, msg, input) { document.getElementById(id).textContent = msg || ''; if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false'); }
  function submitLead(ev) {
    ev.preventDefault();
    var f = ev.target, name = f.name.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim();
    var ok = true, first = null;
    function bad(id, msg, input) { setErr(id, msg, input); if (msg) { ok = false; if (!first) first = input; } }
    bad('e-name', name.length < 2 ? 'נא להזין שם' : '', f.name);
    bad('e-phone', !/^(\+?972|0)[\s-]?[2-9][\d\s-]{6,10}$/.test(phone) ? 'נא להזין מספר טלפון תקין, למשל \u2066050\u20111234567\u2069' : '', f.phone);   // the example is an isolated left-to-right run with a non-breaking hyphen: in right-to-left text a hyphen that wraps to the next line jumps to the edge
    bad('e-email', !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? 'נא להזין כתובת דוא״ל תקינה' : '', f.email);
    var plain = !!(f.closest && f.closest('#ask-slot'));
    var multi = !plain && multiOn(), auto = referralMode(), cc = document.getElementById(auto || multi ? 'c-consent' : 'c-contact');
    bad('e-consent', (multi ? !several.length : auto && !selected) ? 'יש לבחור שירות' : (!cc.checked ? 'כדי שנוכל לחזור אליכם, יש לאשר את תיבת הסימון' : ''), cc);
    if (!ok) { first.focus(); return; }
    var btn = document.getElementById('send'); btn.disabled = true; btn.textContent = 'שולחים…';
    document.getElementById('form-err').innerHTML = '';
    fetch('/api/kaspchem/lead', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: topic.id, answers: answers, name: name, phone: phone, email: email, website: f.website.value, consentContact: true, pricingId: auto && selected ? selected.id : undefined, consentTransfer: auto || multi ? true : undefined, consentVersion: multi ? SHOWN_MULTI : auto ? SHOWN_CONSENT : undefined,
        items: multi ? several.map(function (p) { return { pricingId: p.id }; }) : undefined })
    }).then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }); })
      .then(function (o) {
        if (o.j.ok) return thanks(o.j, plain);
        // the server verifies the address behind the scenes: when it is returned, the message stands at the e-mail field
        if (o.j.error === 'bad_email' || o.j.error === 'email_unverified') { btn.disabled = false; btn.textContent = 'שליחה'; setErr('e-email', o.j.message, f.email); f.email.focus(); return; }
        throw new Error(o.j.message || 'לא הצלחנו לקלוט את הפנייה. נסו שוב.');
      })
      .catch(function (e) {
        btn.disabled = false; btn.textContent = 'שליחה';
        var msg = (e && e.message && /[֐-׿]/.test(e.message)) ? e.message : 'לא הצלחנו לקלוט את הפנייה. בדקו את החיבור ונסו שוב.';
        document.getElementById('form-err').innerHTML = '<div class="formerr">' + esc(msg) + '</div>';
      });
  }
  function thanks(res, plain) {
    try { sessionStorage.removeItem(STORE); } catch (e) {}
    var others = topics.filter(function (t) { return t.id !== topic.id && t.kind !== 'router' && t.kind !== 'deep'; });
    var slot = document.getElementById(plain ? 'ask-slot' : 'lead-slot');
    slot.innerHTML = '<div class="lead done" id="done" tabindex="-1"><div class="tick"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg></div>' +
      coinPile() + '<h2>' + (res.multi ? 'קיבלנו, תודה' : 'הפנייה התקבלה, תודה') + '</h2>' + (res.multi ? multiDoneText(res.multi) : doneText(res)) + (topic.kind === 'router' || topic.kind === 'deep' || STATION ? '' : '<p><strong>רוצים לבדוק גם את שאר התחומים?</strong></p><p><a class="btn" id="to-all" href="/kaspchem/family">לבדיקה מקצועית ומקיפה</a></p>') + '<p>אפשר גם להמשיך לתחום אחר:</p>' +
      '<div class="more">' + others.map(function (t) { return '<a href="/kaspchem/check/' + t.id + '">' + KaspIcon(t.icon, 26) + '<span>' + esc(t.name) + '</span></a>'; }).join('') + '</div></div>';
    var d = slot.querySelector('#done'); d.focus({ preventScroll: true }); d.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    var cta = document.getElementById(plain ? 'ask' : 'cta'); if (cta) cta.hidden = true;
    var svm = document.getElementById('svm'); if (svm && !plain) svm.hidden = true;
  }
  // 1.1 item 16: the truth for each service on its own: saved or not, passed on or not yet, or already asked for.
  function multiDoneText(list) {
    var test = list.some(function (x) { return x.mail_mode === 'sink'; });
    return (test ? '<p class="testmode"><b>מצב הדגמה:</b> ההודעות נשמרו בתיבת בדיקות בלבד. לא נשלח דבר לנותן שירות אמיתי.</p>' : '') + '<ul class="multi-done">' + list.map(function (x) {
      var line = x.duplicate ? 'בקשה עם אותם פרטים לשירות הזה כבר התקבלה לאחרונה, ולכן לא נפתחה בקשה נוספת.'
        : x.error ? 'הבקשה לשירות הזה לא נקלטה. אפשר לנסות שוב מאוחר יותר.'
        : x.status === 'sent' ? 'הפרטים נמסרו לשירות הדואר בדרכם אל נותן השירות. אין לנו אישור שההודעה הגיעה או נקראה.'
        : x.status === 'sunk' ? 'הבקשה נשמרה (מצב הדגמה).'
        : 'הבקשה נשמרה אצלנו. לא קיבלנו אישור שההודעה נמסרה, ונטפל בהעברה. אין צורך למלא שוב.';
      return '<li><b>' + esc(x.service) + '</b> · ' + esc(x.provider) + (x.ref ? ' · <span class="nowrap">מספר פנייה <strong dir="ltr">' + esc(x.ref) + '</strong></span>' : '') + '<span class="fx">' + line + '</span></li>';
    }).join('') + '</ul>';
  }

  // Six gold coins fall one after the other and settle in a small pile (CSS only, once). aria-hidden: it is decoration for "your request was completed".
  function coinPile() {
    var pos = [[38, 58], [60, 58], [82, 58], [49, 47], [71, 47], [60, 36]];
    return '<div class="coinpile" aria-hidden="true"><svg viewBox="0 0 120 70" focusable="false">' + pos.map(function (p, i) {
      return '<g transform="translate(' + p[0] + ' ' + p[1] + ')"><g class="cp" style="--i:' + i + '"><ellipse rx="13" ry="5" fill="url(#kp-coin)" stroke="#b98417" stroke-width="1.2"/><ellipse rx="7.5" ry="2.5" fill="none" stroke="#b98417" stroke-width="1"/></g></g>';
    }).join('') + '</svg></div>';
  }
  // What the family is told after sending: the request number, and, for the automatic route, the truth about the transfer (sent, or saved and not yet passed on). A test mailbox is said to be one.
  function doneText(res) {
    // a repeat of the same details for the same service within 24 hours: the server says only that, with no number and no state of the earlier request
    if (res && res.duplicate) return '<p>פנייה עם אותם פרטים לשירות הזה כבר התקבלה לאחרונה, ולכן לא יצרנו פנייה נוספת ולא שלחנו הודעה נוספת. אין צורך למלא את הטופס שוב.</p>';
    var rf = res && res.referral, num = res && res.ref ? '<p class="refno">מספר פנייה: <strong dir="ltr">' + esc(res.ref) + '</strong></p>' : '';
    if (!rf) return num + '<p>נחזור אליכם בנושא <strong>' + esc(topic.name) + '</strong>.</p>';
    var pr = '<strong>' + esc(rf.provider) + '</strong>', line;
    if (rf.mail_mode === 'sink') line = '<p class="testmode"><b>מצב הדגמה:</b> הפנייה נשמרה, וההודעה אל ' + pr + ' נשמרה בתיבת בדיקות בלבד. לא נשלח דבר לנותן שירות אמיתי.</p>';
    else if (rf.status === 'sent') line = '<p>הפנייה נשמרה, והפרטים והשירות שבחרתם (<strong>' + esc(rf.service) + '</strong>) נמסרו לשירות הדואר בדרכם אל ' + pr + '. אין לנו אישור שההודעה הגיעה אליו או שנקראה. נותן השירות אמור ליצור איתכם קשר בטלפון או בדוא״ל שמסרתם.</p>';
    else line = '<p>הפנייה נשמרה אצלנו. לא קיבלנו אישור שההודעה אל ' + pr + ' נמסרה. נבדוק ונטפל בהעברה. אין צורך למלא את הטופס שוב.</p>';   // never a promise that nothing was passed on: a mail service can take a message and lose the answer
    return num + line;
  }
  function countUp(el, n) {
    var t0 = performance.now(), dur = 700;
    (function f(t) { var k = Math.min(1, (t - t0) / dur); el.textContent = Math.round(n * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); })(t0);
  }

  // The quick check is not used any more (owner, 14.12), neither on the site nor at the stand. It stays here, with no link to it: once the full check is open on this site, its old address leads there.
  if (topicId === 'quick' && !PREVIEW) fetch('/api/kaspchem/family/content').then(function (r) { if (!r.ok) throw new Error('closed'); location.replace('/kaspchem/family' + (STATION ? '?station=1' : '')); }).catch(boot);
  else boot();
})();

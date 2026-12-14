/*
 * The family route in the browser: the questions, what came up, the choice, what the chosen services still need, and the form. The look, the answer cards, the drawings and the progress pictures are the ones of every other check.
 * The answers live in this tab only (sessionStorage) and are one bank for the three entrances: whoever went through the quick check is not asked the same things again. Names, numbers and identity details are never stored here.
 */
(function () {
  'use strict';
  var F = window.KaspFamily, app = document.getElementById('app'), main = document.getElementById('main'), STORE = 'kaspchem:family';
  var params = new URLSearchParams(location.search), STATION = params.get('station') === '1', reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var C = null, S = fresh(), busy = false, goingBack = false, submission = null, sending = false;
  var SHOWN_CONSENT = 'multi-2026-12-v3';   // the wording below, word for word the one approved for several services (wizard.js); the server refuses any other
  var CONSENT = 'אני מאשר/ת שכספכם או נותן השירות מטעמם הפועל כעצמאי, ייצור איתי קשר בנושאים שהוצגו לי, בהתאם ל<a href="/kaspchem/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a>. <b class="no-mkt">אנחנו לא שולחים מיילים שיווקיים כלל!</b>';
  var WHO = [['me', 'עבורי'], ['sp', 'עבור הבעל או האישה'], ['both', 'עבור שנינו']], WHOSE = { me: 'עבורי', sp: 'עבור הבעל או האישה' };

  function fresh() { return { a: {}, entry: null, areas: null, stage: 'start', chosen: [], intake: {}, step: 0 }; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function all(sel, root) { return [].slice.call((root || app).querySelectorAll(sel)); }
  function save() { try { sessionStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {} }
  function load() { try { var d = JSON.parse(sessionStorage.getItem(STORE) || 'null'); if (d && d.a && typeof d.a === 'object') S = Object.assign(fresh(), d); } catch (e) {} }
  function wipe() { try { sessionStorage.removeItem(STORE); } catch (e) {} S = fresh(); submission = null; }
  function focusTitle() { var h = app.querySelector('h1'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); }
  function view() {
    var av = {}; C.offers.forEach(function (o) { if (o.state !== 'off') av[o.key] = true; });
    return { available: av, modules: S.entry === 'focus' ? S.areas : null, questions: S.entry === 'quick' ? C.entries.quick.questions : null };
  }
  function clean() { return F.prune(C, S.a, view()); }   // the answers that belong to this entrance; the bank itself keeps what the other one knows
  function found() { return F.evaluate(C, clean(), view()).offers; }
  function chosen() { return found().filter(function (f) { return S.chosen.indexOf(f.key) !== -1; }); }
  function offer(key) { return F.offer(C, key); }
  function moduleOf(id) { return C.modules.filter(function (m) { return m.id === id; })[0] || { name: '', icon: '' }; }
  function shekel(n) { return Number(n).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪'; }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    var h = [].map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /* ---------- moving between the screens ---------- */
  var DRAW = { start: start, area: area, q: question, result: result, intake: intakeScreen, form: form };
  function go(stage, opts) { S.stage = stage; save(); if (!(opts && opts.back)) history.pushState({ f: 1 }, ''); goingBack = !!(opts && opts.back); DRAW[stage](); }
  function back() {
    if (S.stage === 'form') { var n = F.intake(C, clean(), chosen()).length; S.step = Math.max(0, n - 1); return go(n ? 'intake' : 'result', { back: true }); }
    if (S.stage === 'intake') { if (S.step > 0) { S.step--; return go('intake', { back: true }); } return go('result', { back: true }); }
    if (S.stage === 'result' || S.stage === 'q') {
      var vis = F.visible(C, clean(), view()), done = vis.filter(function (q) { return S.a[q.id] != null; }), last = S.stage === 'result' ? done[done.length - 1] : done[done.length - 1];
      if (!last) return go(S.entry === 'focus' ? 'area' : 'start', { back: true });
      changed(last.id, null); return go('q', { back: true });
    }
    if (S.stage === 'area') return go('start', { back: true });
  }
  window.addEventListener('popstate', function () { if (C && S.stage !== 'start' && S.stage !== 'done') back(); });
  // A changed answer drops whatever depended on it, and with it what was found, chosen and filled after it.
  function changed(id, value) {
    if (value == null) delete S.a[id]; else S.a[id] = value;
    var full = F.prune(C, S.a, { available: view().available }); S.a = full; S.chosen = []; S.intake = {}; S.step = 0; submission = null; save();
  }

  function crumb(icon, text) { return '<div class="crumb">' + pic(icon, 'fam-crumb') + '<span>' + esc(text) + '</span><span class="kp-mini" aria-hidden="true">' + KaspProgress.miniHtml() + '</span></div>'; }
  function pic(icon, cls) { return '<span class="' + (cls || 'fam-pic') + '" aria-hidden="true">' + window.KaspArt.icon(icon) + '</span>'; }
  function card(o, kind, on, extra) {
    return '<button type="button" class="opt dp-picopt' + (kind === 'checkbox' ? ' chk' : '') + '" role="' + kind + '" aria-checked="' + !!on + '" data-o="' + esc(o.id) + '"' + (o.exclusive ? ' data-x="1"' : '') + (extra || '') + '>' + window.KaspArt.icon(o.icon) + '<span class="dp-lbl">' + esc(o.label) + '</span></button>';
  }
  function cls(options) { return options.length <= 3 && options.every(function (o) { return o.label.length <= 44; }) ? ' opts-few opts-n' + options.length : ''; }
  function nav(extra) { return '<div class="nav-row dp-nav"><button type="button" class="btn link" id="back">חזרה</button>' + (extra || '') + '</div>'; }
  function wireBack() { var b = $('back'); if (b) b.onclick = function () { history.back(); }; }

  /* ---------- the entrances ---------- */
  function start() {
    document.title = C.name + ' – כספכם';
    var has = Object.keys(S.a).length;
    app.innerHTML = '<section class="q fam-start"><h1>' + esc(C.name) + '</h1><p class="help">עונים על שאלות קצרות, רואים אילו שירותים יכולים לעזור, ובוחרים רק את מה שמתאים לכם.</p><div class="opts">' +
      ['family', 'quick', 'focus'].map(function (k) { var e = C.entries[k]; return '<button type="button" class="opt dp-picopt" data-e="' + k + '">' + window.KaspArt.icon(e.icon) + '<span class="dp-lbl"><b>' + esc(e.title) + '</b><small>' + esc(e.text) + '</small></span></button>'; }).join('') + '</div>' +
      (has ? '<p class="help">התשובות שכבר מסרתם נשמרו בחלון הזה. <button type="button" class="btn link" id="reset">להתחיל מחדש</button></p>' : '') + '</section>';
    all('[data-e]').forEach(function (b) { b.onclick = function () { begin(b.dataset.e); }; });
    var r = $('reset'); if (r) r.onclick = function () { wipe(); start(); };
    focusTitle();
  }
  function begin(entry, areas) { S.entry = entry; S.areas = areas || null; S.chosen = []; S.intake = {}; S.step = 0; submission = null; go(entry === 'focus' && !S.areas ? 'area' : 'q'); }
  function area() {
    var live = {}; C.offers.forEach(function (o) { if (o.state !== 'off') (o.modules || [o.module]).forEach(function (m) { live[m] = true; }); });
    app.innerHTML = crumb(C.entries.focus.icon, C.entries.focus.title) + '<section class="q"><h1>באיזה תחום תרצו עזרה?</h1><div class="opts dp-opts-cards">' +
      C.modules.filter(function (m) { return live[m.id]; }).map(function (m) { return card({ id: m.id, label: m.name, icon: m.icon }, 'radio', false); }).join('') + '</div>' + nav() + '</section>';
    all('.opt').forEach(function (b) { b.onclick = function () { begin('focus', [b.dataset.o]); }; });
    wireBack(); focusTitle();
  }

  /* ---------- the questions ---------- */
  function question() {
    busy = false;
    var v = view(), a = clean(), q = F.next(C, a, v);
    if (!q) { if (S.stage === 'q') { S.stage = 'result'; save(); } return result(); }
    var p = F.progress(C, a, v), pct = Math.round(p.done / p.total * 100), m = moduleOf(q.module), segs = '';
    for (var i = 0; i < p.total; i++) segs += '<span class="' + (i < p.done ? 'done' : i === p.done ? 'cur' : '') + '"></span>';
    app.innerHTML = crumb(m.icon, m.name) + '<div class="progress segs" role="progressbar" aria-valuemin="0" aria-valuemax="' + p.total + '" aria-valuenow="' + p.done + '" aria-label="התקדמות בשאלון">' + segs + '</div>' +
      '<div class="pmeta"><span class="pct"><b>' + pct + '%</b> מהשאלון הושלם</span></div><section class="q' + (reduce ? '' : ' slide-in') + '" aria-labelledby="qt"><h1 id="qt">' + esc(q.text) + '</h1>' + (q.help ? '<p class="help">' + esc(q.help) + '</p>' : '') +
      (q.multi ? '<p class="multihint">אפשר לבחור יותר מתשובה אחת</p>' : '') + '<div class="opts dp-opts-cards' + cls(q.options) + '" data-q="' + esc(q.id) + '" role="' + (q.multi ? 'group' : 'radiogroup') + '" aria-labelledby="qt">' + q.options.map(function (o) { return card(o, q.multi ? 'checkbox' : 'radio', false); }).join('') + '</div>' +
      (q.multi ? '<div class="multi-go"><button type="button" class="btn" id="mgo" disabled>המשך</button></div>' : '') + nav() + '</section>';
    all('.opt').forEach(function (b) { b.onclick = q.multi ? function () { toggle(b); $('mgo').disabled = !all('.opt[aria-checked="true"]').length; } : function () {
      if (busy) return; busy = true; b.setAttribute('aria-checked', 'true');
      setTimeout(function () { answer(q.id, b.dataset.o); }, reduce ? 0 : 180);   // a short confirmation of the tap
    }; });
    if (q.multi) $('mgo').onclick = function () { if (busy) return; busy = true; answer(q.id, all('.opt[aria-checked="true"]').map(function (b) { return b.dataset.o; })); };
    wireBack(); KaspProgress.set(p.done / p.total, { back: goingBack }); goingBack = false; focusTitle();
  }
  function toggle(b) {
    var on = b.getAttribute('aria-checked') === 'true';
    all('.opt').forEach(function (x) { if (b.dataset.x || x.dataset.x) x.setAttribute('aria-checked', 'false'); });
    b.setAttribute('aria-checked', String(!on));
  }
  function answer(id, value) { changed(id, value); go('q'); }

  /* ---------- what came up ---------- */
  function result() {
    document.title = 'התוצאות שלכם – כספכם'; KaspProgress.set(1);
    var list = found(), a = clean(), m = C.messages, groups = C.modules.map(function (x) { return { m: x, items: list.filter(function (f) { return f.module === x.id; }) }; }).filter(function (g) { return g.items.length; });
    S.chosen = S.chosen.filter(function (k) { return list.some(function (f) { return f.key === k; }); });
    app.innerHTML = '<section class="result found fam-result" aria-labelledby="rt"><div class="head">' + (list.length ? '<div class="big">' + list.length + '</div><div class="bigcap">' + (list.length === 1 ? 'שירות שאפשר לבחור' : 'שירותים שאפשר לבחור') + '</div><div class="goldline" aria-hidden="true"></div>' : '') +
      '<h1 id="rt">' + esc(list.length ? m.found : 'סיימנו') + '</h1>' + (list.length ? '' : '<p class="sub">' + esc(m.none) + '</p>') + '<p class="prelim">' + esc(m.prelim) + '</p></div>' +
      (list.length ? '<p class="fam-hint">סמנו רק את מה שאתם רוצים. שום דבר לא נשלח לפני שתאשרו.</p>' : '') +
      groups.map(function (g) { return '<h2 class="fam-mod">' + esc(g.m.name) + '</h2><div class="fam-offers">' + g.items.map(offerCard).join('') + '</div>'; }).join('') +
      (list.length ? '<div class="cta-row"><button type="button" class="btn" id="on"></button></div>' : '') +
      '<details class="fam-answers"><summary>התשובות שלכם</summary><ul>' + F.visible(C, a, view()).map(function (q) {
        return '<li><span><b>' + esc(q.text) + '</b>' + esc([].concat(a[q.id]).map(function (id) { return (q.options.filter(function (o) { return o.id === id; })[0] || {}).label; }).join(' · ')) + '</span><button type="button" class="btn link" data-fix="' + esc(q.id) + '">שינוי<span class="sr"> התשובה: ' + esc(q.text) + '</span></button></li>';
      }).join('') + '</ul></details><div class="cta-row">' + (S.entry !== 'family' ? '<button type="button" class="btn link" id="full">להמשיך לשאלון המלא, בלי לענות שוב</button>' : '') + (STATION ? '' : '<button type="button" class="btn link" id="again">להתחיל מחדש</button>') + '</div><p class="brand-sign">כספכם · אל תוותרו על שלכם.</p></section>';
    function label() { var n = S.chosen.length; var b = $('on'); if (b) { b.disabled = !n; b.textContent = !n ? 'בחרו שירות אחד לפחות' : n === 1 ? 'המשך עם שירות אחד' : 'המשך עם ' + n + ' שירותים'; } }
    all('.fam-offer input').forEach(function (i) { i.onchange = function () { S.chosen = all('.fam-offer input:checked').map(function (x) { return x.value; }); S.intake = {}; S.step = 0; submission = null; save(); label(); }; });
    all('[data-fix]').forEach(function (b) { b.onclick = function () { changed(b.dataset.fix, null); go('q'); }; });
    var on = $('on'); if (on) on.onclick = function () { S.step = 0; go(F.intake(C, clean(), chosen()).length ? 'intake' : 'form'); };
    if ($('full')) $('full').onclick = function () { begin('family'); };
    if ($('again')) $('again').onclick = function () { wipe(); go('start'); };
    label(); focusTitle();
  }
  function offerCard(f) {
    var o = offer(f.key), subs = f.subtypes.map(function (s) { return (o.subtypeLabels || {})[s.id]; }).filter(Boolean), who = f.persons.length ? f.persons.map(function (p) { return WHOSE[p]; }).join(' ו') : '';
    var by = o.state === 'open' ? 'נותן השירות: ' + o.provider : 'עדיין אין נותן שירות פעיל. נחזור אליכם מכספכם.';
    return '<label class="fam-offer"><input type="checkbox" value="' + esc(f.key) + '"' + (S.chosen.indexOf(f.key) !== -1 ? ' checked' : '') + '>' + pic(o.icon) + '<span class="fam-txt"><b>' + esc(o.title) + '</b><span>' + esc(o.reason) + '</span>' + (subs.length ? '<span>' + esc(subs.join(' · ')) + '</span>' : '') + (who ? '<span>' + esc(who) + '</span>' : '') +
      '<small>' + esc(by) + (o.price != null ? ' · ' + esc(shekel(o.price)) : '') + '</small></span></label>';
  }

  /* ---------- after the choice ---------- */
  function intakeScreen() {
    var steps = F.intake(C, clean(), chosen()), s = steps[S.step]; if (!s) return go('form');
    var id = F.slot(s), q = C.intake.filter(function (x) { return x.id === s.kind; })[0], body, title;
    if (s.kind === 'who') {
      var v = S.intake.who || {}; title = 'עבור מי השירות?';
      body = s.offers.map(function (k) {
        return '<fieldset class="fam-who"><legend>' + esc(offer(k).title) + '</legend>' + WHO.map(function (w) { var on = JSON.stringify(v[k] || []) === JSON.stringify(w[0] === 'both' ? ['me', 'sp'] : [w[0]]); return '<label><input type="radio" name="w-' + esc(k) + '" value="' + w[0] + '"' + (on ? ' checked' : '') + '><span>' + w[1] + '</span></label>'; }).join('') + '</fieldset>';
      }).join('') + '<div class="multi-go"><button type="button" class="btn" id="mgo">המשך</button></div>';
    } else { title = q.text; body = '<div class="opts dp-opts-cards' + cls(q.options) + '" role="radiogroup" aria-labelledby="qt">' + q.options.map(function (o) { return card(o, 'radio', S.intake[id] === o.id); }).join('') + '</div>'; }
    app.innerHTML = crumb('pen', 'כמה פרטים לשירותים שבחרתם') + '<section class="q" aria-labelledby="qt"><h1 id="qt">' + esc(title) + '</h1>' + (s.person ? '<p class="fam-person">' + esc(WHOSE[s.person]) + '</p>' : '') + (q && q.help ? '<p class="help">' + esc(q.help) + '</p>' : '') + body + nav() + '</section>';
    function onward() { save(); S.step++; go(S.step < steps.length ? 'intake' : 'form'); }
    if (s.kind === 'who') {
      var ready = function () { $('mgo').disabled = !s.offers.every(function (k) { return app.querySelector('input[name="w-' + k + '"]:checked'); }); };
      all('.fam-who input').forEach(function (i) { i.onchange = ready; }); ready();
      $('mgo').onclick = function () { var out = {}; s.offers.forEach(function (k) { var x = app.querySelector('input[name="w-' + k + '"]:checked').value; out[k] = x === 'both' ? ['me', 'sp'] : [x]; }); S.intake.who = out; onward(); };
    } else all('.opt').forEach(function (b) { b.onclick = function () { S.intake[id] = b.dataset.o; onward(); }; });
    wireBack(); focusTitle();
  }

  /* ---------- the form ---------- */
  function field(id, name, label, type, extra, hint) { return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" name="' + name + '" type="' + type + '" ' + (extra || '') + ' aria-describedby="e-' + id + '">' + (hint ? '<p class="hint">' + hint + '</p>' : '') + '<p class="err" id="e-' + id + '"></p></div>'; }
  function form() {
    if (!chosen().length) return go('result', { back: true });
    var items = F.items(C, clean(), chosen(), S.intake, view()), ident = items.filter(function (i) { return offer(i.key).identity && offer(i.key).state === 'open'; })[0];
    var pay = C.creditNotice && items.some(function (i) { return i.flags.complex && offer(i.key).state === 'open'; });
    app.innerHTML = crumb('letter', 'פרטים ושליחה') + '<section class="q fam-form"><h1>ממלאים פרטים פעם אחת</h1><div class="fam-sum"><b>השירותים שבחרתם</b><ul>' + items.map(function (i) {
      var o = offer(i.key); return '<li><b>' + esc(o.title) + '</b>' + (i.persons.length ? ' (' + i.persons.map(function (p) { return WHOSE[p]; }).join(' ו') + ')' : '') + '<br><small>' + esc(o.state === 'open' ? o.provider : 'טיפול של כספכם. הפרטים לא יועברו לנותן שירות') + (o.price != null ? ' · ' + esc(shekel(o.price)) : '') + (o.shares && o.shares.length ? '<br>יועברו אליו גם התשובות על: ' + esc(o.shares.join(', ')) : '') + '</small></li>';
    }).join('') + '</ul><small>יועברו לכל נותן שירות: שם, טלפון, דוא״ל והשירותים שבחרתם אצלו' + (items.some(function (i) { return (offer(i.key).shares || []).length; }) ? ', ומה שכתוב ליד כל שירות' : ' בלבד') + '.</small></div>' +
      (pay ? '<div class="fam-pay"><b>כדאי לדעת לפני השליחה</b><p>' + esc(C.creditNotice.text) + ' <a href="' + esc(C.creditNotice.url) + '" target="_blank" rel="noopener noreferrer">לאתר CofaceBdi</a></p></div>' : '') +
      '<form id="f" novalidate>' + field('f-name', 'name', 'שם מלא', 'text', 'autocomplete="' + (STATION ? 'off' : 'name') + '"') + field('f-phone', 'phone', 'טלפון', 'tel', 'inputmode="tel" dir="ltr" autocomplete="' + (STATION ? 'off' : 'tel') + '"') +
      field('f-email', 'email', 'דוא״ל', 'email', 'dir="ltr" autocomplete="' + (STATION ? 'off' : 'email') + '"', 'לכתובת הזו נשלח סיכום, ודרכה תיכנסו לאזור האישי. לא נשלח הודעות פרסומת.') +
      (ident ? (STATION ? '<p class="fam-later">את פרטי הזיהוי לבדיקת הביטוחים תשלימו מהבית, באזור האישי. לא מזינים אותם כאן.</p>' : identityHtml(ident)) : '') +
      '<div class="hp" aria-hidden="true"><label>אל תמלאו שדה זה<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>' +
      '<label class="check consent-one"><input type="checkbox" id="c-consent" aria-describedby="e-consent"><span>' + CONSENT + '</span></label><p class="err" id="e-consent"></p><div id="form-err" role="alert"></div><button class="btn" type="submit" id="send">שליחה</button></form>' + nav() + '</section>';
    $('f').onsubmit = function (ev) { ev.preventDefault(); submit(items, ident); };
    all('input').forEach(function (i) { i.addEventListener('input', function () { var e = $('e-' + i.id) || (i.id === 'c-consent' ? $('e-consent') : null); if (e) e.textContent = ''; i.removeAttribute('aria-invalid'); }); });
    wireBack(); focusTitle();
  }
  function identityHtml(it) {
    return '<fieldset class="fam-id"><legend>פרטי זיהוי לבדיקת הביטוחים</legend><p class="help">' + esc('עוברים ל' + offer(it.key).provider + ' בלבד, מוצפנים, ולא נכתבים באף מייל. אפשר להשאיר ריק ולהשלים אחר כך באזור האישי.') + '</p>' + it.persons.map(function (p) {
      return '<div class="fam-idrow"><b>' + WHOSE[p] + '</b>' + field('i-' + p, 'id-' + p, 'מספר זהות', 'text', 'inputmode="numeric" dir="ltr" autocomplete="off" maxlength="9"') + field('d-' + p, 'issued-' + p, 'תאריך הנפקת תעודת הזהות', 'date', 'autocomplete="off"') + '</div>';
    }).join('') + '<label class="check"><input type="checkbox" id="c-id"><span>' + esc(C.messages.identityConsent) + '</span></label><p class="err" id="e-c-id"></p></fieldset>';
  }
  function seenOf(items) { var s = {}; items.forEach(function (i) { s[i.key] = offer(i.key).seen; }); return s; }   // what this form said about each service
  function submit(items, ident) {
    if (sending) return;
    var f = $('f'), first = null, ids = [];
    function bad(id, msg) { var i = $(id); ($(id === 'c-consent' ? 'e-consent' : 'e-' + id)).textContent = msg || ''; i.setAttribute('aria-invalid', msg ? 'true' : 'false'); if (msg && !first) first = i; }
    var name = f.name.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim();
    bad('f-name', name.length < 2 ? 'נא להזין שם' : ''); bad('f-phone', !/^(\+?972|0)[\s-]?[2-9][\d\s-]{6,10}$/.test(phone) ? 'נא להזין מספר טלפון תקין' : ''); bad('f-email', !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? 'נא להזין כתובת דוא״ל תקינה' : '');
    if (ident && !STATION) {
      ident.persons.forEach(function (p) {
        var id = $('i-' + p).value.trim(), d = $('d-' + p).value; bad('i-' + p, ''); bad('d-' + p, ''); if (!id && !d) return;
        if (!id) bad('i-' + p, 'חסר מספר זהות'); if (!d) bad('d-' + p, 'חסר תאריך הנפקה'); ids.push({ person: p, id: id, issued: d });
      });
      bad('c-id', ids.length && !$('c-id').checked ? 'כדי להעביר את פרטי הזיהוי יש לאשר את תיבת הסימון' : '');
    }
    bad('c-consent', !$('c-consent').checked ? 'כדי שנוכל לחזור אליכם, יש לאשר את תיבת הסימון' : '');
    if (first) return first.focus();
    sending = true; submission = submission || uuid(); var btn = $('send'); btn.disabled = true; btn.textContent = 'שולחים…'; $('form-err').innerHTML = '';
    var body = { submission: submission, entry: S.entry, areas: S.areas || undefined, station: STATION || undefined, answers: clean(), seen: seenOf(items), chosen: chosen().map(function (c) { return c.key; }), intake: S.intake, name: name, phone: phone, email: email, website: f.website.value, consent: true, consentVersion: SHOWN_CONSENT, identity: ids.length ? ids : undefined, identityConsent: ids.length ? 'identity-draft-1' : undefined };
    fetch('/api/kaspchem/family/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (j) {
      sending = false; if (j.ok) return done(j);
      btn.disabled = false; btn.textContent = 'שליחה';
      if (j.error === 'offer_changed' || j.error === 'offer_unavailable') return reload(j.message);
      var at = { bad_email: 'f-email', bad_phone: 'f-phone', bad_name: 'f-name' }[j.error];
      if (at) { bad(at, j.message); $(at).focus(); return; }
      $('form-err').innerHTML = '<div class="formerr">' + esc(j.message || 'לא הצלחנו לקלוט את הפנייה. נסו שוב.') + '</div>';
    }, function () { sending = false; btn.disabled = false; btn.textContent = 'שליחה'; $('form-err').innerHTML = '<div class="formerr">לא הצלחנו לקלוט את הפנייה. בדקו את החיבור ונסו שוב. לא תיפתח פנייה כפולה.</div>'; });
  }
  // Something about a service changed while the form was open: the current details are fetched and the family chooses again, knowing it.
  function reload(message) {
    fetch('/api/kaspchem/family/content').then(function (r) { return r.json(); }).then(function (j) {
      if (!j.content) throw new Error('x');
      C = j.content; S.a = F.prune(C, S.a, { available: view().available }); S.chosen = []; S.intake = {}; S.step = 0; submission = null; go(F.next(C, clean(), view()) ? 'q' : 'result', { back: true });
      app.insertAdjacentHTML('afterbegin', '<p class="formerr" role="alert">' + esc(message) + '</p>');
    }).catch(function () { boot(); });
  }
  var SENT = { sent: 'הפנייה נשלחה לנותן השירות.', internal: 'הפנייה התקבלה בכספכם. נחזור אליכם.' };
  function done(j) {
    wipe(); S.stage = 'done'; document.title = 'הפנייה התקבלה – כספכם';
    app.innerHTML = '<section class="q fam-done"><div class="tick" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg></div>' +
      (j.duplicate ? '<h1>הפנייה הזו כבר אצלנו</h1><p>פנייה עם אותם פרטים ל' + esc((j.duplicates || []).join(', ')) + ' התקבלה ביממה האחרונה. לא פתחנו פנייה נוספת.</p>'
        : '<h1>הפנייה התקבלה, תודה</h1><p class="refno">מספר פנייה: <strong dir="ltr">' + esc(j.case) + '</strong></p>' + (j.demo ? '<p class="testmode"><b>מצב הדגמה:</b> ההודעות נשמרו בתיבת בדיקות בלבד. לא נשלח דבר לאיש.</p>' : '') +
          '<ul class="multi-done">' + j.items.map(function (i) { return '<li><b>' + esc(i.title) + '</b>' + (i.provider ? ' · ' + esc(i.provider) : '') + '<span class="fx">' + (SENT[i.state] || 'הפנייה נשמרה אצלנו, ונטפל בהעברה לנותן השירות. אין צורך לשלוח שוב.') + (i.identity === 'missing' ? ' נשאר להשלים פרטי זיהוי באזור האישי.' : '') + '</span></li>'; }).join('') + '</ul>' +
          (j.duplicates ? '<p>' + esc(j.duplicates.join(', ')) + ': כבר קיימת פנייה פתוחה, ולכן לא נפתחה נוספת.</p>' : '') + (j.summary === 'sent' ? '<p>שלחנו סיכום לכתובת הדוא״ל שמסרתם.</p>' : '<p>הסיכום לדוא״ל עוד לא נשלח. ננסה שוב.</p>')) +
      (STATION ? '<p>לאזור האישי נכנסים מהמכשיר שלכם, דרך הקישור שבדוא״ל.</p><button type="button" class="btn" id="end">סיום ומחיקה</button>' : '<a class="btn" href="/kaspchem/my">לאזור האישי</a>') + '</section>';
    if (STATION) { $('end').onclick = endStation; idle(45000); }
    focusTitle();
  }

  /* ---------- the stand: nothing of one family stays for the next ---------- */
  var idleT = null;
  function leave() { return fetch('/api/kaspchem/family/leave', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: '{"role":"family"}' }).catch(function () {}); }
  function endStation() { wipe(); var on = function () { location.replace('/kaspchem/family?station=1'); }; leave().then(on, on); }
  function idle(ms) { clearTimeout(idleT); idleT = setTimeout(endStation, ms || 120000); }
  function station() {
    wipe(); leave(); document.documentElement.classList.add('kst');
    var out = document.getElementById('all-topics'); if (out) out.remove();
    var logo = document.querySelector('.wz-bar a.brand'); if (logo) { logo.removeAttribute('href'); logo.removeAttribute('aria-label'); }
    var bar = document.createElement('div'); bar.className = 'fam-bar'; bar.innerHTML = '<button type="button" class="btn ghost" id="hide">הסתר מסך</button><button type="button" class="btn ghost" id="wipe">סיום ומחיקה</button>'; document.body.appendChild(bar);
    var sh = document.createElement('div'); sh.className = 'fam-shield'; sh.hidden = true; sh.innerHTML = '<div><h2>המסך מוסתר</h2><button type="button" class="btn" id="show">להמשך</button></div>'; document.body.appendChild(sh);
    bar.querySelector('#hide').onclick = function () { sh.hidden = false; sh.querySelector('#show').focus(); }; sh.querySelector('#show').onclick = function () { sh.hidden = true; }; bar.querySelector('#wipe').onclick = endStation;
    ['click', 'keydown', 'input', 'scroll'].forEach(function (e) { window.addEventListener(e, function () { idle(S.stage === 'done' ? 45000 : 120000); }, { passive: true }); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) endStation(); }); idle();
  }

  function boot() {
    app.innerHTML = '<p>טוענים את השאלון…</p>';
    fetch('/api/kaspchem/family/content').then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Object.assign(new Error('x'), { closed: r.status === 404 }); return j; }); }).then(function (j) {
      C = j.content;
      if (!C.offers.some(function (o) { return o.state !== 'off'; })) { app.innerHTML = '<div class="dp-soon"><h1>השאלון המשפחתי ייפתח בקרוב</h1><p>עדיין אין בו שירותים פעילים.</p><a class="btn" href="/kaspchem">לדף הראשי</a></div>'; return; }
      if (STATION) station(); else load();
      S.a = F.prune(C, S.a, { available: view().available });
      var e = params.get('entry'); history.replaceState({ f: 0 }, '');
      if (!STATION && e && C.entries[e] && e !== S.entry) return begin(e, params.get('area') ? [params.get('area')] : null);
      if (S.stage === 'q' && !F.next(C, clean(), view())) S.stage = 'result';
      if (!DRAW[S.stage] || !S.entry) S.stage = 'start';
      DRAW[S.stage]();
    }).catch(function (e) {
      app.innerHTML = '<div class="dp-fail" role="alert"><h1>' + (e.closed ? 'השאלון המשפחתי ייפתח בקרוב' : 'לא הצלחנו לטעון את השאלון') + '</h1><div class="cta-row">' + (e.closed ? '' : '<button type="button" class="btn" id="retry">נסו שוב</button>') + '<a class="btn link" href="/kaspchem">חזרה לדף הראשי</a></div></div>';
      var r = $('retry'); if (r) r.onclick = boot;
    });
  }
  boot();
})();

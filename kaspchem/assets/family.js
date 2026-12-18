/*
 * The family route in the browser: the questions, the areas in which something came up, what they still need, the form, and the certificate. Nothing is chosen on the way (the owner, 15.12): what came up is in the request, and the form lists it, every service with a small button to take it out.
 * A service taken out does not disappear: it stays in the list, dimmed, with a clear button to bring it back (the owner, 15.12). Whatever only it needed (identity details, its line in the consent) goes with it, and comes back with it. Nothing is sent while no service is left. The look, the answer cards, the drawings and the progress pictures are the ones of every other check.
 * The answers live in this tab only (sessionStorage) and are one bank for both entrances: whoever checked one area is not asked the same things again in the full check. Names, numbers and identity details are never stored here.
 */
(function () {
  'use strict';
  var F = window.KaspFamily, app = document.getElementById('app'), main = document.getElementById('main'), STORE = 'kaspchem:family';
  var params = new URLSearchParams(location.search), STATION = params.get('station') === '1', reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var C = null, S = fresh(), busy = false, goingBack = false, submission = null, sending = false, typedKeep = null, typedAll = {};   // what was typed in the form, in memory only (never stored), while the form is redrawn; typedAll also keeps the fields of a service that was taken out, for when it comes back
  var SHOWN_CONSENT = 'multi-2026-12-v3';   // the wording below, word for word the one approved for several services (wizard.js); the server refuses any other
  var ID_CONSENT = SHOWN_CONSENT + '+identity-3';   // identity-3 (17.12): the clause names the date of birth too (the agency's request, approved by the owner)
    // the same box with the clause about the identity details (the owner, 14.12: one box). The owner reported on 15.12 that the lawyer approved this clause for the insurance and pension check; the words are unchanged since 'identity-draft-2'
  var CONSENT = 'אני מאשר/ת שכספכם או נותן השירות מטעמם הפועל כעצמאי, ייצור איתי קשר בנושאים שהוצגו לי, בהתאם ל<a href="/kaspchem/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a>. <b class="no-mkt">אנחנו לא שולחים מיילים שיווקיים כלל!</b>';
  // the approved sentence, with the clause added before its reference to the privacy policy
  // the clause of the work grant quick check, in the same box (t-6). words n-25 (approved 17.12): shown only while the owner's switch is on, which waits for the legal and launch approvals
  var GRANT_CLAUSE = ', וכן שמספר תעודת הזהות, תאריך ההנפקה והתשובות על דרכון ויציאה לחו״ל, של מי שעבורו ביקשתי בדיקת מענק עבודה, יועברו לנותן השירות של הבדיקה בלבד ולמטרה זו בלבד (מי שמוסר פרטים של בן/בת הזוג מאשר שהם נמסרים בהסכמתם)';
  function consentWith(agency, grant) { var t = consentText(agency); return grant ? t.replace(', בהתאם ל', GRANT_CLAUSE + ', בהתאם ל') : t; }
  function consentText(agency) { return agency ? CONSENT.replace('שהוצגו לי, בהתאם', 'שהוצגו לי, ושפרטי הזיהוי שמסרתי כאן (מספר זהות, תאריך הנפקה ותאריך לידה, שלי או של בן/בת הזוג בהסכמתם) יועברו ' + esc(to(agency)) + ' בלבד, לבדיקת הביטוחים והפנסיה, בהתאם') : CONSENT; }
  var WHOSE = { me: 'עבורי', sp: 'עבור בן/בת הזוג', kids: 'עבור הילדים' }, HOME = '/kaspchem', TOPICS = '/kaspchem/topics', MAIL = 'A2682426824@gmail.com';

  function fresh() { return { a: {}, entry: null, areas: null, stage: 'start', off: [], intake: {}, step: 0, met: false, sent: [] }; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function all(sel, root) { return [].slice.call((root || app).querySelectorAll(sel)); }
  function save() { try { sessionStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {} if (window.KaspSave && C) window.KaspSave.changed(); }   // a signed-in family's questionnaire is also saved on the server (family-save.js)
  function load() { try { var d = JSON.parse(sessionStorage.getItem(STORE) || 'null'); if (d && d.a && typeof d.a === 'object') S = Object.assign(fresh(), d); } catch (e) {} }
  function wipe() { try { sessionStorage.removeItem(STORE); } catch (e) {} S = fresh(); submission = null; typedKeep = null; typedAll = {}; }
  function focusTitle() { var h = app.querySelector('h1'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); }
  function view() {
    var av = {}; C.offers.forEach(function (o) { if (o.state !== 'off') av[o.key] = true; });
    return { available: av, modules: S.entry === 'focus' ? S.areas : null };
  }
  function clean() { return F.prune(C, S.a, view()); }   // the answers that belong to this entrance; the bank itself keeps what the other one knows
  function everything() { return F.evaluate(C, clean(), view()).offers; }
  // what was already asked for in this window is not offered again, per service AND per person (mapping table 4 and 7): 9 for me from area 1 does not hide 9 for my spouse in area 3.
  // S.sent holds 'key|person' ('key|*' for a service of the whole family); a bare key (kept from before) means the whole service.
  function sentFor(key, p) { return S.sent.indexOf(key) !== -1 || S.sent.indexOf(key + '|' + p) !== -1; }
  function found() {
    return everything().map(function (f) {
      if (!f.persons.length) return sentFor(f.key, '*') ? null : f;
      var left = f.persons.filter(function (p) { return !sentFor(f.key, p); });
      return left.length ? f : null;   // a new person: the service comes up whole, as the server computes it; an overlap with what was sent is the server's suspected duplicate (table 7, held for the dashboard)
    }).filter(Boolean);
  }
  function chosen() { return found().filter(function (f) { return S.off.indexOf(f.key) === -1; }); }   // everything that came up, without what the family took out in the form
  function given() { var out = {}; F.intake(C, clean(), chosen()).forEach(function (s) { out[s.kind] = S.intake[s.kind]; }); return out; }
  // the price, said plainly: what it is, how it is set, and its terms (the words come ready from the server: price-text.js)
  // "for both of us" on a price per person (the owner's b1-9 and b-4): the same price, said "לכל אחד מבני הזוג"
  var PER_PERSON = ['6', '7', '24', '8', '9', '16'];
  function couple(o, i) { return PER_PERSON.indexOf(o.key) !== -1 && i.persons && i.persons.indexOf('me') !== -1 && i.persons.indexOf('sp') !== -1 ? o.price.map(function (p) { return p.kind === 'fixed' ? Object.assign({}, p, { sub: 'לכל אחד מבני הזוג' }) : p; }) : o.price; }
  function priceHtml(list) {
    return '<span class="fam-price">' + list.map(function (p) { return '<span class="fam-p ' + p.kind + '">' + (p.name ? '<em>' + esc(p.name) + '</em>' : '') + '<b>' + esc(p.main) + '</b>' + (p.sub ? '<span>' + esc(p.sub) + '</span>' : '') + '<i>' + esc(p.label) + '</i>' + (p.terms ? '<small>' + esc(p.terms) + '</small>' : '') + '</span>'; }).join('') + (list.length > 1 ? '<small>' + esc(KaspPrice.EITHER) + '</small>' : '') + '</span>';
  }
  function to(name) { return 'ל' + (name.charAt(0) === 'ו' ? 'ו' : '') + name; }
  function offer(key) { var o = F.offer(C, key); return o && S.entry === 'focus' && o.focusTitle ? Object.assign({}, o, { title: o.focusTitle }) : o; }   // a focused area names some services its own way (the mapping table, 4-4)
  function moduleOf(id) { return C.modules.filter(function (m) { return m.id === id; })[0] || { name: '', icon: '' }; }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
    var h = [].map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /* ---------- moving between the screens ---------- */
  var DRAW = { start: start, area: area, q: question, found: celebrate, result: result, intake: intakeScreen, form: form };
  function go(stage, opts) { clearTimeout(autoT); S.stage = stage; save(); if (opts && opts.swap) history.replaceState({ f: 0 }, ''); else if (!(opts && opts.back)) history.pushState({ f: 1 }, ''); goingBack = !!(opts && opts.back); DRAW[stage](); }
  function back() {
    if (S.stage === 'form') { typedKeep = typedNow(); typedKeep.agency = null; var n = F.intake(C, clean(), chosen()).length; S.step = Math.max(0, n - 1); return go(n ? 'intake' : 'found', { back: true }); }
    if (S.stage === 'intake') { if (S.step > 0) { S.step--; return go('intake', { back: true }); } return go('found', { back: true }); }
    if (S.stage === 'result' || S.stage === 'found' || S.stage === 'q') {
      var done = F.visible(C, clean(), view()).filter(function (q) { return S.a[q.id] != null; }), last = done[done.length - 1];
      if (!last) { if (STATION) return go(S.entry === 'focus' ? 'area' : 'start', { back: true }); return location.assign(S.entry === 'focus' ? TOPICS : HOME); }
      changed(last.id, null); return go('q', { back: true });
    }
    if (S.stage === 'area') return go('start', { back: true });
  }
  window.addEventListener('popstate', function () { if (C && S.stage !== 'start' && S.stage !== 'done') back(); });
  // A changed answer drops whatever depended on it, and with it what was found, chosen and filled after it.
  function changed(id, value) {
    if (value == null) delete S.a[id]; else S.a[id] = value;
    var full = F.prune(C, S.a, { available: view().available, bank: true }); S.a = full; S.off = []; S.intake = {}; S.step = 0; submission = null; typedKeep = null; typedAll = {}; save();
  }

  function crumb(icon, text) { return '<div class="crumb">' + pic(icon, 'fam-crumb') + '<span>' + esc(text) + '</span><span class="kp-mini" aria-hidden="true">' + KaspProgress.miniHtml() + '</span></div>'; }
  function pic(icon, cls) { return '<span class="' + (cls || 'fam-pic') + '" aria-hidden="true">' + window.KaspArt.icon(icon) + '</span>'; }
  function card(o, kind, on, extra) {
    return '<button type="button" class="opt dp-picopt' + (kind === 'checkbox' ? ' chk' : '') + '" role="' + kind + '" aria-checked="' + !!on + '" data-o="' + esc(o.id) + '"' + (o.exclusive ? ' data-x="1"' : '') + (o.conflicts ? ' data-c="' + esc(o.conflicts.join(' ')) + '"' : '') + (extra || '') + '>' + window.KaspArt.icon(o.icon) + '<span class="dp-lbl">' + esc(o.label) + (o.note ? '<small class="fam-onote">' + esc(o.note) + '</small>' : '') + '</span></button>';
  }
  function cls(options) { return options.length <= 3 && options.every(function (o) { return o.label.length <= 44; }) ? ' opts-few opts-n' + options.length : ''; }
  function nav(extra) { return '<div class="nav-row dp-nav"><button type="button" class="btn link" id="back">חזרה</button>' + (extra || '') + '</div>'; }
  function wireBack() { var b = $('back'); if (b) b.onclick = function () { if (S.stage === 'q' && !STATION && !F.progress(C, clean(), view()).done) back(); else history.back(); }; }
  // a round sign that opens a short explanation beside the question
  function info(i) { return i ? '<details class="fam-info"><summary><span class="fam-i" aria-hidden="true">?</span>' + esc(i.title) + '</summary><div>' + i.lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + (i.source ? '<p class="fam-src">מקור: ' + (i.url ? '<a href="' + esc(i.url) + '" target="_blank" rel="noopener noreferrer">' + esc(i.source) + '</a>' : esc(i.source)) + '</p>' : '') + '</div></details>' : ''; }

  /* ---------- the start screen: only at the stand. At home the buttons of the site lead straight into the questions ---------- */
  function start() {
    document.title = C.name + ' – כספכם';
    app.innerHTML = '<section class="q fam-start"><h1>בואו נבדוק מה מגיע לכם</h1><p class="help">עונים על שאלות קצרות ובוחרים רק את מה שמתאים לכם. הבדיקה בחינם.</p><button type="button" class="fam-big" data-e="family">' + window.KaspArt.icon(C.entries.family.icon) + '<span>' + esc(C.entries.family.title) + '</span></button><p class="cta-row"><button type="button" class="btn link" data-e="focus">' + esc(C.entries.focus.title) + '</button></p></section>';
    all('[data-e]').forEach(function (b) { b.onclick = function () { begin(b.dataset.e); }; });
    focusTitle();
  }
  function begin(entry, areas, opts) { S.entry = entry; S.areas = areas || null; S.off = []; S.intake = {}; S.step = 0; S.met = false; submission = null; go(entry === 'focus' && !S.areas ? 'area' : 'q', opts); }
  function area() {
    var live = {}; C.offers.forEach(function (o) { if (o.state !== 'off') (o.modules || [o.module]).forEach(function (m) { live[m] = true; }); });
    app.innerHTML = crumb(C.entries.focus.icon, C.entries.focus.title) + '<section class="q"><h1>בחר את התחום שאתה רוצה להתחיל</h1><div class="opts dp-opts-cards">' +
      C.modules.filter(function (m) { return m.focus && live[m.id]; }).map(function (m) { return card({ id: m.id, label: m.name, icon: m.icon }, 'radio', false); }).join('') + '</div>' + nav() + '</section>';
    all('.opt').forEach(function (b) { b.onclick = function () { begin('focus', [b.dataset.o]); }; });
    wireBack(); focusTitle();
  }

  /* ---------- the questions ---------- */
  function question() {
    busy = false;
    var v = view(), a = clean(), q = F.next(C, a, v);
    if (!q) { S.stage = found().length ? 'found' : 'result'; save(); return DRAW[S.stage](); }
    var p = F.progress(C, a, v), pct = Math.round(p.done / p.total * 100), m = moduleOf(q.module), segs = '';
    for (var i = 0; i < p.total; i++) segs += '<span class="' + (i < p.done ? 'done' : i === p.done ? 'cur' : '') + '"></span>';
    app.innerHTML = crumb(m.icon, m.name) + '<div class="progress segs" role="progressbar" aria-valuemin="0" aria-valuemax="' + p.total + '" aria-valuenow="' + p.done + '" aria-label="התקדמות בשאלון">' + segs + '</div>' +
      '<div class="pmeta"><span class="pct"><b>' + pct + '%</b> מהשאלון הושלם</span></div><section class="q' + (reduce ? '' : ' slide-in') + '" aria-labelledby="qt"><h1 id="qt">' + esc(q.text) + '</h1>' + (q.help ? '<p class="help">' + esc(q.help) + '</p>' : '') + info(q.info) +
      (q.type === 'count' ? countHtml(q) : (q.multi ? '<p class="multihint">אפשר לבחור כמה תשובות</p>' : '') + '<div class="opts dp-opts-cards' + cls(q.options) + '" data-q="' + esc(q.id) + '" role="' + (q.multi ? 'group' : 'radiogroup') + '" aria-labelledby="qt">' + q.options.map(function (o) { return card(o, q.multi ? 'checkbox' : 'radio', false); }).join('') + '</div>') +
      (q.multi ? '<div class="multi-go"><button type="button" class="btn" id="mgo" disabled>המשך</button></div>' : '') + nav() + '</section>';
    all('.opt').forEach(function (b) { b.onclick = q.multi ? function () { toggle(b); $('mgo').disabled = !all('.opt[aria-checked="true"]').length; } : function () {
      if (busy) return; busy = true; b.setAttribute('aria-checked', 'true');
      setTimeout(function () { answer(q.id, b.dataset.o); }, reduce ? 0 : 180);   // a short confirmation of the tap
    }; });
    if (q.type === 'count') wireCount(q);
    if (q.multi) $('mgo').onclick = function () { if (busy) return; busy = true; answer(q.id, all('.opt[aria-checked="true"]').map(function (b) { return b.dataset.o; })); };
    wireBack(); KaspProgress.set(p.done / p.total, { back: goingBack, exact: true }); goingBack = false;   // the ring shows the very number of the bar above (18.12): when a conditional question adds questions, both go down together focusTitle();
  }
  function toggle(b) {
    var on = b.getAttribute('aria-checked') === 'true', clashes = (b.dataset.c || '').split(' ').filter(Boolean);
    all('.opt').forEach(function (x) { if (b.dataset.x || x.dataset.x || clashes.indexOf(x.dataset.o) !== -1) x.setAttribute('aria-checked', 'false'); });   // an answer that cannot go with this one is taken off (an option's conflicts)
    b.setAttribute('aria-checked', String(!on));
  }
  // how many: two sliders, and the sum under them
  function countHtml(q) {
    return '<div class="fam-count" data-q="' + esc(q.id) + '">' + q.fields.map(function (f) {
      return '<div class="fam-slide"><div class="fam-slide-h">' + pic(f.icon) + '<label for="c-' + f.id + '">' + esc(f.label) + '</label><output id="v-' + f.id + '" for="c-' + f.id + '">0</output></div><div class="fam-slide-r"><button type="button" data-step="-1" data-f="' + f.id + '" aria-label="פחות: ' + esc(f.label) + '">−</button><input type="range" id="c-' + f.id + '" min="0" max="' + f.max + '" step="1" value="0"><button type="button" data-step="1" data-f="' + f.id + '" aria-label="עוד: ' + esc(f.label) + '">+</button></div></div>';
    }).join('') + '<p class="fam-total" id="total" role="status"></p></div><div class="multi-go"><button type="button" class="btn" id="mgo"></button></div>';
  }
  function wireCount(q) {
    function draw() {
      var sum = 0; q.fields.forEach(function (f) { var i = $('c-' + f.id), n = Number(i.value); sum += n; $('v-' + f.id).textContent = n; i.style.setProperty('--p', n / f.max * 100 + '%'); });
      $('total').textContent = !sum ? '' : sum === 1 ? q.totalOne : q.total.replace('#', sum); $('mgo').textContent = sum ? 'המשך' : 'אין, להמשיך';   // the owner, 18.12: a gentler word when there are no children
    }
    all('.fam-slide input').forEach(function (i) { i.oninput = draw; });
    all('[data-step]').forEach(function (b) { b.onclick = function () { var i = $('c-' + b.dataset.f); i.value = Number(i.value) + Number(b.dataset.step); draw(); }; });
    $('mgo').onclick = function () { if (busy) return; busy = true; var nums = {}; q.fields.forEach(function (f) { nums[f.id] = Number($('c-' + f.id).value); }); answer(q.id, F.countValue(q, nums)); };
    draw();
  }
  function answer(id, value) { changed(id, value); go('q'); }

  /* ---------- "mazal tov": the areas in which something came up. Nothing is chosen here; it goes on by itself ---------- */
  var autoT = null, AUTO_MS = 10000;
  function celebrate() {
    var list = F.areas(C, found()), n = list.length, auto = !reduce && !S.met; if (!n) return go('result', { back: true });   // whoever came back here goes on by the button
    document.title = 'מזל טוב! – כספכם'; KaspProgress.set(1); S.met = true; save();
    app.innerHTML = '<section class="result found fam-party" aria-labelledby="pt">' + (reduce ? '' : '<div class="fam-coins" aria-hidden="true">' + Array(16).join('<i></i>') + '</div>') + '<h1 id="pt"><span class="fam-mazal">מזל טוב!</span> ' + (n === 1 ? 'מצאנו עבורך <b>תחום אחד</b> שאפשר לבדוק לך!' : 'מצאנו עבורך <b id="pn">' + n + '</b> תחומים שאפשר לבדוק לך!') + '</h1>' +
      '<ul class="fam-areas n' + n + '">' + list.map(function (m, i) { return '<li style="--i:' + i + '">' + window.KaspArt.icon(m.icon) + '<span>' + esc(m.name) + '</span></li>'; }).join('') + '</ul><div class="cta-row"><button type="button" class="btn fam-next" id="on"' + (auto ? ' style="--auto:' + AUTO_MS + 'ms"' : '') + '>המשך</button></div></section>';
    var on = function () { clearTimeout(autoT); if (S.stage === 'found') { S.step = 0; go(F.intake(C, clean(), chosen()).length ? 'intake' : 'form'); } };
    $('on').onclick = on; clearTimeout(autoT); if (auto) autoT = setTimeout(on, AUTO_MS); focusTitle();   // whoever asked for less motion goes on by the button alone
  }

  /* ---------- nothing came up ---------- */
  function result() {
    document.title = 'סיימנו – כספכם'; KaspProgress.set(1);
    var a = clean(), m = C.messages, focusNone = S.entry === 'focus' && (!S.sent.length || !everything().length) ? F.noneOf(C, a, view()) : null;   // a focused area where nothing came up: its own approved words (only "nothing more" when what came up was already sent)
    app.innerHTML = '<section class="result found fam-result" aria-labelledby="rt"><div class="head"><h1 id="rt">סיימנו</h1><p class="sub">' + esc(focusNone ? focusNone.text : S.sent.length ? 'לא נמצאו תחומים נוספים מעבר למה שכבר ביקשתם.' : m.none) + '</p>' +
      // h9: a button to correct the answers and a link onward; an area with a pair of its own (area 2) shows exactly that pair
      (focusNone ? '<p class="fam-links"><button type="button" class="btn" id="fixans">' + esc((C.focusTry || [])[0] || 'לתיקון התשובות') + '</button>' + ((focusNone.links || []).length ? focusNone.links.map(function (l) { return '<a class="btn link" href="' + esc(l[1]) + '">' + esc(l[0]) + '</a>'; }).join('') : '<a class="btn link" href="' + TOPICS + '">' + esc((C.focusTry || [])[1] || 'לבדיקת תחומים נוספים') + '</a>') + '</p>' : '') + '<p class="prelim">' + esc(m.prelim) + '</p></div>' +
      '<details class="fam-answers"><summary>התשובות שלכם</summary><ul>' + F.visible(C, a, view()).map(function (q) {
        return '<li><span><b>' + esc(q.text) + '</b>' + esc(F.say(q, a[q.id])) + '</span><button type="button" class="btn link" data-fix="' + esc(q.id) + '">שינוי<span class="sr"> התשובה: ' + esc(q.text) + '</span></button></li>';
      }).join('') + '</ul></details><div class="cta-row">' + (S.entry !== 'family' ? '<button type="button" class="btn" id="full">לבדיקה המקיפה, בלי לענות שוב</button>' : '') + (STATION ? '' : '<button type="button" class="btn link" id="again">להתחיל מחדש</button>') + '</div>' + askUs() + '<p class="brand-sign">כספכם · אל תוותרו על שלכם.</p></section>';
    all('[data-fix]').forEach(function (b) { b.onclick = function () { changed(b.dataset.fix, null); go('q'); }; });
    if ($('fixans')) $('fixans').onclick = function () { var d = document.querySelector('.fam-answers'); d.open = true; d.scrollIntoView({ block: 'start' }); d.querySelector('summary').focus(); };   // the answers, each with its own change button
    if ($('full')) $('full').onclick = function () { begin('family'); };
    if ($('again')) $('again').onclick = function () { var e = S.entry, ar = S.areas; wipe(); begin(e, ar); };
    focusTitle();
  }
  // nothing came up, or something else is needed: a person reads it
  function askUs() { return '<div class="fam-ask"><b>זקוקים לעזרה בתחום מסוים?</b><p>כתבו לנו בחופשיות במה אתם זקוקים לעזרה, ונשמח לסייע לכם בסייעתא דשמיא.</p>' + (STATION ? '<bdi dir="ltr">' + MAIL + '</bdi>' : '<a class="btn" href="mailto:' + MAIL + '">כתיבת מייל</a> <bdi dir="ltr">' + MAIL + '</bdi>') + '</div>'; }

  /* ---------- one question that belongs to the mortgage services only ---------- */
  function intakeScreen() {
    var steps = F.intake(C, clean(), chosen()), s = steps[S.step]; if (!s) return go('form', { back: true });
    var q = C.intake.filter(function (x) { return x.id === s.kind; })[0];
    app.innerHTML = crumb('pen', 'עוד שאלה אחת') + '<section class="q" aria-labelledby="qt"><h1 id="qt">' + esc(q.text) + '</h1>' + (q.help ? '<p class="help">' + esc(q.help) + '</p>' : '') + info(q.info) + '<div class="opts dp-opts-cards' + cls(q.options) + '" role="radiogroup" aria-labelledby="qt">' + q.options.map(function (o) { return card(o, 'radio', S.intake[q.id] === o.id); }).join('') + '</div>' + nav() + '</section>';
    KaspProgress.set(1);
    all('.opt').forEach(function (b) { b.onclick = function () { S.intake[q.id] = b.dataset.o; save(); S.step++; go(S.step < steps.length ? 'intake' : 'form'); }; });
    wireBack(); focusTitle();
  }

  /* ---------- the form ---------- */
  function field(id, name, label, type, extra, hint) { return '<div class="field"><label for="' + id + '">' + label + '</label><input id="' + id + '" name="' + name + '" type="' + type + '" ' + (extra || '') + ' aria-describedby="e-' + id + '">' + (hint ? '<p class="hint">' + hint + '</p>' : '') + '<p class="err" id="e-' + id + '"></p></div>'; }
  // what was typed (and whether the box was ticked), so that redrawing the form never empties it. In memory only.
  function typedNow() { all('form input:not([type=checkbox]), form select').forEach(function (i) { if (i.id) typedAll[i.id] = i.value; }); var t = Object.assign({}, typedAll), c = $('c-consent'); if (c) t['c-consent'] = c.checked; return t; }
  function form(keep, said) {
    if (!keep && typedKeep) { keep = typedKeep; typedKeep = null; }   // back from the one extra question: what was typed is there again
    var everyone = found(); if (!everyone.length) return go('result', { back: true });
    var rows = F.items(C, clean(), everyone, S.intake), items = F.items(C, clean(), chosen(), given()), ident = items.filter(function (i) { return offer(i.key).identity && offer(i.key).state === 'open'; })[0];
    var agency = ident ? offer(ident.key).provider : null, none = !items.length, idp = planIds(items), grant = !!idp && idp.needs.some(function (n) { return n.key === '13'; });
    function row(i) {
      var o = offer(i.key), out = S.off.indexOf(i.key) !== -1, name = '<span class="sr">: ' + esc(o.title) + '</span>';
      var why = S.entry === 'focus' ? (everyone.filter(function (f) { return f.key === i.key; })[0] || {}).reason : null;
      return '<li' + (out ? ' class="off"' : '') + ' data-row="' + esc(i.key) + '"><span><b>' + esc(o.title) + '</b>' + (why ? '<small class="fam-why">' + esc(why) + '</small>' : '') + (i.flags.later ? ' (תזכורת לפעם אחרת)' : i.persons.length ? ' (' + i.persons.map(function (p) { return WHOSE[p]; }).join(' ו') + ')' : '') +
        (out ? '<small class="fam-gone">הוסר מהפנייה ולא יישלח.</small>' : '<small>' + esc(o.state === 'open' ? o.provider : 'טיפול של כספכם. הפרטים לא יועברו לנותן שירות') + (o.shares && o.shares.length ? '<br>יועברו אליו גם התשובות על: ' + esc(o.shares.join(', ')) : '') + '</small>') + '</span>' + (o.price ? priceHtml(couple(o, i)) : '') +
        (out ? '<button type="button" class="fam-in" data-in="' + esc(i.key) + '">להחזיר' + name + '</button>' : '<button type="button" class="fam-out" data-out="' + esc(i.key) + '">להסיר' + name + '</button>') + '</li>';
    }
    app.innerHTML = crumb('letter', 'פרטים ושליחה') + '<section class="q fam-form"><h1>ממלאים פרטים פעם אחת</h1><div class="fam-sum"><b>מה נכלל בפנייה</b><ul>' + rows.map(row).join('') + '</ul>' +
      (none ? '<p class="fam-empty" role="alert">לא נשארו שירותים בפנייה. כדי לשלוח, החזירו לפחות שירות אחד.</p>' : '') +
      (items.some(function (i) { return offer(i.key).price; }) ? '<p class="fam-free"><b>הבדיקה וההדרכה של כספכם בחינם.</b> המחירים כאן הם של השירותים המקצועיים. משלמים ישירות לנותן השירות, ורק אם תחליטו להמשיך איתו. שליחת הפנייה לא מחייבת בתשלום.</p>' : '') + (none ? '' : '<small>יועברו לכל נותן שירות: שם, טלפון, דוא״ל והשירותים שלכם אצלו' + (items.some(function (i) { return (offer(i.key).shares || []).length; }) ? ', ומה שכתוב ליד כל שירות' : ' בלבד') + '.</small>') + '</div>' +
      '<p class="sr" id="fam-said" role="status">' + esc(said || '') + '</p>' +
      '<form id="f" novalidate>' + field('f-name', 'name', 'שם מלא', 'text', 'autocomplete="' + (STATION ? 'off' : 'name') + '"') + field('f-phone', 'phone', 'טלפון', 'tel', 'inputmode="tel" dir="ltr" autocomplete="' + (STATION ? 'off' : 'tel') + '"') +
      field('f-email', 'email', 'דוא״ל', 'email', 'dir="ltr" autocomplete="' + (STATION ? 'off' : 'email') + '"', 'לכתובת הזו נשלח סיכום, ודרכה תיכנסו לאזור האישי. לא נשלח הודעות פרסומת.') +
      (grant ? grantHtml(idp) : ident ? identityHtml(ident) : '') +
      '<div class="hp" aria-hidden="true"><label>אל תמלאו שדה זה<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>' +
      '<label class="check consent-one"><input type="checkbox" id="c-consent" aria-describedby="e-consent"><span>' + consentWith(agency, grant) + '</span></label><p class="err" id="e-consent"></p><div id="form-err" role="alert"></div><button class="btn" type="submit" id="send"' + (none ? ' disabled aria-describedby="fam-none"' : '') + '>שליחה</button>' + (none ? '<p class="hint" id="fam-none">אין מה לשלוח: כל השירותים הוסרו.</p>' : '') + '</form>' + nav() + '</section>';
    // taking a service out, or bringing it back, never empties what was typed. The box stays ticked only if its words did not change (the clause about identity details comes and goes with the service that needs it)
    var boxKey = agency + (grant ? '+grant' : '');
    if (keep) Object.keys(keep).forEach(function (id) { var x = $(id); if (!x) return; if (id === 'c-consent') { if (keep.agency === boxKey) x.checked = keep[id]; } else x.value = keep[id]; });
    if ($('g-who')) $('g-who').onchange = function () { S.grantWho = $('g-who').value || undefined; save(); var t = typedNow(); t.agency = boxKey; form(t); var w = $('g-who'); if (w) w.focus(); };
    function redraw(key, gone) {
      var typed = typedNow(), title = offer(key).title; typed.agency = boxKey;
      if (gone) S.off.push(key); else S.off = S.off.filter(function (k) { return k !== key; });
      submission = null; save();
      if (!gone && !F.intakeOk(C, clean(), chosen(), given())) { typedKeep = typed; S.step = 0; return go('intake'); }   // a service that comes back with a question of its own that was not answered yet
      form(typed, (gone ? 'השירות ' + title + ' הוסר מהפנייה.' : 'השירות ' + title + ' הוחזר לפנייה.'));
      var next = app.querySelector((gone ? '[data-in="' : '[data-out="') + key + '"]'); if (next) next.focus();   // the keyboard stays on the same service
    }
    all('[data-out]').forEach(function (b) { b.onclick = function () { redraw(b.dataset.out, true); }; });
    all('[data-in]').forEach(function (b) { b.onclick = function () { redraw(b.dataset.in, false); }; });
    $('f').onsubmit = function (ev) { ev.preventDefault(); if (!chosen().length) return; submit(items, grant ? null : agency, grant ? idp : null); };
    all('input').forEach(function (i) { i.addEventListener('input', function () { var e = $('e-' + i.id) || (i.id === 'c-consent' ? $('e-consent') : null); if (e) e.textContent = ''; i.removeAttribute('aria-invalid'); }); });
    KaspProgress.set(1); wireBack(); if (!keep) focusTitle();
  }
  var ID_OF = { me: 'פרטי הזיהוי שלך', husband: 'פרטי הבעל', wife: 'פרטי האישה' };
  // identity-spec.js: which blocks, for whom. Only services that really go to a provider; the work grant only while its switch is on (the content says so)
  function planIds(items) {
    if (!window.KaspIdentity) return null;
    var w = $('g-who'), who = w ? w.value || undefined : S.grantWho;
    return KaspIdentity.plan(items.filter(function (i) { return offer(i.key).state === 'open'; }).map(function (i) { return { key: i.key, persons: i.persons }; }), F.married(clean()), { on: { grant: C.grantIdentity === true }, offerOf: offer, who: who });
  }
  // With the work grant (switch on): one block per person, headed by whose details they are (draft n-23), the union of the fields; the one question of z-1 only where it is needed (draft n-24); the four questions word for word (t-5)
  function grantHtml(p) {
    var Q = KaspIdentity.QUESTION, names = function (b) { return b.services.map(function (k) { return KaspIdentity.SPEC[k].name; }).join(', '); };
    var to23 = p.needs.some(function (n) { return n.key === '23'; }) ? offer('23').provider : null, to13 = offer('13').provider;
    var yn = function (id, label, name) { return '<div class="field"><label for="' + id + '">' + esc(label) + '</label><select id="' + id + '" name="' + name + '"><option value="">בחרו</option><option value="yes">כן</option><option value="no">לא</option></select><p class="err" id="e-' + id + '"></p></div>'; };
    return '<fieldset class="fam-id" id="ident"><legend>פרטי זיהוי</legend><p class="help">' + esc('עוברים מוצפנים, ולא נכתבים באף מייל. ') + (to23 ? esc('לבדיקת הביטוחים והפנסיה: ' + to(to23) + ' בלבד. ') : '') + esc('לבדיקת מענק העבודה: ' + to(to13) + ' בלבד.') + '</p>' +
      (p.ask || S.grantWho ? '<div class="field"><label for="g-who">מענק העבודה מבוקש עבור:</label><select id="g-who" name="grant-who"><option value="">בחרו</option><option value="husband"' + (S.grantWho === 'husband' ? ' selected' : '') + '>הבעל</option><option value="wife"' + (S.grantWho === 'wife' ? ' selected' : '') + '>האישה</option></select><small>כדי שתמלאו את פרטי הזיהוי פעם אחת בלבד.</small><p class="err" id="e-g-who"></p></div>' : '') +
      p.blocks.map(function (b) {
        var f = b.fields, x = b.person;
        return '<div class="fam-idrow" data-person="' + x + '"><b>הפרטים של: ' + esc(b.label) + '</b><small>נדרש עבור: ' + esc(names(b)) + '</small>' +
          (f.indexOf('id') >= 0 ? field('i-' + x, 'id-' + x, Q.id, 'text', 'inputmode="numeric" dir="ltr" autocomplete="off" maxlength="9"') : '') + (f.indexOf('issued') >= 0 ? field('d-' + x, 'issued-' + x, Q.issued, 'date', 'autocomplete="off"') : '') + (f.indexOf('born') >= 0 ? field('b-' + x, 'born-' + x, Q.born, 'date', 'autocomplete="off"') : '') +
          (f.indexOf('passport') >= 0 ? yn('pp-' + x, Q.passport, 'passport-' + x) : '') + (f.indexOf('abroad3') >= 0 ? yn('ab-' + x, Q.abroad3, 'abroad-' + x) : '') + '</div>';
      }).join('') + '<p class="err" id="e-ident" role="alert"></p></fieldset>';
  }
  function grantGiven(p) {
    var yn = function (id) { var v = $(id) ? $(id).value : ''; return v === 'yes' ? true : v === 'no' ? false : undefined; };
    return p.blocks.map(function (b) { var x = b.person, g = { person: x };
      if ($('i-' + x)) g.id = $('i-' + x).value.trim(); if ($('d-' + x)) g.issued = $('d-' + x).value; if ($('b-' + x)) g.born = $('b-' + x).value; if ($('pp-' + x)) g.passport = yn('pp-' + x); if ($('ab-' + x)) g.abroad3 = yn('ab-' + x); return g; });
  }
  function identityHtml(it) {
    var people = F.idPersons(clean()), two = people.length > 1;
    return '<fieldset class="fam-id" id="ident"><legend>פרטי זיהוי לביטוח ופנסיה</legend><p class="help">' + esc('עוברים ' + to(offer(it.key).provider) + ' בלבד: נשמרים אצלנו מוצפנים, ונשלחים אליה עם הפנייה.') + '</p>' +
      (two ? '<p class="fam-tip"><b>כדאי למלא את שניהם.</b> בלי הפרטים של בן/בת הזוג אפשר לבדוק רק חצי מהמשפחה: ביטוחים, קופות ופנסיה רשומים לכל אחד בנפרד. אם הפרטים לא אצלכם עכשיו, שווה טלפון קצר הביתה. חובה למלא לפחות אחד מהשניים.</p>' : '') + people.map(function (p) {
      return '<div class="fam-idrow"><b>' + ID_OF[p] + '</b>' + field('i-' + p, 'id-' + p, 'מספר תעודת זהות', 'text', 'inputmode="numeric" dir="ltr" autocomplete="off" maxlength="9"') + field('d-' + p, 'issued-' + p, 'תאריך הנפקת תעודת הזהות', 'date', 'autocomplete="off"') + field('b-' + p, 'born-' + p, 'תאריך לידה', 'date', 'autocomplete="off"') + '</div>';
    }).join('') + '<p class="err" id="e-ident" role="alert"></p></fieldset>';
  }
  function seenOf(items) { var s = {}; items.forEach(function (i) { s[i.key] = offer(i.key).seen; }); return s; }   // what this form said about each service
  function submit(items, agency, idp) {
    if (sending) return;
    var f = $('f'), first = null, ids = [], grantVersion = '';
    function bad(id, msg) { var i = $(id); ($(id === 'c-consent' ? 'e-consent' : 'e-' + id)).textContent = msg || ''; i.setAttribute('aria-invalid', msg ? 'true' : 'false'); if (msg && !first) first = i; }
    var name = f.name.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim();
    bad('f-name', name.length < 2 ? 'נא להזין שם' : ''); bad('f-phone', !/^(\+?972|0)[\s-]?[2-9][\d\s-]{6,10}$/.test(phone) ? 'נא להזין מספר טלפון תקין' : ''); bad('f-email', !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? 'נא להזין כתובת דוא״ל תקינה' : '');
    if (agency) {
      var people = F.idPersons(clean()), holes = false;
      people.forEach(function (p) {
        var id = $('i-' + p).value.trim(), d = $('d-' + p).value, bd = $('b-' + p).value; bad('i-' + p, ''); bad('d-' + p, ''); bad('b-' + p, ''); if (!id && !d && !bd) return;
        if (!id) { bad('i-' + p, 'חסר מספר תעודת זהות'); holes = true; } if (!d) { bad('d-' + p, 'חסר תאריך הנפקה'); holes = true; } if (!bd) { bad('b-' + p, 'חסר תאריך לידה'); holes = true; } ids.push({ person: p, id: id, issued: d, born: bd });
      });
      $('e-ident').textContent = ids.length || holes ? '' : people.length > 1 ? 'יש למלא מספר זהות, תאריך הנפקה ותאריך לידה של הבעל או של האישה.' : 'יש למלא מספר זהות, תאריך הנפקה ותאריך לידה.';
      if (!ids.length && !first) first = $('i-' + people[0]);
    }
    if (idp) {   // the work grant is in the request (switch on): the plan says what is needed; the same check runs again on the server
      var typedIds = grantGiven(idp), problems = KaspIdentity.check(idp, typedIds);   // not "given": that name is the function of the follow-up answers
      $('e-ident').textContent = problems.length ? problems.map(function (x) { return x.message; }).join(' ') : '';
      if (problems.length && !first) first = $('g-who') && problems[0].code === 'grant_who' ? $('g-who') : $('ident').querySelector('input, select');
      ids = typedIds.filter(function (g) { return Object.keys(g).some(function (k) { return k !== 'person' && g[k] !== '' && g[k] !== undefined; }); });
      var parts = KaspIdentity.split(idp, typedIds); grantVersion = ((parts['23'] || []).length ? '+identity-3' : '') + ((parts['13'] || []).length ? '+grant-1' : '');
    }
    bad('c-consent', !$('c-consent').checked ? 'כדי שנוכל לחזור אליכם, יש לאשר את תיבת הסימון' : '');
    if (first) return first.focus();
    sending = true; submission = submission || uuid(); var btn = $('send'); btn.disabled = true; btn.textContent = 'שולחים…'; $('form-err').innerHTML = '';
    var body = { submission: submission, entry: S.entry, areas: S.areas || undefined, station: STATION || undefined, answers: clean(), seen: seenOf(items), chosen: chosen().map(function (c) { return c.key; }), intake: given(), name: name, phone: phone, email: email, website: f.website.value, consent: true, consentVersion: idp ? SHOWN_CONSENT + grantVersion : ids.length ? ID_CONSENT : SHOWN_CONSENT, identity: ids.length ? ids : undefined, grantWho: idp && S.grantWho ? S.grantWho : undefined, draft: window.KaspSave ? window.KaspSave.draftId() : undefined };
    fetch('/api/kaspchem/family/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (j) {
      sending = false; if (j.ok) return done(j);
      btn.disabled = false; btn.textContent = 'שליחה';
      if (j.error === 'offer_changed' || j.error === 'offer_unavailable') return reload(j.message);
      if (j.error === 'bad_identity' || j.error === 'bad_issue_date' || j.error === 'identity_required' || j.error === 'identity_partial' || j.error === 'grant_who') { $('e-ident').textContent = j.message; $('ident').querySelector('input').focus(); return; }
      var at = { bad_email: 'f-email', bad_phone: 'f-phone', bad_name: 'f-name' }[j.error];
      if (at) { bad(at, j.message); $(at).focus(); return; }
      $('form-err').innerHTML = '<div class="formerr">' + esc(j.message || 'לא הצלחנו לקלוט את הפנייה. נסו שוב.') + '</div>';
    }, function () { sending = false; btn.disabled = false; btn.textContent = 'שליחה'; $('form-err').innerHTML = '<div class="formerr">לא הצלחנו לקלוט את הפנייה. בדקו את החיבור ונסו שוב. לא תיפתח פנייה כפולה.</div>'; });
  }
  // Something about a service changed while the form was open: the current details are fetched and the family chooses again, knowing it.
  function reload(message) {
    fetch('/api/kaspchem/family/content').then(function (r) { return r.json(); }).then(function (j) {
      if (!j.content) throw new Error('x');
      C = j.content; S.a = F.prune(C, S.a, { available: view().available, bank: true }); S.off = []; S.intake = {}; S.step = 0; submission = null; S.met = true; go(F.next(C, clean(), view()) ? 'q' : 'found', { back: true });
      app.insertAdjacentHTML('afterbegin', '<p class="formerr" role="alert">' + esc(message) + '</p>');
    }).catch(function () { boot(); });
  }
  /* ---------- the end: the certificate. No list of services and no names of providers (the owner, 14.12) ---------- */
  function done(j) {
    var areas = F.areas(C, everything()), email = $('f-email') ? $('f-email').value.trim() : '', sentNo = submission, more = S.entry === 'focus', keys = S.sent.concat([].concat.apply([], chosen().map(function (c) { return c.persons.length ? c.persons.map(function (p) { return c.key + '|' + p; }) : [c.key + '|*']; }))), bank = S.a;
    wipe(); S.stage = 'done'; document.title = 'הפנייה נשלחה – כספכם'; if (window.KaspSave) window.KaspSave.sent();
    if (!STATION && more) { S.a = bank; S.sent = keys; save(); }   // after one area the answers stay in this window, so that the full check does not ask them again. After the full check nothing stays
    var late = j.items.some(function (i) { return i.state !== 'sent' && i.state !== 'internal'; });
    app.innerHTML = '<section class="fam-done fam-fin"><div class="result fam-fin-top">' + (reduce ? '' : '<div class="fam-coins" aria-hidden="true">' + Array(16).join('<i></i>') + '</div>') + '<h1>הפנייה נשלחה בהצלחה!</h1><p class="fam-fin-s">עשיתם צעד חכם. נותני השירות יחזרו אליכם.</p><p class="refno">מספר פנייה: <strong dir="ltr">' + esc(j.case) + '</strong></p>' +
      (late ? '<p>הפנייה שמורה אצלנו, ונטפל בהעברה. אין צורך לשלוח שוב.</p>' : '') + (j.demo ? '<p class="testmode"><b>מצב הדגמה:</b> ההודעות נשמרו בתיבת בדיקות בלבד. לא נשלח דבר לאיש.</p>' : '') + '</div>' + KaspCertificate.html(areas, window.KaspArt.icon) +
      '<div class="fam-acts"><button type="button" class="btn fam-act" id="c-print">הדפסת התעודה</button><button type="button" class="btn fam-act" id="c-mail">שליחת התעודה למייל</button></div><p class="fam-said" id="c-said" role="status"></p>' + endHtml(more && !STATION) + '</section>';
    sheet(areas); $('c-print').onclick = function () { document.documentElement.classList.add('cert-print'); window.print(); };
    $('c-mail').onclick = function () {
      var b = $('c-mail'), said = $('c-said'); if (b.disabled) return; b.disabled = true; b.textContent = 'שולחים…'; said.textContent = '';
      post('certificate', { submission: sentNo }).then(function (x) { if (!x.ok) throw new Error(x.message || ''); b.textContent = 'התעודה נשלחה ✓'; said.innerHTML = 'התעודה בדרך אל <bdi dir="ltr">' + esc(email) + '</bdi>. העבירו אותה לחברים ולמשפחה, שגם הם ייהנו.'; },
        function () { throw new Error(''); }).catch(function (e) { b.disabled = false; b.textContent = 'שליחת התעודה למייל'; said.textContent = e.message || 'לא הצלחנו לשלוח. אפשר לנסות שוב, או להדפיס.'; });
    };
    wireEnd();
  }
  function post(path, body) { return fetch('/api/kaspchem/family/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  function endHtml(more) {
    return (more ? '<div class="fam-more"><h2>רוצים לבדוק גם את שאר התחומים?</h2><p>התשובות שכבר נתתם נשמרו. לא נשאל עליהן שוב.</p><button type="button" class="btn" id="full">לבדיקה מקצועית ומקיפה</button></div>' : '') +
      (STATION ? '<p>לאזור האישי נכנסים מהבית, באתר כספכם.</p><button type="button" class="btn link" id="end">סיום ומחיקה</button>' : '<p class="fam-links"><a class="btn link" href="/kaspchem/my">לאזור האישי</a><a class="btn link" href="' + HOME + '">לדף הראשי</a></p>');
  }
  function wireEnd() {
    if ($('full')) $('full').onclick = function () { begin('family'); };
    if (STATION) { $('end').onclick = endStation; idle(90000); }   // long enough to print
    focusTitle();
  }
  // the copy that is printed stands alone under <body>: whatever way the print was asked for, only the certificate comes out
  function sheet(areas) { var s = $('cert-sheet'); if (!s) { s = document.createElement('div'); s.id = 'cert-sheet'; s.setAttribute('aria-hidden', 'true'); document.body.appendChild(s); } s.innerHTML = areas ? KaspCertificate.html(areas, window.KaspArt.icon) : ''; }
  window.addEventListener('beforeprint', function () { if (S.stage === 'done' && $('cert-sheet') && $('cert-sheet').firstChild) document.documentElement.classList.add('cert-print'); });
  window.addEventListener('afterprint', function () { document.documentElement.classList.remove('cert-print'); });

  /* ---------- the stand: nothing of one family stays for the next ---------- */
  var idleT = null;
  function leave() { return fetch('/api/kaspchem/family/leave', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: '{"role":"family"}' }).catch(function () {}); }
  var STAFF = STATION && params.get('staff') === '1';
  function endStation() { wipe(); sheet(null); var on = function () { location.replace(STAFF ? '/admin/kaspchem/' : '/kaspchem/family?station=1'); }; leave().then(on, on); }
  function idle(ms) { clearTimeout(idleT); idleT = setTimeout(endStation, ms || 120000); }
  function station() {
    wipe(); leave(); document.documentElement.classList.add('kst');
    ['all-topics', 'cert-sheet'].forEach(function (id) { var x = document.getElementById(id); if (x) x.remove(); });
    var logo = document.querySelector('.wz-bar a.brand'); if (logo) { logo.removeAttribute('href'); logo.removeAttribute('aria-label'); }
    var bar = document.createElement('div'); bar.className = 'fam-bar'; bar.innerHTML = '<button type="button" class="btn ghost" id="hide">הסתר מסך</button><button type="button" class="btn ghost" id="wipe">סיום ומחיקה</button>'; document.body.appendChild(bar);
    var sh = document.createElement('div'); sh.className = 'fam-shield'; sh.hidden = true; sh.innerHTML = '<div><h2>המסך מוסתר</h2><button type="button" class="btn" id="show">להמשך</button></div>'; document.body.appendChild(sh);
    bar.querySelector('#hide').onclick = function () { sh.hidden = false; sh.querySelector('#show').focus(); }; sh.querySelector('#show').onclick = function () { sh.hidden = true; }; bar.querySelector('#wipe').onclick = endStation;
    ['click', 'keydown', 'input', 'scroll'].forEach(function (e) { window.addEventListener(e, function () { idle(S.stage === 'done' ? 90000 : 120000); }, { passive: true }); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) endStation(); }); idle();
  }

  function boot() {
    app.innerHTML = '<p>טוענים את השאלון…</p>';
    fetch('/api/kaspchem/family/content').then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Object.assign(new Error('x'), { closed: r.status === 404 }); return j; }); }).then(function (j) {
      C = j.content;
      if (!C.offers.some(function (o) { return o.state !== 'off'; })) { app.innerHTML = '<div class="dp-soon"><h1>הבדיקה תיפתח בקרוב</h1><p>עדיין אין בו שירותים פעילים.</p><a class="btn" href="/kaspchem">לדף הראשי</a></div>'; return; }
      if (STATION) station(); else load();
      S.a = F.prune(C, S.a, { available: view().available, bank: true });
      if (window.KaspSave && window.KaspSave.boot()) { app.innerHTML = '<p>טוענים את השאלון השמור…</p>'; return; }   // ?draft=<id>: a saved questionnaire is opened, and family-save.js draws it
      var LEGACY = { tax: 'tax-refunds', ni: 'national-insurance', bureau: 'gov-areas', mort: 'mortgage', ins: 'insurance-pension', save: 'child-savings' }, asked = LEGACY[params.get('area')] || params.get('area');   // the older links of the areas lead to the eight areas
      var e = params.get('entry') === 'focus' ? 'focus' : 'family', ar = e === 'focus' && C.modules.some(function (m) { return m.id === asked && m.focus; }) ? [asked] : null; history.replaceState({ f: 0 }, '');
      if (STATION) { S.stage = 'start'; return start(); }
      if (e === 'focus' && !ar) return location.replace(TOPICS);
      if ((S.stage === 'q' || S.stage === 'result') && S.entry && !F.next(C, clean(), view())) S.stage = found().length ? 'found' : 'result';
      // the address says which check; a reload in the middle of the same one goes on from its place, anything else starts it (with the answers that are already known)
      if (DRAW[S.stage] && S.stage !== 'start' && S.entry === e && String(S.areas) === String(ar)) return DRAW[S.stage]();
      begin(e, ar, { swap: true });
    }).catch(function (e) {
      app.innerHTML = '<div class="dp-fail" role="alert"><h1>' + (e.closed ? 'הבדיקה תיפתח בקרוב' : 'לא הצלחנו לטעון את השאלון') + '</h1><div class="cta-row">' + (e.closed ? '' : '<button type="button" class="btn" id="retry">נסו שוב</button>') + '<a class="btn' + (e.closed ? '' : ' link') + '" href="' + TOPICS + '">לבחירת תחום ספציפי</a><a class="btn link" href="/kaspchem">חזרה לדף הראשי</a></div></div>';
      var r = $('retry'); if (r) r.onclick = boot;
    });
  }
  // the one door for family-save.js: what it may read, and the few things it may do
  window.KaspFamilyApp = {
    get: function () { return { S: S, C: C, station: STATION }; },
    set: function (next) { S = Object.assign(fresh(), next); S.a = F.prune(C, S.a, { available: view().available, bank: true }); submission = null; save(); history.replaceState({ f: 0 }, ''); (DRAW[S.stage] || start)(); },
    clean: function () { return clean(); }, wipe: function () { wipe(); }
  };
  window.addEventListener('pageshow', function (e) { if (e.persisted && !STATION) location.reload(); });
  boot();
})();

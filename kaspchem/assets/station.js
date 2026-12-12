/*
 * Station mode ("עמדה", the synagogue stand, issue #20): the same checks, on a screen that other people can see and that the next person uses.
 * It is switched on only by the address (?station=1) and loaded on demand by wizard.js, so no other page pays for it. It changes nothing in the rules, the questions or the results.
 *
 * What it does (all in the browser; nothing is sent anywhere, nothing is stored beyond the tab):
 *   - "סיום ומחיקה" on every screen, and the same wipe after a stretch without activity (a warning first, with a way to carry on);
 *   - "הסתר מסך": a neutral screen over the question, for the moment someone walks up;
 *   - a hint on personal questions; personal findings are not shown on the shared screen until the participant chooses to show them;
 *   - a branded print summary (A4, one page, two when there is much; no identifying details, no raw answers; printed only when asked);
 *   - NO QR code and no "continue on your phone" step: most visitors use a basic phone with no camera scan and no browsing (owner decision, 2026-12-06). The QR code support below is kept dormant for later (FEATURES.qr = false);
 *   - e-mail of the summary and a hand-over to a representative are NOT built: each needs its own consent wording, privacy and security approval, and an active approved route (see docs/station-mode-notes.md);
 *   - no way out of the check to other sites: official links are shown as text (and are on the printed page).
 * Wording of the screens and of the printed page is a DRAFT for the owner's approval (the print wording also for the lawyer's), like the stand specification (docs/chapak-stand-spec.md).
 * Every class here starts with kst-.
 */
(function (root, factory) {
  var core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core; else root.KaspStation = core;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ pure helpers (unit-tested in node) ------------------------------------------------------------------ */

  // Switches that are OFF on purpose. The QR code is dormant: the code stays (and is tested) so it can be offered later, but nothing in the stand shows or loads it.
  var FEATURES = { qr: false };

  var T = {
    end: 'סיום ומחיקה', hide: 'הסתר מסך', print: 'הדפסה', confirmQ: 'למחוק את כל התשובות ולהתחיל מחדש?', confirmYes: 'כן, למחוק', confirmNo: 'ביטול',
    shieldT: 'המסך מוסתר', shieldP: 'התשובות שלכם נשארות. לחצו כדי להמשיך.', shieldGo: 'להמשך',
    warnT: 'עדיין כאן?', warnP: 'לא זוהתה פעילות. כדי לשמור על הפרטיות, כל התשובות יימחקו בעוד {n} שניות.', warnStay: 'אני ממשיך/ה', wiping: 'מוחקים ומתחילים מחדש…',
    sensHint: 'זו שאלה אישית. אם מישהו עומד לידכם אפשר ללחוץ על ״הסתר מסך״ למטה, או לבחור ״מעדיפ/ה לא לענות״.',
    privT: 'נושא אישי', privP: 'הפרטים לא מוצגים על המסך המשותף.', reveal: 'להציג כאן', hideAgain: 'להסתיר שוב',
    pickPrint: 'להדפיס בסיכום', pickPrivPrint: 'להדפיס כנושא אישי, בלי פירוט',
    toolsT: 'לפני שמסיימים', toolsP: 'אפשר להדפיס סיכום של הנושאים שסימנתם ולקחת אותו איתכם. בסוף לחצו ״סיום ומחיקה״ כדי שהמסך יתנקה לפני האדם הבא.',
    qrBtn: 'להמשך בטלפון שלי', qrP: 'סרקו את הקוד כדי לפתוח את הבדיקה בטלפון שלכם, מההתחלה. התשובות שנמסרו כאן לא עוברות לטלפון.', qrAlt: 'קוד QR לפתיחת הבדיקה בטלפון',
    printed: 'הסיכום נשלח להדפסה. אפשר לקחת אותו, ואז ללחוץ על ״סיום ומחיקה״.',
    toStart: 'סיום וחזרה למסך הפתיחה',
    sheetTitle: 'סיכום הבדיקה שלכם – כספכם',
    sheetDisc: 'ממצאים ראשוניים לפי התשובות שנמסרו עכשיו. זו לא זכאות מאומתת ולא ייעוץ: את הזכאות קובע רק הגוף המוסמך.',
    sheetPrivItem: 'בבדיקה עלו גם נושאים אישיים. הם לא מפורטים בדף, ואפשר לראות אותם בבדיקה חוזרת בבית.',
    sheetDo: 'מה עושים', sheetAt: 'איפה', sheetFirst: 'מתחילים מכאן', sheetRest: 'ועוד נושאים לבדיקה', sheetOne: 'נושא שכדאי לבדוק', sheetMany: 'נושאים שכדאי לבדוק', sheetRouter: 'עונים על כמה שאלות בתחום ומקבלים צעדים וקישורים.',
    sheetNextT: 'ומה עכשיו?', sheetNext1: 'בוחרים נושא אחד ומסמנים ✓ אחרי שבדקתם. באתר: מקלידים את הכתובת הקצרה ומחפשים בו את המילים שבמרכאות.',
    sheetNext2: 'אפשר להמשיך בטלפון: סרקו את הקוד. הבדיקה תיפתח מההתחלה, בלי התשובות שמסרתם כאן.', // used only when FEATURES.qr is on
    sheetFoot: 'בדף אין שם, טלפון, תעודת זהות או תשובות גולמיות. הוא שלכם: לקחת או להשליך.'
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // every question id a condition mentions
  function condQs(cond, fn) {
    if (!cond) return;
    if (cond.all) cond.all.forEach(function (c) { condQs(c, fn); });
    else if (cond.any) cond.any.forEach(function (c) { condQs(c, fn); });
    else if (cond.q) fn(cond.q);
  }
  function byId(list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; }

  // A finding is personal when any question its rule depends on is a sensitive one (health, bereavement, family events, a person other than the respondent...).
  function ruleSensitive(cfg, ruleId, q, r) {
    q = q || byId(cfg.questions); r = r || byId(cfg.rules);
    var rule = r[ruleId] || r[String(ruleId).replace(/#\d+$/, '')]; if (!rule) return true; // unknown rule: the safe answer is "personal"
    var sens = false; condQs(rule.when, function (id) { if (q[id] && q[id].sensitive) sens = true; });
    return sens;
  }
  // A card (possibly several rules folded into one, with `parts`) is personal when any of its rules is, or when it is about another person.
  function cardSensitive(cfg, card, q, r) {
    q = q || byId(cfg.questions); r = r || byId(cfg.rules);
    if (card.subject && card.subject !== 'me') return true;
    var items = card.parts && card.parts.length ? card.parts : [card];
    return items.some(function (p) { return ruleSensitive(cfg, p.id, q, r); });
  }
  // A card of several rules folded into one right (the work grant) has no rule id of its own: it is keyed by topic and group. Without a key the stand could not cover it. deep.js writes the same key.
  function cardKey(card) { return card.id || (card.group ? 'group:' + (card.topicId || '') + '/' + card.group : ''); }
  // One flat shape for the screen and the sheet, whether the finding is one rule or several.
  function norm(card) {
    var items = card.parts && card.parts.length ? card.parts : [card];
    var off = card.official || (items[0] && items[0].official) || null;
    return {
      id: cardKey(card), topicId: card.topicId || (items[0] && items[0].topicId) || '', title: card.title,
      why: items.map(function (p) { return p.why; }).filter(Boolean),
      step: items.map(function (p) { return p.step; }).filter(Boolean),
      url: off && /^https:\/\//.test(off.url || '') ? off.url : '', urlLabel: off ? off.label || '' : ''
    };
  }
  // A sheet number is random: it is not derived from the answers and is not stored.
  function sheetNo(bytes) {
    var A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', s = 'K-';
    for (var i = 0; i < 4; i++) s += A.charAt(bytes[i] % A.length);
    return s;
  }
  // an address as people read it on paper: percent-codes of Hebrew letters written as the letters
  function shownUrl(u) { try { return decodeURI(u); } catch (e) { return u; } }
  function heDate(d) { return ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' + d.getFullYear(); }

  // The QR as an SVG made of one path (no inline style, so the page's content security policy has nothing to object to).
  function qrSvg(factory, text, label) {
    var q = factory(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), d = '', r, c;
    for (r = 0; r < n; r++) for (c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + c + ',' + r + 'h1v1h-1z';
    return '<svg class="kst-qrsvg" xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 ' + (n + 6) + ' ' + (n + 6) + '" shape-rendering="crispEdges" role="img" aria-label="' + esc(label || '') + '">' +
      '<rect x="-3" y="-3" width="' + (n + 6) + '" height="' + (n + 6) + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }

  // 1.1: the sheet is short (up to two pages). Of every line of the next step (a line is often meant for a different person) only the first sentence is printed; the whole text is on the site.
  function firstSentences(steps) {
    var out = [];
    (steps || []).forEach(function (s) {
      String(s).split(String.fromCharCode(10)).forEach(function (line) {
        var t = line.trim(); if (!t) return;
        var m = /^[\s\S]*?[.?!](?=\s+[\u0590-\u05FF("]|$)/.exec(t);
        out.push(m ? m[0] : t);
      });
    });
    return out;
  }
  // the explanation on paper is one sentence; a long sentence loses its long aside in brackets, never its end
  function brief(text) { var s = firstSentences([text])[0] || ''; return s.length > 150 ? s.replace(/\s*\([^()]{40,}\)/g, '') : s; }
  function uniq(list) { return list.filter(function (x, i) { return x && list.indexOf(x) === i; }); }
  // Where one goes: an address short enough to type (the site, not the page) and what to look for on it. A page of law text or a document is no address for a family.
  function where(url, label) {
    var u = String(url || ''); if (!u) return '';
    if (u.indexOf('https:') !== 0) return u.split('/')[0] + (label ? ' · בוחרים ״' + label + '״' : '');
    var host = u.replace(/^https:\/\/(www\.)?/, '').split(/[\/?#]/)[0];
    if (host === 'nevo.co.il' || /\.pdf($|[?#])/i.test(u)) return '';
    var name = String(label || '').replace(/\s*\([^()]*\)\s*$/, '');
    return host + (name ? ' · לחפש ״' + name + '״' : '');
  }
  // What one finding says on paper. The content may carry a short text of its own for it (finding.print, one for every rule of the card);
  // without that, the first sentences of what the screen says are taken. The title is written as a line of a list: without its opening word "כדאי".
  function paper(it) {
    var all = it.print || [], p = all.filter(Boolean), own = p.length > 0 && p.length === all.length;
    var title = String((own && p.length === 1 && p[0].title) || it.title || '').replace(/^כדאי /, '');
    if (own) return { title: title, why: uniq(p.map(function (x) { return x.why; })).join(' '), act: uniq(p.map(function (x) { return x['do']; })), at: uniq(p.map(function (x) { return x.at; })).join(' · ') };
    return { title: title, why: brief((it.why || [])[0] || ''), act: firstSentences(it.step).slice(0, 2), at: where(it.url, it.label) };
  }
  // a web address (and a star number) keeps its own direction inside the Hebrew line
  function ltr(text) { return esc(text).replace(/([A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+|\*\d+)/g, '<bdi dir="ltr">$1</bdi>'); }

  // The printed sheet (owner, 7.12): a dignified document of Kaspchem, short, readable in black and white, and nothing of the web page around it. It carries no logo or mark of any public body.
  // `m`: { date, no, groups: [{ name, items: [{ kind: 'full'|'private', icon?, title, why[], step[], url, label?, print?[] }] }], qr: { svg, url } | null } — in the order of the screen ("where to start").
  // The first page holds a few findings with room around them; the others follow on the second page, shorter. The letters are the same size however many there are.
  // The official logo has white lettering, so it stands on a dark band. The band is DRAWN (an SVG rectangle), not a page background, so it prints also when "background graphics" is off.
  var LOGO = '/kaspchem/assets/brand/03-transparent.png', CONTACT = 'A2682426824@gmail.com', FIRST = 5, REST_WITH_STEPS = 14;
  function sheetItem(it, domain, big, steps) {
    var p = paper(it);
    return '<li class="kst-sh-item' + (domain ? '' : ' kst-sh-nodom') + '"><p class="kst-sh-meta1">' + (it.icon ? '<span class="kst-sh-ico" aria-hidden="true">' + it.icon + '</span>' : '') + '<span class="kst-sh-dom">' + esc(domain) + '</span></p>' +
      '<h2><span class="kst-sh-box" aria-hidden="true"></span> ' + esc(p.title) + '</h2>' +
      (big && p.why ? '<p class="kst-sh-why">' + esc(p.why) + '</p>' : '') +
      (steps && p.act.length ? '<p class="kst-sh-act"><b>' + esc(T.sheetDo) + ':</b> ' + p.act.map(esc).join('<br>') + '</p>' : '') +
      (p.at ? '<p class="kst-sh-url"><b>' + esc(T.sheetAt) + ':</b> ' + ltr(p.at) + '</p>' : '') + '</li>';
  }
  function sheetHtml(m) {
    var list = [], personal = 0;
    m.groups.forEach(function (g) {
      g.items.forEach(function (it) { if (it.kind === 'private') personal++; else list.push({ it: it, domain: g.name }); });
    });
    var n = list.length, first = list.slice(0, FIRST), rest = list.slice(FIRST), steps = rest.length <= REST_WITH_STEPS;
    var section = function (title, cls, items, big, withSteps) {
      return '<h2 class="kst-sh-sec ' + cls + '-h">' + esc(title) + '</h2><ol class="' + cls + '">' + items.map(function (x) { return sheetItem(x.it, x.domain, big, withSteps); }).join('') + '</ol>';
    };
    return '<div id="kst-sheet" class="kst-sheet" dir="rtl" lang="he">' +
      '<div class="kst-sh-head"><svg class="kst-sh-band" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="10" fill="#0e3b41"/><rect y="9.4" width="100" height="0.6" fill="#e3b04b"/></svg>' +
      '<img class="kst-sh-logo" src="' + LOGO + '" width="915" height="300" alt="כספכם – אל תוותרו על שלכם.">' +
      '<p class="kst-sh-date">תאריך: ' + esc(m.date) + '<br>דף מס׳ <bdi dir="ltr">' + esc(m.no) + '</bdi></p></div>' +
      '<div class="kst-sh-lead"><h1>' + esc(T.sheetTitle) + '</h1>' +
      (n ? '<p class="kst-sh-count"><b>' + n + '</b> ' + esc(n === 1 ? T.sheetOne : T.sheetMany) + '</p>' : '') + '</div>' +
      '<p class="kst-sh-disc">' + esc(T.sheetDisc) + '</p>' +
      (n ? section(T.sheetFirst, 'kst-sh-first', first, true, true) : '') +
      (rest.length ? section(T.sheetRest, 'kst-sh-list', rest, false, steps) : '') +
      (personal ? '<p class="kst-sh-priv">' + esc(T.sheetPrivItem) + '</p>' : '') +
      '<div class="kst-sh-end"><div class="kst-sh-next"><p><b>' + esc(T.sheetNextT) + '</b> ' + esc(T.sheetNext1) + '</p>' + (m.qr ? '<p>' + esc(T.sheetNext2) + '</p><div class="kst-sh-qr">' + m.qr.svg + '<p><bdi dir="ltr">' + esc(m.qr.url) + '</bdi></p></div>' : '') + '</div>' +
      '<div class="kst-sh-foot"><p class="kst-sh-sign">כספכם – אל תוותרו על שלכם.</p><p class="kst-sh-site"><bdi dir="ltr">kaspchem.com</bdi> · <bdi dir="ltr">' + CONTACT + '</bdi></p>' +
      '<p class="kst-sh-note">' + esc(T.sheetFoot) + '</p></div></div></div>';
  }

  /* ------------------------------------------------------------------ the browser part ------------------------------------------------------------------ */

  var C = null, E = null, app = null, doc = null, win = null;
  var times = { idle: 120000, idleResult: 300000, warn: 20000 };
  var idleT = null, warnT = null, tickT = null, warnOpen = false, onResult = false, printing = false, obs = null, lock = null, qrLoading = null;
  var store = { cards: null, sel: {}, shown: {}, orig: {} };
  var bar, warnBox, shield, status;

  function $(id) { return doc.getElementById(id); }
  function el(tag, cls, html) { var n = doc.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }

  function loadCss() {
    if (doc.getElementById('kst-css')) return;
    var l = doc.createElement('link'); l.rel = 'stylesheet'; l.id = 'kst-css'; l.href = '/kaspchem/assets/station.css'; doc.head.appendChild(l);
  }
  function loadQr(cb) {
    if (win.qrcode) return cb();
    if (qrLoading) { qrLoading.push(cb); return; }
    qrLoading = [cb];
    var s = doc.createElement('script'); s.src = '/kaspchem/assets/vendor/qrcode-generator.js';
    s.onload = function () { var q = qrLoading; qrLoading = null; q.forEach(function (f) { f(); }); };
    s.onerror = function () { var q = qrLoading; qrLoading = null; q.forEach(function (f) { f(false); }); };
    doc.head.appendChild(s);
  }

  /* ---- the wipe ---- */
  function wipe() {
    clearTimers();
    try { win.sessionStorage.clear(); } catch (e) {}
    // every key of this site (also the display choices of the earlier person and the page hints), not only the check's own
    try { Object.keys(win.localStorage).forEach(function (k) { if (/^kasp/i.test(k)) win.localStorage.removeItem(k); }); } catch (e) {}
    if (obs) { try { obs.disconnect(); } catch (e) {} }
    if (app) app.innerHTML = '';
    var s = $('kst-sheet'); if (s) s.parentNode.removeChild(s);
    store = { cards: null, sel: {}, shown: {}, orig: {} };
    var w = el('div', 'kst-wiping', '<p>' + esc(T.wiping) + '</p>'); w.setAttribute('role', 'status'); doc.body.appendChild(w); doc.body.classList.add('kst-wiped');
    win.location.replace('/kaspchem/station');
  }

  /* ---- inactivity ---- */
  function clearTimers() { clearTimeout(idleT); clearTimeout(warnT); clearInterval(tickT); }
  function limit() { return onResult ? times.idleResult : times.idle; }
  function resetIdle() {
    if (warnOpen || printing) return;
    clearTimeout(idleT);
    idleT = setTimeout(showWarn, Math.max(1000, limit() - times.warn));
  }
  function showWarn() {
    if (printing) return;
    warnOpen = true;
    var left = Math.round(times.warn / 1000), p = $('kst-warn-p'), draw = function () { p.textContent = T.warnP.replace('{n}', left); };
    draw(); warnBox.hidden = false; $('kst-stay').focus();
    clearInterval(tickT);
    tickT = setInterval(function () { left--; if (left <= 0) { clearInterval(tickT); return wipe(); } draw(); }, 1000);
    clearTimeout(warnT); warnT = setTimeout(wipe, times.warn + 400);
  }
  function stay() { warnOpen = false; warnBox.hidden = true; clearInterval(tickT); clearTimeout(warnT); resetIdle(); }

  /* ---- the bar, the dialogs ---- */
  function buildChrome() {
    bar = el('div', 'kst-bar', '<div class="kst-bar-in" id="kst-bar-in">' +
      '<button type="button" class="kst-b kst-b-print" id="kst-print" hidden>' + esc(T.print) + '</button>' +
      '<button type="button" class="kst-b kst-b-hide" id="kst-hide">' + esc(T.hide) + '</button>' +
      '<button type="button" class="kst-b kst-b-end" id="kst-end">' + esc(T.end) + '</button></div>' +
      '<div class="kst-confirm" id="kst-confirm" role="alertdialog" aria-labelledby="kst-confirm-q" hidden><p id="kst-confirm-q">' + esc(T.confirmQ) + '</p>' +
      '<button type="button" class="kst-b kst-b-end" id="kst-yes">' + esc(T.confirmYes) + '</button><button type="button" class="kst-b" id="kst-no">' + esc(T.confirmNo) + '</button></div>');
    bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'פעולות העמדה');
    doc.body.appendChild(bar);
    status = el('p', 'kst-status sr'); status.setAttribute('role', 'status'); doc.body.appendChild(status);

    warnBox = el('div', 'kst-ov', '<div class="kst-dlg" role="alertdialog" aria-modal="true" aria-labelledby="kst-warn-t" aria-describedby="kst-warn-p"><h2 id="kst-warn-t">' + esc(T.warnT) + '</h2><p id="kst-warn-p"></p>' +
      '<div class="kst-dlg-row"><button type="button" class="kst-b kst-b-go" id="kst-stay">' + esc(T.warnStay) + '</button><button type="button" class="kst-b kst-b-end" id="kst-wipe-now">' + esc(T.end) + '</button></div></div>');
    warnBox.hidden = true; doc.body.appendChild(warnBox);

    shield = el('div', 'kst-ov kst-shield', '<div class="kst-dlg" role="dialog" aria-modal="true" aria-labelledby="kst-sh-t"><div class="kst-shield-coin" aria-hidden="true"></div><h2 id="kst-sh-t">' + esc(T.shieldT) + '</h2><p>' + esc(T.shieldP) + '</p>' +
      '<div class="kst-dlg-row"><button type="button" class="kst-b kst-b-go" id="kst-unhide">' + esc(T.shieldGo) + '</button></div></div>');
    shield.hidden = true; doc.body.appendChild(shield);

    $('kst-end').addEventListener('click', function () { $('kst-bar-in').hidden = true; $('kst-confirm').hidden = false; $('kst-no').focus(); });
    $('kst-no').addEventListener('click', function () { $('kst-confirm').hidden = true; $('kst-bar-in').hidden = false; $('kst-end').focus(); });
    $('kst-yes').addEventListener('click', wipe);
    $('kst-wipe-now').addEventListener('click', wipe);
    $('kst-stay').addEventListener('click', stay);
    $('kst-hide').addEventListener('click', function () { shield.hidden = false; doc.documentElement.classList.add('kst-shielded'); $('kst-unhide').focus(); });
    $('kst-unhide').addEventListener('click', function () { shield.hidden = true; doc.documentElement.classList.remove('kst-shielded'); $('kst-hide').focus(); resetIdle(); });
    $('kst-print').addEventListener('click', print);
    [warnBox, shield].forEach(function (box) { // Tab stays inside an open dialog
      box.addEventListener('keydown', function (ev) {
        if (ev.key !== 'Tab') return;
        var f = [].slice.call(box.querySelectorAll('button')); if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (ev.shiftKey && doc.activeElement === first) { ev.preventDefault(); last.focus(); } else if (!ev.shiftKey && doc.activeElement === last) { ev.preventDefault(); first.focus(); }
      });
    });
  }

  /* ---- what the screen looks like in station mode (idempotent: runs after every render of the check) ---- */
  function neutralizeLinks() {
    [].forEach.call(app.querySelectorAll('a[target="_blank"]'), function (a) { // no way out of the check: the address is shown as text and is printed on the sheet
      var s = el('span', 'kst-url'), url = a.getAttribute('href') || '';
      s.innerHTML = esc(a.textContent) + ' <bdi dir="ltr" class="kst-u">' + esc(url) + '</bdi>';
      a.parentNode.replaceChild(s, a);
    });
    [].forEach.call(app.querySelectorAll('a[href]'), function (a) {
      var h = a.getAttribute('href');
      if (h === '/kaspchem' || h === '/kaspchem/') { a.setAttribute('href', '/kaspchem/station'); a.textContent = T.toStart; }
      else if (/^\/kaspchem\/check\/[a-z-]+$/.test(h)) a.setAttribute('href', h + '?station=1');
    });
    [].forEach.call(doc.querySelectorAll('.wz-bar a'), function (a) { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); if (a.id === 'all-topics') a.hidden = true; });
  }
  function sensitiveHint() {
    var why = app.querySelector('.dp-why');
    if (why && !why.parentNode.querySelector('.kst-hint')) { var p = el('p', 'kst-hint', esc(T.sensHint)); why.insertAdjacentElement('afterend', p); }
  }

  function collect() {
    var t = C.topic(), answers = C.answers();
    if (t.kind === 'deep') {
      var cfg = C.cfg(), res = E.evaluateDeep(cfg, answers), q = byId(cfg.questions), r = byId(cfg.rules);
      var RV = win.KaspResults, high = RV ? RV.current(res.highCards, RV.today(), cfg.rules) : res.highCards; // what the screen shows: nothing whose last day passed
      var claim = {}; ((t.lanes || {}).claim || []).forEach(function (id) { claim[id] = true; });
      if (RV) high = RV.order(high, function (c) { return (c.parts || [c]).some(function (f) { return !!claim[f.base || f.id] || !!claim[f.id]; }); });   // the screen's "where to start"
      return { kind: 'deep', cfg: cfg, cards: high.map(function (c) {
        var n = norm(c); n.sensitive = cardSensitive(cfg, c, q, r);
        n.print = (c.parts && c.parts.length ? c.parts : [c]).map(function (p) { var rule = r[p.id] || r[String(p.id).replace(/#\d+$/, '')]; return (rule && rule.finding && rule.finding.print) || null; });
        return n; }),
        // cards without a finding (an answer is missing) are never printed, but a personal one still names the topic and, for another person, the person: covered on the shared screen too
        openPriv: (res.missingCards || []).concat(res.lowCards || []).filter(function (c) { return cardSensitive(cfg, c, q, r); }).map(cardKey) };
    }
    if (t.kind === 'router') {
      var rr = E.evaluate(t, answers), names = {}; C.topics().forEach(function (x) { names[x.id] = x.name; });
      return { kind: 'router', cards: (rr.cards || []).map(function (c) {
        var id = c.topic || c.group || '', items = c.parts || [c];
        return { id: id, topicId: id, title: c.title, why: items.map(function (p) { return p.why; }).filter(Boolean), step: [], url: id ? 'kaspchem.com/kaspchem/check/' + id : '', urlLabel: names[id] || '', sensitive: false };   // the address a family types at home, whatever computer the stand runs on
      }) };
    }
    return null;
  }
  function topicName(id) { var t = C.topics().filter(function (x) { return x.id === id; })[0]; return t ? t.name : ''; }
  function topicIcon(id) { var t = C.topics().filter(function (x) { return x.id === id; })[0]; return t && win.KaspIcon ? win.KaspIcon(t.icon, 18) : ''; }
  function deepAvailable() { return C.topics().some(function (x) { return x.kind === 'deep'; }); }

  // Result screen of the deep check: every finding gets a "print" box; personal findings are replaced on the shared screen by a neutral line until the participant shows them.
  function decorateResult() {
    var data = store.cards ? { cards: store.cards } : collect();
    if (!data) return;
    if (!store.cards) {
      store.cards = data.cards;
      store.openPriv = {}; (data.openPriv || []).forEach(function (id) { store.openPriv[id] = true; });
      data.cards.forEach(function (c) { store.sel[c.id] = true; });
    }
    var map = {}; store.cards.forEach(function (c) { map[c.id] = c; });
    [].forEach.call(app.querySelectorAll('li.dp-card[data-cid]'), function (li) {
      var id = li.getAttribute('data-cid'), c = map[id], box = li.lastElementChild;
      if (li.getAttribute('data-kst')) return;
      if (!c) {
        if (!(store.openPriv && store.openPriv[id])) return;
        li.setAttribute('data-kst', '1');
        if (store.shown[id]) box.appendChild(againRow(id)); else { store.orig[id] = box.innerHTML; box.innerHTML = openPrivHtml(id); }
        return;
      }
      li.setAttribute('data-kst', '1');
      if (c.sensitive && !store.shown[id]) { store.orig[id] = box.innerHTML; box.innerHTML = privHtml(id); }
      else box.appendChild(pickRow(id, c));
    });
    wireCardButtons();
    addTools();
  }
  function addTools() {
    if ($('kst-tools') || !$('result')) return; // the tools block, once
    var tools = el('section', 'kst-tools', '<h2 id="kst-tools-h">' + esc(T.toolsT) + '</h2><p>' + esc(T.toolsP) + '</p><div class="kst-tools-row">' +
      '<button type="button" class="kst-b kst-b-go" id="kst-print2">' + esc(T.print) + '</button>' +
      (FEATURES.qr ? '<button type="button" class="kst-b" id="kst-qr-btn" aria-expanded="false" aria-controls="kst-qr-box">' + esc(T.qrBtn) + '</button>' : '') + '</div>' +
      (FEATURES.qr ? '<div id="kst-qr-box" class="kst-qr-box" hidden></div>' : ''));
    tools.id = 'kst-tools'; tools.setAttribute('aria-labelledby', 'kst-tools-h');
    $('result').appendChild(tools);
    tools.querySelector('#kst-print2').addEventListener('click', print);
    if (FEATURES.qr) tools.querySelector('#kst-qr-btn').addEventListener('click', toggleQr);
  }
  function openPrivHtml(id) {
    return '<b class="kst-priv-t">' + esc(T.privT) + '</b><p class="kst-priv-p">' + esc(T.privP) + '</p><button type="button" class="btn link kst-reveal" data-cid="' + esc(id) + '">' + esc(T.reveal) + '</button>';
  }
  function againRow(id) { return el('div', 'kst-pickrow', '<button type="button" class="btn link kst-hideagain" data-cid="' + esc(id) + '">' + esc(T.hideAgain) + '</button>'); }
  // the "complete the answer" buttons of an open card are new elements after it is shown again: their action is attached again
  function wireFill(box) { [].forEach.call(box.querySelectorAll('.dp-fill'), function (b) { b.addEventListener('click', function () { C.goTo(b.getAttribute('data-ask')); }); }); }
  function privHtml(id) {
    return '<b class="kst-priv-t">' + esc(T.privT) + '</b><p class="kst-priv-p">' + esc(T.privP) + '</p>' +
      '<button type="button" class="btn link kst-reveal" data-cid="' + esc(id) + '">' + esc(T.reveal) + '</button>' + pickRow(id, store.cards.filter(function (c) { return c.id === id; })[0], true, true);
  }
  function pickRow(id, c, priv, asHtml) {
    var h = '<label class="kst-pick"><input type="checkbox" class="kst-pickbox" data-cid="' + esc(id) + '"' + (store.sel[id] !== false ? ' checked' : '') + '><span>' + esc(priv ? T.pickPrivPrint : T.pickPrint) + '</span></label>';
    if (asHtml) return h;
    var w = el('div', 'kst-pickrow', h + (c && c.sensitive ? '<button type="button" class="btn link kst-hideagain" data-cid="' + esc(id) + '">' + esc(T.hideAgain) + '</button>' : ''));
    return w;
  }
  function wireCardButtons() {
    [].forEach.call(app.querySelectorAll('.kst-reveal:not([data-w]), .kst-hideagain:not([data-w]), .kst-pickbox:not([data-w])'), function (b) {
      b.setAttribute('data-w', '1');
      var id = b.getAttribute('data-cid');
      if (b.classList.contains('kst-pickbox')) { b.addEventListener('change', function () { store.sel[id] = b.checked; }); return; }
      b.addEventListener('click', function () {
        var li = b.closest('li.dp-card'), box = li.lastElementChild, open = !!(store.openPriv && store.openPriv[id]);
        if (b.classList.contains('kst-reveal')) { store.shown[id] = true; box.innerHTML = store.orig[id]; if (open) { box.appendChild(againRow(id)); wireFill(box); } else { var c = store.cards.filter(function (x) { return x.id === id; })[0]; box.appendChild(pickRow(id, c)); } }
        else { store.shown[id] = false; store.orig[id] = box.innerHTML.replace(/<div class="kst-pickrow">[\s\S]*$/, ''); box.innerHTML = open ? openPrivHtml(id) : privHtml(id); }
        neutralizeLinks(); wireCardButtons();
        var nb = box.querySelector(store.shown[id] ? '.kst-hideagain' : '.kst-reveal'); if (nb) nb.focus();
      });
    });
  }
  function toggleQr() {
    var b = $('kst-qr-btn'), box = $('kst-qr-box'), open = b.getAttribute('aria-expanded') === 'true';
    if (open) { box.hidden = true; b.setAttribute('aria-expanded', 'false'); return; }
    var url = win.location.origin + '/kaspchem/check/' + (deepAvailable() ? 'deep' : 'quick');
    loadQr(function (ok) {
      if (ok === false) { box.innerHTML = '<p>' + esc(url) + '</p>'; }
      else box.innerHTML = qrSvg(win.qrcode, url, T.qrAlt) + '<p>' + esc(T.qrP) + '</p><p class="kst-qr-url"><bdi dir="ltr">' + esc(url) + '</bdi></p>';
      box.hidden = false; b.setAttribute('aria-expanded', 'true');
    });
  }

  function afterRender() {
    if (obs) obs.disconnect();
    try {
      neutralizeLinks();
      sensitiveHint();
      var res = !!app.querySelector('#result .head'), isRes = res || !!app.querySelector('#result');
      onResult = res;
      if (!isRes) store.cards = null; // a new question screen: the result is recomputed next time
      var pb = $('kst-print'); if (pb) pb.hidden = !(res && (C.topic().kind === 'deep' || C.topic().kind === 'router'));
      if (res && C.topic().kind === 'deep') decorateResult();
      if (res && C.topic().kind === 'router') addTools(); // the quick result has its own cards: the sheet is built from the engine
      resetIdle();
    } finally { if (obs) obs.observe(app, { childList: true, subtree: true }); }
  }

  /* ---- print ---- */
  function print() {
    var data = store.cards ? { cards: store.cards } : collect();
    if (!data) return;
    if (!store.cards && C.topic().kind === 'router') { store.cards = data.cards; data.cards.forEach(function (c) { store.sel[c.id] = true; }); }
    var groups = [];
    data.cards.forEach(function (c) {
      if (store.sel[c.id] === false) return;
      var router = C.topic().kind === 'router', name = router ? '' : topicName(c.topicId) || 'נושאים נוספים';   // in the quick check the title is the subject itself
      var hide = c.sensitive && !store.shown[c.id];
      // one group for every finding: the sheet keeps the order of the screen
      groups.push({ name: name, items: [hide ? { kind: 'private' } : { kind: 'full', icon: topicIcon(c.topicId), title: c.title, why: c.why, step: router && c.url ? [T.sheetRouter] : c.step, url: c.url, label: c.urlLabel, print: c.print }] });
    });
    var bytes = new Uint8Array(4); (win.crypto || win.msCrypto).getRandomValues(bytes);
    var url = win.location.origin + '/kaspchem/check/' + (deepAvailable() ? 'deep' : 'quick');
    function build(ok) {
      var qr = !FEATURES.qr || ok === false ? null : { svg: qrSvg(win.qrcode, url, T.qrAlt), url: url };
      var old = $('kst-sheet'); if (old) old.parentNode.removeChild(old);
      var wrap = el('div'); wrap.innerHTML = sheetHtml({ date: heDate(new Date()), no: sheetNo(bytes), groups: groups, qr: qr });
      doc.body.appendChild(wrap.firstChild);
      printing = true; clearTimers();
      var done = function () { win.removeEventListener('afterprint', done); printing = false; var s = $('kst-sheet'); if (s) s.parentNode.removeChild(s); status.textContent = T.printed; resetIdle(); };
      win.addEventListener('afterprint', done);
      // never a page without its logo: if the picture is still on its way, wait for it (and no longer than a moment)
      var img = doc.querySelector('#kst-sheet .kst-sh-logo'), went = false, go = function () { if (went || !$('kst-sheet')) return; went = true; win.print(); };
      if (!img || img.complete) go(); else { img.addEventListener('load', go); img.addEventListener('error', go); setTimeout(go, 2500); }
    }
    if (FEATURES.qr) loadQr(build); else build();
  }

  /* ---- init ---- */
  function init(ctx) {
    C = ctx; E = ctx.E; app = ctx.app; doc = document; win = window;
    var ov = win.KST_TEST || {}; // tests shorten the waits; nothing in the page sets this
    ['idle', 'idleResult', 'warn'].forEach(function (k) { if (typeof ov[k] === 'number') times[k] = ov[k]; });
    doc.documentElement.classList.add('kst');
    loadCss();
    new win.Image().src = LOGO;   // fetched early, so that it is there when a family asks to print
    buildChrome();
    obs = new MutationObserver(function () { afterRender(); });
    ['pointerdown', 'keydown', 'touchstart', 'wheel', 'input'].forEach(function (ev) { doc.addEventListener(ev, function (e) { if (!warnOpen) resetIdle(); }, true); });
    win.addEventListener('scroll', function () { if (!warnOpen) resetIdle(); }, { passive: true, capture: true });
    win.addEventListener('pageshow', function (e) { if (e.persisted) wipe(); }); // a page restored from the back-forward cache is never shown
    try { if (win.navigator.wakeLock) win.navigator.wakeLock.request('screen').then(function (l) { lock = l; }, function () {}); } catch (e) {}
    afterRender();
    obs.observe(app, { childList: true, subtree: true });
  }

  return { init: init, wipe: function () { return wipe(); }, T: T, ruleSensitive: ruleSensitive, cardSensitive: cardSensitive, cardKey: cardKey, norm: norm, sheetNo: sheetNo, sheetHtml: sheetHtml, shownUrl: shownUrl, firstSentences: firstSentences, brief: brief, where: where, paper: paper, qrSvg: qrSvg, FEATURES: FEATURES, heDate: heDate, esc: esc };
});

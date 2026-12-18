/*
 * The family's personal area (/kaspchem/my), after the owner's acceptance round (17.12): a side menu, an overview, a compact list of the services, one screen per service,
 * the questionnaires, the updates, the certificates, the family's details, settings and security, and writing to Kaspchem.
 * Everything shown comes from the server (GET /my and its neighbours). Nothing here is invented: there is no progress percentage per service, no "unread" mark and no edit of the contact details,
 * because the system does not keep them. What the family may see is decided by the server; the providers' internal notes never reach this page.
 * Signing in and out, and the provider's area, stay in personal-area.js, which calls KaspMy.render(d, ctx) once the family is in.
 */
(function () {
  'use strict';
  var ctx, d, app, view = 'overview', q = { text: '', status: '', area: '', provider: '' };
  var MAIL = 'A2682426824@gmail.com';   // the official mailbox, already public on every page of the site

  function esc(s) { return ctx.esc(s); }
  function $(id) { return document.getElementById(id); }
  function all(sel) { return [].slice.call(app.querySelectorAll(sel)); }
  function when(x) { return ctx.when(x); }
  function plural(n, one, many) { return n === 1 ? one : n + ' ' + many; }

  /* ---------- small drawings (decoration only: every one is aria-hidden and has a word beside it) ---------- */
  var I = {
    overview: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    services: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
    drafts: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9z"/><path d="m9 13 2 2 4-4"/>',
    news: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9"/><path d="M10 19.5a2 2 0 0 0 4 0"/>',
    certs: '<rect x="4" y="3" width="13" height="17" rx="2"/><path d="M8 8h5M8 12h3"/><circle cx="17" cy="15" r="3.2"/><path d="m15.5 18-.8 3.5 2.3-1.2 2.3 1.2-.8-3.5"/>',
    details: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    contact: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13" width="4" height="6" rx="1.5"/><rect x="17" y="13" width="4" height="6" rx="1.5"/><path d="M19 19c0 1.5-1.5 2.5-4 2.5h-2"/>',
    send: '<path d="m21 3-9 18-2-8-8-2z"/><path d="m21 3-11 10"/>',
    folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    out: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16 6 12l4-4"/><path d="M6 12h10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.7c0 1.8-2.4 2.1-2.4 3.8"/><circle cx="12" cy="17" r=".6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".6"/>',
    back: '<path d="m9 6 6 6-6 6"/>'
  };
  function ico(k, cls) { return '<svg class="my-i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + I[k] + '</svg>'; }
  function areaIco(i) {   // the picture of the service, or of its area; nothing when neither is known
    var A = window.KaspArt; if (!A) return '';
    var k = i && i.icon && A.has(i.icon) ? i.icon : i && i.area && A.has(i.area.icon) ? i.area.icon : null;
    return k ? A.icon(k) : '';
  }

  /* ---------- the state of a service, from the status the system keeps (completed, cancelled and "not suitable" are three different endings) ---------- */
  function group(i) {
    if (i.status === 'completed') return 'done';
    if (i.status === 'cancelled') return 'cancel';
    if (i.status === 'not_relevant') return 'unfit';
    if (i.todo.length || i.status === 'waiting_for_family') return 'wait';
    if (i.status === 'new') return 'sent';
    return 'work';
  }
  var GROUPS = [['', 'כל המצבים'], ['open', 'פתוחים'], ['wait', 'ממתינים לפעולה שלכם'], ['done', 'הטיפול הסתיים'], ['cancel', 'הטיפול בוטל'], ['unfit', 'השירות אינו מתאים']];
  function badge(i) { return '<span class="my-badge b-' + group(i) + '">' + esc(i.label) + '</span>'; }
  function provider(i) { return i.internal ? 'כספכם' : i.provider || ''; }
  function missing(i) { return i.open && i.identity ? i.identity.persons.filter(function (p) { return !p.provided; }) : []; }
  function needs() { return d.items.filter(function (i) { return i.open && (i.todo.length || missing(i).length); }); }

  /* ---------- the frame: the side menu and the bar above ---------- */
  var MENU = [['overview', 'סקירה כללית'], ['services', 'השירותים שלי'], ['drafts', 'השאלונים שלי'], ['news', 'עדכונים והודעות'], ['certs', 'התעודות שלי'], ['details', 'הפרטים שלי'], ['settings', 'הגדרות ואבטחה']];
  function frame(inner) {
    var nav = MENU.map(function (m) { var on = view === m[0] || (view === 'service' && m[0] === 'services');
      return '<li><a href="#' + m[0] + '" class="my-nav-a"' + (on ? ' aria-current="page"' : '') + '>' + ico(m[0]) + '<span>' + m[1] + '</span></a></li>'; }).join('');
    return '<div class="my-shell">' +
      '<aside class="my-side"><div class="my-side-top"><a class="my-logo" href="/kaspchem" aria-label="כספכם – דף הבית"><img src="/kaspchem/assets/logo-header.webp" width="152" height="33" alt=""></a><p class="my-slogan">אל תוותרו על שלכם.</p>' +
      '<button type="button" class="my-menu-btn" id="my-menu" aria-expanded="false" aria-controls="my-nav">' + ico('menu') + '<span>תפריט</span></button></div>' +
      '<nav class="my-nav" id="my-nav" aria-label="האזור האישי"><ul>' + nav + '</ul><a href="#contact" class="my-contact-a"' + (view === 'contact' ? ' aria-current="page"' : '') + '>' + ico('contact') + '<span>פנייה לכספכם</span></a></nav></aside>' +
      '<div class="my-body"><div class="my-top"><span class="my-who">' + esc(d.who) + '</span><a href="#contact" class="my-top-a">' + ico('help') + '<span>עזרה</span></a><a href="#news" class="my-top-a">' + ico('news') + '<span>עדכונים</span></a><button type="button" class="my-top-a" id="out">' + ico('out') + '<span>סיום והתנתקות</span></button></div>' +
      '<main class="my-main" id="my-main"><p class="err" id="err" role="alert"></p>' + inner + '</main></div></div>';
  }

  /* ---------- the overview ---------- */
  function figures() {
    var it = d.items, done = it.filter(function (i) { return i.status === 'completed'; }).length, open = it.filter(function (i) { return i.open; }).length;
    var other = it.length - done - open, areas = {};
    (d.cases || []).forEach(function (c) { c.areas.forEach(function (a) { areas[a.id] = 1; }); });
    return { sent: it.length, open: open, done: done, other: other, areas: Object.keys(areas).length };
  }
  function donut(f) {
    if (!f.sent) return '<p class="my-empty">כשתשלחו פנייה, יוצג כאן כמה מהשירותים הסתיימו.</p>';
    var pct = Math.round(f.done * 100 / f.sent), r = 42, c = 2 * Math.PI * r, part = c * f.done / f.sent;
    return '<div class="my-donut-row"><svg class="my-donut" viewBox="0 0 100 100" role="img" aria-label="' + f.done + ' מתוך ' + f.sent + ' שירותים הסתיימו"><circle cx="50" cy="50" r="' + r + '" class="d-bg"/>' +
      (f.done ? '<circle cx="50" cy="50" r="' + r + '" class="d-fg" stroke-dasharray="' + part.toFixed(2) + ' ' + c.toFixed(2) + '" transform="rotate(-90 50 50)"/>' : '') +
      '<text x="50" y="50" class="d-pct">' + pct + '%</text><text x="50" y="66" class="d-cap">הסתיימו</text></svg>' +
      '<ul class="my-legend"><li><i class="l-done"></i>הסתיימו<b>' + f.done + '</b></li><li><i class="l-open"></i>פתוחים<b>' + f.open + '</b></li>' + (f.other ? '<li><i class="l-other"></i>בוטלו או לא מתאימים<b>' + f.other + '</b></li>' : '') + '<li class="l-sum">סה״כ שירותים<b>' + f.sent + '</b></li></ul></div>';
  }
  function allNews() {
    var out = [];
    d.items.forEach(function (i) { i.news.forEach(function (n) { out.push({ item: i, who: n.who, body: n.body, at: n.at }); }); });
    return out.sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
  }
  function newsList(list) {
    return '<ul class="my-news">' + list.map(function (n) {
      return '<li><a href="#service/' + n.item.id + '"><b>' + esc(n.item.title) + '</b><span>' + esc(n.body) + '</span><small>' + esc(n.who) + ' · ' + esc(when(n.at)) + '</small></a></li>'; }).join('') + '</ul>';
  }
  function stat(k, n, word, cls) { return '<div class="my-stat ' + cls + '">' + ico(k) + '<b>' + n + '</b><span>' + word + '</span></div>'; }
  function overview() {
    var f = figures(), n = allNews(), need = needs();
    var first = d.name ? String(d.name).trim() : '';
    return '<header class="my-hello"><h1>שלום וברכה' + (first ? ', ' + esc(first) : '') + '!</h1><p>ברוכים הבאים לאזור האישי שלכם בכספכם.</p></header>' +
      unlinked() +
      (need.length ? '<div class="my-alert" role="status">' + ico('alert') + '<span><b>' + (need.length === 1 ? 'שירות אחד ממתין לפעולה שלכם' : need.length + ' שירותים ממתינים לפעולה שלכם') + '</b>' + esc(need[0].todo[0] || 'להשלים פרטי זיהוי') + (need.length > 1 ? ' ועוד' : '') + '</span><a class="btn mini" href="#service/' + need[0].id + '">להשלמה</a></div>' : '') +
      savedCard() +
      '<div class="my-stats">' + stat('send', f.sent, 'שירותים שנשלחו', 's-main') + stat('folder', f.open, 'שירותים פתוחים', '') + stat('check', f.done, f.done === 1 ? 'טיפול שהסתיים' : 'טיפולים שהסתיימו', 's-ok') + stat('grid', f.areas, 'תחומים שנמצאו', '') + '</div>' +
      '<div class="my-grid"><div class="my-col">' +
      '<section class="my-card my-table-card" aria-labelledby="t-sv"><div class="my-card-head">' + ico('services', 'my-h-i') + '<div><h2 id="t-sv">תמונת מצב של השירותים שלי</h2><p class="my-sub">מעקב וטיפול בכל השירותים שנבחרו עבורכם</p></div>' + tools(false) + '</div><div id="my-rows">' + rows(5) + '</div></section>' +
      '<nav class="my-quick" aria-label="פעולות נפוצות"><a href="#news">' + ico('news') + '<b>עדכונים והודעות</b><small>' + plural(n.length, 'עדכון אחד', 'עדכונים') + '</small></a><a href="#details">' + ico('details') + '<b>הפרטים שלי</b><small>הפרטים והשלמת פרטים</small></a><a href="#drafts">' + ico('drafts') + '<b>השאלונים שלי</b><small>' + (d.drafts.length ? plural(d.drafts.length, 'שאלון אחד שמור', 'שאלונים שמורים') : 'שמורים ושנשלחו') + '</small></a><a href="#certs">' + ico('certs') + '<b>התעודות שלי</b><small>צפייה והורדה</small></a></nav>' +
      '</div><div class="my-col my-aside">' +
      '<section class="my-card" aria-labelledby="t-pr"><h2 id="t-pr">התקדמות הטיפול הכוללת</h2>' + donut(f) + '</section>' +
      '<section class="my-card" aria-labelledby="t-nw"><h2 id="t-nw">' + ico('news', 'my-h-i') + 'עדכונים אחרונים</h2>' + (n.length ? newsList(n.slice(0, 3)) + '<a class="my-more" href="#news">לכל העדכונים</a>' : '<p class="my-empty">עוד אין עדכונים. כשנותן שירות או כספכם יעדכנו, זה יופיע כאן.</p>') + '</section>' +
      '<section class="my-card my-help" aria-labelledby="t-hl"><h2 id="t-hl">' + ico('contact', 'my-h-i') + 'צריכים עזרה?</h2><p>צוות כספכם כאן בשבילכם.</p><a class="btn mini" href="#contact">פנייה לכספכם</a></section>' +
      '</div></div>';
  }

  /* ---------- the list of services: search and filters, one compact row each ---------- */
  function uniq(list) { return list.filter(function (x, k) { return x && list.indexOf(x) === k; }); }
  function tools(full) {
    var s = '<div class="my-tools" role="search"><label class="my-search">' + ico('search') + '<span class="sr">חיפוש שירות</span><input type="search" id="q-text" placeholder="חיפוש שירות…" value="' + esc(q.text) + '"></label>' +
      '<label><span class="sr">סינון לפי מצב הטיפול</span><select id="q-status">' + GROUPS.map(function (g) { return '<option value="' + g[0] + '"' + (q.status === g[0] ? ' selected' : '') + '>' + (g[0] ? g[1] : 'סינון לפי מצב טיפול') + '</option>'; }).join('') + '</select></label>';
    if (full) {
      var areas = uniq(d.items.map(function (i) { return i.area && i.area.name; })), provs = uniq(d.items.map(provider));
      s += '<label><span class="sr">סינון לפי תחום</span><select id="q-area"><option value="">כל התחומים</option>' + areas.map(function (a) { return '<option' + (q.area === a ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('') + '</select></label>' +
        '<label><span class="sr">סינון לפי נותן שירות</span><select id="q-prov"><option value="">כל נותני השירות</option>' + provs.map(function (p) { return '<option' + (q.provider === p ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></label>';
    }
    return s + '</div>';
  }
  function chosen() {
    var t = q.text.trim();
    return d.items.filter(function (i) {
      var g = group(i);
      if (q.status === 'open' ? !i.open : q.status && q.status !== g) return false;
      if (q.area && (!i.area || i.area.name !== q.area)) return false;
      if (q.provider && provider(i) !== q.provider) return false;
      return !t || [i.title, provider(i), i.persons.join(' '), i.area && i.area.name, i.label].join(' ').indexOf(t) !== -1;
    });
  }
  function rows(limit) {
    if (!d.items.length) return '<div class="my-none"><p>עוד אין כאן שירותים. אחרי שתשלחו פנייה מהבדיקה, כל שירות יופיע כאן עם מצב הטיפול שלו.</p><a class="btn" href="/kaspchem/family">לבדיקה מקצועית ומקיפה</a></div>';
    var list = chosen(), shown = limit ? list.slice(0, limit) : list;
    if (!list.length) return '<p class="my-empty" role="status">לא נמצאו שירותים שמתאימים לחיפוש.</p>';
    return '<table class="my-tbl"><thead><tr><th scope="col">שירות</th><th scope="col">נותן השירות</th><th scope="col">מצב הטיפול</th><th scope="col">עדכון אחרון</th><th scope="col"><span class="sr">פעולות</span></th></tr></thead><tbody>' +
      shown.map(function (i) {
        return '<tr><th scope="row" class="c-name"><span class="c-ill">' + areaIco(i) + '</span><span><b>' + esc(i.title) + '</b>' + '<small>' + esc([i.area && i.area.name, i.persons.length ? i.persons.join(' ו') : ''].filter(Boolean).join(' · ')) + '</small>' + '</span></th>' +
          '<td data-l="נותן השירות">' + esc(provider(i)) + '</td><td data-l="מצב הטיפול">' + badge(i) + '</td>' +
          '<td data-l="עדכון אחרון" class="c-when">' + esc(when(i.updated_at || i.created_at)) + '</td><td class="c-go"><a class="my-go" href="#service/' + i.id + '">צפייה בפרטים<span class="sr">: ' + esc(i.title) + '</span></a></td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="my-count" role="status">מציג ' + shown.length + ' מתוך ' + (list.length === d.items.length ? d.items.length + ' שירותים' : list.length + ' שנמצאו') + (limit && list.length > limit ? '</p><a class="my-more" href="#services">לכל ' + d.items.length + ' השירותים</a>' : '</p>');
  }
  function wireTools(limit) {
    var redo = function () { $('my-rows').innerHTML = rows(limit); };
    var t = $('q-text'); if (t) t.oninput = function () { q.text = t.value; redo(); };
    [['q-status', 'status'], ['q-area', 'area'], ['q-prov', 'provider']].forEach(function (x) { var s = $(x[0]); if (s) s.onchange = function () { q[x[1]] = s.value; redo(); }; });
  }
  function services() {
    return '<header class="my-page-h"><h1>השירותים שלי</h1><p>' + (d.items.length ? plural(d.items.length, 'שירות אחד', 'שירותים') + ' שנשלחו בפניות שלכם' : 'כאן יופיעו השירותים שתבחרו בבדיקה') + '</p></header>' + unlinked() +
      '<section class="my-card my-table-card">' + (d.items.length ? '<div class="my-card-head">' + tools(true) + '</div>' : '') + '<div id="my-rows">' + rows(0) + '</div></section>';
  }

  /* ---------- one service: everything that exists about it ---------- */
  function service(id) {
    var i = d.items.filter(function (x) { return String(x.id) === String(id); })[0];
    if (!i) return '<header class="my-page-h"><h1>השירות לא נמצא</h1></header><p><a href="#services">חזרה לשירותים שלי</a></p>';
    var miss = missing(i);
    return '<p class="my-crumb"><a href="#services">' + ico('back') + 'השירותים שלי</a></p>' +
      '<header class="my-svc-h"><span class="c-ill">' + areaIco(i) + '</span><div><h1>' + esc(i.title) + '</h1><p class="my-sub">' + (i.area ? esc(i.area.name) + ' · ' : '') + 'פנייה מס׳ ' + i.case + (i.persons.length ? ' · ' + esc(i.persons.join(' ו')) : '') + '</p></div></header>' +
      '<div class="my-grid my-svc"><div class="my-col">' +
      '<section class="my-card"><h2>מצב הטיפול</h2><p>' + badge(i) + '</p><p class="my-sub">עודכן ב־' + esc(when(i.updated_at || i.created_at)) + (i.expected_start_on ? ' · צפוי להתחיל ב־' + ctx.day(i.expected_start_on) : '') + ' · נשלח ב־' + esc(when(i.created_at)) + '</p>' +
      (i.todo.length ? '<div class="pa-todo"><b>מה עליכם לעשות עכשיו</b><ul>' + i.todo.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' : '') +
      (i.identity && i.identity.advice ? '<p class="my-sub">' + esc(i.identity.advice) + '</p>' : '') + '</section>' +
      (miss.length ? '<section class="my-card" id="ident"><h2>השלמת פרטי זיהוי</h2><form data-ident="' + i.id + '"><p class="my-sub">עוברים ל' + (String(i.provider).charAt(0) === 'ו' ? 'ו' : '') + esc(i.provider) + ' בלבד, מוצפנים, ומוצגים לה באזור המאובטח שלה.</p>' + miss.map(function (p) {
        return '<fieldset class="my-person" data-p="' + p.person + '"><legend>' + esc(p.label) + '</legend><label class="pa-f">מספר זהות<input type="text" name="id" dir="ltr" inputmode="numeric" maxlength="9" autocomplete="off"></label><label class="pa-f">תאריך הנפקת תעודת הזהות<input type="date" name="issued"></label><label class="pa-f">תאריך לידה<input type="date" name="born"></label></fieldset>';
      }).join('') + '<label class="check"><input type="checkbox"><span>' + esc(d.identityConsent) + '</span></label><p class="err"></p><button class="btn mini" type="submit">העברה מאובטחת</button></form></section>' : '') +
      (i.prep ? '<section class="my-card"><h2>' + esc(i.prep.title) + '</h2><p>' + esc(i.prep.text) + (i.prep.url ? ' <a href="' + esc(i.prep.url) + '" target="_blank" rel="noopener noreferrer">' + esc(i.prep.link) + '</a>' : '') + '</p></section>' : '') +
      '<section class="my-card"><h2>עדכונים</h2>' + (i.news.length ? '<ul class="my-news my-news-plain">' + i.news.map(function (n) { return '<li><span>' + esc(n.body) + '</span><small>' + esc(n.who) + ' · ' + esc(when(n.at)) + '</small></li>'; }).join('') + '</ul>' : '<p class="my-empty">עוד אין עדכונים על השירות הזה.</p>') + '</section>' +
      '</div><div class="my-col my-aside">' +
      (i.internal ? '<section class="my-card"><h2>מי מטפל</h2><p>כספכם מטפלת בשירות הזה בעצמה.</p></section>' : '<section class="my-card"><h2>נותן השירות</h2><p><b>' + esc(i.provider) + '</b>' + (i.phone ? '<br><a href="tel:' + esc(i.phone) + '" dir="ltr">' + esc(i.phone) + '</a>' : '') + (i.email ? '<br><a href="mailto:' + esc(i.email) + '" dir="ltr">' + esc(i.email) + '</a>' : '') + '</p><p class="my-sub">מסמכים מעבירים ישירות אליו, בערוץ שהוא ימסור. לא לכספכם.</p></section>') +
      (i.price ? '<section class="my-card my-price"><h2>המחיר שהוצג לכם</h2>' + ctx.priceHtml(i.price) + '</section>' : '') +
      (i.open ? '<section class="my-card"><h2>צריכים עזרה מכספכם?</h2><form data-help="' + i.id + '"><label class="pa-f">במה אפשר לעזור?<textarea maxlength="400"></textarea></label><p class="my-sub">ההודעה מגיעה לכספכם בלבד. לא כותבים כאן מספרי זהות.</p><p class="err"></p><button class="btn mini" type="submit">שליחה</button></form></section>' : '') +
      '</div></div>';
  }

  function draftRows(list) {
    return '<ul class="my-list">' + list.map(function (x) {
      return '<li><span><b>' + ENTRY[x.entry === 'focus' ? 'focus' : 'family'] + '</b><small>נשמר ב־' + esc(when(x.updated_at)) + '</small></span><span class="my-acts"><a class="btn mini" href="/kaspchem/family?draft=' + x.id + '">להמשיך</a> <button type="button" class="btn link" data-discard="' + x.id + '">למחוק</button></span></li>'; }).join('') + '</ul>';
  }
  function savedCard() {
    if (!d.drafts.length) return '';
    return '<section class="my-card pa-drafts my-saved" aria-labelledby="t-dr"><h2 id="t-dr">' + ico('drafts', 'my-h-i') + 'שאלונים שלא הושלמו</h2>' + draftRows(d.drafts.slice(0, 2)) + (d.drafts.length > 2 ? '<a class="my-more" href="#drafts">לכל השאלונים השמורים</a>' : '') + '</section>';
  }
  /* ---------- questionnaires: saved ones (go on or discard) and the requests already sent ---------- */
  var ENTRY = { family: 'בדיקה מקצועית ומקיפה', focus: 'בדיקה בתחום מסוים', quick: 'בדיקה מהירה' };
  function drafts() {
    return '<header class="my-page-h"><h1>השאלונים שלי</h1><p>שאלונים ששמרתם כדי להמשיך מאוחר יותר, והפניות שכבר שלחתם.</p></header>' +
      '<section class="my-card pa-drafts"><h2>שאלונים שלא הושלמו</h2>' + (d.drafts.length ? draftRows(d.drafts) + '<p class="my-sub">השאלונים לא מועברים לאף נותן שירות עד שתבחרו לשלוח פנייה.</p>' : '<p class="my-empty">אין שאלונים שמורים. אפשר לשמור שאלון באמצע הבדיקה ולהמשיך ממנו מכאן.</p>') + '</section>' +
      '<section class="my-card"><h2>פניות שנשלחו</h2>' + ((d.cases || []).length ? '<ul class="my-list">' + d.cases.map(function (c) {
        return '<li><span><b>פנייה מס׳ ' + c.case + ' · ' + esc(ENTRY[c.entry] || '') + '</b><small>נשלחה ב־' + esc(when(c.created_at)) + ' · ' + plural(c.services, 'שירות אחד', 'שירותים') + (c.areas.length ? ' · ' + esc(c.areas.map(function (a) { return a.name; }).join(', ')) : '') + '</small></span>' + (c.services ? '<span class="my-acts"><a class="my-go" href="#services">לשירותים</a></span>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="my-empty">עוד לא נשלחו פניות.</p>') +
      '<p><a class="btn mini" href="/kaspchem/family">לבדיקה חדשה</a></p></section>';
  }

  /* ---------- updates and messages: every update the family may see, newest first ---------- */
  function news() {
    var n = allNews();
    return '<header class="my-page-h"><h1>עדכונים והודעות</h1><p>כל מה שנותני השירות וכספכם עדכנו בשירותים שלכם, וההודעות ששלחתם לכספכם.</p></header>' +
      '<section class="my-card">' + (n.length ? newsList(n) : '<p class="my-empty">עוד אין עדכונים. כשנותן שירות או כספכם יעדכנו, זה יופיע כאן.</p>') + '</section>';
  }

  /* ---------- certificates: one for each request in which areas came up, built again from those areas ---------- */
  function certs() {
    var list = (d.cases || []).filter(function (c) { return c.areas.length; });
    return '<header class="my-page-h"><h1>התעודות שלי</h1><p>תעודת הסיכום של כל בדיקה שבה נמצאו תחומים. התעודה מציגה את התחומים בלבד, בלי שם ובלי פרטים אישיים.</p></header>' +
      (list.length ? list.map(function (c) {
        return '<section class="my-card my-cert"><div class="my-cert-h"><div><h2>תעודת סיכום · פנייה מס׳ ' + c.case + '</h2><p class="my-sub">' + esc(when(c.created_at)) + ' · ' + plural(c.areas.length, 'תחום אחד', 'תחומים') + '</p></div><span class="my-acts"><button type="button" class="btn mini" data-cert-view="' + c.case + '">צפייה</button> <button type="button" class="btn link" data-cert-pdf="' + c.case + '">הורדה (PDF)</button></span></div>' +
          '<ul class="my-chips">' + c.areas.map(function (a) { return '<li>' + areaIco({ area: a }) + esc(a.name) + '</li>'; }).join('') + '</ul><p class="err"></p><div class="my-cert-pic" id="cert-' + c.case + '" hidden></div></section>'; }).join('') :
        '<section class="my-card"><p class="my-empty">עוד אין תעודות. אחרי בדיקה שבה נמצאו תחומים ונשלחה פנייה, התעודה תופיע כאן.</p></section>');
  }
  function b64Blob(b64, type) { var s = atob(b64), a = new Uint8Array(s.length); for (var k = 0; k < s.length; k++) a[k] = s.charCodeAt(k); return new Blob([a], { type: type }); }
  var certCache = {};
  function cert(id) { return certCache[id] ? Promise.resolve(certCache[id]) : ctx.api('GET', '/my/certificate/' + id).then(function (j) { certCache[id] = j; return j; }); }
  function wireCerts() {
    all('[data-cert-view]').forEach(function (b) { b.onclick = function () {
      var id = b.dataset.certView, box = $('cert-' + id); if (!box.hidden) { box.hidden = true; b.textContent = 'צפייה'; return; }
      b.disabled = true; cert(id).then(function (j) { box.innerHTML = '<img alt="תעודת הסיכום של פנייה מס׳ ' + id + '" src="' + URL.createObjectURL(b64Blob(j.png, 'image/png')) + '">'; box.hidden = false; b.textContent = 'הסתרה'; b.disabled = false; },
        function (e) { b.disabled = false; b.closest('.my-cert').querySelector('.err').textContent = e.message; }); }; });
    all('[data-cert-pdf]').forEach(function (b) { b.onclick = function () {
      var id = b.dataset.certPdf; b.disabled = true;
      cert(id).then(function (j) { var a = document.createElement('a'); a.href = URL.createObjectURL(b64Blob(j.pdf, 'application/pdf')); a.download = 'kaspchem-certificate-' + id + '.pdf'; document.body.appendChild(a); a.click(); a.remove(); b.disabled = false; },
        function (e) { b.disabled = false; b.closest('.my-cert').querySelector('.err').textContent = e.message; }); }; });
  }

  /* ---------- the family's details: as given in the latest request; the identity details of each service (never shown back, only whether they were given) ---------- */
  function details() {
    var x = d.details, withId = d.items.filter(function (i) { return i.identity; });
    return '<header class="my-page-h"><h1>הפרטים שלי</h1><p>הפרטים שמסרתם בפנייה האחרונה, ומצב פרטי הזיהוי בכל שירות.</p></header>' +
      '<div class="my-grid"><div class="my-col">' +
      '<section class="my-card"><h2>פרטי התקשרות</h2>' + (x ? '<dl class="my-dl"><dt>שם</dt><dd>' + esc(x.name) + '</dd><dt>טלפון</dt><dd dir="ltr">' + esc(x.phone) + '</dd><dt>דוא״ל</dt><dd dir="ltr">' + esc(x.email) + '</dd></dl><p class="my-sub">כפי שנמסרו בפנייה מס׳ ' + x.case + '. כדי לעדכן אותם, כתבו לנו דרך ״פנייה לכספכם״.</p>' : '<p class="my-empty">עוד לא נשלחה פנייה מהחשבון הזה. נכנסתם עם <bdi dir="ltr">' + esc(d.who) + '</bdi>.</p>') + '</section>' +
      '<section class="my-card"><h2>פרטי זיהוי לפי שירות</h2>' + (withId.length ? '<ul class="my-list">' + withId.map(function (i) {
        var m = missing(i); return '<li><span><b>' + esc(i.title) + '</b><small>' + i.identity.persons.map(function (p) { return esc(p.label) + ': ' + (p.provided ? 'נמסרו' : 'חסרים'); }).join(' · ') + '</small></span>' + (m.length ? '<span class="my-acts"><a class="btn mini" href="#service/' + i.id + '">להשלמה</a></span>' : '<span class="my-badge b-done">הושלם</span>') + '</li>'; }).join('') + '</ul><p class="my-sub">פרטי הזיהוי נשמרים מוצפנים ועוברים רק לנותן השירות של אותו שירות. הם לא מוצגים כאן שוב.</p>' : '<p class="my-empty">אף אחד מהשירותים שלכם לא צריך פרטי זיהוי.</p>') + '</section>' +
      '</div><div class="my-col my-aside"><section class="my-card"><h2>דרכי כניסה</h2><p class="my-sub">את דרכי הכניסה מנהלים במסך ״הגדרות ואבטחה״.</p><a class="btn mini" href="#settings">להגדרות ואבטחה</a></section></div></div>';
  }

  /* ---------- settings and security: reminders, ways in, what changed, signing out everywhere ---------- */
  var EV = { method_added: 'נוספה דרך כניסה', method_removed: 'הוסרה דרך כניסה', merged: 'חשבונות אוחדו', signout_all: 'יציאה מכל המכשירים' };
  function settings() {
    return '<header class="my-page-h"><h1>הגדרות ואבטחה</h1><p>תזכורות, דרכי הכניסה לאזור האישי ואבטחת החשבון.</p></header>' +
      '<div class="my-grid"><div class="my-col">' +
      '<section class="my-card pa-contact"><h2>תזכורות ויצירת קשר</h2><p>תזכורות בדוא״ל על שאלון שלא הושלם, ופנייה מצוות כספכם כדי לעזור: <b>' + (d.contact ? 'פעיל' : 'כבוי') + '</b></p><button type="button" class="btn mini" id="contact-sw">' + (d.contact ? 'להפסיק' : 'להפעיל') + '</button></section>' +
      ctx.ways(d.methods).replace('class="pa-box pa-ways"', 'class="my-card pa-ways"') +
      '</div><div class="my-col my-aside">' +
      '<section class="my-card pa-safe"><h2>אבטחה</h2><p class="my-sub">נכנסתם ממחשב משותף, או שאינכם בטוחים שיצאתם בכל מקום? אפשר לנתק בבת אחת את כל המכשירים.</p><button type="button" class="btn mini" id="all-out">יציאה מכל המכשירים</button></section>' +
      '<section class="my-card"><h2>שינויים אחרונים בחשבון</h2><div id="sec-ev"><p class="my-empty">טוענים…</p></div></section>' +
      '<section class="my-card"><h2>פרטיות</h2><p class="my-sub">הכניסה היא בקוד חד־פעמי, בלי סיסמה. פרטי זיהוי נשמרים מוצפנים ועוברים רק לנותן השירות הרלוונטי. ההערות הפנימיות של נותני השירות אינן מוצגות כאן. <a href="/kaspchem/privacy">מדיניות הפרטיות</a></p></section>' +
      '</div></div>';
  }
  function wireSettings() {
    ctx.wireWays();
    $('contact-sw').onclick = function () { ctx.api('PUT', '/my/consents', { draft_contact: !d.contact, source: 'personal_area' }).then(ctx.home, ctx.fail); };
    $('all-out').onclick = function () { ctx.api('POST', '/my/leave-all', {}).then(function () { try { sessionStorage.clear(); } catch (e) {} ctx.enter('נותקתם מכל המכשירים.'); }, ctx.fail); };
    ctx.api('GET', '/my/security').then(function (j) { var box = $('sec-ev'); if (!box) return; var ev = (j.events || []).filter(function (e) { return EV[e.kind]; });
      box.innerHTML = ev.length ? '<ul class="my-list my-list-tight">' + ev.map(function (e) { return '<li><span>' + EV[e.kind] + '</span><small>' + esc(when(e.created_at)) + '</small></li>'; }).join('') + '</ul>' : '<p class="my-empty">לא היו שינויים בחשבון.</p>'; }, function () { var box = $('sec-ev'); if (box) box.innerHTML = '<p class="my-empty">לא הצלחנו לטעון כרגע.</p>'; });
  }

  /* ---------- writing to Kaspchem: about one of the open services (the message reaches Kaspchem only), or by e-mail ---------- */
  function contact() {
    var open = d.items.filter(function (i) { return i.open; });
    return '<header class="my-page-h"><h1>פנייה לכספכם</h1><p>צוות כספכם כאן בשבילכם.</p></header>' +
      '<div class="my-grid"><div class="my-col"><section class="my-card"><h2>הודעה על אחד השירותים</h2>' + (open.length ? '<form id="help-any"><label class="pa-f" for="help-item">על איזה שירות?</label><select id="help-item">' + open.map(function (i) { return '<option value="' + i.id + '">' + esc(i.title) + ' · ' + esc(provider(i)) + '</option>'; }).join('') + '</select>' +
        '<label class="pa-f" for="help-text">במה אפשר לעזור?</label><textarea id="help-text" maxlength="400"></textarea><p class="my-sub">ההודעה מגיעה לכספכם בלבד. לא כותבים כאן מספרי זהות.</p><p class="err"></p><button class="btn mini" type="submit">שליחה</button></form>' : '<p class="my-empty">אין כרגע שירות פתוח. לשאלה כללית אפשר לכתוב לנו בדוא״ל.</p>') + '</section></div>' +
      '<div class="my-col my-aside"><section class="my-card"><h2>בדוא״ל</h2><p><a href="mailto:' + MAIL + '" dir="ltr">' + MAIL + '</a></p><p class="my-sub">לא שולחים בדוא״ל מספרי זהות או מסמכים.</p></section></div></div>';
  }

  /* ---------- requests sent with this phone and not yet opened (the way in by phone, s-17) ---------- */
  function unlinked() {
    if (!d.unlinked.length) return '';
    var byPhone = d.by === 'phone';
    return d.unlinked.map(function (c) {
      return '<form class="my-card my-link" data-link="' + c.case + '"><h2>פנייה מס׳ ' + c.case + '</h2><p class="my-sub">נשלחה ב־' + esc(when(c.created_at)) + '. כדי לפתוח אותה, הקלידו את ' + (byPhone ? 'כתובת הדוא״ל שמסרתם בה' : '4 הספרות האחרונות של הטלפון שמסרתם בה') + '.</p><label class="pa-f" for="l' + c.case + '">' + (byPhone ? 'דוא״ל' : '4 ספרות אחרונות') + '</label><input type="text" id="l' + c.case + '" dir="ltr" ' + (byPhone ? 'inputmode="email"' : 'inputmode="numeric" maxlength="4"') + ' autocomplete="off"><p class="err"></p><button class="btn mini" type="submit">פתיחה</button></form>';
    }).join('');
  }

  /* ---------- drawing a screen and wiring what is on it ---------- */
  function route() {
    var h = (location.hash || '').replace(/^#/, ''), m = /^service\/(\d+)$/.exec(h);
    view = m ? 'service' : ['overview', 'services', 'drafts', 'news', 'certs', 'details', 'settings', 'contact'].indexOf(h) !== -1 ? h : 'overview';
    return m ? m[1] : null;
  }
  var TITLES = { overview: 'האזור האישי', services: 'השירותים שלי', service: 'שירות', drafts: 'השאלונים שלי', news: 'עדכונים והודעות', certs: 'התעודות שלי', details: 'הפרטים שלי', settings: 'הגדרות ואבטחה', contact: 'פנייה לכספכם' };
  function draw(focus) {
    var id = route(), inner = { overview: overview, services: services, drafts: drafts, news: news, certs: certs, details: details, settings: settings, contact: contact }[view];
    app.innerHTML = frame(view === 'service' ? service(id) : inner());
    document.title = TITLES[view] + ' – כספכם';
    var menu = $('my-menu'), side = app.querySelector('.my-side');
    menu.onclick = function () { var o = menu.getAttribute('aria-expanded') !== 'true'; menu.setAttribute('aria-expanded', String(o)); side.classList.toggle('open', o); };
    [].slice.call(side.querySelectorAll('#my-nav a')).forEach(function (x) { x.addEventListener('click', function () { menu.setAttribute('aria-expanded', 'false'); side.classList.remove('open'); }); });   // a choice closes the menu, also when it is the screen already open
    ctx.wireOut();
    if (view === 'overview') wireTools(5);
    if (view === 'services') wireTools(0);
    if (view === 'certs') wireCerts();
    if (view === 'settings') wireSettings();
    all('[data-discard]').forEach(function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת מוחקת את השאלון'; return; } b.disabled = true; ctx.api('POST', '/my/drafts/' + b.dataset.discard + '/discard', {}).then(ctx.home, ctx.fail); }; });
    all('[data-link]').forEach(function (f) { ctx.onSubmit(f, function () { return ctx.api('POST', '/my/link', d.by === 'phone' ? { case: Number(f.dataset.link), email: f.querySelector('input').value.trim() } : { case: Number(f.dataset.link), last4: f.querySelector('input').value }).then(ctx.home); }); });
    all('[data-help]').forEach(function (f) { ctx.onSubmit(f, function () { return ctx.api('POST', '/my/help', { item: Number(f.dataset.help), text: f.querySelector('textarea').value }).then(ctx.home); }); });
    var any = $('help-any'); if (any) ctx.onSubmit(any, function () { return ctx.api('POST', '/my/help', { item: Number($('help-item').value), text: $('help-text').value }).then(function () { location.hash = '#service/' + $('help-item').value; return ctx.home(); }); });
    all('[data-ident]').forEach(function (f) { ctx.onSubmit(f, function () {
      var persons = [].slice.call(f.querySelectorAll('[data-p]')).map(function (x) { return { person: x.dataset.p, id: x.querySelector('[name=id]').value, issued: x.querySelector('[name=issued]').value, born: x.querySelector('[name=born]').value }; }).filter(function (x) { return x.id || x.issued || x.born; });   // one of the couple is enough
      return ctx.api('POST', '/my/identity', { item: Number(f.dataset.ident), persons: persons, consent: f.querySelector('[type=checkbox]').checked ? d.identityVersion : null }).then(ctx.home);
    }); });
    if (focus !== false) { var h1 = app.querySelector('h1'); if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); } window.scrollTo(0, 0); }
  }
  var hooked = false;
  window.KaspMy = {
    render: function (data, c) {
      ctx = c; d = data; app = document.getElementById('app'); document.body.classList.add('my-in');
      if (!hooked) { hooked = true; window.addEventListener('hashchange', function () { if (d && document.body.classList.contains('my-in')) draw(); }); }
      draw();
    },
    leave: function () { if (d && location.hash) history.replaceState(null, '', location.pathname + location.search); d = null; certCache = {}; q = { text: '', status: '', area: '', provider: '' }; document.body.classList.remove('my-in'); }
  };
})();

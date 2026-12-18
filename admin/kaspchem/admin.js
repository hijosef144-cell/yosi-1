(function () {
  'use strict';
  var E = window.KaspchemEngine;
  var view = document.getElementById('view'), tabsEl = document.getElementById('tabs'), subEl = document.getElementById('subnav');
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var TEST_USER = LOCAL ? new URLSearchParams(location.search).get('test') : null; // local dev/test only; the server ignores it in production
  // The owner's new structure (17.12.2026, phase A): four entries only. The daily work is in the first three; everything rare or technical is in "ניהול המערכת" (its tools still apart, under "כלים מתקדמים").
  var TABS = [['control', 'מרכז השליטה'], ['families', 'משפחות'], ['providers', 'נותני שירות'], ['admin', 'ניהול המערכת']];
  var AREA = { control: 'control', dash: 'control', families: 'families', requests: 'families', cases: 'families', referrals: 'families', drafts: 'families', offers: 'providers', portals: 'providers', prices: 'providers', catalog: 'providers', pricing: 'providers', pricingOld: 'providers', live: 'providers',
    settings: 'admin', staff: 'admin', impact: 'admin', money: 'admin', activity: 'admin', advanced: 'admin', forms: 'admin', deep: 'admin', services: 'admin', pros: 'admin', mailtest: 'admin', audit: 'admin', system: 'admin', station: 'admin' };
  var FIRST = { providers: 'catalog', families: 'requests', admin: 'settings', dash: 'control' };   // the screen an area opens with, when the area is not a screen of its own
  var SUB = { families: [['requests', 'פניות'], ['referrals', 'הפניות לספקים']], providers: [['catalog', 'ספקים ושירותים'], ['pricing', 'תמחור'], ['live', 'מה פעיל']], admin: [['settings', 'הגדרות'], ['impact', 'השפעה באתר'], ['money', 'כסף והכנסות'], ['activity', 'פעילות אחרונה']] };
  var TOOL_SCREENS = { advanced: 1, forms: 1, deep: 1, services: 1, pros: 1, mailtest: 1, audit: 1, system: 1, station: 1 };
  var FAMILY_ON = false;
  var ROLE = 'owner', ROLE_NAME = { owner: '', office: 'עובד משרד', station: 'עובד חפ״ק' };   // from /me; the server decides every request, the menu only follows   // the family route's switch exists: its families, file and tasks are the daily work
  var TOOLS = [['forms', 'עריכת שאלונים', 'טיוטה, תצוגה מקדימה, פרסום וחזרה לגרסה קודמת'], ['deep', 'בדיקה מעמיקה', 'רשימת התנאים והמתג'], ['audit', 'יומן שינויים', 'מי שינה מה ומתי'], ['mailtest', 'בדיקת דואר אליי', 'הודעת בדיקה לכתובת שלך בלבד'], ['services', 'שירותים (המסך הישן)', 'כפי שהיה; היום־יום נמצא ב״נותני שירות ושירותים״'], ['pros', 'בעלי מקצוע (המסך הישן)', 'כפי שהיה; היום־יום נמצא ב״נותני שירות ושירותים״']];
  var navSeq = 0;   // counts screen changes: a late answer of a screen already left is not drawn over the new one
  var loginNote = '';
  var LOGIN_NOTE = { forbidden: 'לחשבון Google הזה אין הרשאה לניהול כספכם. התחברו עם אחד מחשבונות המנהלים.', failed: 'הכניסה עם Google לא הצליחה. נסו שוב.', cancelled: 'הכניסה בוטלה.', expired: 'ניסיון הכניסה פג. נסו שוב.', address: 'אפשר להיכנס רק עם חשבון Gmail או Google Workspace.', unavailable: 'הכניסה עם Google עדיין לא הוגדרה בכתובת הזו.' };
  var STATUS = { new: 'חדש', contacted: 'נוצר קשר', in_progress: 'בטיפול', awaiting_client: 'ממתין ללקוח', done: 'הושלם', cancelled: 'בוטל', not_relevant: 'לא רלוונטי', closed: 'סגור (ללא סיבה)', spam: 'ספאם' };
  var CLOSING = { cancelled: ['המשפחה ביטלה', 'לא ענו לטלפון', 'נותן השירות לא יכול לטפל', 'פנייה כפולה או בטעות'], not_relevant: ['הנושא לא רלוונטי למשפחה', 'מחוץ לתחום השירות', 'כבר טופל במקום אחר'] };   // suggestions for the written reason
  var pendingHandoff = null;   // the message of a hand-off just made, shown once when the request is re-opened
  var AGR = { none: 'אין הסכם', in_talks: 'במשא ומתן', signed: 'חתום', ended: 'הסתיים' };
  var topicNames = {};
  var ERR_IMPACT = {
    bad_families: 'יש להזין מספר שלם של משפחות (0 או יותר)', bad_amount: 'יש להזין סכום בשקלים (מספר, עד שתי ספרות אחרי הנקודה)',
    split_baseline: 'נתוני ההתחלה מפוצלים לכמה שורות; פנו אליי לאיחוד', request_not_done: 'אפשר לרשום סכום רק לבקשה בסטטוס הושלם',
    outcome_exists: 'כבר נרשם סכום לבקשה הזו', no_outcome: 'לא נרשם סכום לבקשה הזו', several_outcomes: 'הסכום מורכב מכמה רישומים ישנים; אפשר להסיר אותם, אך לא לערוך מכאן', use_impact_api: 'הגדרה זו משתנה רק מלשונית ״השפעה״', bad_value: 'ערך לא תקין'
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // The second click confirms: the first one says what will happen; after 8 seconds the button goes back. No browser dialog anywhere in the administration (defect 4, 17.12).
  function twice(b, armed) {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.dataset.was = b.textContent; b.textContent = armed; b.classList.add('armed'); setTimeout(function () { if (b.dataset.armed === '1') { b.dataset.armed = ''; b.textContent = b.dataset.was; b.classList.remove('armed'); } }, 8000); return false; }
    b.dataset.armed = ''; b.classList.remove('armed'); return true;
  }
  // a switch that opens something to the public asks once more, beside it: "yes" turns it on, "cancel" leaves it off
  function confirmRow(after, id, question, yes, run) {
    var old = document.getElementById(id); if (old) old.remove();
    var box = document.createElement('div'); box.id = id; box.className = 'warn confirm-row'; box.setAttribute('role', 'alert');
    box.innerHTML = '<span>' + esc(question) + '</span> <button type="button" class="btn mini" data-yes>' + esc(yes) + '</button> <button type="button" class="btn sec mini" data-no>ביטול</button>';
    after.insertAdjacentElement('afterend', box);
    box.querySelector('[data-yes]').onclick = function () { box.remove(); run(); }; box.querySelector('[data-no]').onclick = function () { box.remove(); };
    box.querySelector('[data-yes]').focus();
  }
  function confirmSwitch(cb, question, run) { cb.checked = false; confirmRow(cb.closest('label') || cb, cb.id + '-ok', question, 'כן, להפעיל', function () { cb.checked = true; run(); }); }
  function toast(m) { var t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); setTimeout(function () { t.classList.remove('show'); }, 2600); }
  function fdate2(d) {   // date and time on two lines, left to right, in the Israeli format (display only; the stored timestamp is unchanged)
    if (!d) return '';
    var p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).forEach(function (x) { p[x.type] = x.value; });
    return '<span class="dt" dir="ltr">' + p.day + '.' + p.month + '.' + p.year + '<br>' + p.hour + ':' + p.minute + '</span>';
  }
  function fdate(d) { return d ? new Date(d).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : ''; }
  function money(n) { return n == null || n === '' ? '' : Number(n).toLocaleString('he-IL') + ' ₪'; }

  /* ---------- auth ---------- */
  function api(method, path, body) {
    var h = { 'Content-Type': 'application/json' };
    if (method !== 'GET') h['X-Kaspchem'] = '1'; // CSRF guard checked by the server
    if (TEST_USER) { h['x-test-user'] = TEST_USER; }
    return fetch('/api/kaspchem/admin' + path, { method: method, headers: h, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw apiError(r.status, j); return j; }); });
  }
  // What an error answer may hand on to the screens: the code, the server's own plain-language message, and a short list of fields that hold only codes or flags. Nothing else of the answer
  // (no raw body, nothing the server did not name here) goes on, so no SQL, no connection detail and no personal detail can reach a screen this way.
  var SAFE_CODE_LISTS = ['errors', 'missing', 'codes'], SAFE_FLAGS = ['documented_only'], SAFE_CODE = /^[a-z0-9_:>.-]{1,80}$/;
  function safeDetails(j) {
    var out = {};
    SAFE_CODE_LISTS.forEach(function (k) { var v = j[k]; if (Array.isArray(v) && v.length <= 30 && v.every(function (x) { return typeof x === 'string' && SAFE_CODE.test(x); })) out[k] = v.slice(); });
    SAFE_FLAGS.forEach(function (k) { if (typeof j[k] === 'boolean') out[k] = j[k]; });
    return out;
  }
  function apiError(status, j) {
    j = j && typeof j === 'object' && !Array.isArray(j) ? j : {};
    var e = new Error(typeof j.error === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(j.error) ? j.error : 'error');
    e.status = status; e.userMessage = typeof j.message === 'string' ? j.message.slice(0, 600) : undefined; e.details = safeDetails(j);
    return e;
  }
  function fail(e) {
    if (e.status === 401) return gate('פג תוקף ההתחברות. יש להתחבר מחדש.');
    if (e.status === 403) return gate('אין לחשבון הזה הרשאת מנהל לכספכם.');
    var known = Object.assign({}, ERR_IMPACT, {
      compensation_blocked: 'עמלת הפניה חסומה בתחום הזה עד אישור משפטי בכתב',
      price_linked_to_active_engagement: 'המחיר משויך להתקשרות פעילה בקטלוג הספקים. יש להשהות אותה בקטלוג לפני שינוי המחיר. לא נשמר דבר.',
      phone_exists: 'מספר הטלפון כבר רשום אצל פונה אחר',
      bad_phone: 'מספר טלפון לא תקין', bad_email: 'כתובת דוא״ל לא תקינה', bad_name: 'שם לא תקין', nothing_to_update: 'אין מה לעדכן'
    });
    if (e.message === 'managed_in_catalog') return managedInCatalog(e);
    if (e.message === 'managed_in_case') return toast(e.userMessage);
    if (e.message === 'deep_not_ready') return toast(e.userMessage || 'הבדיקה המעמיקה אינה מוכנה להפעלה');
    toast('שגיאה: ' + (known[e.message] || e.message || 'לא ידועה'));
  }
  // While the catalog is open the older screens of services and providers are read only: say so where the person is looking, and offer the way to the catalog. (Nothing was saved.)
  function managedInCatalog(e) {
    var old = document.getElementById('mic'); if (old) old.remove();
    var box = document.createElement('div'); box.id = 'mic'; box.className = 'warn'; box.style.margin = '1rem 0'; box.setAttribute('role', 'alert');
    box.innerHTML = '<strong>העריכה כאן הועברה לקטלוג הספקים.</strong> ' + esc(e.userMessage || 'הנתון הזה מנוהל עכשיו בקטלוג הספקים ואי אפשר לשנות אותו מכאן.') + ' לא נשמר דבר. <button type="button" class="btn sec mini" id="mic-go">מעבר לקטלוג ספקים</button>';
    view.insertBefore(box, view.firstChild);
    document.getElementById('mic-go').onclick = function () { go('catalog'); };
    box.scrollIntoView({ block: 'nearest' }); toast('הנתון מנוהל בקטלוג הספקים');
  }
  function authBox(title, inner) { navSeq++; tabsEl.hidden = true; subEl.hidden = true; document.getElementById('who').textContent = ''; view.innerHTML = '<section class="gate"><h1>' + title + '</h1>' + inner + '</section>'; }
  // The sign-in screen is one button (owner, 7.12: Google only, no password at all). Who may enter is decided by the server, on every request.
  function gate(msg) {
    authBox('ניהול כספכם', '<p>הכניסה למנהלי כספכם בלבד.</p><p class="err" role="alert" id="gerr">' + esc(msg || '') + '</p><p><a class="glogin" id="glogin" href="/api/kaspchem/auth/google/start"><b aria-hidden="true">G</b> כניסה באמצעות Google</a></p>');
  }
  function enter(r) {
    ROLE = r.role || 'owner';
    document.getElementById('who').textContent = r.email + (ROLE_NAME[ROLE] ? ' · ' + ROLE_NAME[ROLE] : '');
    tabsEl.hidden = false;
    if (ROLE === 'station') return stationMode();
    tabsEl.innerHTML = TABS.filter(function (t) { return ROLE === 'owner' || t[0] !== 'admin'; }).map(function (t) { return '<button type="button" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '<button type="button" data-t="out">יציאה</button>';
    tabsEl.onclick = function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.t === 'out') return signOut(); if (b.dataset.t === 'families') rchip = 'all'; go(b.dataset.t); };
    subEl.onclick = function (e) { var b = e.target.closest('button'); if (b) go(b.dataset.s); };
    return api('GET', '/questionnaires').then(function (q) { q.topics.forEach(function (t) { topicNames[t.id] = t.name; }); familyScreens().then(function () { searchBox(); if (location.hash === '#prices' && FIRST.pricing) go('prices'); else go('control'); }); });
  }
  // The family route (family-admin.js). Its screens join the menu once its switch exists (open or still closed: the prices are set before it opens); without it the administration is exactly what it was.
  function familyScreens() {
    if (!window.KaspFamilyAdmin) return Promise.resolve();
    return orNull(api('GET', '/settings')).then(function (r) {
      var on = !!r && r.settings.some(function (s) { return s.key === 'public.family_enabled'; });
      if (on) window.KaspFamilyAdmin.as(TEST_USER);
      if (!on || FAMILY_ON) return;
      topicNames.family = 'השאלון המשפחתי (בתיקי משפחה)';   // in the older list of requests: this one is handled in its case
      FAMILY_ON = true; FIRST.families = 'families';
      SUB.families = [['families', 'משפחות'], ['drafts', 'שאלונים בתהליך'], ['requests', 'פניות אחרות'], ['referrals', 'הפניות הישנות לספקים']];
      if (ROLE === 'owner') SUB.admin = SUB.admin.concat([['staff', 'צוות והרשאות']]); SUB.providers = SUB.providers.map(function (s) { return s[0] === 'pricing' ? ['prices', 'מחירון'] : s; }).concat([['offers', 'מוכנות שירותים'], ['portals', 'כניסות וזמני תגובה']]);   // one price list: it takes the place of the older list of prices
      FIRST.pricing = 'prices'; drawSub();
    });
  }
  function familyCtx() { return { view: view, esc: esc, fdate: fdate, H: H, toast: toast, fail: fail, go: go, role: ROLE }; }
  // A station worker sees the station only: three actions, nothing of the rest of the administration (the server refuses the rest in any case)
  function stationMode() {
    tabsEl.innerHTML = '<button type="button" data-t="out">יציאה</button>'; subEl.hidden = true;
    tabsEl.onclick = function (e) { var b = e.target.closest('button'); if (b && b.dataset.t === 'out') signOut(); };
    if (!window.KaspFamilyAdmin) { view.innerHTML = H('עמדת חפ״ק') + '<p class="panel">העמדה לא נטענה.</p>'; return; }
    window.KaspFamilyAdmin.as(TEST_USER); window.KaspFamilyAdmin.station(familyCtx());
  }
  function familyScreen(name) { return function () { window.KaspFamilyAdmin[name](familyCtx()); }; }
  // One search at the top of every screen (phase A): families by name, phone, e-mail, case or request number; providers by name. Enter opens the first result. What was typed is never logged.
  function searchBox() {
    if (!FAMILY_ON || document.getElementById('gsearch')) return;
    var form = document.createElement('form'); form.id = 'gsearch'; form.className = 'gsearch'; form.setAttribute('role', 'search');
    form.innerHTML = '<label class="sr" for="gq">חיפוש משפחה או נותן שירות</label><input id="gq" type="search" autocomplete="off" placeholder="חיפוש: שם, טלפון, דוא״ל, מספר תיק, נותן שירות" aria-controls="gres"><div id="gres" class="gres" role="listbox" aria-label="תוצאות החיפוש" hidden></div>';
    tabsEl.parentNode.insertBefore(form, document.getElementById('who'));
    var q = form.querySelector('#gq'), res = form.querySelector('#gres'), t = null, seq = 0, first = null;
    var close = function () { res.hidden = true; res.innerHTML = ''; first = null; };
    var openFamily = function (h) { close(); q.value = ''; [].forEach.call(tabsEl.querySelectorAll('button'), function (b) { b.setAttribute('aria-current', b.dataset.t === 'families' ? 'page' : 'false'); }); subEl.hidden = true; navSeq++; window.KaspFamilyAdmin.open(familyCtx(), h); };
    var openProvider = function (id) { close(); q.value = ''; go('catalog'); if (window.KaspchemCatalog && window.KaspchemCatalog.openAt) window.KaspchemCatalog.openAt('provider', id); };
    q.oninput = function () {
      clearTimeout(t); var v = q.value.trim(); if (v.length < 2 && !/^\d+$/.test(v)) return close();
      t = setTimeout(function () { var my = ++seq; window.KaspFamilyAdmin.search(v).then(function (r) {
        if (my !== seq) return;
        var rows = r.families.map(function (f) { return { a: 'f', id: f.handle, html: '<b>' + esc(f.name) + '</b> <span dir="ltr">' + esc(f.phone) + '</span><small>' + f.services + ' שירותים, ' + f.open + ' פתוחים' + (f.cases > 1 ? ' · ' + f.cases + ' פניות' : '') + '</small>' }; })
          .concat(r.providers.map(function (p) { return { a: 'p', id: p.id, html: '<b>' + esc(p.name) + '</b><small>נותן שירות</small>' }; }));
        first = rows[0] || null;
        res.innerHTML = rows.length ? rows.map(function (x, n) { return '<button type="button" role="option" data-a="' + x.a + '" data-id="' + x.id + '"' + (n ? '' : ' class="first"') + '>' + x.html + '</button>'; }).join('') : '<p>לא נמצא דבר.</p>';
        res.hidden = false;
      }, function (e) { fail(e); }); }, 200);
    };
    form.onsubmit = function (e) { e.preventDefault(); if (first) (first.a === 'f' ? openFamily : openProvider)(first.id); };
    res.onclick = function (e) { var b = e.target.closest('button[data-a]'); if (b) (b.dataset.a === 'f' ? openFamily : openProvider)(b.dataset.id); };
    q.onkeydown = function (e) { if (e.key === 'Escape') { close(); } else if (e.key === 'ArrowDown') { var b = res.querySelector('button'); if (b) { e.preventDefault(); b.focus(); } } };
    res.onkeydown = function (e) { var b = e.target.closest('button'); if (!b) return; if (e.key === 'ArrowDown' && b.nextElementSibling) { e.preventDefault(); b.nextElementSibling.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (b.previousElementSibling || q).focus(); } if (e.key === 'Escape') { close(); q.focus(); } };
    document.addEventListener('click', function (e) { if (!form.contains(e.target)) close(); });
  }
  function boot() { api('GET', '/me').then(enter).catch(fail); }
  function signOut() {
    var done = function () { location.href = location.pathname; };
    if (TEST_USER) return done();
    fetch('/api/kaspchem/auth/logout', { method: 'POST', headers: { 'X-Kaspchem': '1' }, credentials: 'same-origin' }).catch(function () {}).then(done);
  }
  function signedIn() {   // already signed in? then straight in; otherwise the sign-in screen
    return api('GET', '/me').then(enter, function (e) {
      if (e.status === 403) return fail(e);
      gate(loginNote || (e.status !== 401 ? 'לא הצלחנו להתחבר לשרת כרגע. נסו לרענן את הדף.' : ''));
    });
  }
  // a note that came back from the Google sign-in: one of a fixed list of sentences (the address itself is never shown). It is taken out of the address bar, and so is anything of Google's way
  // back that ever reaches this page (this page uses none of it; the server alone reads the code, on its own address).
  (function () {
    var q = new URLSearchParams(location.search), note = q.get('login'), found = false;
    ['login', 'code', 'state', 'iss', 'scope', 'authuser', 'prompt', 'hd'].forEach(function (k) { if (q.has(k)) { found = true; q['delete'](k); } });
    if (note !== null) loginNote = Object.prototype.hasOwnProperty.call(LOGIN_NOTE, note) ? LOGIN_NOTE[note] : '';
    if (found) history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q.toString() : '') + location.hash);
  })();
  if (TEST_USER) boot();
  else signedIn().catch(function () { gate(loginNote); });

  // Copy column headers onto cells so the phone layout can show "label: value" rows.
  function labelCells() {
    [].forEach.call(view.querySelectorAll('table.tbl'), function (t) {
      var heads = [].map.call(t.querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
      [].forEach.call(t.querySelectorAll('tbody tr'), function (tr) { [].forEach.call(tr.children, function (td, i) { if (!td.dataset.label && heads[i]) td.dataset.label = heads[i]; }); });
    });
  }
  new MutationObserver(labelCells).observe(view, { childList: true, subtree: true });

  var drawSub = function () {};   // draws the second menu of the area now on the screen; called again when the family screens join it
  function go(t) {
    t = FIRST[t] || t;
    var area = AREA[t] || 'dash';
    var subs = TOOL_SCREENS[t] ? [t === 'advanced' || t === 'system' || t === 'station' ? ['settings', 'חזרה להגדרות'] : ['advanced', 'חזרה לכלים מתקדמים']] : SUB[area] || [];
    [].forEach.call(tabsEl.querySelectorAll('button'), function (b) { b.setAttribute('aria-current', b.dataset.t === area ? 'page' : 'false'); });
    drawSub = function () {
    subEl.hidden = !subs.length;
    subEl.innerHTML = subs.map(function (s) { return '<button type="button" data-s="' + s[0] + '" aria-current="' + (s[0] === t ? 'page' : 'false') + '">' + s[1] + '</button>'; }).join(''); };
    drawSub();
    navSeq++; view.onclick = null; view.onchange = null;   // the handlers of a screen end with it (the questionnaire editor sets them on the whole view)
    ({ control: control, dash: dash, families: familyScreen('families'), staff: familyScreen('staff'), pricingOld: pricing, requests: requests, referrals: referrals, catalog: catalog, pricing: pricing, impact: impact, money: income, activity: activity, settings: settings, advanced: advanced, forms: forms, deep: deep, services: services, pros: pros, mailtest: mailtest, audit: audit, live: liveScreen, system: systemScreen, station: stationScreen, cases: familyScreen('cases'), drafts: familyScreen('drafts'), offers: familyScreen('offers'), prices: familyScreen('prices'), portals: familyScreen('portals') })[t]();
    view.focus({ preventScroll: true });
  }
  var H = function (title, extra) { return '<div class="view-h"><h1>' + title + '</h1>' + (extra || '') + '</div>'; };
  var topicOpts = function (sel, blank) { return (blank ? '<option value="">' + blank + '</option>' : '') + Object.keys(topicNames).map(function (k) { return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(topicNames[k]) + '</option>'; }).join(''); };
  var pill = function (text, cls) { return '<span class="pill' + (cls ? ' ' + cls : '') + '">' + text + '</span>'; };
  function wireGo(root) { [].forEach.call(root.querySelectorAll('[data-go]'), function (b) { b.onclick = function () { go(b.dataset.go); }; }); }

  /* ---------- what needs attention: the state of a request together with its automatic referral ---------- */
  var ENDED = { done: 1, closed: 1, cancelled: 1, not_relevant: 1, spam: 1 };
  function refFlags(list) {   // per request: did an automatic referral get stuck or fail, or reach the provider
    var m = {};
    (list || []).forEach(function (x) { var f = m[x.request_id] || (m[x.request_id] = {}); if (x.status === 'failed' || x.status === 'unconfirmed' || x.status === 'held' || x.stale) f.bad = x.stale ? 'stale' : x.status; else if (x.status === 'sent') f.sent = true; });
    return m;
  }
  var isNew = function (x) { return x.status === 'new'; };
  var isWaiting = function (x) { return x.status === 'awaiting_client'; };
  var isFailed = function (x, f) { return !ENDED[x.status] && !!f.bad && !x.handed_off; };
  var isAtProvider = function (x, f) { return !ENDED[x.status] && (x.handed_off || f.sent) && !isFailed(x, f); };
  var BAD_TEXT = { failed: 'השליחה לנותן השירות נכשלה. הפרטים לא נמסרו.', unconfirmed: 'לא ידוע אם ההודעה לנותן השירות נמסרה.', held: 'השליחה לנותן השירות מוחזקת.', stale: 'השליחה לנותן השירות תקועה.' };
  var BAD_PILL = { failed: 'השליחה נכשלה', unconfirmed: 'שליחה לא מאושרת', held: 'שליחה מוחזקת', stale: 'שליחה תקועה' };
  function nextStep(x, f) {
    if (ENDED[x.status]) return '';
    if (isFailed(x, f)) return 'לבדוק את השליחה לנותן השירות';
    if (x.status === 'new') return 'לחזור למשפחה';
    if (x.status === 'awaiting_client') return 'לבדוק שוב מול המשפחה';
    if (isAtProvider(x, f)) return 'לוודא שנוצר קשר';
    return x.provider_name ? 'להעביר לנותן השירות' : 'לבחור נותן שירות';
  }
  // 1.1 item 5: how long a request has been waiting. Israel's business days are Sunday to Thursday (holidays are not counted out).
  var IL_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });
  function ilNoon(d) { return new Date(IL_DAY.format(new Date(d)) + 'T12:00:00Z'); }
  function daysSince(d) { return Math.max(0, Math.round((ilNoon(Date.now()) - ilNoon(d)) / 86400000)); }
  function businessDaysSince(d) { var a = ilNoon(d), b = ilNoon(Date.now()), n = 0; while (a < b && n < 60) { a.setUTCDate(a.getUTCDate() + 1); if (a.getUTCDay() < 5) n++; } return n; }
  var isLate = function (x) { return x.status === 'new' && businessDaysSince(x.created_at) > 2; };
  function waitText(x) { var n = daysSince(x.updated_at || x.created_at); return n === 0 ? 'מהיום' : n === 1 ? 'מחכה יום' : 'מחכה ' + n + ' ימים'; }
  var isHandling = function (x, f) { return (x.status === 'contacted' || x.status === 'in_progress' || x.status === 'awaiting_client') && !isAtProvider(x, f) && !isFailed(x, f); };
  function dmy(day) { var p = String(day).split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }
  var orNull = function (p) { return p.catch(function (e) { if (e && (e.status === 401 || e.status === 403)) throw e; return null; }); };

  /* ---------- overview: how things stand, what to do now, and what the public sees ---------- */
  function dash() {
    var my = navSeq;
    Promise.all([api('GET', '/stats'), api('GET', '/requests'), orNull(api('GET', '/referrals')), orNull(api('GET', '/system'))]).then(function (a) {
      if (my !== navSeq) return;
      var s = a[0], rows = a[1].requests, ref = a[2], sys = a[3], flags = refFlags(ref && ref.referrals);
      var by = {}; s.byStatus.forEach(function (r) { by[r.status] = r.n; });
      var open = sys ? sys.flags.requests_open : null;
      var sending = ref ? ref.enabled === true : null;
      var of = function (x) { return flags[x.id] || {}; };
      var failed = rows.filter(function (x) { return isFailed(x, of(x)); }), fresh = rows.filter(isNew), waiting = rows.filter(isWaiting);
      var sent = rows.filter(function (x) { return isAtProvider(x, of(x)); }), handling = rows.filter(function (x) { return isHandling(x, of(x)); });
      var unassigned = rows.filter(function (x) { return (x.status === 'contacted' || x.status === 'in_progress') && !x.provider_name && !isFailed(x, of(x)) && !isAtProvider(x, of(x)); });
      // the order of what to do: a send that failed, a family waiting more than two business days, new, without a provider, waiting for the family, then approvals
      var todo = failed.map(function (x) { return { x: x, text: BAD_TEXT[of(x).bad], cls: 'bad', label: 'לטפל' }; })
        .concat(fresh.filter(isLate).map(function (x) { return { x: x, text: 'מחכה כבר ' + daysSince(x.created_at) + ' ימים, מעל 2 ימי עסקים.', cls: 'late', label: 'לטפל' }; }))
        .concat(fresh.filter(function (x) { return !isLate(x); }).map(function (x) { return { x: x, text: 'חדשה, עוד לא חזרתם למשפחה.', label: 'לפתוח' }; }))
        .concat(unassigned.map(function (x) { return { x: x, text: 'עוד לא נבחר נותן שירות.', label: 'לפתוח' }; }))
        .concat(waiting.map(function (x) { return { x: x, text: 'ממתינים לתשובת המשפחה.', label: 'לפתוח' }; }));
      var shown = todo.slice(0, 8);
      var approvals = [], pend = s.pending || { prices: 0, incomes: 0, incomeRequests: [] };
      if (pend.prices) approvals.push('<li id="todo-prices"><span><strong>מחירים שממתינים לאישור:</strong> ' + pend.prices + '</span><button type="button" class="btn mini sec" data-go="pricing">לתמחור</button></li>');
      if (pend.incomes) approvals.push('<li id="todo-incomes"><span><strong>הכנסות שממתינות לאישור:</strong> ' + pend.incomes + '</span><span>' + pend.incomeRequests.map(function (id) { return '<button type="button" class="btn mini sec" data-open="' + id + '">פנייה ' + id + '</button>'; }).join(' ') + '</span></li>');
      var items = shown.map(function (t) { return '<li' + (t.cls ? ' class="' + t.cls + '"' : '') + '><span><strong>פנייה ' + t.x.id + ' · ' + esc(t.x.name) + ':</strong> ' + t.text + '</span><button type="button" class="btn mini' + (t.cls === 'bad' ? '' : ' sec') + '" data-open="' + t.x.id + '">' + t.label + '</button></li>'; }).concat(approvals);
      // the state bar: four lines, each says on / off / unknown
      var bar = function (id, title, on, yes, no, action) { return '<div id="' + id + '"><span><strong>' + title + ':</strong> ' + pill(on === null || on === undefined ? 'לא ידוע' : on ? yes : no, on ? 'done' : '') + '</span>' + action + '</div>'; };
      var more = function (to, label) { return '<button type="button" class="btn sec mini" data-go="' + to + '">' + label + '</button>'; };
      var P = sys && sys.public;
      var seen = function (label, on, text) { return '<li><span>' + label + '</span>' + pill(on === null || on === undefined ? 'לא ידוע' : on ? (text || 'מוצג') : 'לא מוצג', on ? 'done' : '') + '</li>'; };
      view.innerHTML = H('מרכז השליטה') +
        '<div class="safety">' +
        bar('s-gate', 'קבלת פניות מהציבור', open, 'פתוחה', 'סגורה', more('settings', 'להגדרות')) +
        bar('s-send', 'שליחה אוטומטית לנותני שירות', sending, 'פעילה', 'כבויה', sending ? '<button type="button" class="btn danger mini" id="d-stop">עצירה מיידית</button>' : more('referrals', 'לפרטים')) +
        bar('s-deep', 'בדיקה מעמיקה', sys && sys.flags.deep_on, 'פעילה', 'כבויה', more('deep', 'לתנאים')) +
        bar('s-mail', 'דואר התראות למנהלים', sys && sys.flags.alert_mail_set, 'מוגדר', 'לא מוגדר', more('system', 'מצב המערכת')) + '</div>' +
        '<h2 class="sec-h">מה לעשות עכשיו</h2>' +
        (items.length ? '<ul class="todo">' + items.join('') + '</ul>' +
          (todo.length > shown.length ? '<p><button type="button" class="btn sec mini" data-go="requests">ועוד ' + (todo.length - shown.length) + ' פניות</button></p>' : '') : '<p class="panel">אין כרגע משהו שמחכה לכם.</p>') +
        '<h2 class="sec-h">תמונת מצב</h2><div class="grid">' +
        [[by['new'] || 0, 'חדשות', 'new'], [handling.length, 'בטיפול', 'handling'], [sent.length, 'אצל נותן שירות', 'sent'], [s.doneThisMonth || 0, 'הושלמו החודש', 'done']].map(function (c) { return '<button type="button" class="stat" data-chip="' + c[2] + '"><b>' + c[0] + '</b><span>' + c[1] + '</span></button>'; }).join('') + '</div>' +
        '<h2 class="sec-h">מה הציבור רואה עכשיו</h2>' +
        (P ? '<div class="panel" id="s-public"><ul class="yn">' + seen('טופס פנייה באתר', P.requests_open) + seen('מחירים של נותני שירות (המסלול הישן)', P.prices_shown > 0, 'מוצגים: ' + P.prices_shown) + (P.family_prices_shown != null ? seen('מחירים בשאלון המשפחתי', P.family_prices_shown > 0 || P.family_prices_admins > 0, P.family_prices_shown > 0 ? 'מוצגים: ' + P.family_prices_shown : 'מוצגים למנהלים בלבד: ' + P.family_prices_admins) : '') + seen('בדיקה מעמיקה', P.deep_shown) +
          seen('בחירת כמה שירותים יחד', P.several_services) + seen('מונה ההשפעה בדף הבית', P.counter_shown) + seen('פרטי הגוף המשפטי', P.org_details_shown) + '</ul><p>' + more('live', 'מה פעיל') + '</p></div>' : '<p class="panel" id="s-public">לא ניתן לבדוק כרגע.</p>');
      wireGo(view);
      [].forEach.call(view.querySelectorAll('[data-chip]'), function (b) { b.onclick = function () { var done = b.dataset.chip === 'done'; rchip = done ? 'all' : b.dataset.chip; rq = { status: done ? 'done' : '', topic: '', q: '', provider: '' }; go('requests'); }; });
      [].forEach.call(view.querySelectorAll('[data-open]'), function (b) { b.onclick = function () { detail(b.dataset.open, function () { if (my === navSeq) go('dash'); }); }; });
      var stop = document.getElementById('d-stop'); if (stop) stop.onclick = function () { stopSending(stop, function () { go('dash'); }); };
    }).catch(fail);
  }
  /* ---------- the control centre (phase A): what waits for someone, four figures, and the state of the system in one line. No long lists, no settings. ---------- */
  function control() {
    if (!FAMILY_ON) return dash();   // without the family route the overview is what it was
    var my = navSeq, FA = window.KaspFamilyAdmin;
    Promise.all([FA.board(), api('GET', '/stats'), api('GET', '/requests'), orNull(api('GET', '/referrals')), orNull(api('GET', '/system'))]).then(function (a) {
      if (my !== navSeq) return;
      var b = a[0], s = a[1], ref = a[3], sys = a[4], flags = refFlags(ref && ref.referrals), of = function (x) { return flags[x.id] || {}; };
      var rows = a[2].requests.filter(function (x) { return x.topic !== 'family'; });   // a family's service is a task of its file; the other requests keep their own to-do
      var other = rows.filter(function (x) { return isFailed(x, of(x)); }).map(function (x) { return { x: x, text: BAD_TEXT[of(x).bad], cls: 'bad' }; })
        .concat(rows.filter(isNew).map(function (x) { return { x: x, text: isLate(x) ? 'מחכה כבר ' + daysSince(x.created_at) + ' ימים, מעל 2 ימי עסקים.' : 'חדשה, עוד לא חזרתם למשפחה.', cls: isLate(x) ? 'late' : '' }; }))
        .concat(rows.filter(isWaiting).map(function (x) { return { x: x, text: 'ממתינים לתשובת המשפחה.' }; }));
      var pend = s.pending || { incomes: 0, incomeRequests: [] }, tasks = b.tasks, shown = tasks.slice(0, 12), f = b.figures;
      var sending = ref ? ref.enabled === true : null, fm = b.mail || {};
      var state = function (id, title, on, yes, no) { return '<span id="' + id + '">' + title + ': ' + pill(on === null || on === undefined ? 'לא ידוע' : on ? yes : no, on ? 'done' : 'new') + '</span>'; };
      // the family route's own state (18.12): its gate, its e-mail switch and where its mail really goes, so a test box is never taken for delivery; the older route's switch apart
      var GATE = { open: 'פתוח לציבור', admins: 'מנהלים בלבד', closed: 'סגור' }, MODE = { live: 'נשלחים בפועל', sink: 'תיבת בדיקות בלבד (לא נשלחים)', blocked: 'חסומים בשרת' };
      view.innerHTML = H('מרכז השליטה') +
        '<div class="cc-state" role="group" aria-label="מצב המערכת"><span id="s-family">השאלון המשפחתי: ' + pill(GATE[fm.gate] || 'לא ידוע', fm.gate === 'open' ? 'done' : 'new') + '</span>' +
        state('s-fmail', 'מיילים לנותני שירות ולמשפחות', fm.on, 'פעילים', 'כבויים') + (fm.mode ? '<span id="s-fmode">' + pill(MODE[fm.mode] || fm.mode, fm.mode === 'live' ? 'done' : 'new') + '</span>' : '') +
        (fm.on ? ' <button type="button" class="btn danger mini" id="f-stop">עצירה מיידית של המיילים</button>' : ROLE === 'owner' ? ' <button type="button" class="btn sec mini" id="f-start">הפעלת המיילים</button>' : '') +
        state('s-send', 'הפניות במסלול הישן', sending, 'פעילות', 'כבויות') + (sending ? ' <button type="button" class="btn danger mini" id="d-stop">עצירה מיידית של השליחה</button>' : '') +
        state('s-mail', 'דואר התראות', sys && sys.flags.alert_mail_set, 'מוגדר', 'לא מוגדר') + ' <button type="button" class="btn sec mini" data-go="system">מצב המערכת</button></div>' +
        '<div class="grid cc-figs">' + [[f.fresh, 'פניות שהתקבלו היום', 'all'], [f.open, 'שירותים פתוחים', 'open'], [f.late, 'באיחור', 'need'], [f.done, 'הסתיימו החודש', 'done']].map(function (c) { return '<button type="button" class="stat" data-fam="' + c[2] + '"><b>' + c[0] + '</b><span>' + c[1] + '</span></button>'; }).join('') + '</div>' +
        '<h2 class="sec-h">דורש טיפול עכשיו' + (tasks.length ? ' (' + tasks.length + ')' : '') + '</h2>' +
        (shown.length ? FA.taskRows(familyCtx(), shown) + (tasks.length > shown.length ? '<p><button type="button" class="btn sec mini" data-fam="need">לכל ' + tasks.length + ' המשימות, לפי משפחה</button></p>' : '') : '<p class="panel">אין כרגע משהו שמחכה לכם במשפחות.</p>') +
        (tasks.some(function (t) { return t.kind === 'late'; }) ? '<p><button type="button" class="btn sec mini" id="rem">שליחת תזכורת לנותני שירות שלא הגיבו (24 שעות)</button></p>' : '') +
        (other.length || pend.incomes ? '<h2 class="sec-h">פניות אחרות</h2><ul class="todo">' + other.slice(0, 6).map(function (t) { return '<li' + (t.cls ? ' class="' + t.cls + '"' : '') + '><span><strong>פנייה ' + t.x.id + ' · ' + esc(t.x.name) + ':</strong> ' + t.text + '</span><button type="button" class="btn mini sec" data-open="' + t.x.id + '">לפתוח</button></li>'; }).join('') +
          (pend.incomes ? '<li id="todo-incomes"><span><strong>הכנסות שממתינות לאישור:</strong> ' + pend.incomes + '</span><span>' + pend.incomeRequests.map(function (id) { return '<button type="button" class="btn mini sec" data-open="' + id + '">פנייה ' + id + '</button>'; }).join(' ') + '</span></li>' : '') + '</ul>' +
          (other.length > 6 ? '<p><button type="button" class="btn sec mini" data-go="requests">לכל הפניות האחרות</button></p>' : '') : '');
      wireGo(view);
      FA.wireTasks(familyCtx(), view, function () { go('prices'); });
      [].forEach.call(view.querySelectorAll('[data-fam]'), function (x) { x.onclick = function () { go('families'); window.KaspFamilyAdmin.families(familyCtx(), x.dataset.fam); }; });
      [].forEach.call(view.querySelectorAll('[data-open]'), function (x) { x.onclick = function () { detail(x.dataset.open, function () { if (my === navSeq) go('control'); }); }; });
      var stop = document.getElementById('d-stop'); if (stop) stop.onclick = function () { stopSending(stop, function () { go('control'); }); };
      var fstop = document.getElementById('f-stop'); if (fstop) fstop.onclick = function () { fstop.disabled = true; FA.mail(false).then(function () { toast('המיילים נעצרו'); go('control'); }, function (e) { fstop.disabled = false; fail(e); }); };
      var fstart = document.getElementById('f-start'); if (fstart) fstart.onclick = function () { if (!twice(fstart, 'לחיצה נוספת מפעילה את שליחת המיילים')) return; FA.mail(true).then(function () { toast('המיילים פעילים'); go('control'); }, fail); };
      var rem = document.getElementById('rem'); if (rem) rem.onclick = function () { rem.disabled = true; FA.reminders().then(function (r) { toast(r.stopped ? 'שליחת המיילים סגורה, ולכן לא נשלחו תזכורות' : r.due ? 'נשלחו ' + r.sent + ' תזכורות' : 'אין פניות שממתינות יותר מ־24 שעות'); go('control'); }, function (e) { rem.disabled = false; fail(e); }); };
    }).catch(fail);
  }
  function stopSending(button, after) { button.disabled = true; api('PUT', '/referrals/switch', { enabled: false }).then(function () { toast('השליחה נעצרה'); after(); }).catch(function (e) { button.disabled = false; fail(e); }); }

  /* ---------- money: approved income, per service and provider, and the requests per topic ---------- */
  function income() {
    var my = navSeq;
    api('GET', '/stats').then(function (s) {
      if (my !== navSeq) return;
      view.innerHTML = H('כסף והכנסות') +
        '<h2 class="sec-h">כסף מאושר</h2><p class="warn">המספרים כוללים אך ורק הכנסות שהוזנו ואושרו ידנית. אין הערכות או נתוני דמה.</p>' +
        '<div class="grid"><div class="stat"><b>' + money(s.approved.revenue) + '</b><span>הכנסות מאושרות</span></div><div class="stat"><b>' + money(s.approved.cost) + '</b><span>עלויות</span></div><div class="stat"><b>' + money(s.approved.profit) + '</b><span>רווח (' + s.approved.count + ' רשומות)</span></div></div>' +
        '<h2 style="margin:1.5rem 0 .6rem">הכנסות לפי שירות ונותן שירות</h2><div id="rr"><div class="row"><div><label for="rrf">מתאריך</label><input id="rrf" type="date"></div><div><label for="rrt">עד תאריך</label><input id="rrt" type="date"></div><div><button class="btn sec" id="rrgo">הצגה</button></div></div><div id="rrbody"></div></div>' +
        '<h2 style="margin:1.5rem 0 .6rem">פניות לפי תחום</h2>' +
        (s.byTopic.length ? '<table class="tbl"><tbody>' + s.byTopic.map(function (r) { return '<tr><td>' + esc(topicNames[r.topic] || r.topic) + '</td><td>' + r.n + '</td></tr>'; }).join('') + '</tbody></table>' : '<p>עדיין אין פניות.</p>') +
        '<h2 style="margin:1.5rem 0 .6rem">פניות לפי שבוע (12 השבועות האחרונים)</h2><table class="tbl" id="weekly"><thead><tr><th>שבוע שמתחיל ב־</th><th>פניות</th></tr></thead><tbody>' + (s.weekly || []).slice().reverse().map(function (w) { return '<tr><td>' + dmy(w.week) + '</td><td>' + w.n + '</td></tr>'; }).join('') + '</tbody></table>';
      var rr = document.getElementById('rr');
      revenueReport(rr, '', '');
      document.getElementById('rrgo').onclick = function () { revenueReport(rr, document.getElementById('rrf').value, document.getElementById('rrt').value); };
    }).catch(fail);
  }

  /* ---------- requests: one place for a family's request, from the first call to the end ---------- */
  var rq = { status: '', topic: '', q: '', provider: '' }, rchip = 'all';
  var CHIPS = [['all', 'הכול'], ['new', 'חדשות'], ['handling', 'בטיפול'], ['family', 'ממתינות למשפחה'], ['sent', 'אצל נותן שירות'], ['failed', 'שליחה נכשלה'], ['closed', 'סגורות']];
  var CHIP = { all: function () { return true; }, new: isNew, handling: isHandling, family: isWaiting, sent: isAtProvider, failed: isFailed, closed: function (x) { return !!ENDED[x.status]; } };
  function requests() {
    var my = navSeq;
    view.innerHTML = H(FAMILY_ON ? 'פניות אחרות' : 'פניות') + (FAMILY_ON ? '<p class="ia-small">פניות שאינן מהשאלון המשפחתי. שירותי המשפחות נמצאים בתיק המשפחה.</p>' : '') +
      '<div class="chips" role="group" aria-label="סינון מהיר">' + CHIPS.map(function (c) { return '<button type="button" data-chip="' + c[0] + '" aria-pressed="' + (rchip === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      '<div class="panel row"><div><label for="fs">סטטוס</label><select id="fs"><option value="">הכול</option>' + Object.keys(STATUS).map(function (k) { return '<option value="' + k + '"' + (rq.status === k ? ' selected' : '') + '>' + STATUS[k] + '</option>'; }).join('') + '</select></div>' +
      '<div><label for="ft">תחום</label><select id="ft">' + topicOpts(rq.topic, 'הכול') + '</select></div><div><label for="fq">חיפוש שם/טלפון</label><input id="fq" type="search" value="' + esc(rq.q) + '"></div><div><label for="fp">נותן שירות</label><select id="fp"><option value="">הכול</option><option value="none"' + (rq.provider === 'none' ? ' selected' : '') + '>בלי נותן שירות</option></select></div><div><button class="btn" id="fgo">סינון</button></div></div><div id="rlist" class="scroll"></div>';
    orNull(api('GET', '/professionals')).then(function (r) {
      if (my !== navSeq || !r) return;
      var sel = document.getElementById('fp');
      r.professionals.forEach(function (p) { var o = document.createElement('option'); o.value = p.id; o.textContent = p.name; o.selected = rq.provider === String(p.id); sel.appendChild(o); });
    });
    document.getElementById('fgo').onclick = function () { rq = { status: fs.value, topic: ft.value, q: fq.value, provider: document.getElementById('fp').value }; load(); };
    [].forEach.call(view.querySelectorAll('[data-chip]'), function (b) { b.onclick = function () { rchip = b.dataset.chip; [].forEach.call(view.querySelectorAll('[data-chip]'), function (o) { o.setAttribute('aria-pressed', String(o === b)); }); load(); }; });
    function load() {
      var qs = Object.keys(rq).filter(function (k) { return rq[k]; }).map(function (k) { return k + '=' + encodeURIComponent(rq[k]); }).join('&');
      Promise.all([api('GET', '/requests' + (qs ? '?' + qs : '')), orNull(api('GET', '/referrals'))]).then(function (a) {
        if (my !== navSeq) return;
        var flags = refFlags(a[1] && a[1].referrals), of = function (x) { return flags[x.id] || {}; };
        var rows = a[0].requests.filter(function (x) { return CHIP[rchip](x, of(x)) && (!FAMILY_ON || x.topic !== 'family' || rq.topic === 'family'); });
        document.getElementById('rlist').innerHTML = rows.length ?
          '<table class="tbl req"><thead><tr><th>#</th><th>שם</th><th>טלפון</th><th>תחום</th><th>תוצאה</th><th>סטטוס</th><th>שיוך</th><th>אחראי</th><th>תאריך</th><th>הצעד הבא</th></tr></thead><tbody>' + rows.map(function (x) {
            return '<tr class="click" tabindex="0" data-id="' + x.id + '"><td>' + x.id + '</td><td>' + esc(x.name) + (x.applicant_requests > 1 ? ' <span class="pill">' + x.applicant_requests + ' בקשות</span>' : '') + (x.other_contact ? ' <span class="pill ref-held other-contact">פרטים אחרים בפנייה</span>' : '') + '</td><td dir="ltr">' + esc(x.phone) + '</td><td>' + esc(topicNames[x.topic] || x.topic) + '</td><td>' + ({ found: 'זוהה נושא', insufficient: 'חסר מידע', none: 'לא זוהה' }[x.outcome]) + '</td><td><span class="pill ' + x.status + '">' + STATUS[x.status] + '</span>' + (isFailed(x, of(x)) ? ' <span class="pill ref-failed">' + BAD_PILL[of(x).bad] + '</span>' : '') + '</td><td>' + (x.service_name || x.provider_name ? esc(x.service_name || '') + (x.provider_name ? '<br><small>' + esc(x.provider_name) + (x.handed_off ? ' · הועבר' : '') + '</small>' : '') : '<small>לא שויך</small>') + '</td><td>' + esc(x.assignee || '') + '</td><td>' + fdate(x.created_at) + '</td><td class="next">' + nextStep(x, of(x)) + (ENDED[x.status] ? '' : '<br><small class="wait">' + waitText(x) + '</small>' + (isLate(x) ? ' ' + pill('מעל 2 ימי עסקים', 'late') : '')) + '</td></tr>';
          }).join('') + '</tbody></table>' : '<p class="panel">אין פניות שמתאימות לסינון.</p>';
        [].forEach.call(document.querySelectorAll('tr.click'), function (tr) { tr.onclick = function () { detail(tr.dataset.id, load); }; tr.onkeydown = function (e) { if (e.key === 'Enter') detail(tr.dataset.id, load); }; });
      }).catch(fail);
    }
    load();
  }

  /* ---------- hand-off of a request to a provider (manual: a message to copy; nothing is sent from here) ---------- */
  function handoffOut(msg) {
    return '<p><b>ההעברה נרשמה.</b> העתיקו את ההודעה ושלחו אותה לנותן השירות בעצמכם.</p><textarea id="homsg" readonly rows="10" style="width:100%" aria-label="הודעה לנותן השירות">' + esc(msg) + '</textarea><p><button class="btn sec" id="hocopy">העתקה</button></p>';
  }
  function wireHandoff(dr, id, showing) {
    var area = dr.querySelector('#hoarea');
    var b = area.querySelector('#hocopy');
    if (showing && b) {
      b.onclick = function () {
        var t = area.querySelector('#homsg'); t.select();
        (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(function () { toast('ההודעה הועתקה'); }, function () { try { document.execCommand('copy'); toast('ההודעה הועתקה'); } catch (e) { toast('סמנו והעתיקו ידנית'); } });
      };
    }
    var chk = dr.querySelector('#hocheck'); if (!chk) return;
    chk.onclick = function () {
      api('GET', '/requests/' + id + '/handoff').then(function (h) {
        if (!h.ready) { area.innerHTML = '<p class="warn">עדיין אי אפשר להעביר:</p><ul>' + h.missing.map(function (m) { return '<li>' + esc(m.text) + '</li>'; }).join('') + '</ul>'; return; }
        area.innerHTML = '<p>העברה אל <b>' + esc(h.provider) + '</b> עבור השירות <b>' + esc(h.service) + '</b>.</p><label class="chk"><input type="checkbox" id="hoc"> אישרתי עם המשפחה שהיא מסכימה במפורש להעברת פרטי הקשר שלה אל נותן השירות הזה</label><p><button class="btn" id="hogo">יצירת ההודעה ורישום ההעברה</button></p>';
        area.querySelector('#hogo').onclick = function () {
          if (!area.querySelector('#hoc').checked) { toast('יש לאשר את הסכמת המשפחה'); return; }
          api('POST', '/requests/' + id + '/handoff', { consent_confirmed: true, professional_id: h.professional_id, service_id: h.service_id }).then(function (o) { pendingHandoff = { id: id, message: o.message }; dr.remove(); detail(id); }).catch(fail);
        };
      }).catch(fail);
    };
  }

  /* ---------- income per service and provider (approved entries only) ---------- */
  function revenueReport(box, from, to) {
    var qs = (from ? '?from=' + encodeURIComponent(from) + (to ? '&to=' + encodeURIComponent(to) : '') : (to ? '?to=' + encodeURIComponent(to) : ''));
    api('GET', '/revenue-report' + qs).then(function (r) {
      var tbl = function (title, rows) {
        return '<h3 style="margin:1rem 0 .4rem">' + title + '</h3>' + (rows.length ? '<div class="scroll"><table class="tbl"><thead><tr><th>שם</th><th>בקשות</th><th>הכנסות מאושרות</th><th>עלויות</th><th>רווח</th><th>ממתין לאישור</th></tr></thead><tbody>' +
          rows.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + x.requests + '</td><td>' + money(x.approved_revenue) + '</td><td>' + money(x.approved_cost) + '</td><td>' + money(x.approved_profit) + '</td><td>' + money(x.pending_revenue) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p>אין הכנסות רשומות בטווח הזה.</p>');
      };
      box.querySelector('#rrbody').innerHTML = '<p class="ia-small">סה״כ בטווח: הכנסות מאושרות ' + money(r.total.approved_revenue) + ', עלויות ' + money(r.total.approved_cost) + ', רווח ' + money(r.total.approved_profit) + (r.total.pending_revenue ? ' · ממתין לאישור ' + money(r.total.pending_revenue) : '') + '</p>' + tbl('לפי שירות', r.byService) + tbl('לפי נותן שירות', r.byProvider);
    }).catch(fail);
  }

  var moreOpenFor = null;   // "more details" stays open when the same request is drawn again after a save
  // 1.1 item 16: the other requests of the same family (the same phone number). Each one is followed on its own; this only shows them together.
  function familyBlock(list) {
    if (!list || !list.length) return '';
    return '<div class="panel" id="family"><h3>בקשות נוספות של המשפחה</h3><p class="ia-small">לפי אותו מספר טלפון. כל בקשה מטופלת בנפרד.</p><ul>' + list.map(function (s) {
      return '<li><button type="button" class="btn mini sec" data-sib="' + esc(s.id) + '">פנייה ' + esc(s.id) + '</button> ' + esc(s.service_name || 'בלי שירות') + (s.provider_name ? ' · ' + esc(s.provider_name) : '') + ' · ' + esc(STATUS[s.status] || s.status) +
        (s.referral_status ? ' · שליחה: ' + esc(REF_STATUS[s.referral_status] || s.referral_status) : '') + ' · ' + fdate(s.created_at) + '</li>';
    }).join('') + '</ul></div>';
  }

  function detail(id, done) {
    return Promise.all([api('GET', '/requests/' + id), api('GET', '/services'), api('GET', '/professionals'), orNull(api('GET', '/referrals/request/' + id))]).then(function (a) {
      var d = a[0], r = d.request;
      // the five steps of a request; where it stands is read from what is already known, nothing new is stored
      var flags = refFlags(a[3] && a[3].referrals)[r.id] || {};
      var seen = { status: r.status, handed_off: d.notes.some(function (n) { return /^הועבר ל.+, ידנית\./.test(n.body); }), provider_name: r.professional_id ? 'yes' : '' };
      var failedSend = isFailed(seen, flags);
      var at = ENDED[r.status] ? 6 : failedSend ? 4 : r.status === 'new' ? 2 : !r.professional_id ? 3 : !isAtProvider(seen, flags) ? 4 : 5;
      var step = function (n, title, body) {
        var passed = n < at, here = n === at;
        return '<li class="' + (passed ? 'isdone' : here ? (failedSend ? 'problem' : 'now') : '') + '"' + (here ? ' aria-current="step"' : '') + '><h2 class="step-h"><span class="stepn" aria-hidden="true">' + (passed ? '✓' : n) + '</span>' + title + (here ? ' ' + pill('כאן אתם', 'new') : '') + '</h2>' + body + '</li>';
      };
      var dr = document.createElement('div'); dr.className = 'drawer'; dr.setAttribute('role', 'dialog'); dr.setAttribute('aria-modal', 'true'); dr.setAttribute('aria-label', 'פרטי פנייה');
      dr.innerHTML = '<div><div class="view-h"><h1>פנייה ' + r.id + '</h1><button class="btn sec" id="x">סגירה</button></div>' +
        (r.contact_warning ? '<p class="warn" id="contactwarn" role="alert">' + esc(r.contact_warning) + ' אל תתקנו את הרשומה לפי הפנייה הזו: התיקון משנה את כל הפניות של מספר הטלפון.</p>' : '') +
        '<p><strong>' + esc(r.name) + '</strong> · <span dir="ltr">' + esc(r.phone) + '</span>' + (r.email ? ' · <span dir="ltr">' + esc(r.email) + '</span>' : '') + '<br>' + esc(topicNames[r.topic] || r.topic) + ' · גרסת שאלון ' + esc(r.questionnaire_ver) + ' · ' + fdate(r.created_at) + '</p>' +
        '<p>' + pill(STATUS[r.status], r.status) + (failedSend ? ' ' + pill(BAD_PILL[flags.bad], 'ref-failed') : '') + '</p>' +
        familyBlock(r.siblings) +
        '<ol class="tpath">' +
        step(1, 'מה המשפחה ביקשה',
        '<h3>ממצאים והפניה מוצעת</h3>' + (r.findingDetails && r.findingDetails.length ? '<ul>' + r.findingDetails.map(function (d) { return '<li>' + (d.tierLabel ? '<span class="pill">' + esc(d.tierLabel) + '</span> ' : '') + (d.subjectLabel ? '<span class="pill">עבור: ' + esc(d.subjectLabel) + '</span> ' : '') + '<b>' + esc(d.title) + '</b>' + (d.unverified ? ' <span class="pill">כלל לא מאומת</span>' : '') + (d.refer ? '<br><small>הפניה: ' + esc(d.refer) + '</small>' : '') + (d.serviceTag ? ' <span class="pill">' + esc(d.serviceTag) + '</span>' : '') + '</li>'; }).join('') + '</ul>' : (r.findingTitles.length ? '<ul>' + r.findingTitles.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '<p>אין.</p>')) +
        '<details class="answers"><summary>כל התשובות בשאלון</summary>' + r.readable.map(function (x) { return '<div class="qa"><b>' + esc(x.question) + '</b>' + esc(x.answer) + '</div>'; }).join('') + '</details>') +
        step(2, 'קשר עם המשפחה',
        '<div class="row"><div><label for="ds">סטטוס</label><select id="ds">' + Object.keys(STATUS).filter(function (k) { return k !== 'closed' || r.status === 'closed'; }).map(function (k) { return '<option value="' + k + '"' + (r.status === k ? ' selected' : '') + '>' + STATUS[k] + '</option>'; }).join('') + '</select></div>' +
        '<div id="dreasonw"' + (CLOSING[r.status] ? '' : ' hidden') + '><label for="dreason">סיבה (חובה)</label><input id="dreason" type="text" maxlength="300" list="dreasons" value="' + esc(r.closure_reason || '') + '"><datalist id="dreasons"></datalist></div>' +
        '<div><label for="da">אחראי</label><input id="da" type="text" value="' + esc(r.assignee || '') + '"></div>' + '</div>' +
        '<p><button class="btn" id="dsave">שמירה</button></p>' +
        '<h3>הערות</h3>' + d.notes.map(function (n) { return '<div class="note-i"><small>' + esc(n.author) + ' · ' + fdate(n.created_at) + '</small><br>' + esc(n.body) + '</div>'; }).join('') +
        '<textarea id="nb" aria-label="הערה חדשה"></textarea><p><button class="btn sec" id="nadd" style="margin-top:.5rem">הוספת הערה</button></p>') +
        step(3, 'נותן שירות',
        '<div class="row">' +
        '<div><label for="dv">שירות</label><select id="dv"><option value="">—</option>' + a[1].services.map(function (s) { return '<option value="' + s.id + '"' + (String(r.service_id) === String(s.id) ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select></div>' +
        '<div><label for="dp">בעל מקצוע</label><select id="dp"><option value="">—</option>' + a[2].professionals.map(function (s) { return '<option value="' + s.id + '"' + (String(r.professional_id) === String(s.id) ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select></div></div>' +
        '<p><button class="btn sec dsave">שמירה</button></p>') +
        step(4, 'העברה לנותן שירות',
        '<h3>העברה ידנית</h3><div id="hoarea" class="panel">' + (pendingHandoff && String(pendingHandoff.id) === String(id) ? handoffOut(pendingHandoff.message) : '<p class="ia-small">ההעברה נעשית ידנית: המערכת מכינה הודעה, ואתם שולחים אותה. לא נשלח דבר מכאן.</p><button class="btn sec" id="hocheck">בדיקה והכנת העברה</button>') + '</div>' +
        '<h3>השליחה האוטומטית</h3><div id="refarea" class="panel"><p class="ia-small">טוען…</p></div>') +
        step(5, 'סיום',
        (ENDED[r.status] ? '' : '<p><button type="button" class="btn sec" id="ddone">סימון כהושלמה</button> <button type="button" class="btn sec" id="dcancel">ביטול או לא רלוונטי</button></p>') +
        '<h3>סכום שנחסך או הושג</h3>' + outcomeBlock(d.outcome, r.status)) +
        '</ol>' +
        '<details class="extra" id="dmore"' + (String(moreOpenFor) === String(id) ? ' open' : '') + '><summary>פרטים נוספים: הסכמות, הכנסות, ייצוא ותיקון פרטים</summary>' +
        '<h3>הסכמות</h3>' + d.consents.map(function (c) { return '<div class="qa">' + (c.kind === 'contact' ? 'חזרה בנושא הבדיקה' : 'תוכן שיווקי') + ': <b style="display:inline">' + (c.granted ? 'אושר' : 'לא אושר') + '</b> · ' + fdate(c.created_at) + ' · ' + esc(c.text_version) + '</div>'; }).join('') +
        '<h3>הכנסות</h3>' + d.revenues.map(function (v) { return '<div class="qa">' + money(v.amount) + ' (עלות ' + money(v.cost) + ') · ' + ({ pending: 'ממתין לאישור', approved: 'מאושר', rejected: 'נדחה' }[v.status]) + (v.status === 'pending' ? ' <button class="btn mini sec" data-rv="' + v.id + '" data-s="approved">אישור</button> <button class="btn mini sec" data-rv="' + v.id + '" data-s="rejected">דחייה</button>' : '') + '</div>'; }).join('') +
        '<div class="row"><div><label for="ra">סכום (₪)</label><input id="ra" type="number" min="0" step="0.01"></div><div><label for="rc">עלות (₪)</label><input id="rc" type="number" min="0" step="0.01"></div><div><button class="btn sec" id="radd">הוספת הכנסה</button></div></div>' +
        '<h3>עיון ותיקון פרטים</h3><p><button class="btn sec" id="aexp">ייצוא נתוני הפונה (JSON)</button> <button class="btn sec" id="aedit" aria-expanded="false" aria-controls="afix">תיקון פרטים</button></p>' +
        '<form id="afix" hidden class="panel row" novalidate><div><label for="an">שם</label><input id="an" type="text" value="' + esc(r.name) + '"></div><div><label for="ap">טלפון</label><input id="ap" type="tel" dir="ltr" value="' + esc(r.phone) + '"></div><div><label for="ae">דוא״ל</label><input id="ae" type="email" dir="ltr" value="' + esc(r.email || '') + '"></div><div><button class="btn" id="asave">שמירת התיקון</button></div></form>' +
        '</details>' +
        '</div>';
      document.body.appendChild(dr);
      var close = function () { dr.remove(); if (done) done(); };
      dr.querySelector('#x').focus(); dr.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
      dr.querySelector('#x').onclick = close;
      Array.prototype.forEach.call(dr.querySelectorAll('[data-sib]'), function (b) { b.onclick = function () { dr.remove(); detail(b.dataset.sib, done); }; });
      var act = function (p) { return p.then(function () { toast('נשמר'); close(); detail(id, done); }).catch(fail); };
      var save = function () {
        var toDone = dr.querySelector('#ds').value === 'done' && r.status !== 'done';
        var closing = !!CLOSING[dr.querySelector('#ds').value], reasonEl = dr.querySelector('#dreason');
        if (closing && !reasonEl.value.trim()) { toast('יש לכתוב סיבה'); reasonEl.focus(); return; }
        var p = api('PATCH', '/requests/' + id, { status: dr.querySelector('#ds').value, reason: closing ? reasonEl.value : undefined, assignee: dr.querySelector('#da').value, service_id: dr.querySelector('#dv').value, professional_id: dr.querySelector('#dp').value });
        if (!toDone) { act(p); return; }
        var dialogNeeded = d.outcome.any === 0; // a request that already has recorded amounts never gets a dialog: nothing recorded is overwritten or hidden
        // Marked completed: the status is already saved. The dialog records the outcome (or "nothing to count"); cancelling it leaves the status as it is.
        p.then(function () {
          toast('נשמר'); close();
          return detail(id, done).then(function () { if (dialogNeeded) amountDialog({ requestId: id, current: null, fromDone: true, onSaved: function () { [].forEach.call(document.querySelectorAll('.drawer'), function (x) { x.remove(); }); detail(id, done); } }); });
        }).catch(fail);
      };
      [].forEach.call(dr.querySelectorAll('#dsave, .dsave'), function (b) { b.onclick = save; });
      dr.querySelector('#dmore').ontoggle = function () { moreOpenFor = this.open ? id : null; };
      var dsSel = dr.querySelector('#ds'), reasonW = dr.querySelector('#dreasonw'), reasonDl = dr.querySelector('#dreasons');
      var syncReason = function () { var k = dsSel.value; reasonW.hidden = !CLOSING[k]; reasonDl.innerHTML = (CLOSING[k] || []).map(function (t) { return '<option value="' + esc(t) + '">'; }).join(''); };
      dsSel.onchange = syncReason; syncReason();
      var ddone = dr.querySelector('#ddone'); if (ddone) ddone.onclick = function () { dsSel.value = 'done'; syncReason(); save(); };
      var dcancel = dr.querySelector('#dcancel'); if (dcancel) dcancel.onclick = function () { dsSel.value = 'cancelled'; syncReason(); var why = dr.querySelector('#dreason'); why.scrollIntoView({ block: 'center' }); why.focus(); toast('בחרו סטטוס וכתבו סיבה, ואז שמירה'); };
      wireHandoff(dr, id, pendingHandoff && String(pendingHandoff.id) === String(id));
      wireReferral(dr, id, a[3]);
      if (pendingHandoff && String(pendingHandoff.id) === String(id)) pendingHandoff = null;
      dr.querySelector('#aexp').onclick = function () {
        api('GET', '/applicants/' + r.applicant_id + '/export').then(function (j) {
          var url = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' }));
          var a = document.createElement('a'); a.href = url; a.download = 'applicant-' + r.applicant_id + '.json'; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 2000); toast(j.warnings && j.warnings.length ? j.warnings[0] : 'הקובץ ירד. הייצוא נרשם ביומן');
        }).catch(fail);
      };
      dr.querySelector('#aedit').onclick = function () { var f = dr.querySelector('#afix'); f.hidden = !f.hidden; this.setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) dr.querySelector('#an').focus(); };
      dr.querySelector('#afix').onsubmit = function (e) { e.preventDefault(); act(api('PATCH', '/applicants/' + r.applicant_id, { name: dr.querySelector('#an').value, phone: dr.querySelector('#ap').value, email: dr.querySelector('#ae').value })); };
      dr.querySelector('#nadd').onclick = function () { var v = dr.querySelector('#nb').value.trim(); if (v) act(api('POST', '/requests/' + id + '/notes', { body: v })); };
      dr.querySelector('#radd').onclick = function () { var a = dr.querySelector('#ra').value; if (a !== '') act(api('POST', '/requests/' + id + '/revenues', { amount: a, cost: dr.querySelector('#rc').value || 0 })); };
      var refresh = function () { dr.remove(); detail(id, done); };
      var oedit = dr.querySelector('#oedit'); if (oedit) oedit.onclick = function () { amountDialog({ requestId: id, current: d.outcome.count === 1 ? d.outcome.amount : null, onSaved: refresh }); };
      var orem = dr.querySelector('#orem'); if (orem) orem.onclick = function () { if (twice(orem, d.outcome.count > 1 ? 'לחיצה נוספת מסירה את כל הסכומים של הטיפול' : 'לחיצה נוספת מסירה את הסכום מהמונה')) api('POST', '/requests/' + id + '/outcome/remove', {}).then(function () { toast('הסכום הוסר'); refresh(); }).catch(fail); };
      [].forEach.call(dr.querySelectorAll('[data-rv]'), function (b) { b.onclick = function () { act(api('POST', '/revenues/' + b.dataset.rv + '/decide', { status: b.dataset.s })); }; });
    }).catch(fail);
  }

  /* ---------- generic simple CRUD tables ---------- */
  function services() {
    api('GET', '/services').then(function (r) {
      view.innerHTML = H('קטלוג שירותים') +
        '<form class="panel row" id="sf"><div><label for="sn">שם שירות</label><input id="sn" type="text" required></div><div><label for="st">תחום</label><select id="st">' + topicOpts('', 'כללי') + '</select></div><div><label for="sd">תיאור</label><input id="sd" type="text"></div><div><button class="btn">הוספה</button></div></form>' +
        '<div class="scroll"><table class="tbl"><thead><tr><th>שם</th><th>תחום</th><th>תיאור</th><th>פעיל</th><th></th></tr></thead><tbody>' + r.services.map(function (s) {
          return '<tr><td>' + esc(s.name) + '</td><td>' + esc(topicNames[s.topic] || '') + '</td><td>' + esc(s.description || '') + '</td><td>' + (s.active ? 'כן' : 'לא') + '</td><td><button class="btn mini sec" data-t="' + s.id + '" data-a="' + (s.active ? 0 : 1) + '">' + (s.active ? 'השבתה' : 'הפעלה') + '</button></td></tr>';
        }).join('') + '</tbody></table></div>';
      document.getElementById('sf').onsubmit = function (e) { e.preventDefault(); api('POST', '/services', { name: sn.value, topic: st.value, description: sd.value }).then(function () { toast('נוסף'); services(); }).catch(fail); };
      [].forEach.call(view.querySelectorAll('[data-t]'), function (b) { b.onclick = function () { var s = r.services.filter(function (x) { return String(x.id) === b.dataset.t; })[0]; api('PATCH', '/services/' + s.id, { name: s.name, topic: s.topic, description: s.description, active: b.dataset.a === '1' }).then(services).catch(fail); }; });
    }).catch(fail);
  }

  // the agreement of a provider: from the provider list (per service) when it exists, else the older single status
  function agreementCell(p) {
    var a = p.agreements; if (!a) return AGR[p.agreement_status];
    if (a.total === 1) return a.signed ? 'חתום (שירות אחד)' : a.draft ? 'בטיוטה (שירות אחד)' : 'עדיין לא נדון (שירות אחד)';
    if (a.signed === a.total) return 'חתום בכל ' + a.total + ' השירותים';
    if (a.signed > 0) return 'חתום ב־' + a.signed + ' מתוך ' + a.total + ' שירותים' + (a.draft ? ', ' + a.draft + ' בטיוטה' : '');
    if (a.draft > 0) return 'בטיוטה ב־' + a.draft + ' מתוך ' + a.total + ' שירותים';
    return 'עדיין לא נדון';
  }
  /* ---------- automatic referral of requests to providers (3.12): follow-up, the immediate stop, retry. Nothing here sends on its own. ---------- */
  var REF_STATUS = { pending: 'ממתינה', sending: 'בשליחה', sent: 'נמסרה לשירות הדואר', sunk: 'נשמרה בתיבת בדיקות (לא נשלחה לספק)', failed: 'נכשלה, לא נשלחה', unconfirmed: 'לא אושרה: ייתכן שנמסרה', held: 'מוחזקת, לא נשלחה' };
  var REF_MODE = { live: 'שליחה אמיתית פעילה', sink: 'מצב בדיקה: תיבת בדיקות בלבד, שום הודעה לא נשלחת לספק', blocked: 'חסומה: אף הודעה לא תישלח' };
  var REF_REASON = { all_conditions_met: 'כל התנאים לשליחה אמיתית מתקיימים', non_production: 'סביבת בדיקות', unknown_mail_mode: 'מצב הדואר אינו מוגדר נכון', production_database_from_non_production_host: 'כתובת שאינה ייצור מול מסד הייצור', test_context_on_production: 'הקשר בדיקה או Preview', live_mode_not_enabled: 'שליחה אמיתית לא הופעלה בהגדרות האתר', stop_switch_closed: 'מתג העצירה סגור', smtp_not_configured: 'חשבון הדואר אינו מוגדר', production_host_without_production_database: 'כתובת ייצור מול מסד שאינו ייצור', no_sink_configured: 'לא הוגדרה תיבת בדיקות' };
  var REF_OFFER = { offer_unavailable: 'השירות או המחיר כבר אינם מוצעים, או שההתקשרות אינה פעילה', offer_ambiguous: 'למחיר מקושר יותר מנותן שירות פעיל אחד', provider_changed: 'נותן השירות או ההתקשרות השתנו מאז שהמשפחה אישרה', service_changed: 'השירות או המחיר המקושר השתנו מאז שהמשפחה אישרה', price_changed: 'המחיר השתנה מאז שהמשפחה אישרה', recipient_changed: 'כתובת הדוא״ל של נותן השירות השתנתה מאז שהפנייה התקבלה', topic_changed: 'תחום השירות השתנה', bad_recipient: 'אין לנותן השירות כתובת דוא״ל תקינה' };
  /* F3: the details on the applicant record are not the ones the family confirmed for this request (another name or e-mail on the same phone), or cannot be verified: held, nothing sent, handled by hand. A retry would always be refused, so there is no retry button. */
  var REF_CONTACT = { contact_changed: 'פרטי הפונה ברשומה (שם או דוא״ל) שונים מהפרטים שהפונה אישר להעברה בפנייה הזו. נדרש טיפול ידני מול הפונה ונותן השירות', contact_unverified: 'אי אפשר לאמת שפרטי הפונה ברשומה הם אלה שאושרו להעברה. נדרש טיפול ידני', salt_missing: 'מפתח הגיבוב אינו מוגדר, ולכן אי אפשר לאמת את פרטי הפונה', salt_changed: 'מפתח הגיבוב הוחלף מאז שהפנייה התקבלה, ולכן אי אפשר לאמת את פרטי הפונה. נדרש טיפול ידני' };
  function refErr(code) { if (!code) return ''; if (code === 'record_failed_after_send') return 'ההודעה נמסרה לשירות הדואר אך רישום המצב נכשל. אין לשלוח שוב'; var m = /^mail_blocked:(.+)$/.exec(code), o = /^offer_changed:(.+)$/.exec(code); return m ? 'לא נשלחה: ' + (REF_REASON[m[1]] || m[1]) : o ? 'לא נשלחה: ' + (REF_OFFER[o[1]] || o[1]) : REF_CONTACT[code] ? 'לא נשלחה: ' + REF_CONTACT[code] : code; }
  function refRow(x, withReq) {
    var can = (x.status === 'failed' || x.status === 'unconfirmed' || x.status === 'held' || x.stale) && x.attempts < x.max_attempts && !REF_CONTACT[x.last_error];
    return '<tr><td>' + (withReq ? '<button class="btn mini sec" data-open="' + x.request_id + '">' + x.request_id + '</button>' : x.request_id) + '</td><td>' + esc(x.service) + '</td><td>' + esc(x.provider) + (x.recipient ? '<br><small class="recip" dir="ltr">' + esc(x.recipient) + '</small>' : '') + '</td>' +
      '<td><span class="pill ref-' + esc(x.status) + '">' + esc(REF_STATUS[x.status] || x.status) + '</span>' + (x.stale ? ' <small>(תקועה)</small>' : '') + (x.status === 'held' && x.maybe_delivered ? ' <small>(ייתכן שכבר נמסרה)</small>' : '') + '</td><td>' + x.attempts + ' מתוך ' + x.max_attempts + '</td>' +
      '<td>' + fdate2(x.sent_at || x.last_attempt_at || x.created_at) + '</td><td>' + esc(refErr(x.last_error)) + '</td>' +
      '<td>' + (can ? '<button class="btn mini" data-retry="' + x.request_id + '/' + x.service_id + '"' + (x.stale ? ' data-stale="1"' : '') + (x.needs_confirm ? ' data-confirm="' + esc(x.subject) + '"' : '') + (x.needs_family ? ' data-family="1"' : '') + '>ניסיון נוסף</button>' : '') + '</td></tr>';
  }
  function wireRetry(root, after) {
    [].forEach.call(root.querySelectorAll('button[data-retry]'), function (b) {
      b.onclick = function () {
        var sure = b.dataset.confirm;   // the earlier message may have arrived: a second one goes out only after a person looked in the sent mail
        var old = b.dataset.family === '1';   // more than 14 days since the family agreed: the family is asked first (the lawyer's approval)
        // each question is one more click on the same button, in words (no browser dialog): first the sent mail is checked, then the family was asked
        if (sure && b.dataset.st !== 'mail' && b.dataset.st !== 'family') { b.dataset.st = 'mail'; b.textContent = 'בדקתי ב״נשלחו״ שאין הודעה בנושא "' + sure + '". לשלוח שוב'; return; }
        if (old && b.dataset.st !== 'family') { b.dataset.st = 'family'; b.textContent = 'עברו יותר מ־14 ימים. פנינו למשפחה והיא מעוניינת. לשלוח'; return; }
        b.disabled = true; api('POST', '/referrals/' + b.dataset.retry + '/retry', { allow_stale: b.dataset.stale === '1', confirm_resend: !!sure, family_contacted: old }).then(function (o) { toast('הניסיון בוצע: ' + (REF_STATUS[o.referral.status] || o.referral.status)); after(); }).catch(function (e) { b.disabled = false; fail(e); }); };
    });
  }
  function referrals() {
    api('GET', '/referrals').then(function (r) {
      var c = r.counts, mode = r.mail.mode, on = r.enabled === true;
      view.innerHTML = H('הפניות לספקים') +
        '<section class="panel" id="refstate"><p><b>מצב השליחה האוטומטית:</b> <span class="pill ref-' + (on ? 'sent' : 'failed') + '">' + (on ? 'פתוחה' : 'עצורה') + '</span></p>' +
        '<p class="ia-small">הפניה אוטומטית: משפחה בוחרת שירות ומאשרת בטופס את העברת הפרטים אל נותן השירות המסוים, וההודעה נשלחת אליו בדוא״ל בלי אישור מנהל. עצירה סוגרת את ההצעה באתר מיד ומחזיקה פניות שטרם נשלחו.</p>' +
        '<p><b>מה ייעשה עם הודעה כאן:</b> ' + esc(REF_MODE[mode] || mode) + ' (' + esc(REF_REASON[r.mail.reason] || r.mail.reason) + ')' + (r.mail.sink_messages != null ? ' · בתיבת הבדיקות: ' + r.mail.sink_messages : '') + '</p>' +
        (on ? '<p><button class="btn" id="refstop">עצירה מיידית של שליחת פניות לספקים</button></p>' : '<p><label class="chk"><input type="checkbox" id="refok"> נוסח ההסכמה להעברה אוטומטית אושר משפטית ואני מפעיל/ה את השליחה</label></p><p><button class="btn sec" id="refgo">הפעלת שליחת פניות לספקים</button></p>') + '</section>' +
        '<p class="ia-small">ממתינות ' + (c.pending + c.sending) + ' · נמסרו לשירות הדואר ' + c.sent + ' · נשמרו בתיבת בדיקות ' + c.sunk + ' · נכשלו ' + c.failed + ' · לא אושרו ' + c.unconfirmed + ' · מוחזקות ' + c.held + '</p>' +
        (r.referrals.length ? '<div class="scroll"><table class="tbl" id="reftbl"><thead><tr><th>בקשה</th><th>שירות</th><th>נותן שירות ונמען מיועד</th><th>מצב</th><th>ניסיונות</th><th>מתי</th><th>הערה</th><th></th></tr></thead><tbody>' + r.referrals.map(function (x) { return refRow(x, true); }).join('') + '</tbody></table></div>' : '<p class="panel">עדיין לא הועברה אף פנייה.</p>');
      var stop = document.getElementById('refstop'); if (stop) stop.onclick = function () { stopSending(stop, referrals); };
      var go1 = document.getElementById('refgo'); if (go1) go1.onclick = function () { if (!document.getElementById('refok').checked) { toast('יש לאשר את תיבת הסימון'); return; } api('PUT', '/referrals/switch', { enabled: true }).then(function () { toast('השליחה הופעלה'); referrals(); }).catch(fail); };
      [].forEach.call(view.querySelectorAll('button[data-open]'), function (b) { b.onclick = function () { detail(b.dataset.open); }; });
      wireRetry(view, referrals);
    }).catch(fail);
  }
  function wireReferral(dr, id, known) {
    var area = dr.querySelector('#refarea'); if (!area) return;
    (known ? Promise.resolve(known) : api('GET', '/referrals/request/' + id)).then(function (o) {
      if (!o.referrals.length) { area.innerHTML = '<p class="ia-small">אין הפנייה אוטומטית לבקשה הזו (ההעברה, אם נדרשת, ידנית).</p>'; return; }
      area.innerHTML = '<div class="scroll"><table class="tbl"><thead><tr><th>בקשה</th><th>שירות</th><th>נותן שירות ונמען מיועד</th><th>מצב</th><th>ניסיונות</th><th>מתי</th><th>הערה</th><th></th></tr></thead><tbody>' + o.referrals.map(function (x) { return refRow(x, false); }).join('') + '</tbody></table></div>' +
        '<p class="ia-small">הסכמה: נוסח ' + esc(o.referrals[0].consent_version) + ', ' + fdate(o.referrals[0].consent_at) + '. הועברו: ' + esc((o.referrals[0].fields_sent || []).join(', ')) + '. לא הועברו מספר זהות, מסמכים ותשובות מלאות.</p>';
      wireRetry(area, function () { dr.remove(); detail(id); });
    }).catch(function () { area.innerHTML = '<p class="ia-small">לא ניתן לטעון את מצב ההפנייה.</p>'; });
  }

  function pros() {
    api('GET', '/professionals').then(function (r) {
      view.innerHTML = H('בעלי מקצוע') + '<p class="warn">ההפניה האוטומטית של בקשות לנותני שירות פועלת רק כשהמתג במסך ״פניות ← הפניות לספקים״ פתוח, ורק לנותן שירות מופעל עם הסכם חתום. אחרת הניתוב ידני.</p>' +
        '<form class="panel row" id="pf"><div><label for="pn">שם</label><input id="pn" type="text" required></div><div><label for="pc">יצירת קשר</label><input id="pc" type="text"></div><div><label for="pt">תחומי התמחות</label><select id="pt" multiple size="4">' + topicOpts('') + '</select></div><div><label for="pa">סטטוס הסכם</label><select id="pa">' + Object.keys(AGR).map(function (k) { return '<option value="' + k + '">' + AGR[k] + '</option>'; }).join('') + '</select></div><div><button class="btn">הוספה</button></div></form>' +
        '<div class="scroll"><table class="tbl"><thead><tr><th>שם</th><th>קשר</th><th>תחומים</th><th>הסכם</th></tr></thead><tbody>' + r.professionals.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.contact || '') + '</td><td>' + (p.topics || []).map(function (t) { return esc(topicNames[t] || t); }).join(', ') + '</td><td>' + agreementCell(p) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      document.getElementById('pf').onsubmit = function (e) { e.preventDefault(); api('POST', '/professionals', { name: pn.value, contact: pc.value, topics: [].map.call(pt.selectedOptions, function (o) { return o.value; }), agreement_status: pa.value }).then(function () { toast('נוסף'); pros(); }).catch(fail); };
    }).catch(fail);
  }

  // Catalog screens (stage 5a, read only): everything they need from this file is handed over here; they only ever call api('GET', ...).
  function catalog() {
    if (!window.KaspchemCatalog) { view.innerHTML = H('קטלוג ספקים') + '<p class="panel">מסכי הקטלוג לא נטענו.</p>'; return; }
    window.KaspchemCatalog.open({ api: api, view: view, fail: fail, go: go,
      topicName: function (t) { return topicNames[t] || t || ''; },
      topics: function () { return Object.keys(topicNames).map(function (k) { return [k, topicNames[k]]; }); } });
  }

  function pricing() {
    Promise.all([api('GET', '/pricing'), api('GET', '/services')]).then(function (a) {
      var rows = a[0].pricing, sv = a[1].services;
      view.innerHTML = H('תמחור') + '<p class="warn">כל המחירים מוזנים ידנית על ידך. אין ערכי ברירת מחדל. מחיר מוצג לציבור רק אם אושר, סומן כציבורי, ויש ספק פעיל ומורשה לשירות (התקשרות פעילה שקשורה לשורה הזו), ועריכתו מבטלת את האישור.</p><p class="warn">עמלה על הפניה חסומה כברירת מחדל בכל התחומים. אפשר להזין עמלה רק לשירות שהתחום שלו הופעל בהגדרות (<code>private.compensation_topics</code>), ורק אחרי אישור משפטי בכתב לאותו תחום.</p>' +
        '<form class="panel row" id="xf"><div><label for="xl">תיאור</label><input id="xl" type="text" required></div><div><label for="xs">שירות</label><select id="xs"><option value="">—</option>' + sv.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') + '</select></div><div><label for="xp">מחיר ללקוח ₪</label><input id="xp" type="number" min="0" step="0.01"></div><div><label for="xc">עלות ₪</label><input id="xc" type="number" min="0" step="0.01"></div><div><label for="xm">עמלה ₪</label><input id="xm" type="number" min="0" step="0.01"></div><div><button class="btn">הוספה</button></div></form>' +
        '<div class="scroll"><table class="tbl"><thead><tr><th>תיאור</th><th>מחיר</th><th>עלות</th><th>עמלה</th><th>סטטוס</th><th></th></tr></thead><tbody>' + rows.map(function (p) {
          return '<tr><td>' + esc(p.label) + '</td><td>' + money(p.price) + '</td><td>' + money(p.cost) + '</td><td>' + money(p.commission) + '</td><td>' + (p.price == null ? '<small>מחיר לאחר בדיקה</small><br>' : '') + (p.public ? 'ציבורי<br><small>' + (p.shown_to_public ? 'מוצג למשפחות כששער הפניות פתוח' : 'לא יוצג למשפחות: אין ספק פעיל ומורשה לשירות') + '</small>' : p.approved ? 'מאושר, פנימי' : 'ממתין לאישור') + '</td><td>' +
            (!p.approved ? '<button class="btn mini sec" data-ap="' + p.id + '" data-pub="0" data-aa="' + (p.price == null ? 1 : 0) + '">' + (p.price == null ? 'אישור: מחיר לאחר בדיקה' : 'אישור פנימי') + '</button> <button class="btn mini" data-ap="' + p.id + '" data-pub="1" data-aa="' + (p.price == null ? 1 : 0) + '">' + (p.price == null ? 'אישור ופרסום: מחיר לאחר בדיקה' : 'אישור ופרסום') + '</button>' : (p.public ? '<button class="btn mini sec" data-un="' + p.id + '">הסרה מהציבור</button>' : '<button class="btn mini" data-ap="' + p.id + '" data-pub="1" data-aa="' + (p.price == null ? 1 : 0) + '">פרסום</button>')) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      document.getElementById('xf').onsubmit = function (e) { e.preventDefault(); api('POST', '/pricing', { label: xl.value, service_id: xs.value, price: xp.value, cost: xc.value, commission: xm.value }).then(function () { toast('נוסף. ממתין לאישור'); pricing(); }).catch(fail); };
      [].forEach.call(view.querySelectorAll('[data-ap]'), function (b) { b.onclick = function () { var aa = b.dataset.aa === '1'; if (b.dataset.pub !== '1' || twice(b, aa ? 'לחיצה נוספת: יוצג לציבור שהמחיר נקבע לאחר בדיקה' : 'לחיצה נוספת מציגה את המחיר לציבור')) api('POST', '/pricing/' + b.dataset.ap + '/approve', { public: b.dataset.pub === '1', after_assessment: aa }).then(pricing).catch(fail); }; });
      [].forEach.call(view.querySelectorAll('[data-un]'), function (b) { b.onclick = function () { api('POST', '/pricing/' + b.dataset.un + '/unpublish', {}).then(pricing).catch(fail); }; });
    }).catch(fail);
  }

  // The deep check (an advanced tool): a plain checklist. While anything is unmet the switch cannot be turned ON (the server refuses too); turning it OFF is always possible.
  function deep() {
    var my = navSeq;
    function deepPanel(rd, cur) {
      var on = cur['public.deep_enabled'] === true, items = rd.items.map(function (i) {
        return '<li class="' + (i.ok ? 'ok' : 'no') + '"><b aria-hidden="true">' + (i.ok ? '✓' : '✗') + '</b> ' + esc(i.label) + ' <span class="pill">' + (i.ok ? 'מתקיים' : 'לא מתקיים') + '</span>' +
          (!i.ok && i.detail && i.detail.length ? '<details><summary>' + i.detail.length + ' כללים</summary><ul>' + i.detail.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></details>' : '') + '</li>';
      }).join('');
      var blocked = !rd.ready && !on;
      return '<div class="panel" id="dp-panel"><h2 style="margin-bottom:.6rem">בדיקה מעמיקה</h2>' +
        (rd.ready ? '' : '<p class="warn" id="dp-notready"><strong>הבדיקה המעמיקה אינה מוכנה להפעלה.</strong> עד שכל התנאים מתקיימים אי אפשר להפעיל אותה לציבור.</p>') +
        '<ul class="dp-check" style="list-style:none;padding:0;margin:.4rem 0 .8rem;display:grid;gap:.35rem">' + items + '</ul>' +
        '<p>מצב המתג כעת: <strong id="dp-state">' + (on ? 'דלוק (מוצגת לציבור)' : 'כבוי') + '</strong></p>' +
        '<label style="display:flex;gap:.6rem;font-weight:700"><input type="checkbox" id="dpe"' + (on ? ' checked' : '') + (blocked ? ' disabled' : '') + '> להציג את הבדיקה המעמיקה לציבור</label></div>';
    }
    Promise.all([api('GET', '/settings'), api('GET', '/deep/readiness')]).then(function (res) {
      if (my !== navSeq) return;
      var r = res[0], rd = res[1];
      var cur = {}; r.settings.forEach(function (s) { cur[s.key] = s.value; });
      view.innerHTML = H('בדיקה מעמיקה') + deepPanel(rd, cur);
      document.getElementById('dpe').onchange = function (e) { if (e.target.checked && !e.target.dataset.ok) return confirmSwitch(e.target, 'להציג את הבדיקה המעמיקה לציבור ולקבל ממנה פניות?', function () { e.target.dataset.ok = '1'; e.target.dispatchEvent(new Event('change')); }); delete e.target.dataset.ok; api('PUT', '/settings', { key: 'public.deep_enabled', value: e.target.checked }).then(function () { var st = document.getElementById('dp-state'); if (st) st.textContent = e.target.checked ? 'דלוק (מוצגת לציבור)' : 'כבוי'; toast(e.target.checked ? 'הבדיקה המעמיקה מוצגת לציבור' : 'הבדיקה המעמיקה כבויה'); }).catch(function (er) { e.target.checked = !e.target.checked; fail(er); }); };
    }).catch(fail);
  }

  function settings() {
    var my = navSeq;
    Promise.all([api('GET', '/settings'), orNull(api('GET', '/referrals'))]).then(function (res) {
      if (my !== navSeq) return;
      var r = res[0], ref = res[1];
      var cur = {}; r.settings.forEach(function (s) { cur[s.key] = s.value; });
      var open = cur['public.legal_approved'] === true, sending = ref ? ref.enabled === true : null, multi = cur['public.multi_service_enabled'] === true;
      var gateText = function (on) { return on ? 'פתוחה' : 'סגורה'; };
      var gatePill = function (on) { var p = document.getElementById('set-gate'); if (p) { p.textContent = gateText(on); p.className = 'pill' + (on ? ' done' : ''); } };
      view.innerHTML = H('הגדרות') +
        '<div class="panel"><h2 class="set-h">קבלת פניות מהציבור <span class="pill' + (open ? ' done' : '') + '" id="set-gate">' + gateText(open) + '</span></h2><p class="warn">כל עוד זה כבוי, האתר מציג שאלונים ותוצאות אך אינו מקבל פניות. הפעילו רק לאחר שעורך דין אישר את מדיניות הפרטיות, תנאי השימוש ונוסח ההסכמות, והחלפתם את הטיוטות בדפים.</p><label style="display:flex;gap:.6rem;font-weight:700"><input type="checkbox" id="la"' + (open ? ' checked' : '') + '> הנוסחים המשפטיים אושרו, אפשר לקבל פניות</label></div>' +
        '<div class="panel" id="set-send"><h2 class="set-h">שליחה אוטומטית לנותני שירות ' + pill(sending === null ? 'לא ידוע' : sending ? 'פעילה' : 'כבויה', sending ? 'done' : '') + '</h2><p>כשהשליחה פעילה, פרטי משפחה שאישרה בטופס נשלחים בדוא״ל לנותן השירות שבחרה, בלי אישור ידני.</p><p>' + (sending ? '<button type="button" class="btn danger" id="s-stop">עצירה מיידית</button> ' : '') + '<button type="button" class="btn sec" data-go="referrals">למסך השליחה</button></p></div>' +
        '<div class="panel" id="set-multi"><h2 class="set-h">בחירת כמה שירותים יחד ' + pill(multi ? 'פעילה' : 'כבויה', multi ? 'done' : '') + '</h2><p>כשהיא פעילה, משפחה יכולה לסמן כמה שירותים. המשפחה מאשרת פעם אחת עבור כל מה שבחרה; לכל שירות נפתחת בקשה נפרדת, והפרטים עוברים רק לנותן השירות שלו.</p><p class="warn">היא פועלת רק כשגם קבלת הפניות והשליחה האוטומטית פתוחות.</p><label style="display:flex;gap:.6rem;font-weight:700"><input type="checkbox" id="ms"' + (multi ? ' checked' : '') + '> לאפשר בחירת כמה שירותים</label></div>' +
        '<div class="panel"><h2 style="margin-bottom:.6rem">פרטי הגוף המשפטי (רשות)</h2><p>טקסט חופשי שיוצג בעמוד הציבורי ובתחתיתו, למשל שם הגוף ומספר רישום. מלאו רק לאחר שהמבנה המשפטי אושר. ריק = לא מוצג דבר.</p><div class="row"><div><label for="od">פרטים להצגה</label><textarea id="od" maxlength="300">' + esc(cur['public.org_details'] || '') + '</textarea></div><div><button class="btn" id="ods">שמירה</button></div></div></div>' +
        '<details class="extra"><summary>מיתוג ומבנה</summary><p><strong>כספכם</strong> מוצג לציבור כארגון חסד, בשיתוף <strong>מצפן כלכלי</strong> כגוף המקצועי. הבדיקה הראשונית חינמית, ושירותי המשך עשויים להיות בתשלום לפי מחיר ותנאים שמוצגים מראש. לא נקבע באתר אם כספכם עמותה רשומה ומי הגוף שמקבל את התשלום, ולכן אין לציין זאת עד שיוכרע.</p></details>' +
        '<button type="button" class="tool" data-go="station"><strong>עמדה (חפ״ק)</strong><small>פתיחת העמדה, רשימת הכנה ומדריך להדפסה</small></button>' +
        '<button type="button" class="tool" data-go="system"><strong>מצב המערכת</strong><small>מה פתוח ומה מוגדר: כן או לא</small></button>' +
        '<button type="button" class="tool" data-go="advanced"><strong>כלים מתקדמים</strong><small>שאלונים, בדיקה מעמיקה, יומן שינויים ודברים שמשתמשים בהם לעיתים רחוקות</small></button>';
      wireGo(view);
      document.getElementById('la').onchange = function (e) { if (e.target.checked && !e.target.dataset.ok) return confirmSwitch(e.target, 'לאשר שהנוסחים המשפטיים אושרו ולפתוח לקבלת פניות?', function () { e.target.dataset.ok = '1'; e.target.dispatchEvent(new Event('change')); }); delete e.target.dataset.ok; api('PUT', '/settings', { key: 'public.legal_approved', value: e.target.checked }).then(function () { toast(e.target.checked ? 'האתר מקבל פניות' : 'קבלת פניות כבויה'); gatePill(e.target.checked); }).catch(function (er) { e.target.checked = !e.target.checked; fail(er); }); };
      var stop = document.getElementById('s-stop'); if (stop) stop.onclick = function () { stopSending(stop, settings); };
      document.getElementById('ms').onchange = function (e) { if (e.target.checked && !e.target.dataset.ok) return confirmSwitch(e.target, 'לאפשר למשפחות לבחור כמה שירותים יחד? אישור אחד של המשפחה יחול על כל מה שבחרה.', function () { e.target.dataset.ok = '1'; e.target.dispatchEvent(new Event('change')); }); delete e.target.dataset.ok; api('PUT', '/settings', { key: 'public.multi_service_enabled', value: e.target.checked }).then(function () { toast(e.target.checked ? 'אפשר לבחור כמה שירותים' : 'בחירת כמה שירותים כבויה'); settings(); }).catch(function (er) { e.target.checked = !e.target.checked; fail(er); }); };
      document.getElementById('ods').onclick = function () { api('PUT', '/settings', { key: 'public.org_details', value: od.value.trim() }).then(function () { toast('נשמר'); }).catch(fail); };
    }).catch(fail);
  }

  /* ---------- what is active (read only): who offers what, and whether a family sees it on the site now ---------- */
  var WHY = { not_active: 'ההתקשרות לא פעילה', no_price: 'לא קושר מחיר', price_not_approved: 'המחיר לא אושר', price_not_public: 'המחיר לא סומן כציבורי', price_of_another_provider: 'המחיר שייך לנותן שירות אחר', no_legal_clearance: 'אין אישור משפטי להפניה בשירות הזה', provider_archived: 'נותן השירות בארכיון', provider_paused: 'נותן השירות מושהה', provider_full: 'אין לנותן השירות מקום פנוי', activation_closed: 'מתג ההפעלה של הקטלוג סגור', requests_closed: 'קבלת הפניות סגורה', not_offered: 'לא מוצע כרגע' };
  var ENG_STATE = { draft: 'טיוטה', pending: 'ממתין לאישור', active: 'פעיל', paused: 'מושהה', retired: 'הוצא משימוש' };
  var ENG_AGREEMENT = { not_discussed: 'לא נדון', draft: 'טיוטת הסכם', signed: 'חתום', ended: 'הסתיים' };
  function liveScreen() {
    var my = navSeq;
    api('GET', '/live').then(function (r) {
      if (my !== navSeq) return;
      var head = H('מה פעיל') + '<p class="ia-small">שורה לכל התקשרות: מי מציע מה, ואם משפחה רואה את זה עכשיו באתר. קריאה בלבד; שינוי נעשה בקטלוג ובתמחור.</p>';
      if (!r.available) { view.innerHTML = head + '<p class="panel">קטלוג הספקים לא זמין כרגע, ולכן אי אפשר לומר מה פעיל.</p>'; return; }
      var on = r.rows.filter(function (x) { return x.shown; }).length;
      view.innerHTML = head + (r.rows.length ? '<p><b>מוצגים באתר: ' + on + ' מתוך ' + r.rows.length + '</b></p><div class="scroll"><table class="tbl" id="livetbl"><thead><tr><th>שירות</th><th>תחום</th><th>נותן שירות</th><th>הסכם</th><th>מצב</th><th>מחיר</th><th>מוצג באתר?</th></tr></thead><tbody>' + r.rows.map(function (x) {
        return '<tr><td>' + esc(x.service) + '</td><td>' + esc(topicNames[x.topic] || x.topic || '') + '</td><td>' + esc(x.provider) + '</td><td>' + esc(ENG_AGREEMENT[x.agreement] || x.agreement) + '</td><td>' + esc(ENG_STATE[x.activation] || x.activation) + '</td><td>' + (x.has_price ? (x.price == null ? 'לאחר בדיקה' : money(x.price)) : 'אין') + '</td><td>' + (x.shown ? pill('כן', 'done') : pill('לא') + ' <small>' + x.why.map(function (w) { return esc(WHY[w] || w); }).join('; ') + '</small>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="panel">עדיין אין התקשרויות בקטלוג.</p>');
    }).catch(fail);
  }

  /* ---------- the state of the system: yes or no, never a value ---------- */
  var SYSTEM = [
    ['מה פתוח', [['requests_open', 'קבלת פניות מהציבור'], ['sending_on', 'שליחה אוטומטית לנותני שירות'], ['deep_on', 'בדיקה מעמיקה'], ['several_services_on', 'בחירת כמה שירותים יחד'], ['ack_mail_on', 'מייל אישור למשפחה']]],
    ['דואר', [['mail_account', 'חשבון הדואר מוגדר'], ['alert_list', 'רשימת הנמענים להתראות מוגדרת'], ['alert_mail_set', 'התראות למנהלים יכולות להישלח'], ['provider_mail_live', 'אפשר לשלוח מכאן הודעה אמיתית לנותן שירות']]],
    ['קטלוג ספקים', [['catalog_ready', 'טבלאות הקטלוג זמינות'], ['catalog_open', 'הקטלוג פתוח למנהלים'], ['activation_open', 'אפשר להפעיל התקשרויות']]],
    ['כניסה ומפתחות', [['google_signin_set', 'כניסה עם Google מוגדרת'], ['admin_list', 'רשימת המנהלים מוגדרת'], ['admin_address', 'כתובת הניהול מוגדרת'], ['google_keys', 'מפתחות Google מוגדרים'], ['session_key', 'מפתח החיבור מוגדר'], ['hash_key', 'מפתח הגיבוב מוגדר'], ['database', 'מסד הנתונים מוגדר']]]
  ];
  function systemScreen() {
    var my = navSeq;
    api('GET', '/system').then(function (r) {
      if (my !== navSeq) return;
      view.innerHTML = H('מצב המערכת') + SYSTEM.map(function (g) {
        return '<div class="panel"><h2 class="set-h">' + g[0] + '</h2><ul class="yn">' + g[1].map(function (i) { var v = r.flags[i[0]]; return '<li data-flag="' + i[0] + '"><span>' + i[1] + '</span>' + pill(v === true ? 'כן' : v === false ? 'לא' : 'לא ידוע', v === true ? 'done' : '') + '</li>'; }).join('') + '</ul></div>';
      }).join('') + '<p class="ia-small">מוצג רק כן או לא, בלי הערכים עצמם. את המענה האוטומטי של Gmail המערכת לא יכולה לקרוא, ולכן הוא לא מופיע כאן.</p>';
    }).catch(fail);
  }

  /* ---------- the stand: open it, prepare it, print the operator's guide ---------- */
  var STATION_PREP = ['מחשב ייעודי ומשתמש נפרד', 'דפדפן בלי חשבון, בלי סנכרון ובלי תוספים', 'מדפסת אמיתית בלבד, מחוברת למחשב. להסיר את ״הדפסה ל־PDF״, ולא להשתמש במדפסת מרוחקת או בענן', 'בדיקת אינטרנט', 'דף ניסיון עם תשובות מומצאות'];
  function stationScreen() {
    var url = /(^|\.)matzpenkalkali\.com$/.test(location.hostname) ? 'https://kaspchem.com/kaspchem/station' : '/kaspchem/station';
    view.innerHTML = H('עמדה') +
      '<div class="no-print"><p class="warn">אירוע אמיתי דורש אישור נפרד, אחרי בדיקת המחשב והמדפסת.</p><p><a class="btn" id="st-open" href="' + url + '" target="_blank" rel="noopener">פתיחת העמדה</a> <button type="button" class="btn sec" id="st-print">הדפסת המדריך</button></p></div>' +
      '<section class="panel station-guide" id="st-guide"><h2>מדריך למפעיל העמדה · כספכם</h2><p>כתובת העמדה: <span dir="ltr">https://kaspchem.com/kaspchem/station</span></p>' +
      '<h3>לפני האירוע</h3><ul class="checks">' + STATION_PREP.map(function (p) { return '<li><label><input type="checkbox"> ' + p + '</label></li>'; }).join('') + '</ul>' +
      '<h3>פתיחה</h3><p>פותחים את קיצור הדרך שעל המחשב, במסך מלא.</p>' +
      '<h3>לכל משפחה</h3><ol><li>בוחרים בדיקה קצרה, או מורחבת אם היא מוצעת.</li><li>המשפחה עונה בעצמה.</li><li>ממצאים אישיים מוצגים רק אם המשפחה רוצה.</li><li>מדפיסים, אם המשפחה רוצה דף.</li><li>לוחצים ״סיום ומחיקה״.</li><li>מוסרים את הדפים ובודקים שלא נשאר דף במדפסת.</li></ol>' +
      '<h3>מישהו מתקרב</h3><p>לוחצים ״הסתר מסך״.</p>' +
      '<h3>סוף היום</h3><p>סוגרים את הדפדפן, מנקים את תור ההדפסה ומכבים את המחשב.</p></section>';
    document.getElementById('st-print').onclick = function () { window.print(); };
  }

  /* ---------- advanced tools: rare and technical, kept apart from the daily screens ---------- */
  function advanced() {
    view.innerHTML = H('כלים מתקדמים') + '<p class="warn">שינוי כאן יכול להשפיע על מה שהציבור רואה.</p>' + TOOLS.map(function (t) { return '<button type="button" class="tool" data-go="' + t[0] + '"><strong>' + t[1] + '</strong><small>' + t[2] + '</small></button>'; }).join('');
    wireGo(view);
  }
  function mailtest() {
    view.innerHTML = H('בדיקת דואר אליי') + '<div class="panel"><p>נשלחת הודעת בדיקה אחת, רק לכתובת שלך. לא נשלח דבר לנותן שירות ולא למשפחה.</p><button type="button" class="btn sec" id="refself">שליחת בדיקת דואר אליי (לא לנותן שירות)</button></div>';
    var self = document.getElementById('refself');
    self.onclick = function () { self.disabled = true; api('POST', '/referrals/self-test', {}).then(function (o) { self.disabled = false; toast(o.mode === 'live' ? 'נשלחה אליך הודעת בדיקה אמיתית' : 'מצב בדיקה: ההודעה נשמרה בתיבת הבדיקות בלבד'); }).catch(function (e) { self.disabled = false; fail(e); }); };
  }

  /* ---------- recent activity in plain words (the full journal is an advanced tool) ---------- */
  var DID = { 'request.update': 'עודכנה פנייה', 'note.create': 'נוספה הערה', 'request.handoff': 'פנייה הועברה ידנית לנותן שירות', 'revenue.create': 'נרשמה הכנסה', 'revenue.approved': 'אושרה הכנסה', 'revenue.rejected': 'נדחתה הכנסה',
    'impact.outcome.create': 'נרשם סכום שנחסך או הושג', 'impact.outcome.update': 'תוקן סכום שנחסך או הושג', 'impact.outcome.remove': 'הוסר סכום', 'impact.start.save': 'עודכנו מספרי הפתיחה של המונה', 'impact.counter.enable': 'המונה הוצג באתר', 'impact.counter.disable': 'המונה הוסתר מהאתר',
    'pricing.create': 'נוסף מחיר', 'pricing.update': 'עודכן מחיר', 'pricing.approve': 'אושר מחיר', 'pricing.unpublish': 'מחיר הוסר מהציבור', 'settings.update': 'שונתה הגדרה', 'questionnaire.publish': 'פורסם שאלון', 'questionnaire.rollback': 'שאלון הוחזר לגרסה קודמת',
    'applicant.update': 'תוקנו פרטי פונה', 'applicant.export': 'יוצאו נתוני פונה', 'referral.sent': 'פנייה נשלחה לנותן שירות', 'referral.failed': 'השליחה לנותן שירות נכשלה', 'referral.held': 'השליחה לנותן שירות הוחזקה', 'referral.unconfirmed': 'השליחה לנותן שירות לא אושרה', 'referral.switch': 'שונה מתג השליחה לנותני שירות', 'admin.google_signin': 'כניסה עם Google',
    'family.item.status': 'עודכן מצב של שירות במשפחה', 'family.item.reopen': 'שירות נפתח מחדש', 'family.item.release': 'חשד לכפילות: שוחרר לנותן השירות', 'family.item.duplicate': 'חשד לכפילות: בוטל ככפולה', 'family.item.classify': 'נקבע סיווג מקצועי לשירות',
    'family.identity.erase': 'נמחקו פרטי זיהוי לבקשת המשפחה', 'family.mail.retry': 'הודעה נשלחה שוב', 'family.reminders': 'נשלחו תזכורות לנותני שירות', 'family.draft.contact': 'נשלחה פנייה ידנית על שאלון שמור', 'family.draft.reminders': 'נשלחו תזכורות על שאלונים שמורים',
    'family.case.test': 'תיק סומן כפניית בדיקה', 'family.case.untest': 'סימון הבדיקה הוסר מתיק', 'family.offer.update': 'עודכנה מוכנות של שירות', 'family.price.save': 'עודכן מחיר במחירון', 'family.provider.invite': 'נותן שירות קיבל כניסה', 'family.provider.revoke': 'בוטלה כניסה של נותן שירות',
    'catalog.provider.create': 'נוסף נותן שירות לקטלוג', 'catalog.provider.update': 'עודכן נותן שירות בקטלוג', 'catalog.service.create': 'נוסף שירות לקטלוג', 'catalog.service.update': 'עודכן שירות בקטלוג', 'catalog.service.clearance': 'נרשם אישור משפטי לשירות', 'catalog.service.settings.create': 'נוצרו הגדרות לשירות', 'catalog.service.settings.update': 'עודכנו הגדרות של שירות',
    'catalog.engagement.create': 'נוספה התקשרות', 'catalog.engagement.update': 'עודכנה התקשרות', 'catalog.engagement.submit': 'התקשרות הועברה לאישור', 'catalog.engagement.reopen': 'התקשרות נפתחה מחדש', 'catalog.price.link': 'קושר מחיר להתקשרות', 'catalog.price.unlink': 'נותק מחיר מהתקשרות', 'catalog.price.classify': 'סווג מחיר', 'catalog.import.apply': 'נשמר ייבוא מהגיליון' };
  function didOf(a) { return DID[a] || (/^catalog\.engagement\./.test(a) ? 'שונה מצב של התקשרות' : /^catalog\.provider\./.test(a) ? 'שונה מצב של נותן שירות' : /^catalog\.price\./.test(a) ? 'עודכן מחיר בקטלוג' : null); }
  function activity() {
    var my = navSeq;
    api('GET', '/audit').then(function (r) {
      if (my !== navSeq) return;
      var rows = r.audit.filter(function (x) { return !!didOf(x.action) && !/\.(view|list)$/.test(x.action); }).slice(0, 20);
      view.innerHTML = H('פעילות אחרונה') + (rows.length ? '<div class="panel" id="act">' + rows.map(function (x) { return '<div class="qa">' + fdate(x.created_at) + ' · ' + didOf(x.action) + (x.entity === 'request' && x.entity_id ? ' · פנייה ' + esc(x.entity_id) : '') + '<br><small dir="ltr">' + esc(x.actor) + '</small></div>'; }).join('') + '</div>' : '<p class="panel">עדיין אין פעילות להצגה.</p>') +
        '<p class="ia-small">היומן המלא נמצא בהגדרות, תחת כלים מתקדמים.</p>';
    }).catch(fail);
  }

  function audit() {
    api('GET', '/audit').then(function (r) {
      view.innerHTML = H('יומן שינויים') + '<div class="scroll"><table class="tbl"><thead><tr><th>זמן</th><th>מי</th><th>פעולה</th><th>עצם</th></tr></thead><tbody>' + r.audit.map(function (a) { return '<tr><td>' + fdate(a.created_at) + '</td><td>' + esc(a.actor) + '</td><td>' + esc(a.action) + '</td><td>' + esc(a.entity + ' ' + a.entity_id) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }).catch(fail);
  }

  /* ---------- impact: starting numbers, the on/off switch, a preview; and the amount of one completed treatment ---------- */
  function imoney(n) { var v = Number(n); return v.toLocaleString('he-IL', { minimumFractionDigits: Math.round(v * 100) % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }) + ' ₪'; } // exact: agorot shown in full
  function errMsg(e) { return ERR_IMPACT[e.message] || e.message || 'שגיאה'; }
  // Plain parsing of what a person types: "12,345.00", "₪ 12.5", "1 000". Returns the canonical string or null.
  function typedAmount(s, allowZero) { var t = String(s).replace(/[\s,₪]/g, ''); if (!/^\d{1,9}(\.\d{1,2})?$/.test(t) || (!allowZero && !(Number(t) > 0))) return null; return t; }
  function typedFamilies(s) { var t = String(s).replace(/[\s,]/g, ''); return /^\d{1,6}$/.test(t) ? t : null; }
  var fmt2 = function (n) { return Number(n).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };

  // The small dialog: ONE money field. Used when a request is marked done, and to record or correct the amount from the request.
  // o: { requestId, current (number or null), fromDone, onSaved }. Closing it never changes anything (the status change is already saved).
  function amountDialog(o) {
    var md = document.createElement('div'); md.className = 'ia-modal'; md.setAttribute('role', 'dialog'); md.setAttribute('aria-modal', 'true'); md.setAttribute('aria-labelledby', 'ia-t');
    md.innerHTML = '<form novalidate><h2 id="ia-t">' + (o.fromDone ? 'הבקשה סומנה כהושלמה' : 'סכום שנחסך או הושג') + '</h2>' +
      '<p class="ia-small">הסכום יתווסף למונה באתר. אפשר גם לדלג, ולרשום אותו אחר כך מתוך הבקשה.</p>' +
      '<div class="field"><label for="io-amt">סכום שנחסך או הושג (₪)</label><div class="ia-money"><input id="io-amt" type="text" inputmode="decimal" autocomplete="off" value="' + esc(o.current != null ? fmt2(o.current) : '') + '"><span class="ia-cur" aria-hidden="true">₪</span></div></div>' +
      '<p class="err" role="alert" id="io-err"></p>' +
      '<div class="ia-actions"><button class="btn" type="submit">שמירה</button><button class="btn sec" type="button" id="io-skip">' + (o.fromDone ? 'ללא סכום' : 'ביטול') + '</button></div></form>';
    document.body.appendChild(md);
    var g = function (id) { return md.querySelector('#io-' + id); };
    var opener = document.activeElement;
    var close = function () { md.remove(); if (opener && document.contains(opener)) opener.focus(); }; // focus goes back to where the admin was
    md.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    g('skip').onclick = close;
    g('amt').focus();
    md.querySelector('form').onsubmit = function (e) {
      e.preventDefault();
      var v = typedAmount(g('amt').value, false);
      if (!v) { g('err').textContent = ERR_IMPACT.bad_amount; return; }          // the typed value stays
      api('PUT', '/requests/' + o.requestId + '/outcome', { amount: v }).then(function () { toast('הסכום נשמר'); close(); if (o.onSaved) o.onSaved(); })
        .catch(function (x) { if (x.status === 401 || x.status === 403) { close(); fail(x); } else g('err').textContent = errMsg(x); });
    };
  }
  // In the request drawer: the recorded amount, with edit and remove, nothing more.
  function outcomeBlock(o, status) {
    if (o.count > 1) return '<div class="qa"><b style="display:inline">' + imoney(o.amount) + '</b></div><p class="ia-small">הסכום מורכב מכמה רישומים ישנים; אפשר להסיר אותם, אך לא לערוך מכאן</p><p><button class="btn mini sec" id="orem">הסרה</button></p>';
    if (o.count === 1) return '<div class="qa"><b style="display:inline">' + imoney(o.amount) + '</b></div><p><button class="btn mini sec" id="oedit">עריכה</button> <button class="btn mini sec" id="orem">הסרה</button></p>';
    return status === 'done' ? '<p>לא נרשם סכום.</p><p><button class="btn mini sec" id="oedit">רישום סכום</button></p>' : '<p class="ia-small">אפשר לרשום סכום כשהבקשה בסטטוס ״הושלם״.</p>';
  }

  function impact() {
    api('GET', '/impact').then(function (r) {
      var s = r.start;
      view.innerHTML = H('השפעה') +
        '<form class="panel ia-card" id="ia-form" novalidate>' +
        '<div class="field"><label for="ia-fam">כמה משפחות כבר עזרנו להן?</label><input id="ia-fam" type="text" inputmode="numeric" autocomplete="off" value="' + esc(s.families) + '"' + (s.split ? ' readonly' : '') + '></div>' +
        '<div class="field"><label for="ia-amt">כמה כסף חסכנו או השגנו? (₪)</label><div class="ia-money"><input id="ia-amt" type="text" inputmode="decimal" autocomplete="off" value="' + esc(fmt2(s.amount)) + '"' + (s.split ? ' readonly' : '') + '><span class="ia-cur" aria-hidden="true">₪</span></div></div>' +
        (s.split ? '<p class="warn" role="note">נתוני ההתחלה מפוצלים לכמה שורות; פנו אליי לאיחוד</p>' : '') +
        '<p class="err" id="ia-err" role="alert"></p>' +
        (s.split ? '' : '<button class="btn ia-save" type="submit">שמירה</button>') + '</form>' +
        '<div class="panel ia-card"><div class="ia-swrow"><span class="ia-swlabel" id="ia-swl">להציג באתר?</span><button type="button" class="ia-sw" id="ia-sw" role="switch" aria-labelledby="ia-swl"><span class="ia-knob" aria-hidden="true"></span><span class="ia-swt" id="ia-swt"></span></button></div></div>' +
        '<div class="panel ia-card"><h2 class="ia-h">כך זה נראה באתר</h2><p class="ia-badge" id="ia-badge"></p><div id="ia-prev" class="ia-prevbox"></div><p class="ia-small" id="ia-quiet"></p></div>';
      paint(r);
      var err = document.getElementById('ia-err'), fam = document.getElementById('ia-fam'), amt = document.getElementById('ia-amt');
      document.getElementById('ia-form').onsubmit = function (e) {
        e.preventDefault();
        var f = typedFamilies(fam.value), a = typedAmount(amt.value, true);
        if (!f) { err.textContent = ERR_IMPACT.bad_families; fam.focus(); return; }   // typed values are never cleared by an error
        if (!a) { err.textContent = ERR_IMPACT.bad_amount; amt.focus(); return; }
        err.textContent = '';
        api('PUT', '/impact', { families: f, amount: a }).then(function () {
          toast('נשמר. המספרים עודכנו' + (document.getElementById('ia-sw').getAttribute('aria-checked') === 'true' ? ' באתר' : ''));
          return api('GET', '/impact').then(function (n) { fam.value = n.start.families; amt.value = fmt2(n.start.amount); paint(n); });
        }).catch(function (x) { if (x.status === 401 || x.status === 403) fail(x); else { err.textContent = errMsg(x); toast(errMsg(x)); } });
      };
      document.getElementById('ia-sw').onclick = function () {
        var on = this.getAttribute('aria-checked') !== 'true';
        api('POST', '/impact/counter', { enabled: on }).then(function () {
          toast(on ? 'המונה דלוק באתר' : 'המונה כבוי באתר');
          return api('GET', '/impact').then(paint);
        }).catch(fail);
      };
    }).catch(fail);
  }
  // Redraws the switch, the preview and the quiet line from a GET /impact answer (the typed fields are not touched).
  function paint(r) {
    var on = r.enabled === true, sw = document.getElementById('ia-sw');
    sw.setAttribute('aria-checked', String(on)); document.getElementById('ia-swt').textContent = on ? 'כן' : 'לא';
    var badge = document.getElementById('ia-badge');
    badge.textContent = r.shown ? 'מוצג כרגע באתר' : 'כרגע לא מוצג לציבור'; badge.className = 'ia-badge' + (r.shown ? ' on' : '');
    var t = r.total, hhmm = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' }).format(new Date(r.as_of));
    document.getElementById('ia-prev').innerHTML = (t.families > 0 || t.amount > 0) ?
      '<div class="imp-grid">' + (t.families > 0 ? '<p class="imp-fam"><span class="imp-num">' + esc(Number(t.families).toLocaleString('he-IL')) + '</span> <span class="imp-cap">' + (t.families === 1 ? 'משפחה נעזרה' : 'משפחות נעזרו') + '</span></p>' : '') +
        (t.amount > 0 ? '<p class="imp-fam imp-money"><span class="imp-num">' + esc(imoney(t.amount)) + '</span> <span class="imp-cap">נחסכו או הושגו עבור משפחות</span></p>' : '') + '</div><p class="imp-upd">נכון ל־' + hhmm + '</p>'
      : '<p class="imp-upd">אין עדיין מספרים להצגה.</p>';
    document.getElementById('ia-quiet').innerHTML = 'מתוך הסכום: נוספו אוטומטית מטיפולים שהושלמו &mdash; ' + esc(Number(r.auto.families).toLocaleString('he-IL')) + ' משפחות, ' + esc(imoney(r.auto.amount)) + '.<br>' +
      'טיפולים שהושלמו לפני נקודת ההתחלה כלולים כבר במספרים שהזנתם. מכאן ואילך טיפול שמסומן ״הושלם״ ויש בו סכום יתווסף אוטומטית.<br>' +
      'אם משפחה שכבר נכללת במספר ההתחלה חוזרת עם טיפול חדש, היא תיספר שוב אלא אם יש לה רשומה קודמת במערכת.';
  }

  /* ---------- questionnaire editor ---------- */
  // Questions and rules marked deepOnly belong to the deep check only (same filter as the server and the public wizard).
  function alone(c) { function keep(x) { return !x.deepOnly; } return Object.assign({}, c, { questions: (c.questions || []).filter(keep), rules: (c.rules || []).filter(keep) }); }
  // A content file (all topics, or one) is loaded as DRAFTS only. Nothing reaches the site until each topic is published by hand.
  function loadContentFile(file, known) {
    var out = document.getElementById('qfile-out');
    var reader = new FileReader();
    reader.onload = function () {
      var data; try { data = JSON.parse(String(reader.result)); } catch (e) { out.innerHTML = '<p class="warn">הקובץ אינו קובץ JSON תקין.</p>'; return; }
      var list = (data && Array.isArray(data.topics) ? data.topics : [data]).filter(function (t) { return t && known[t.id] && Array.isArray(t.questions) && Array.isArray(t.rules); });
      if (!list.length) { out.innerHTML = '<p class="warn">לא נמצאו בקובץ תחומים מוכרים.</p>'; return; }
      out.innerHTML = '<p id="qfile-q"></p>';
      confirmRow(document.getElementById('qfile-q'), 'qfile-ok', 'בקובץ ' + list.length + ' תחומים. הם יישמרו כטיוטות, וטיוטות קיימות בתחומים האלה יוחלפו.', 'כן, לשמור כטיוטות', function () {
      var results = [];
      list.reduce(function (p, t) {
        return p.then(function () {
          return api('PUT', '/questionnaires/' + t.id + '/draft', { content: t, note: 'נטען מקובץ' })
            .then(function (r) { results.push({ name: known[t.id], errors: r.errors || [] }); }, function () { results.push({ name: known[t.id], failed: true }); });
        });
      }, Promise.resolve()).then(function () { forms(results); });
      });
    };
    reader.readAsText(file);
  }
  function loadSummary(results) {
    if (!results) return '';
    return '<ul>' + results.map(function (r) {
      return '<li><b>' + esc(r.name) + '</b>: ' + (r.failed ? 'לא נשמר' : r.errors.length ? 'נשמר כטיוטה, ויש לתקן לפני פרסום: ' + esc(r.errors.join(' · ')) : 'נשמר כטיוטה') + '</li>';
    }).join('') + '</ul>';
  }
  function forms(loaded) {
    api('GET', '/questionnaires').then(function (r) {
      view.innerHTML = H('עריכת שאלונים') + '<p class="warn">עריכה נשמרת כטיוטה. רק ״פרסום״ מעדכן את האתר הציבורי, ואפשר לחזור לגרסה קודמת.</p><div class="scroll"><table class="tbl"><thead><tr><th>תחום</th><th>גרסה חיה</th><th>טיוטה</th><th></th></tr></thead><tbody>' +
        r.topics.map(function (t) { var d = t.versions.filter(function (v) { return v.status === 'draft'; })[0]; return '<tr><td>' + esc(t.name) + '</td><td>' + esc(t.live) + '</td><td>' + (d ? 'יש טיוטה (v' + d.version + ')' : '—') + '</td><td>' + (t.kind === 'deep' ? '<small>נערך בקובץ התוכן</small>' : '<button class="btn mini" data-e="' + t.id + '">עריכה</button>') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
        '<div class="panel"><label for="qfile">טעינת תוכן מקובץ (JSON). נשמר כטיוטות בלבד, בלי פרסום.</label><input type="file" id="qfile" accept=".json,application/json"><div id="qfile-out" role="status">' + loadSummary(Array.isArray(loaded) ? loaded : null) + '</div></div>';
      var known = {}; r.topics.forEach(function (t) { if (t.kind !== 'deep') known[t.id] = t.name; });
      document.getElementById('qfile').onchange = function () { if (this.files && this.files[0]) loadContentFile(this.files[0], known); this.value = ''; };
      [].forEach.call(view.querySelectorAll('[data-e]'), function (b) { b.onclick = function () { edit(b.dataset.e); }; });
    }).catch(fail);
  }

  function edit(topic) {
    Promise.all([api('GET', '/questionnaires/' + topic), api('GET', '/questionnaires')]).then(function (a) {
      var cfg = JSON.parse(JSON.stringify(a[0].draft ? a[0].draft.content : a[0].live));
      var versions = a[1].topics.filter(function (t) { return t.id === topic; })[0].versions;
      var draftMode = !!a[0].draft;
      draw();
      function qOptions(q) { return q.options.map(function (o, oi) { return '<div class="optrow"><input type="text" aria-label="נוסח תשובה" data-f="olabel" data-q="' + q.__i + '" data-o="' + oi + '" value="' + esc(o.label) + '"><label><input type="checkbox" data-f="ounk" data-q="' + q.__i + '" data-o="' + oi + '"' + (o.unknown ? ' checked' : '') + '> ״לא יודע״</label><button class="btn mini sec" data-a="odel" data-q="' + q.__i + '" data-o="' + oi + '" aria-label="מחיקת תשובה">✕</button></div>'; }).join(''); }
      function condEditor(cond, hk, ownIdx) {
        // Flat editor: mode (all/any) + list of {q,in}. Anything more nested stays editable as raw JSON.
        var flat = !cond || cond.q || ((cond.all || cond.any) && (cond.all || cond.any).every(function (c) { return c.q; }));
        // A condition on something this topic does not hold (a per-person copy that exists only in the deep check) stays as raw text: the menus would silently replace it.
        if (flat && flatten(cond).list.some(function (c) { return !cfg.questions.some(function (x) { return x.id === c.q; }); })) flat = false;
        if (!flat) return '<label>תנאי (מתקדם, JSON)</label><textarea data-f="cjson" data-h="' + hk + '">' + esc(JSON.stringify(cond, null, 1)) + '</textarea>';
        var fl = flatten(cond);
        return '<div><label>תנאי</label><select data-f="cmode" data-h="' + hk + '" aria-label="סוג תנאי"><option value="all"' + (fl.mode === 'all' ? ' selected' : '') + '>כל התנאים מתקיימים</option><option value="any"' + (fl.mode === 'any' ? ' selected' : '') + '>לפחות אחד מתקיים</option></select>' +
          fl.list.map(function (c, ci) {
            var q = cfg.questions.filter(function (x) { return x.id === c.q; })[0];
            return '<div class="qa"><select data-f="cq" data-h="' + hk + '" data-c="' + ci + '" aria-label="שאלה">' + cfg.questions.map(function (x, xi) { return xi === ownIdx ? '' : '<option value="' + x.id + '"' + (x.id === c.q ? ' selected' : '') + '>' + esc((xi + 1) + '. ' + x.text.slice(0, 50)) + '</option>'; }).join('') + '</select> ' +
              (q ? q.options.map(function (o) { return '<label style="font-weight:400;display:inline-flex;gap:.3rem;margin-inline-end:.8rem"><input type="checkbox" data-f="cin" data-h="' + hk + '" data-c="' + ci + '" value="' + o.id + '"' + ((c.in || []).indexOf(o.id) !== -1 ? ' checked' : '') + '>' + esc(o.label) + '</label>'; }).join('') : '') +
              ' <button class="btn mini sec" data-a="cdel" data-h="' + hk + '" data-c="' + ci + '">הסרת תנאי</button></div>';
          }).join('') + '<button class="btn mini sec" data-a="cadd" data-h="' + hk + '">הוספת תנאי</button></div>';
      }
      function flatten(c) { return !c ? { mode: 'all', list: [] } : c.q ? { mode: 'all', list: [c] } : { mode: c.any ? 'any' : 'all', list: (c.all || c.any) }; }
      function pack(mode, list) { return list.length === 1 ? list[0] : (mode === 'any' ? { any: list } : { all: list }); }
      function holderOf(hk) { return hk[0] === 's' ? cfg.questions[Number(hk.slice(1))] : cfg.rules[Number(hk.slice(1))]; }
      function getCond(hk) { return hk[0] === 's' ? holderOf(hk).showIf : holderOf(hk).when; }
      function setCond(hk, v) { var h = holderOf(hk); if (hk[0] === 's') { if (v) h.showIf = v; else delete h.showIf; } else h.when = v || { all: [] }; }
      function draw() {
        cfg.questions.forEach(function (q, i) { q.__i = i; });
        view.innerHTML = H('עריכה: ' + esc(topicNames[topic]), '<span><button class="btn sec" id="bk">חזרה</button></span>') +
          '<div class="panel"><label for="intro">טקסט פתיחה</label><textarea id="intro">' + esc(cfg.intro || '') + '</textarea></div>' +
          '<h2 style="margin:1rem 0 .5rem">שאלות</h2>' + cfg.questions.map(function (q, i) {
            return '<div class="qcard"><h3>שאלה ' + (i + 1) + ' <small>(מזהה ' + esc(q.id) + ')</small></h3>' +
              '<label>נוסח השאלה</label><textarea data-f="text" data-q="' + i + '">' + esc(q.text) + '</textarea>' +
              '<div class="row"><div><label>הסבר קצר (רשות)</label><input type="text" data-f="help" data-q="' + i + '" value="' + esc(q.help || '') + '"></div><div><label>הודעת חיזוק אחרי התשובה</label><input type="text" data-f="encourage" data-q="' + i + '" value="' + esc(q.encourage || '') + '"></div></div>' +
              '<label style="margin-top:.6rem">הסבר מפורט, נפתח ב״מה הכוונה?״ (רשות)</label><textarea data-f="explain" data-q="' + i + '">' + esc(q.explain || '') + '</textarea>' +
              '<label style="margin-top:.6rem">תשובות</label>' + qOptions(q) + '<button class="btn mini sec" data-a="oadd" data-q="' + i + '">הוספת תשובה</button>' +
              '<div style="margin-top:.7rem"><label>הצגת השאלה</label>' + (q.showIf ? condEditor(q.showIf, 's' + i, i) + '<button class="btn mini sec" data-a="sshow-off" data-q="' + i + '" style="margin-top:.4rem">להציג תמיד</button>' : '<span>תמיד </span><button class="btn mini sec" data-a="sshow-on" data-q="' + i + '">הצגה מותנית</button>') + '</div>' +
              '<div style="margin-top:.7rem"><button class="btn mini sec" data-a="qup" data-q="' + i + '"' + (i === 0 ? ' disabled' : '') + '>הזזה למעלה</button> <button class="btn mini sec" data-a="qdown" data-q="' + i + '"' + (i === cfg.questions.length - 1 ? ' disabled' : '') + '>הזזה למטה</button> <button class="btn mini danger" data-a="qdel" data-q="' + i + '">מחיקת שאלה</button></div></div>';
          }).join('') + '<button class="btn sec" data-a="qadd">הוספת שאלה</button>' +
          '<h2 style="margin:1.5rem 0 .5rem">כללים (מה נחשב ״ממצא״)</h2>' + cfg.rules.map(function (r, i) {
            return '<div class="qcard"><h3>כלל ' + (i + 1) + '</h3><label>כותרת הממצא</label><input type="text" data-f="rtitle" data-r="' + i + '" value="' + esc(r.finding.title) + '"><label>הסבר ללקוח</label><textarea data-f="rwhy" data-r="' + i + '">' + esc(r.finding.why) + '</textarea>' + condEditor(r.when, 'r' + i, -1) + '<div style="margin-top:.6rem"><button class="btn mini danger" data-a="rdel" data-r="' + i + '">מחיקת כלל</button></div></div>';
          }).join('') + '<button class="btn sec" data-a="radd">הוספת כלל</button>' +
          '<h2 style="margin:1.5rem 0 .5rem">הודעות תוצאה</h2><div class="panel">' + ['found', 'insufficient', 'none', 'insufficientBody', 'noneBody'].map(function (k) { return '<label>' + ({ found: 'כותרת: זוהה (השתמשו ב-{n})', insufficient: 'כותרת: חסר מידע', none: 'כותרת: לא זוהה', insufficientBody: 'גוף: חסר מידע', noneBody: 'גוף: לא זוהה' }[k]) + '</label><input type="text" data-f="msg" data-k="' + k + '" value="' + esc((cfg.messages || {})[k] || '') + '" style="margin-bottom:.5rem">'; }).join('') + '</div>' +
          '<div id="errs"></div><div class="panel" style="position:sticky;bottom:0;display:flex;gap:.6rem;flex-wrap:wrap"><button class="btn sec" id="sd">שמירת טיוטה</button><button class="btn sec" id="pv">תצוגה מקדימה</button><button class="btn" id="pub">פרסום</button>' + (draftMode ? '<button class="btn danger" id="dis">ביטול הטיוטה</button>' : '') + '</div>' +
          '<div id="pvbox"></div>' +
          '<h2 style="margin:1.5rem 0 .5rem">היסטוריית גרסאות</h2><table class="tbl"><tbody>' + versions.map(function (v) { return '<tr><td>v' + v.version + '</td><td>' + ({ draft: 'טיוטה', published: 'חי', archived: 'בארכיון' }[v.status]) + '</td><td>' + fdate(v.published_at || v.created_at) + '</td><td>' + (v.status === 'archived' ? '<button class="btn mini sec" data-a="rb" data-id="' + v.id + '">החזרה לגרסה זו</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>';
        wire();
      }
      function clean() { var c = JSON.parse(JSON.stringify(cfg)); c.questions.forEach(function (q) { delete q.__i; if (!q.help) delete q.help; if (!q.explain) delete q.explain; if (!q.encourage) delete q.encourage; if (q.showIf && !q.showIf.q && !(q.showIf.all || q.showIf.any || q.showIf.not)) delete q.showIf; }); return c; }
      function sync() { /* write inputs back to cfg */
        view.querySelectorAll('[data-f]').forEach(function (el) {
          var f = el.dataset.f, qi = el.dataset.q, ri = el.dataset.r;
          if (f === 'text') cfg.questions[qi].text = el.value; else if (f === 'help') cfg.questions[qi].help = el.value; else if (f === 'explain') cfg.questions[qi].explain = el.value; else if (f === 'encourage') cfg.questions[qi].encourage = el.value;
          else if (f === 'olabel') cfg.questions[qi].options[el.dataset.o].label = el.value;
          else if (f === 'ounk') { if (el.checked) cfg.questions[qi].options[el.dataset.o].unknown = true; else delete cfg.questions[qi].options[el.dataset.o].unknown; }
          else if (f === 'rtitle') cfg.rules[ri].finding.title = el.value; else if (f === 'rwhy') cfg.rules[ri].finding.why = el.value;
          else if (f === 'msg') { cfg.messages = cfg.messages || {}; cfg.messages[el.dataset.k] = el.value; }
        });
        cfg.intro = document.getElementById('intro').value;
        var keys = {};
        view.querySelectorAll('[data-h][data-f]').forEach(function (el) { keys[el.dataset.h] = true; });
        Object.keys(keys).forEach(function (hk) {
          var els = [].slice.call(view.querySelectorAll('[data-f][data-h="' + hk + '"]'));
          var js = els.filter(function (e) { return e.dataset.f === 'cjson'; })[0];
          if (js) { try { setCond(hk, JSON.parse(js.value)); } catch (e) {} return; }
          var fl = flatten(getCond(hk));
          var m = els.filter(function (e) { return e.dataset.f === 'cmode'; })[0];
          var list = fl.list.map(function (c, ci) {
            var qs = els.filter(function (e) { return e.dataset.f === 'cq' && e.dataset.c == ci; })[0];
            var ins = els.filter(function (e) { return e.dataset.f === 'cin' && e.dataset.c == ci && e.checked; }).map(function (e) { return e.value; });
            return { q: qs ? qs.value : c.q, in: qs && qs.value !== c.q ? [] : ins };
          });
          setCond(hk, list.length ? pack(m ? m.value : fl.mode, list) : null);
        });
      }
      function wire() {
        document.getElementById('bk').onclick = forms;
        view.onchange = function (e) { if (e.target.dataset.f === 'cq' || e.target.dataset.f === 'cmode') { sync(); draw(); } };
        view.onclick = function (e) {
          var b = e.target.closest('[data-a]'); if (!b) return; sync();
          var a = b.dataset.a, qi = Number(b.dataset.q), ri = Number(b.dataset.r), ci = Number(b.dataset.c);
          if (a === 'cadd' || a === 'cdel') {
            var hk = b.dataset.h, fl = flatten(getCond(hk)), list = fl.list;
            if (a === 'cadd') { var own = hk[0] === 's' ? cfg.questions[Number(hk.slice(1))].id : null; var first = cfg.questions.filter(function (q) { return q.id !== own; })[0]; list.push({ q: first.id, in: [] }); } else list.splice(ci, 1);
            setCond(hk, list.length ? pack(fl.mode, list) : null); draw(); return;
          }
          if (a === 'oadd') { var q = cfg.questions[qi]; q.options.push({ id: 'o' + Date.now().toString(36), label: 'תשובה חדשה' }); }
          else if (a === 'odel') { var qq = cfg.questions[qi]; var oid = qq.options[b.dataset.o].id; qq.options.splice(b.dataset.o, 1); if (JSON.stringify(cfg).indexOf('"' + oid + '"') !== -1 && qq.options.length) toast('שימו לב: ייתכן שכללים עדיין מפנים לתשובה שנמחקה. הבדיקה בשמירה תציג זאת.'); }
          else if (a === 'qup' || a === 'qdown') { var j = a === 'qup' ? qi - 1 : qi + 1; var t = cfg.questions[qi]; cfg.questions[qi] = cfg.questions[j]; cfg.questions[j] = t; }
          else if (a === 'qdel') { if (!twice(b, 'לחיצה נוספת מוחקת את השאלה')) return; cfg.questions.splice(qi, 1); }
          else if (a === 'qadd') cfg.questions.push({ id: 'q' + Date.now().toString(36), text: 'שאלה חדשה?', options: [{ id: 'yes', label: 'כן' }, { id: 'no', label: 'לא' }, { id: 'unk', label: 'לא בטוח/ה', unknown: true }] });
          else if (a === 'sshow-on') { var other = cfg.questions.filter(function (x, xi) { return xi < qi; })[0]; if (!other) { toast('אין שאלה קודמת להתנות בה'); return; } cfg.questions[qi].showIf = { q: other.id, in: [] }; }
          else if (a === 'sshow-off') delete cfg.questions[qi].showIf;
          else if (a === 'radd') cfg.rules.push({ id: 'r' + Date.now().toString(36), when: { all: [] }, finding: { title: 'ממצא חדש', why: 'הסבר' } });
          else if (a === 'rdel') { if (!twice(b, 'לחיצה נוספת מוחקת את הכלל')) return; cfg.rules.splice(ri, 1); }
          else if (a === 'rb') { api('POST', '/questionnaires/' + topic + '/rollback', { id: b.dataset.id }).then(function () { toast('הגרסה הוחזרה'); forms(); }).catch(fail); return; }
          draw();
        };
        document.getElementById('sd').onclick = function () { sync(); save().then(function (r) { showErrs(r.errors); toast('הטיוטה נשמרה'); draftMode = true; }).catch(fail); };
        document.getElementById('pub').onclick = function () { sync(); var errs = E.lint(alone(clean())); if (errs.length) return showErrs(errs); if (!twice(document.getElementById('pub'), 'לחיצה נוספת מפרסמת לאתר הציבורי')) return; save().then(function () { return api('POST', '/questionnaires/' + topic + '/publish', {}); }).then(function (r) { if (!r.ok) return showErrs(r.errors); toast('פורסם (גרסה ' + r.version + ')'); forms(); }).catch(fail); };
        var dis = document.getElementById('dis'); if (dis) dis.onclick = function () { if (twice(dis, 'לחיצה נוספת מבטלת את הטיוטה')) api('POST', '/questionnaires/' + topic + '/discard', {}).then(forms).catch(fail); };
        document.getElementById('pv').onclick = function () { sync(); preview(alone(clean())); };
      }
      function save() { return api('PUT', '/questionnaires/' + topic + '/draft', { content: clean() }); }
      function showErrs(errs) { document.getElementById('errs').innerHTML = errs && errs.length ? '<div class="errs" role="alert"><b>יש לתקן לפני פרסום:</b><ul>' + errs.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : ''; }
      function preview(c) {
        var ans = {}, box = document.getElementById('pvbox');
        (function paint() {
          var vis = E.visibleQuestions(c, ans);
          var ev = E.evaluate(c, ans), complete = vis.every(function (q) { return ans[q.id] != null; });
          box.innerHTML = '<div class="panel pv"><h2>תצוגה מקדימה (לא נשמרת)</h2>' + vis.map(function (q) { return '<p><b>' + esc(q.text) + '</b><br>' + q.options.map(function (o) { return '<button type="button" class="opt" role="radio" aria-checked="' + (ans[q.id] === o.id) + '" data-q="' + q.id + '" data-o="' + o.id + '"><span class="dot"></span>' + esc(o.label) + '</button>'; }).join(' ') + '</p>'; }).join('') +
            (complete ? '<div class="pv-res"><b>' + ({ found: 'זוהה: ' + ev.count + ' ממצאים', insufficient: 'חסר מידע', none: 'לא זוהה נושא' }[ev.outcome]) + '</b><ul>' + ev.findings.map(function (f) { return '<li>' + esc(f.title) + '</li>'; }).join('') + '</ul></div>' : '<p>ענו על כל השאלות כדי לראות תוצאה.</p>') + '</div>';
          box.onclick = function (e) { var b = e.target.closest('.opt'); if (!b) return; ans[b.dataset.q] = b.dataset.o; ans = E.pruneAnswers(c, ans); paint(); };
        })();
        box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }).catch(fail);
  }
})();

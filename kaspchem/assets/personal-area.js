/*
 * The two personal areas: "השירותים שלי" for a family (/kaspchem/my) and "הפניות שלי" for a provider (/kaspchem/provider). The page says which one it is in <body data-area>.
 * The way in is a one-time code: by e-mail, and for a family also read aloud in a phone call, once that is really connected (the server says so). What each of them may see and do is decided by the server for every request; nothing here hides anything that was received.
 */
(function () {
  'use strict';
  var AREA = document.body.dataset.area, FAMILY = AREA === 'family', app = document.getElementById('app'), tab = 'fresh', data = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function all(sel, root) { return [].slice.call((root || app).querySelectorAll(sel)); }
  function when(d) { return d ? new Date(d).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }) : ''; }
  function day(d) { return d ? d.split('-').reverse().join('.') : ''; }
  function priceHtml(list, toProvider) { return '<p>' + list.map(function (p) { return (p.name ? esc(p.name) + ': ' : '') + '<b>' + esc(p.main) + '</b>' + (p.sub ? ', ' + esc(p.sub) : '') + (p.terms ? '<br><small>' + esc(p.terms) + '</small>' : ''); }).join('<br>') + (list.length > 1 && !toProvider ? '<br><small>' + esc(KaspPrice.EITHER) + '</small>' : '') + '</p>'; }
  function api(method, path, body) {
    return fetch('/api/kaspchem/family' + path, { method: method, credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Object.assign(new Error(j.message || 'לא הצלחנו. נסו שוב.'), { status: r.status }); return j; }); });
  }
  function title() { var h = app.querySelector('h1'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } window.scrollTo(0, 0); }
  function fail(e) { if (e.status === 401) return enter('פג תוקף הכניסה. אפשר להיכנס שוב.'); var x = $('err'); if (x) { x.textContent = e.message; x.scrollIntoView({ block: 'nearest' }); } else app.innerHTML = '<div class="pa-box pa-enter"><h1>לא הצלחנו לטעון</h1><p>' + esc(e.status === 404 ? 'האזור האישי עדיין לא נפתח.' : e.message) + '</p></div>'; }

  /* ---------- entering ---------- */
  // the link "stop the reminders" from a mail (s-16): no sign-in; the same answer whatever the link
  var stopT = FAMILY ? new URLSearchParams(location.search).get('stop') : null;
  if (stopT) { history.replaceState(null, '', location.pathname); api('POST', '/stop', { t: stopT }).then(function (j) { enter(j.message); }, function () { enter(); }); }
  function enter(note) {
    if (!FAMILY) return door(note, false);
    api('GET', '/ways').then(function (w) { door(note, w.voice === true, w.demo === true, w.turnstile); }, function (e) { if (e.status === 404) return fail(e); door(note, false); });
  }
  function door(note, voice, demo, siteKey) {
    if (window.KaspMy) window.KaspMy.leave();   // signed out: the menu of the personal area goes, the page is the door again
    var ways = !FAMILY ? '' : '<fieldset class="pa-ways"><legend class="sr">איך תרצו לקבל את הקוד?</legend><label><input type="radio" name="way" value="email" checked><span>קוד לדוא״ל</span></label>' +
      (voice ? '<label><input type="radio" name="way" value="voice"><span>קוד בשיחת טלפון<small>שיחה קולית שמקריאה את הקוד. מתאים גם לטלפון כשר.' + (demo ? ' הדגמה בלבד: לא מתבצעת שיחה אמיתית.' : '') + '</small></span></label>' : '') + '</fieldset>';
    if (FAMILY && !voice) ways = '';   // one way only (e-mail) until a calling service is connected: no choice is shown
    app.innerHTML = '<form class="pa-box pa-enter" id="f" novalidate><h1>' + (FAMILY ? 'האזור האישי שלכם' : 'אזור נותני השירות') + '</h1><p>' + (FAMILY ? 'נכנסים עם קוד חד־פעמי שנשלח לדוא״ל. אין סיסמה. באזור האישי מוצגות כל הפניות שנשלחו עם כתובת הדוא״ל הזו, ולכן אם הכתובת משותפת לכמה אנשים, כל מי שנכנס איתה יראה אותן.' : 'הכניסה לנותני שירות שהוזמנו, בקוד שנשלח לדוא״ל.') + '</p>' + (note ? '<p>' + esc(note) + '</p>' : '') + ways +
      '<div id="by-email"><label class="pa-f" for="email">' + (FAMILY ? 'הדוא״ל שמסרתם בפנייה' : 'דוא״ל') + '</label><input type="email" id="email" dir="ltr" autocomplete="email"></div><div id="by-voice" hidden><label class="pa-f" for="phone">מספר הטלפון</label><input type="text" inputmode="tel" id="phone" dir="ltr" autocomplete="tel"><p class="pa-meta">נתקשר אליך עכשיו מ־076-567-4070 עם קוד חד־פעמי</p><div id="ts"></div></div><p class="err" id="err" role="alert"></p><button class="btn" type="submit" id="ask">שלחו לי קוד</button></form>';
    var way = function () { var x = app.querySelector('[name=way]:checked'); return x ? x.value : 'email'; };
    all('[name=way]').forEach(function (x) { x.onchange = function () { var v = way() === 'voice'; $('by-email').hidden = v; $('by-voice').hidden = !v; $('ask').textContent = v ? 'התקשרו אליי עם קוד' : 'שלחו לי קוד'; $('err').textContent = ''; }; });
    // S2: on a hosted site a call is asked for only with a Turnstile token (its script is loaded only here, only when the call is offered and a site key is set)
    var token = null;
    if (voice && siteKey && !window.turnstile) { var sc = document.createElement('script'); sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true; sc.onload = function () { window.turnstile.render('#ts', { sitekey: siteKey, action: 'voice_code', callback: function (t) { token = t; } }); }; document.head.appendChild(sc); }
    $('f').onsubmit = function (ev) { ev.preventDefault(); var who = { role: AREA, way: way(), email: $('email').value.trim(), phone: $('phone').value.trim() }; var ask = Object.assign({ turnstile: who.way === 'voice' ? token || undefined : undefined }, who);
      api('POST', '/code', ask).then(function (j) { who.ticket = j.ticket; code(who, j.message); }, fail); };
    title();
  }
  function code(who, msg) {
    app.innerHTML = '<form class="pa-box pa-enter" id="f" novalidate><h1>הקוד שקיבלתם</h1><p>' + esc(msg) + '</p><label class="pa-f" for="code">קוד בן 6 ספרות</label><input type="text" id="code" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="one-time-code"><p class="err" id="err" role="alert"></p><button class="btn" type="submit">כניסה</button> <button type="button" class="btn link" id="again">קוד חדש</button></form>';
    $('f').onsubmit = function (ev) { ev.preventDefault(); api('POST', '/enter', Object.assign({ code: $('code').value }, who)).then(home, fail); };
    $('again').onclick = function () { enter(); }; title(); $('code').focus();
  }
  // a family finishes with "finish and sign out" (s-13): the session ends at once and this tab keeps nothing; saved questionnaires stay on the server
  function head(h, sub) { return '<div class="pa-head"><h1>' + h + '</h1><span class="pa-meta">' + esc(sub) + ' <button type="button" class="btn link" id="out">' + (FAMILY ? 'סיום והתנתקות' : 'יציאה') + '</button></span></div><p class="err" id="err" role="alert"></p>'; }
  function wireOut() { $('out').onclick = function () { api('POST', '/leave', { role: AREA }).then(function () { data = null; if (FAMILY) { try { sessionStorage.clear(); } catch (e) {} } enter('יצאתם מהאזור האישי.'); }, fail); }; }
  function home() {
    if (!FAMILY) return api('GET', '/provider').then(provider, function (e) { if (e.status === 401) return enter(); fail(e); });
    return api('GET', '/my').then(function (d) {
      return Promise.all([api('GET', '/my/drafts').then(function (x) { return x.drafts || []; }, function () { return []; }), api('GET', '/my/methods').then(function (x) { return x.methods || []; }, function () { return []; }), api('GET', '/my/consents').then(function (x) { return x.draft_contact === true; }, function () { return false; })])
        .then(function (r) { d.drafts = r[0]; d.methods = r[1]; d.contact = r[2]; family(d); });
    }, function (e) { if (e.status === 401) return enter(); fail(e); });
  }
  // saved questionnaires (s-6, s-7): go on from where it stopped, or discard (the second click discards; no browser dialog)
  function drafts(list) {
    if (!list || !list.length) return '';
    return '<section class="pa-box pa-drafts"><h2>שאלונים שלא הושלמו</h2><ul>' + list.map(function (x) {
      return '<li><span><b>' + (x.entry === 'focus' ? 'בדיקה בתחום מסוים' : 'בדיקה מקצועית ומקיפה') + '</b><br><small>נשמר ב־' + esc(when(x.updated_at)) + '</small></span><a class="btn mini" href="/kaspchem/family?draft=' + x.id + '">להמשיך</a> <button type="button" class="btn link" data-discard="' + x.id + '">למחוק</button></li>';
    }).join('') + '</ul><p class="pa-meta">השאלונים לא מועברים לאף נותן שירות עד שתבחרו לשלוח פנייה.</p></section>';
  }
  function onSubmit(form, fn) { form.onsubmit = function (ev) { ev.preventDefault(); var b = form.querySelector('[type=submit]'); b.disabled = true; fn().then(function () { }, function (e) { b.disabled = false; var x = form.querySelector('.err') || $('err'); if (e.status === 401) return fail(e); x.textContent = e.message; }); }; }

  /* ---------- the family ---------- */
  function family(d) {
    // the personal area after the acceptance round (17.12): drawn by my-family.js with the same calls as below; this older page stays only if that file did not load
    if (window.KaspMy) return window.KaspMy.render(d, { api: api, esc: esc, when: when, day: day, priceHtml: priceHtml, home: home, fail: fail, enter: enter, onSubmit: onSubmit, ways: ways, wireWays: wireWays, wireOut: wireOut });
    document.title = 'השירותים שלי – כספכם';
    var byPhone = d.by === 'phone';
    app.innerHTML = head('השירותים שלי', d.who) + drafts(d.drafts) + d.unlinked.map(function (c) {
      return '<form class="pa-box" data-link="' + c.case + '"><h2>פנייה מס׳ ' + c.case + '</h2><p class="pa-meta">נשלחה ב־' + esc(when(c.created_at)) + '. כדי לפתוח אותה, הקלידו את ' + (byPhone ? 'כתובת הדוא״ל שמסרתם בה' : '4 הספרות האחרונות של הטלפון שמסרתם בה') + '.</p><label class="pa-f" for="l' + c.case + '">' + (byPhone ? 'דוא״ל' : '4 ספרות אחרונות') + '</label><input type="text" id="l' + c.case + '" dir="ltr" ' + (byPhone ? 'inputmode="email"' : 'inputmode="numeric" maxlength="4"') + ' autocomplete="off"><p class="err"></p><button class="btn mini" type="submit">פתיחה</button></form>';
    }).join('') + d.items.map(function (i) { return service(i, d); }).join('') + (!d.items.length && !d.unlinked.length ? '<div class="pa-box"><p>עוד אין כאן פניות.</p><a class="btn" href="/kaspchem/family">לבדיקה מקצועית ומקיפה</a></div>' : '') +
      '<section class="pa-box pa-contact"><h2>תזכורות ויצירת קשר</h2><p>' + (d.contact ? 'פעיל' : 'כבוי') + '</p><button type="button" class="btn link" id="contact-sw">' + (d.contact ? 'להפסיק' : 'להפעיל') + '</button></section>' + ways(d.methods) + '<div class="pa-box pa-safe"><h2>אבטחה</h2><p class="pa-meta">נכנסתם ממחשב משותף, או שאינכם בטוחים שיצאתם בכל מקום? אפשר לנתק בבת אחת את כל המכשירים.</p><button type="button" class="btn link" id="all-out">יציאה מכל המכשירים</button></div>';
    all('[data-discard]').forEach(function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת מוחקת את השאלון'; return; } b.disabled = true; api('POST', '/my/drafts/' + b.dataset.discard + '/discard', {}).then(home, fail); }; });
    wireWays();
    $('contact-sw').onclick = function () { api('PUT', '/my/consents', { draft_contact: !d.contact, source: 'personal_area' }).then(home, fail); };
    $('all-out').onclick = function () { api('POST', '/my/leave-all', {}).then(function () { data = null; try { sessionStorage.clear(); } catch (e) {} enter('נותקתם מכל המכשירים.'); }, fail); };
    all('[data-link]').forEach(function (f) { onSubmit(f, function () { return api('POST', '/my/link', byPhone ? { case: Number(f.dataset.link), email: f.querySelector('input').value.trim() } : { case: Number(f.dataset.link), last4: f.querySelector('input').value }).then(home); }); });
    all('[data-help]').forEach(function (f) { onSubmit(f, function () { return api('POST', '/my/help', { item: Number(f.dataset.help), text: f.querySelector('textarea').value }).then(home); }); });
    all('[data-ident]').forEach(function (f) { onSubmit(f, function () {
      var persons = all('[data-p]', f).map(function (x) { return { person: x.dataset.p, id: x.querySelector('[name=id]').value, issued: x.querySelector('[name=issued]').value, born: x.querySelector('[name=born]').value }; }).filter(function (x) { return x.id || x.issued || x.born; });   // one of the couple is enough
      return api('POST', '/my/identity', { item: Number(f.dataset.ident), persons: persons, consent: f.querySelector('[type=checkbox]').checked ? d.identityVersion : null }).then(home);
    }); });
    wireOut(); title();
  }
  // ways into the account (s-17; words n-21 (approved 17.12)): add an e-mail proved by its own code; remove (never the last); a merge only when asked for
  function ways(list) {
    return '<section class="pa-box pa-ways"><h2>דרכי כניסה</h2><ul>' + (list || []).map(function (m) { return '<li><span dir="ltr">' + esc(m.shown) + '</span> <button type="button" class="btn link" data-rm="' + m.id + '">להסיר</button></li>'; }).join('') + '</ul>' +
      '<form id="way-add"><label class="pa-f" for="way-email">הוספת דרך כניסה: כתובת דוא״ל</label><input id="way-email" type="email" dir="ltr" autocomplete="off"><p class="pa-meta">נשלח קוד לכתובת החדשה, כדי לוודא שהיא שלכם.</p><p class="err" id="way-err"></p><button class="btn mini" type="submit">שליחת קוד</button></form></section>';
  }
  function wireWays() {
    var form = $('way-add'), err = $('way-err'); if (!form) return;
    all('[data-rm]').forEach(function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת מסירה'; return; } api('POST', '/my/methods/' + b.dataset.rm + '/remove', {}).then(home, function (e) { err.textContent = e.message; }); }; });
    form.onsubmit = function (ev) {
      ev.preventDefault(); var email = $('way-email').value.trim();
      api('POST', '/code', { role: 'family', email: email, purpose: 'link' }).then(function (j) {
        form.innerHTML = '<label class="pa-f" for="way-code">הקלידו את 6 הספרות שנשלחו אל <bdi dir="ltr">' + esc(email) + '</bdi></label><input id="way-code" inputmode="numeric" dir="ltr" maxlength="6"><p class="err" id="way-err"></p><button class="btn mini" type="submit">אישור</button>';
        $('way-code').focus(); var e2 = $('way-err');
        form.onsubmit = function (ev2) {
          ev2.preventDefault(); var body = { kind: 'email', value: email, code: $('way-code').value, ticket: j.ticket };
          api('POST', '/my/methods', body).then(function (r) {
            if (!r.merge_offer) return home();
            form.innerHTML = '<p>' + esc(r.message) + '</p><p class="pa-meta">לאיחוד נשלח קוד חדש לכתובת.</p><button type="button" class="btn mini" id="way-merge">לאחד</button> <button type="button" class="btn link" id="way-no">לא עכשיו</button>';
            $('way-no').onclick = home;
            $('way-merge').onclick = function () { api('POST', '/code', { role: 'family', email: email, purpose: 'link' }).then(function (k) {
              form.innerHTML = '<label class="pa-f" for="way-code2">הקלידו את הקוד החדש</label><input id="way-code2" inputmode="numeric" dir="ltr" maxlength="6"><p class="err" id="way-err"></p><button class="btn mini" type="submit">לאחד</button>';
              form.onsubmit = function (ev3) { ev3.preventDefault(); api('POST', '/my/methods', { kind: 'email', value: email, code: $('way-code2').value, ticket: k.ticket, merge: true }).then(home, function (x) { $('way-err').textContent = x.message; }); };
            }); };
          }, function (x) { e2.textContent = x.status === 403 ? 'לפני שינוי בדרכי הכניסה צריך להיכנס מחדש עם קוד. צאו והיכנסו שוב, ואז נסו שוב.' : x.message; });
        };
      }, function (x) { err.textContent = x.message; });
    };
  }
  function service(i, d) {
    var missing = i.identity && i.open ? i.identity.persons.filter(function (p) { return !p.provided; }) : [];
    return '<section class="pa-box"><h2>' + esc(i.title) + '</h2><p class="pa-meta">פנייה מס׳ ' + i.case + (i.persons.length ? ' · ' + esc(i.persons.join(' ו')) : '') + '</p><p class="pa-state' + (i.todo.length ? ' wait' : i.open ? '' : ' end') + '">' + esc(i.label) + '</p><p class="pa-meta">עודכן ב־' + esc(when(i.updated_at)) + (i.expected_start_on ? ' · צפוי להתחיל ב־' + day(i.expected_start_on) : '') + '</p>' +
      (i.todo.length ? '<div class="pa-todo"><b>מה עליכם לעשות עכשיו</b><ul>' + i.todo.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' : '') +
      (i.identity && i.identity.advice ? '<p class="pa-meta">' + esc(i.identity.advice) + '</p>' : '') +
      (missing.length ? '<details class="pa-more"' + (i.identity.advice ? '' : ' open') + '><summary><b>השלמת פרטי זיהוי</b></summary><form data-ident="' + i.id + '"><p class="pa-meta">עוברים ל' + (String(i.provider).charAt(0) === 'ו' ? 'ו' : '') + esc(i.provider) + ' בלבד, מוצפנים, ולא נכתבים באף מייל.</p>' + missing.map(function (p) {
        return '<div data-p="' + p.person + '"><h3>' + esc(p.label) + '</h3><label class="pa-f">מספר זהות<input type="text" name="id" dir="ltr" inputmode="numeric" maxlength="9" autocomplete="off"></label><label class="pa-f">תאריך הנפקת תעודת הזהות<input type="date" name="issued"></label><label class="pa-f">תאריך לידה<input type="date" name="born"></label></div>';
      }).join('') + '<label class="check"><input type="checkbox"><span>' + esc(d.identityConsent) + '</span></label><p class="err"></p><button class="btn mini" type="submit">העברה מאובטחת</button></form></details>' : '') +
      (i.prep ? '<h3>' + esc(i.prep.title) + '</h3><p>' + esc(i.prep.text) + (i.prep.url ? ' <a href="' + esc(i.prep.url) + '" target="_blank" rel="noopener noreferrer">' + esc(i.prep.link) + '</a>' : '') + '</p>' : '') + (i.internal ? '' : '<h3>נותן השירות</h3><p>' + esc(i.provider) + (i.phone ? ' · <a href="tel:' + esc(i.phone) + '" dir="ltr">' + esc(i.phone) + '</a>' : '') + (i.email ? ' · <a href="mailto:' + esc(i.email) + '" dir="ltr">' + esc(i.email) + '</a>' : '') + '<br><small>מסמכים מעבירים ישירות אליו, בערוץ שהוא ימסור. לא לכספכם.</small></p>') +
      (i.price ? '<h3>המחיר שהוצג לכם</h3>' + priceHtml(i.price) : '') +
      (i.news.length ? '<h3>עדכונים</h3><ul class="pa-news">' + i.news.map(function (n) { return '<li>' + esc(n.body) + '<br><small>' + esc(n.who) + ' · ' + esc(when(n.at)) + '</small></li>'; }).join('') + '</ul>' : '') +
      (i.open ? '<details class="pa-more"><summary>צריכים עזרה מכספכם?</summary><form data-help="' + i.id + '"><label class="pa-f">במה אפשר לעזור?<textarea maxlength="400"></textarea></label><p class="pa-meta">ההודעה מגיעה לכספכם בלבד. לא כותבים כאן מספרי זהות.</p><p class="err"></p><button class="btn mini" type="submit">שליחה</button></form></details>' : '') + '</section>';
  }

  /* ---------- the provider ---------- */
  var TABS = [['fresh', 'חדשות', ['new', 'received', 'contacted']], ['remind', 'תזכורות לפעם אחרת', []], ['work', 'בטיפול', ['in_progress']], ['family', 'ממתינות למשפחה', ['waiting_for_family']], ['later', 'ממתינות לתחילת טיפול', ['not_started']], ['end', 'הסתיימו', ['completed', 'not_relevant', 'cancelled']]];
  function provider(d) {
    data = d; document.title = 'הפניות שלי – כספכם'; var f = d.figures;
    var inTab = function (t) { return d.items.filter(function (i) { return t[0] === 'remind' ? i.later : !i.later && t[2].indexOf(i.status) !== -1; }); }, cur = TABS.filter(function (t) { return t[0] === tab; })[0];
    app.innerHTML = head('הפניות שלי', d.name) + '<div class="pa-figs"><div><b>' + f.fresh + '</b>חדשות, עוד לא עודכנו</div><div><b>' + f.open + '</b>פתוחות</div><div><b>' + f.completed + '</b>הסתיימו</div><div><b>' + f.overdue + '</b>באיחור</div><div><b>' + (f.median_hours == null ? '–' : f.median_hours) + '</b>שעות עד העדכון הראשון (חציון)</div></div>' +
      '<div class="pa-tabs">' + TABS.map(function (t) { return '<button type="button" data-t="' + t[0] + '" aria-pressed="' + (t[0] === tab) + '">' + t[1] + ' (' + inTab(t).length + ')</button>'; }).join('') + '</div><div class="pa-list">' +
      (inTab(cur).map(function (i) { return '<button type="button" class="pa-item" data-i="' + i.id + '"><span><b>' + esc(i.title) + '</b><br>פנייה ' + i.case + ' · ' + esc(i.name) + '</span><span>' + esc(i.later ? 'לחזור למשפחה בפעם אחרת' : i.label) + '</span><span>' + (i.received_at ? 'התקבלה ' + esc(when(i.received_at)) : 'עוד לא נשלחה במייל') + '</span></button>'; }).join('') || '<p>אין כאן פניות.</p>') + '</div>';
    all('[data-t]').forEach(function (b) { b.onclick = function () { tab = b.dataset.t; provider(data); }; });
    all('[data-i]').forEach(function (b) { b.onclick = function () { open(b.dataset.i); }; });
    wireOut(); title();
  }
  function open(id) { api('GET', '/provider/items/' + id).then(function (d) { item(d); }, fail); }
  var NEED = { not_started: 'r s', waiting_for_family: 'n', not_relevant: 'r', cancelled: 'r' }, WORD = { received: 'קיבלתי את הפנייה', contacted: 'יצרתי קשר עם המשפחה', not_started: 'טרם התחלתי', in_progress: 'בטיפול', waiting_for_family: 'ממתין לפעולה של המשפחה', completed: 'סיימתי', not_relevant: 'השירות לא מתאים', cancelled: 'הטיפול בוטל' };
  function item(d) {
    var i = d.item, id = d.identity, open2 = i.next.length > 0;
    app.innerHTML = '<p><button type="button" class="btn link" id="up">חזרה לכל הפניות</button></p><p class="err" id="err" role="alert"></p><section class="pa-box"><h1>' + esc(i.title) + '</h1><p class="pa-meta">פנייה מס׳ ' + i.case + (i.persons.length ? ' · עבור: ' + esc(i.persons.join(' ו')) : '') + '</p><p class="pa-state' + (open2 ? '' : ' end') + '">' + esc(i.label) + (i.start_on ? ' (צפוי ב־' + day(i.start_on) + ')' : '') + '</p>' +
      '<h3>פרטי הפונה</h3><p>' + esc(i.contact.name) + ' · <a href="tel:' + esc(i.contact.phone) + '" dir="ltr">' + esc(i.contact.phone) + '</a> · <a href="mailto:' + esc(i.contact.email) + '" dir="ltr">' + esc(i.contact.email) + '</a></p>' +
      (i.subtypes.length || i.facts.length ? '<h3>מה ביקשו</h3><ul>' + i.subtypes.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + i.facts.map(function (f) { return '<li>' + esc(f.label) + ': ' + esc(f.value) + '</li>'; }).join('') + '</ul>' : '') + (i.later ? '<p class="pa-todo">המשפחה ביקשה שתזכירו לה בפעם אחרת, ולא עכשיו.</p>' : '') + (i.returns ? '<p><b>החזרות תשלומים:</b> ' + esc(i.returns) + ' <small>(התשובה נמסרה רק לכם)</small></p>' : '') + (i.price ? '<h3>המחיר שהוצג למשפחה</h3>' + priceHtml(i.price, true) : '') +
      (d.siblings.length ? '<h3>שירותים נוספים של אותה משפחה אצלכם</h3><div class="pa-row">' + d.siblings.map(function (s) { return '<button type="button" class="btn link" data-i="' + s.id + '">' + esc(s.title) + ' (' + esc(s.label) + ')</button>'; }).join('') + '</div>' : '') + '</section>' +
      (id ? identity(id) : '') +
      (open2 ? '<form class="pa-box" id="st"><h2>עדכון מצב הטיפול</h2><label class="pa-f" for="s">המצב עכשיו</label><select id="s"><option value="">בחרו</option>' + i.next.map(function (n) { return '<option value="' + n[0] + '">' + WORD[n[0]] + '</option>'; }).join('') + (i.status !== 'new' ? '<option value="' + i.status + '">בלי שינוי, רק עדכון למשפחה</option>' : '') + '</select>' +
        '<label class="pa-f" data-need="r" hidden>סיבה<input type="text" id="r" maxlength="400"></label><label class="pa-f" data-need="s" hidden>מתי צפוי להתחיל<input type="date" id="d"></label><label class="pa-f" data-need="n" hidden>מה המשפחה צריכה לעשות <small>(המשפחה תראה)</small><input type="text" id="n" maxlength="400"></label>' +
        '' + (id && id.kind !== 'grant' ? authField(id) : '') + '<label class="pa-f">עדכון למשפחה <small>(לא חובה. המשפחה תראה)</small><textarea id="u" maxlength="400"></textarea></label><label class="pa-f">הערה פנימית <small>(לא חובה. לכם ולכספכם בלבד)</small><textarea id="p" maxlength="400"></textarea></label><p class="pa-meta">לא כותבים כאן מספרי זהות או פרטי מסמכים.</p><p class="err"></p><button class="btn mini" type="submit">שמירה</button></form>' : '') +
      (d.events.length ? '<section class="pa-box"><h2>מה היה עד עכשיו</h2><ul class="pa-news">' + d.events.map(function (e) { return '<li>' + esc(e.kind === 'status' ? 'המצב שונה ל״' + e.to + '״' + (e.reason ? ': ' + e.reason : '') : e.body) + '<br><small>' + esc(e.who) + ' · ' + esc(when(e.at)) + (e.family ? ' · נראה למשפחה' : '') + '</small></li>'; }).join('') + '</ul></section>' : '');
    $('up').onclick = home; all('[data-i]').forEach(function (b) { b.onclick = function () { open(b.dataset.i); }; });
    if (open2) {
      $('s').onchange = function () { var need = NEED[$('s').value] || ''; all('[data-need]').forEach(function (l) { l.hidden = need.indexOf(l.dataset.need) === -1; }); };
      onSubmit($('st'), function () {
        var au = $('au') ? $('au').value : '', who = au ? authPersons(id) : [];
        if (!$('s').value && !au) return Promise.reject(new Error('בחרו מה לעדכן.'));
        if (au && !who) return Promise.reject(new Error('בחרו עבור מי ההרשאה.'));
        var go = $('s').value ? api('POST', '/provider/items/' + i.id + '/status', { status: $('s').value, reason: $('r').value, expected_start_on: $('d').value, next_action: $('n').value, family_update: $('u').value, internal_note: $('p').value }) : Promise.resolve();
        return who.reduce(function (p, person) { return p.then(function () { return api('POST', '/provider/items/' + i.id + '/authorization', { person: person, state: au }); }); }, go).then(function () { open(i.id); });
      });
    }
    if ($('au') && $('auw')) $('au').onchange = function () { $('auw').hidden = !$('au').value; };   // "for whom" only once an authorization is chosen
    title();
  }
  // identity details, shown at once to the agency of this request (each opening is recorded as a view); the state of the authorization per person, as text
  function identity(id) {
    if (id.kind === 'grant') return grantIdentity(id);
    var AUTH = { pending: 'עוד לא נשלח קישור', link_sent: 'נשלח קישור, ממתין לחתימה', signed: 'נחתמה' };
    return '<section class="pa-box"><h2>פרטי זיהוי והרשאות</h2><p class="pa-state' + (id.qualified ? '' : ' wait') + '">' + (id.qualified ? 'הפנייה הושלמה: פרטים והרשאות של כולם' : 'ממתין להשלמה') + '</p>' +
      id.persons.map(function (p) { var v = (id.values || []).filter(function (x) { return x.person === p.person; })[0];
        return '<h3>' + esc(p.label) + '</h3><p>' + (v ? 'מספר זהות: <bdi dir="ltr">' + esc(v.id) + '</bdi> · הונפקה: ' + day(v.issued) + (v.born ? ' · תאריך לידה: ' + day(v.born) : '') : 'פרטי הזיהוי עוד לא נמסרו') + '<br>הרשאה ב־Surense: ' + (AUTH[p.authorization] || '') + '</p>'; }).join('') +
      '<p class="pa-meta">בני זוג נחשבים פנייה אחת. כל פתיחה של המסך נרשמת.</p></section>';
  }
  // the work grant quick check (13): the four details per person, as the family gave them; no authorization (the owner, t-5 to t-7)
  function grantIdentity(id) {
    var yn = function (v) { return v === true ? 'כן' : v === false ? 'לא' : ''; };
    return '<section class="pa-box"><h2>פרטים לבדיקת מענק העבודה</h2>' + id.persons.map(function (p) { var v = (id.values || []).filter(function (x) { return x.person === p.person; })[0];
      return '<h3>' + esc(p.label) + '</h3><p>' + (v ? 'מספר זהות: <bdi dir="ltr">' + esc(v.id) + '</bdi> · הונפקה: ' + day(v.issued) + '<br>דרכון ישראלי בתוקף: ' + yn(v.passport) + ' · יציאה לחו״ל בשלוש השנים האחרונות: ' + yn(v.abroad3) : 'הפרטים לא נשמרו') + '</p>'; }).join('') +
      '<p class="pa-meta">כל פתיחה של המסך נרשמת.</p></section>';
  }
  // Surense (18.12): only the persons whose details were given; one of them is that one, two are chosen explicitly (nothing is ticked in advance)
  function authOf(id) { return id.persons.filter(function (p) { return p.provided; }); }
  function authField(id) {
    var who = authOf(id); if (!who.length) return '';
    return '<label class="pa-f">הרשאה ב־Surense <select id="au"><option value="">בלי שינוי</option><option value="link_sent">שלחתי קישור לחתימה</option><option value="signed">ההרשאה נחתמה</option></select></label>' +
      (who.length > 1 ? '<fieldset class="pa-who" id="auw" hidden><legend class="pa-f">עבור (חובה לבחור)</legend><label><input type="radio" name="auw" value="all"> שניהם</label>' + who.map(function (p) { return '<label><input type="radio" name="auw" value="' + p.person + '"> ' + esc(p.label) + '</label>'; }).join('') + '</fieldset>'
        : '<p class="pa-meta">עבור: ' + esc(who[0].label) + '</p>');
  }
  function authPersons(id) { var who = authOf(id); if (who.length === 1) return [who[0].person]; var x = app.querySelector('[name=auw]:checked'); if (!x) return null; return x.value === 'all' ? who.map(function (p) { return p.person; }) : [x.value]; }

  home();
  // a shared computer (the owner, 17.12): after signing out elsewhere, "back" must not bring this page out of the browser's memory with a family's details on it. Load it afresh: the server decides.
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
})();

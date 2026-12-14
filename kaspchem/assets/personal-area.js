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
  function enter(note) {
    if (!FAMILY) return door(note, false);
    api('GET', '/ways').then(function (w) { door(note, w.voice === true, w.demo === true); }, function (e) { if (e.status === 404) return fail(e); door(note, false); });
  }
  function door(note, voice, demo) {
    var ways = !FAMILY ? '' : '<fieldset class="pa-ways"><legend class="sr">איך תרצו לקבל את הקוד?</legend><label><input type="radio" name="way" value="email" checked><span>קוד לדוא״ל</span></label>' +
      (voice ? '<label><input type="radio" name="way" value="voice"><span>קוד בשיחת טלפון<small>שיחה קולית שמקריאה את הקוד. מתאים גם לטלפון כשר.' + (demo ? ' הדגמה בלבד: לא מתבצעת שיחה אמיתית.' : '') + '</small></span></label>' : '<label class="off"><input type="radio" disabled><span>קוד בשיחת טלפון<small>לטלפון כשר. עדיין לא פעיל.</small></span></label>') + '</fieldset>';
    app.innerHTML = '<form class="pa-box pa-enter" id="f" novalidate><h1>' + (FAMILY ? 'האזור האישי שלכם' : 'אזור נותני השירות') + '</h1><p>' + (FAMILY ? 'נכנסים עם קוד חד־פעמי. אין סיסמה.' : 'הכניסה לנותני שירות שהוזמנו, בקוד שנשלח לדוא״ל.') + '</p>' + (note ? '<p>' + esc(note) + '</p>' : '') + ways +
      '<div id="by-email"><label class="pa-f" for="email">' + (FAMILY ? 'הדוא״ל שמסרתם בפנייה' : 'דוא״ל') + '</label><input type="email" id="email" dir="ltr" autocomplete="email"></div><div id="by-voice" hidden><label class="pa-f" for="phone">הטלפון שמסרתם בפנייה</label><input type="text" inputmode="tel" id="phone" dir="ltr" autocomplete="tel"></div><p class="err" id="err" role="alert"></p><button class="btn" type="submit" id="ask">שלחו לי קוד</button></form>';
    var way = function () { var x = app.querySelector('[name=way]:checked'); return x ? x.value : 'email'; };
    all('[name=way]').forEach(function (x) { x.onchange = function () { var v = way() === 'voice'; $('by-email').hidden = v; $('by-voice').hidden = !v; $('ask').textContent = v ? 'התקשרו אליי עם קוד' : 'שלחו לי קוד'; $('err').textContent = ''; }; });
    $('f').onsubmit = function (ev) { ev.preventDefault(); var who = { role: AREA, way: way(), email: $('email').value.trim(), phone: $('phone').value.trim() }; api('POST', '/code', who).then(function (j) { who.ticket = j.ticket; code(who, j.message); }, fail); };
    title();
  }
  function code(who, msg) {
    app.innerHTML = '<form class="pa-box pa-enter" id="f" novalidate><h1>הקוד שקיבלתם</h1><p>' + esc(msg) + '</p><label class="pa-f" for="code">קוד בן 6 ספרות</label><input type="text" id="code" dir="ltr" inputmode="numeric" maxlength="6" autocomplete="one-time-code"><p class="err" id="err" role="alert"></p><button class="btn" type="submit">כניסה</button> <button type="button" class="btn link" id="again">קוד חדש</button></form>';
    $('f').onsubmit = function (ev) { ev.preventDefault(); api('POST', '/enter', Object.assign({ code: $('code').value }, who)).then(home, fail); };
    $('again').onclick = function () { enter(); }; title(); $('code').focus();
  }
  function head(h, sub) { return '<div class="pa-head"><h1>' + h + '</h1><span class="pa-meta">' + esc(sub) + ' <button type="button" class="btn link" id="out">יציאה</button></span></div><p class="err" id="err" role="alert"></p>'; }
  function wireOut() { $('out').onclick = function () { api('POST', '/leave', { role: AREA }).then(function () { data = null; enter('יצאתם מהאזור האישי.'); }, fail); }; }
  function home() { return api('GET', FAMILY ? '/my' : '/provider').then(FAMILY ? family : provider, function (e) { if (e.status === 401) return enter(); fail(e); }); }
  function onSubmit(form, fn) { form.onsubmit = function (ev) { ev.preventDefault(); var b = form.querySelector('[type=submit]'); b.disabled = true; fn().then(function () { }, function (e) { b.disabled = false; var x = form.querySelector('.err') || $('err'); if (e.status === 401) return fail(e); x.textContent = e.message; }); }; }

  /* ---------- the family ---------- */
  function family(d) {
    document.title = 'השירותים שלי – כספכם';
    var byPhone = d.by === 'phone';
    app.innerHTML = head('השירותים שלי', d.who) + d.unlinked.map(function (c) {
      return '<form class="pa-box" data-link="' + c.case + '"><h2>פנייה מס׳ ' + c.case + '</h2><p class="pa-meta">נשלחה ב־' + esc(when(c.created_at)) + '. כדי לפתוח אותה, הקלידו את ' + (byPhone ? 'כתובת הדוא״ל שמסרתם בה' : '4 הספרות האחרונות של הטלפון שמסרתם בה') + '.</p><label class="pa-f" for="l' + c.case + '">' + (byPhone ? 'דוא״ל' : '4 ספרות אחרונות') + '</label><input type="text" id="l' + c.case + '" dir="ltr" ' + (byPhone ? 'inputmode="email"' : 'inputmode="numeric" maxlength="4"') + ' autocomplete="off"><p class="err"></p><button class="btn mini" type="submit">פתיחה</button></form>';
    }).join('') + d.items.map(function (i) { return service(i, d); }).join('') + (!d.items.length && !d.unlinked.length ? '<div class="pa-box"><p>עוד אין כאן פניות.</p><a class="btn" href="/kaspchem/family">לבדיקה מקצועית ומקיפה</a></div>' : '');
    all('[data-link]').forEach(function (f) { onSubmit(f, function () { return api('POST', '/my/link', byPhone ? { case: Number(f.dataset.link), email: f.querySelector('input').value.trim() } : { case: Number(f.dataset.link), last4: f.querySelector('input').value }).then(home); }); });
    all('[data-help]').forEach(function (f) { onSubmit(f, function () { return api('POST', '/my/help', { item: Number(f.dataset.help), text: f.querySelector('textarea').value }).then(home); }); });
    all('[data-ident]').forEach(function (f) { onSubmit(f, function () {
      var persons = all('[data-p]', f).map(function (x) { return { person: x.dataset.p, id: x.querySelector('[name=id]').value, issued: x.querySelector('[name=issued]').value }; }).filter(function (x) { return x.id || x.issued; });   // one of the couple is enough
      return api('POST', '/my/identity', { item: Number(f.dataset.ident), persons: persons, consent: f.querySelector('[type=checkbox]').checked ? d.identityVersion : null }).then(home);
    }); });
    wireOut(); title();
  }
  function service(i, d) {
    var missing = i.identity && i.open ? i.identity.persons.filter(function (p) { return !p.provided; }) : [];
    return '<section class="pa-box"><h2>' + esc(i.title) + '</h2><p class="pa-meta">פנייה מס׳ ' + i.case + (i.persons.length ? ' · ' + esc(i.persons.join(' ו')) : '') + '</p><p class="pa-state' + (i.todo.length ? ' wait' : i.open ? '' : ' end') + '">' + esc(i.label) + '</p><p class="pa-meta">עודכן ב־' + esc(when(i.updated_at)) + (i.expected_start_on ? ' · צפוי להתחיל ב־' + day(i.expected_start_on) : '') + '</p>' +
      (i.todo.length ? '<div class="pa-todo"><b>מה עליכם לעשות עכשיו</b><ul>' + i.todo.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' : '') +
      (i.identity && i.identity.advice ? '<p class="pa-meta">' + esc(i.identity.advice) + '</p>' : '') +
      (missing.length ? '<details class="pa-more"' + (i.identity.advice ? '' : ' open') + '><summary><b>השלמת פרטי זיהוי</b></summary><form data-ident="' + i.id + '"><p class="pa-meta">עוברים ל' + (String(i.provider).charAt(0) === 'ו' ? 'ו' : '') + esc(i.provider) + ' בלבד, מוצפנים, ולא נכתבים באף מייל.</p>' + missing.map(function (p) {
        return '<div data-p="' + p.person + '"><h3>' + esc(p.label) + '</h3><label class="pa-f">מספר זהות<input type="text" name="id" dir="ltr" inputmode="numeric" maxlength="9" autocomplete="off"></label><label class="pa-f">תאריך הנפקת תעודת הזהות<input type="date" name="issued"></label></div>';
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
        '<label class="pa-f">עדכון למשפחה <small>(לא חובה. המשפחה תראה)</small><textarea id="u" maxlength="400"></textarea></label><label class="pa-f">הערה פנימית <small>(לא חובה. לכם ולכספכם בלבד)</small><textarea id="p" maxlength="400"></textarea></label><p class="pa-meta">לא כותבים כאן מספרי זהות או פרטי מסמכים.</p><p class="err"></p><button class="btn mini" type="submit">שמירה</button></form>' : '') +
      (d.events.length ? '<section class="pa-box"><h2>מה היה עד עכשיו</h2><ul class="pa-news">' + d.events.map(function (e) { return '<li>' + esc(e.kind === 'status' ? 'המצב שונה ל״' + e.to + '״' + (e.reason ? ': ' + e.reason : '') : e.body) + '<br><small>' + esc(e.who) + ' · ' + esc(when(e.at)) + (e.family ? ' · נראה למשפחה' : '') + '</small></li>'; }).join('') + '</ul></section>' : '');
    $('up').onclick = home; all('[data-i]').forEach(function (b) { b.onclick = function () { open(b.dataset.i); }; });
    if (open2) {
      $('s').onchange = function () { var need = NEED[$('s').value] || ''; all('[data-need]').forEach(function (l) { l.hidden = need.indexOf(l.dataset.need) === -1; }); };
      onSubmit($('st'), function () { if (!$('s').value) return Promise.reject(new Error('בחרו מה המצב עכשיו.')); return api('POST', '/provider/items/' + i.id + '/status', { status: $('s').value, reason: $('r').value, expected_start_on: $('d').value, next_action: $('n').value, family_update: $('u').value, internal_note: $('p').value }).then(function () { open(i.id); }); });
    }
    if (id) wireIdentity(i.id); title();
  }
  function identity(id) {
    var here = id.persons.some(function (p) { return p.waiting_here; });
    return '<section class="pa-box"><h2>פרטי זיהוי והרשאות</h2><p class="pa-state' + (id.qualified ? '' : ' wait') + '">' + (id.qualified ? 'הפנייה הושלמה: פרטים והרשאות של כולם' : 'ממתין להשלמה') + '</p><p class="pa-meta">בני זוג נחשבים פנייה אחת.</p>' + id.persons.map(function (p) {
      return '<h3>' + esc(p.label) + '</h3><p>פרטי זיהוי: ' + (p.handed_over ? 'נקלטו אצלכם ונמחקו מכאן' : p.waiting_here ? 'מוכנים לצפייה' : 'ממתינים להשלמה של המשפחה') + ' · הרשאה: ' + { pending: 'עוד לא נשלחה', link_sent: 'הקישור נשלח, ממתין לחתימה', signed: 'נחתמה' }[p.authorization] + '</p>' +
        (p.authorization !== 'signed' ? '<div class="pa-row">' + (p.authorization === 'pending' ? '<button type="button" class="btn mini ghost" data-auth="link_sent" data-p="' + p.person + '">שלחתי קישור לחתימה</button>' : '') + '<button type="button" class="btn mini ghost" data-auth="signed" data-p="' + p.person + '">ההרשאה נחתמה</button></div>' : '');
    }).join('') + (here ? '<div id="sec"><button type="button" class="btn mini" id="see">הצגת פרטי הזיהוי</button><p class="pa-meta">כל צפייה נרשמת.</p></div>' : '') + '</section>';
  }
  function wireIdentity(item) {
    all('[data-auth]').forEach(function (b) { b.onclick = function () { api('POST', '/provider/items/' + item + '/authorization', { person: b.dataset.p, state: b.dataset.auth }).then(function () { open(item); }, fail); }; });
    var see = $('see'); if (!see) return;
    see.onclick = function () { api('POST', '/provider/items/' + item + '/identity', {}).then(function (d) {
      $('sec').innerHTML = '<div class="pa-secret">' + d.persons.map(function (p) { return '<p><b>' + esc(p.label) + '</b><br>מספר זהות: <bdi dir="ltr">' + esc(p.id) + '</bdi> · הונפקה: ' + day(p.issued) + '</p>'; }).join('') + '<button type="button" class="btn mini" id="got">קלטתי אצלי, למחוק מכאן</button></div>';
      $('got').onclick = function () { api('POST', '/provider/items/' + item + '/identity/done', { seen: d.persons.map(function (p) { return { person: p.person, at: p.at }; }) }).then(function () { open(item); }, fail); };
    }, fail); };
  }

  home();
})();

/*
 * The administration of the family route: three screens inside the existing dashboard (its menu, its tables, its sign-in). admin.js adds them to the menu only when the server says the route is open.
 * An identity number is never received here: the server sends only "complete / missing".
 */
(function () {
  'use strict';
  var TEST_USER = null, U = null, filter = 'all';
  function api(method, path, body) {
    var h = { 'Content-Type': 'application/json' }; if (method !== 'GET') h['X-Kaspchem'] = '1'; if (TEST_USER) h['x-test-user'] = TEST_USER;
    return fetch('/api/kaspchem/family/admin' + path, { method: method, headers: h, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Object.assign(new Error(j.error || 'error'), { status: r.status, userMessage: j.message }); return j; }); });
  }
  function as(testUser) { TEST_USER = testUser; }
  function $(id) { return document.getElementById(id); }
  function all(sel) { return [].slice.call(U.view.querySelectorAll(sel)); }
  function oops(e) { if (e.status === 401 || e.status === 403) return U.fail(e); U.toast(e.userMessage || 'הפעולה לא הצליחה'); }
  function pill(t, cls) { return '<span class="pill' + (cls ? ' ' + cls : '') + '">' + U.esc(t) + '</span>'; }
  function day(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('.') : ''; }
  var CLOSED = ['completed', 'not_relevant', 'cancelled'];
  var isOpen = function (i) { return CLOSED.indexOf(i.status) === -1; };
  var late = function (c, i) { return isOpen(i) && ((i.status === 'new' && i.delivery === 'sent' && Date.now() - Date.parse(c.first_sent) > 864e5) || (i.status === 'not_started' && i.start_on && i.start_on < new Date().toISOString().slice(0, 10))); };
  var DELIVERY = { queued: 'ממתינה לשליחה', sending: 'בשליחה', sent: 'נשלחה', failed: 'נכשלה', unconfirmed: 'לא ידוע אם נמסרה', blocked: 'חסומה' };

  /* ---------- cases ---------- */
  var QUEUES = [['all', 'כל התיקים', function () { return true; }], ['held', 'חשד לכפילות', function (c) { return c.held > 0; }], ['unsent', 'לא נשלחו או נכשלו', function (c) { return c.unsent > 0; }], ['wait', 'ממתינים לתגובת ספק', function (c) { return c.items.some(function (i) { return i.status === 'new' && i.route === 'provider'; }); }],
    ['late', 'באיחור', function (c) { return c.items.some(function (i) { return late(c, i); }); }], ['work', 'בטיפול', function (c) { return c.items.some(function (i) { return i.status === 'in_progress'; }); }], ['family', 'ממתינים למשפחה', function (c) { return c.items.some(function (i) { return i.status === 'waiting_for_family'; }); }],
    ['ours', 'לטיפול כספכם', function (c) { return c.items.some(function (i) { return i.route === 'internal' && isOpen(i); }); }], ['end', 'הסתיימו', function (c) { return !c.items.some(isOpen); }]];
  function cases(u) {
    U = u; back = null;
    api('GET', '/cases').then(function (d) {
      var cur = QUEUES.filter(function (q) { return q[0] === filter; })[0], list = d.cases.filter(cur[2]);
      U.view.innerHTML = U.H('תיקי משפחה', '<button type="button" class="btn sec mini" id="rem">שליחת תזכורות (24 שעות)</button>') + '<div class="row">' + QUEUES.map(function (q) { return '<button type="button" class="btn mini' + (q[0] === filter ? '' : ' sec') + '" data-q="' + q[0] + '">' + q[1] + ' (' + d.cases.filter(q[2]).length + ')</button>'; }).join('') + '</div>' +
        '<div class="scroll"><table class="tbl"><thead><tr><th>תיק</th><th>משפחה</th><th>שירותים</th><th>נכנס</th></tr></thead><tbody>' + (list.map(function (c) {
          return '<tr class="click" data-c="' + c.id + '" tabindex="0"><td>' + c.id + '</td><td>' + U.esc(c.contact_name) + (c.test ? ' ' + pill('בדיקה', 'new') : '') + '<br><span dir="ltr">' + U.esc(c.contact_phone) + '</span>' + (c.asked_help ? '<br>' + pill('ביקשו עזרה', 'new') : '') + '</td><td>' + c.items.map(function (i) {
            return '<div>' + U.esc(i.title) + ' · ' + U.esc(i.provider || 'כספכם') + ' ' + pill(d.labels[i.status]) + (i.route === 'provider' && i.delivery !== 'sent' ? ' ' + pill('השליחה: ' + (DELIVERY[i.delivery] || i.delivery), 'new') : '') + (late(c, i) ? ' ' + pill('באיחור', 'new') : '') + (i.hold === 'held' ? ' ' + pill('חשד לכפילות: ממתין להחלטה', 'new') : '') + '</div>';
          }).join('') + '</td><td>' + U.fdate(c.created_at) + '</td></tr>';
        }).join('') || '<tr><td colspan="4">אין כאן תיקים</td></tr>') + '</tbody></table></div>';
      all('[data-q]').forEach(function (b) { b.onclick = function () { filter = b.dataset.q; cases(U); }; });
      all('[data-c]').forEach(function (r) { r.onclick = function () { one(r.dataset.c); }; r.onkeydown = function (e) { if (e.key === 'Enter') one(r.dataset.c); }; });
      $('rem').onclick = function () { api('POST', '/reminders', {}).then(function (r) { U.toast(r.stopped ? 'שליחת המיילים סגורה, ולכן לא נשלחו תזכורות' : r.due ? 'נשלחו ' + r.sent + ' תזכורות' : 'אין פניות שממתינות יותר מ־24 שעות'); cases(U); }, oops); };
    }, oops);
  }
  var KIND = { provider_referral: 'פנייה לנותן השירות', family_summary: 'סיכום למשפחה', provider_reminder: 'תזכורת לנותן השירות', certificate: 'התעודה למשפחה' };
  var kindOf = function (o) { return /^dupx:/.test(o.dedupe_key || '') ? 'הודעה למשפחה: לא הועבר שוב' : /^ref:\d+:\d+:r\d+$/.test(o.dedupe_key || '') ? 'פנייה לנותן השירות (אחרי בדיקת כפילות)' : KIND[o.kind]; };
  function one(id) {
    api('GET', '/cases/' + id).then(function (d) {
      var c = d.case;
      U.view.innerHTML = U.H('תיק ' + c.id + ' · ' + U.esc(c.contact_name) + (c.test ? ' ' + pill('פניית בדיקה', 'new') : ''), '<button type="button" class="btn sec mini" data-test="' + c.id + '" data-on="' + (c.test ? 1 : '') + '">' + (c.test ? 'ביטול סימון הבדיקה' : 'סימון כפניית בדיקה') + '</button> <button type="button" class="btn sec mini" id="up">חזרה</button>') + caseBody(d);
      $('up').onclick = function () { if (back) back(); else cases(U); };
      wireCase(U.view, function () { one(id); });
    }, oops);
  }
  var back = null;   // where "חזרה" of a single case goes (the family file sets it)
  // the body of one case: contact details and answers, its messages, and its services with every action
  function caseBody(d) {
    var c = d.case;
    return '<div class="panel"><p><span dir="ltr">' + U.esc(c.contact_phone) + '</span> · <span dir="ltr">' + U.esc(c.contact_email) + '</span><br>נכנס ב־' + U.fdate(c.created_at) + (c.station ? ' · בעמדה' : '') + ' · נוסח הסכמה <span dir="ltr">' + U.esc(c.consent_version) + '</span></p><details><summary>תשובות השאלון</summary>' + c.readable.map(function (q) { return '<div class="qa"><b>' + U.esc(q.question) + '</b>' + U.esc(q.answer) + '</div>'; }).join('') + '</details></div>' +
      '<h3>הודעות</h3><div class="scroll"><table class="tbl"><thead><tr><th>הודעה</th><th>מצב</th><th>ניסיונות</th><th></th></tr></thead><tbody>' + d.outbox.map(function (o) {
        return '<tr><td>' + kindOf(o) + (o.provider ? ' · ' + U.esc(o.provider) : '') + '</td><td>' + pill(DELIVERY[o.state], o.state === 'sent' ? '' : 'new') + (o.mail_mode === 'sink' ? ' (תיבת בדיקות)' : '') + (o.sent_at ? '<br>' + U.fdate(o.sent_at) : '') + (o.last_error ? '<br><small dir="ltr">' + U.esc(o.last_error) + '</small>' : '') + '</td><td>' + o.attempts + ' מתוך ' + d.max_attempts + '</td><td>' + (o.state !== 'sent' ? '<button type="button" class="btn sec mini" data-retry="' + o.id + '" data-sure="' + (o.state === 'unconfirmed' || o.state === 'sending' ? 1 : '') + '">שליחה חוזרת</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div><h3>שירותים</h3>' + d.items.map(function (i) { return itemHtml(i); }).join('');
  }
  function wireCase(root, reload) {
    var each = function (sel, fn) { [].forEach.call(root.querySelectorAll(sel), fn); };
    each('[data-test]', function (b) { b.onclick = function () { var on = !!b.dataset.on; api('POST', '/cases/' + b.dataset.test + '/test', { test: !on }).then(function () { U.toast(on ? 'הסימון הוסר' : 'סומנה כפניית בדיקה. לא תיספר בנתונים'); reload(); }, oops); }; });
    each('[data-retry]', function (b) { b.onclick = function () {
      if (b.dataset.sure && !b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'בדקתי ב״נשלחו״ שלא נשלחה. לשלוח'; return; }
      api('POST', '/outbox/' + b.dataset.retry + '/retry', { confirmed: !!b.dataset.armed, family_asked: !!b.dataset.asked }).then(function () { reload(); }, function (e) { if (e.message === 'family_contact_required') { b.dataset.asked = 1; b.textContent = 'פנינו למשפחה והיא מעוניינת. לשלוח'; } oops(e); });
    }; });
    each('form[data-st]', function (f) {
      var v = function (n) { return f.querySelector('[name=' + n + ']').value; };
      f.onsubmit = function (e) { e.preventDefault(); api('POST', '/items/' + f.dataset.st + '/status', { status: v('status'), reason: v('reason'), next_action: v('reason'), expected_start_on: v('start'), family_update: v('update'), internal_note: v('note') }).then(function () { U.toast('נשמר'); reload(); }, oops); };
    });
    each('form[data-re]', function (f) { f.onsubmit = function (e) { e.preventDefault(); api('POST', '/items/' + f.dataset.re + '/reopen', { reason: f.querySelector('input').value }).then(function () { reload(); }, oops); }; });
    each('[data-erase-ask]', function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת שולחת את הבקשה למנהל ראשי'; return; } b.disabled = true; api('POST', '/items/' + b.dataset.eraseAsk + '/identity/erase-request', {}).then(function () { U.toast('הבקשה נשלחה למנהל ראשי'); reload(); }, oops); }; });
    each('[data-erase-no]', function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת: לא לבצע את המחיקה'; return; } api('POST', '/items/' + b.dataset.eraseNo + '/identity/erase-decline', {}).then(function () { U.toast('הבקשה נסגרה בלי מחיקה'); reload(); }, oops); }; });
    each('form[data-note]', function (f) { f.onsubmit = function (e) { e.preventDefault(); var v = f.querySelector('input').value.trim(); if (!v) return; api('POST', '/items/' + f.dataset.note + '/note', { body: v }).then(function () { U.toast('ההערה נשמרה'); reload(); }, oops); }; });
    each('[data-erase]', function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת מוחקת לצמיתות'; return; } api('POST', '/items/' + b.dataset.erase + '/identity/erase', {}).then(function () { U.toast('פרטי הזיהוי נמחקו'); reload(); }, oops); }; });
    var twice = function (b, sure, go) { b.onclick = function (e) { e.preventDefault(); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = sure; return; } b.disabled = true; go(); }; };
    each('[data-release]', function (b) { twice(b, 'לחיצה נוספת משחררת ושולחת לנותן השירות', function () { api('POST', '/items/' + b.dataset.release + '/release', {}).then(function (r) { U.toast(r.state === 'sent' ? 'שוחרר ונשלח לנותן השירות' : 'שוחרר. ההודעה: ' + (DELIVERY[r.state] || r.state)); reload(); }, oops); }); });
    each('[data-dup]', function (b) { twice(b, 'לחיצה נוספת מבטלת ושולחת הודעה למשפחה', function () { api('POST', '/items/' + b.dataset.dup + '/duplicate', {}).then(function (r) { U.toast('בוטל ככפולה. ההודעה למשפחה: ' + (DELIVERY[r.notice] || r.notice)); reload(); }, oops); }); });
    each('[data-goto]', function (a) { a.onclick = function (e) { e.preventDefault(); file(a.dataset.goto); }; });
    each('[data-svc]', function (s) { s.onchange = function () { if (s.value) api('POST', '/items/' + s.dataset.svc + '/service', { service_id: Number(s.value) }).then(function () { U.toast('הסיווג נשמר'); reload(); }, oops); }; });
  }

  /* ---------- phase A of the new structure (the owner, 17.12.2026): the families, one family's file, the control centre's tasks ---------- */
  // A family is the cases whose phone and e-mail are both the same (the server groups them, for the eye only: nothing is merged, and no one sees more than before).
  var FFILTER = 'need', FPAGE = 0, FAM = null;
  var FSTATE = { held: 'חשד לכפילות', unsent: 'הודעה לא נשלחה', late: 'נותן השירות באיחור', help: 'ביקשו עזרה', internal: 'לטיפול כספכם', identity: 'חסרים פרטי זיהוי', waiting: 'ממתינים למשפחה זמן רב', family: 'ממתינים למשפחה', open: 'בטיפול', done: 'הסתיימו', none: 'בלי שירותים' };
  var FQUICK = [['need', 'דורש טיפול', function (f) { return f.needs > 0; }], ['open', 'פתוחים', function (f) { return f.open > 0; }], ['done', 'הסתיימו', function (f) { return f.services > 0 && f.open === 0; }], ['all', 'הכול', function () { return true; }]];
  function families(u, quick) {
    U = u; back = null; if (quick) { FFILTER = quick; FPAGE = 0; }
    api('GET', '/families').then(function (d) {
      FAM = d.families; var cur = FQUICK.filter(function (q) { return q[0] === FFILTER; })[0], list = FAM.filter(cur[2]), page = list.slice(FPAGE * 50, FPAGE * 50 + 50);
      U.view.innerHTML = U.H('משפחות') + '<p class="ia-small">משפחה אחת היא כל הפניות שהטלפון וגם הדוא״ל שלהן זהים. הקיבוץ הוא לתצוגה בלבד: לא מוזג ולא נמחק דבר. לחיפוש לפי שם, טלפון או מספר תיק: תיבת החיפוש למעלה.</p>' +
        '<div class="chips" role="group" aria-label="סינון מהיר">' + FQUICK.map(function (q) { return '<button type="button" data-fq="' + q[0] + '" aria-pressed="' + (q[0] === FFILTER) + '">' + q[1] + ' (' + FAM.filter(q[2]).length + ')</button>'; }).join('') + '</div>' +
        '<div class="scroll"><table class="tbl fam-list"><thead><tr><th>משפחה</th><th>טלפון</th><th>שירותים</th><th>מצב</th><th>עדכון אחרון</th></tr></thead><tbody>' + (page.map(function (f) {
          return '<tr class="click" tabindex="0" data-file="' + f.handle + '"><td><b>' + U.esc(f.name) + '</b>' + (f.test ? ' ' + pill('בדיקה', 'new') : '') + (f.station ? ' ' + pill('חפ״ק') : '') + (f.related ? ' ' + pill('ייתכן שקשור למשפחה אחרת', 'new') : '') + (f.cases > 1 ? '<br><small>' + f.cases + ' פניות</small>' : '') + '</td><td dir="ltr">' + U.esc(f.phone) + '</td><td>' + f.open + ' פתוחים מתוך ' + f.services + '</td><td>' + pill(FSTATE[f.state] + (f.needs > 1 ? ' ועוד ' + (f.needs - 1) : ''), f.needs ? 'new' : '') + '</td><td>' + U.fdate(f.last) + '</td></tr>';
        }).join('') || '<tr><td colspan="5">אין כאן משפחות</td></tr>') + '</tbody></table></div>' +
        (list.length > 50 ? '<p class="row"><button type="button" class="btn sec mini" data-fp="-1"' + (FPAGE ? '' : ' disabled') + '>הקודמים</button> <span>' + (FPAGE * 50 + 1) + '–' + Math.min(list.length, FPAGE * 50 + 50) + ' מתוך ' + list.length + '</span> <button type="button" class="btn sec mini" data-fp="1"' + ((FPAGE + 1) * 50 < list.length ? '' : ' disabled') + '>הבאים</button></p>' : '');
      all('[data-fq]').forEach(function (b) { b.onclick = function () { FFILTER = b.dataset.fq; FPAGE = 0; families(U); }; });
      all('[data-fp]').forEach(function (b) { b.onclick = function () { FPAGE += Number(b.dataset.fp); families(U); }; });
      all('[data-file]').forEach(function (r) { var go = function () { file(r.dataset.file); }; r.onclick = go; r.onkeydown = function (e) { if (e.key === 'Enter') go(); }; });
    }, oops);
  }
  var TASKTEXT = {
    held: function (t) { return 'חשד לכפילות: ממתין להחלטה'; }, unsent: function (t) { return (t.mail === 'provider_referral' ? 'הפנייה לנותן השירות' : 'הודעה') + (t.provider ? ' (' + t.provider + ')' : '') + ': ' + (DELIVERY[t.state] || t.state); },
    late: function (t) { return 'נותן השירות לא הגיב בזמן' + (t.provider ? ' (' + t.provider + ')' : ''); }, help: function () { return 'המשפחה ביקשה עזרה'; }, internal: function () { return 'לטיפול כספכם, עוד לא טופל'; },
    identity: function (t) { return 'חסרים פרטי זיהוי' + (t.persons > 1 ? ' של ' + t.persons + ' אנשים' : ''); }, waiting: function () { return 'ממתין למשפחה יותר משבוע'; },
    draft: function () { return 'שאלון שמור, והמשפחה הסכימה שנפנה אליה'; }, erase: function (t) { return 'בקשה למחוק פרטי זיהוי, מ־' + t.by + '. לביצוע או לדחייה'; }, prices: function (t) { return t.count + ' מחירים מחכים להחלטה'; }
  };
  var TASKGO = { erase: 'להחלטה', held: 'להחלטה', unsent: 'לבדיקה', draft: 'לשאלון', prices: 'למחירון' };
  function since(d) { if (!d) return ''; var n = Math.floor((Date.now() - Date.parse(d)) / 864e5); return n <= 0 ? 'היום' : n === 1 ? 'מאתמול' : 'לפני ' + n + ' ימים'; }
  function taskRows(list) {
    return '<ul class="todo tasks">' + list.map(function (t) {
      var urgent = t.kind === 'held' || t.kind === 'unsent' || t.kind === 'erase';
      return '<li class="' + (urgent ? 'bad' : t.kind === 'late' ? 'late' : '') + '"><span><strong>' + (t.family ? U.esc(t.family) + (t.title ? ' · ' + U.esc(t.title) : '') : t.kind === 'draft' ? '<span dir="ltr">' + U.esc(t.who) + '</span>' : 'מחירון') + ':</strong> ' + U.esc(TASKTEXT[t.kind](t)) + (t.test ? ' ' + pill('בדיקה') : '') + (t.since ? ' <small class="wait">' + since(t.since) + '</small>' : '') + '</span>' +
        '<button type="button" class="btn mini' + (urgent ? '' : ' sec') + '" data-task="' + t.kind + '" data-h="' + (t.handle || '') + '" data-i="' + (t.item || '') + '" data-dr="' + (t.draft || '') + '">' + (TASKGO[t.kind] || 'לתיק') + '</button></li>';
    }).join('') + '</ul>';
  }
  function wireTasks(root, goPrices) {
    [].forEach.call(root.querySelectorAll('[data-task]'), function (b) { b.onclick = function () {
      if (b.dataset.task === 'prices') return goPrices();
      if (b.dataset.task === 'draft') return draftView(b.dataset.dr);
      file(b.dataset.h, b.dataset.i);
    }; });
  }
  // one family's file: everything about it in one place. Every case keeps every action it had; the summary on top lists all its services, one click to any of them.
  function file(handle, focus) {
    OPEN = focus || null;
    api('GET', '/families/' + handle).then(function (d) {
      var f = d.family, items = [];
      d.cases.forEach(function (c) { c.items.forEach(function (i) { items.push(Object.assign({ case: c.case.id, test: c.case.test }, i)); }); });
      back = function () { file(handle); };
      U.view.innerHTML = U.H('תיק משפחה · ' + U.esc(f.name), '<button type="button" class="btn sec mini" id="fam-up">לכל המשפחות</button>') +
        '<div class="panel fam-head"><p><span dir="ltr">' + U.esc(f.phone) + '</span> · <span dir="ltr">' + U.esc(f.email) + '</span>' + (f.account ? ' · ' + pill('יש אזור אישי') : '') + (f.station ? ' · ' + pill('חפ״ק') : '') + '</p>' +
        (f.basis ? '<p class="ia-small">' + d.cases.length + ' פניות קובצו כאן כי הטלפון וגם הדוא״ל שלהן זהים. הקיבוץ לתצוגה בלבד.</p>' : '') +
        (f.related.length ? '<p>' + pill('ייתכן שקשור', 'new') + ' ' + f.related.map(function (r) { return '<a href="#" data-goto="' + r.handle + '">' + U.esc(r.name) + '</a> (' + (r.how === 'phone' ? 'אותו טלפון, דוא״ל אחר' : 'אותו דוא״ל, טלפון אחר') + ')'; }).join(', ') + '. <small>לא קובץ, כי הזיהוי אינו ודאי.</small></p>' : '') + '</div>' +
        (d.tasks.length ? '<h2 class="sec-h">דורש טיפול</h2>' + taskRows(d.tasks) : '') +
        '<h2 class="sec-h">השירותים (' + items.length + ')</h2>' + (items.length ? '<div class="scroll"><table class="tbl fam-svc"><thead><tr><th>שירות</th><th>נותן השירות</th><th>מצב</th><th>פנייה</th><th></th></tr></thead><tbody>' + items.map(function (i) {
          return '<tr><td>' + U.esc(i.title) + (i.hold && i.hold.state === 'held' ? ' ' + pill('חשד לכפילות', 'new') : '') + (i.persons.length ? '<br><small>עבור: ' + U.esc(i.persons.join(' ו')) + '</small>' : '') + '</td><td>' + U.esc(i.provider || 'כספכם') + '</td><td>' + pill(i.label, i.closed ? '' : 'new') + (i.family_label ? '<br><small>המשפחה רואה: ' + U.esc(i.family_label) + '</small>' : '') + '</td><td>' + i.case + '</td><td><button type="button" class="btn sec mini" data-show="' + i.id + '">לפרטים ולעדכון</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="panel">אין שירותים.</p>') +
        (d.drafts.length ? '<h2 class="sec-h">שאלונים שמורים</h2><ul class="todo">' + d.drafts.map(function (x) { return '<li><span><strong>שאלון ' + x.id + '</strong> · ' + (x.entry === 'focus' ? 'תחום: ' + U.esc((x.areas || []).join(', ')) : 'מקיפה') + ' · עודכן ' + U.fdate(x.updated_at) + (x.origin === 'station' ? ' ' + pill('חפ״ק') : '') + '</span><button type="button" class="btn sec mini" data-draft="' + x.id + '">לשאלון</button></li>'; }).join('') + '</ul>' : '') +
        '<h2 class="sec-h">הפניות</h2>' + d.cases.map(function (c) {
          var open = c.items.filter(function (i) { return !i.closed; }).length;   // closed by default: the table of services above opens the right one in one click
          return '<details class="panel fam-case" id="case-' + c.case.id + '"' + (d.cases.length === 1 ? ' open' : '') + '><summary><b>פנייה ' + c.case.id + '</b> · ' + U.fdate(c.case.created_at) + ' · ' + c.items.length + ' שירותים' + (open ? ', ' + open + ' פתוחים' : '') + ' · הודעות, תשובות והיסטוריה' + (c.case.test ? ' ' + pill('פניית בדיקה', 'new') : '') + '</summary><p><button type="button" class="btn sec mini" data-test="' + c.case.id + '" data-on="' + (c.case.test ? 1 : '') + '">' + (c.case.test ? 'ביטול סימון הבדיקה' : 'סימון כפניית בדיקה') + '</button></p>' + caseBody(c) + '</details>';
        }).join('');
      $('fam-up').onclick = function () { back = null; families(U); };
      wireTasks(U.view, function () { if (U.go) U.go('prices'); });
      wireCase(U.view, function () { file(handle, OPEN); });   // after a save the same service stays open, in view
      all('[data-draft]').forEach(function (b) { b.onclick = function () { draftView(b.dataset.draft); }; });
      all('[data-show]').forEach(function (b) { b.onclick = function () { show(b.dataset.show); }; });
      if (focus) show(focus);
    }, oops);
  }
  var OPEN = null;
  function show(item) {   // open the panel of one service and bring it into view, its update form open
    var el = document.getElementById('it-' + item); if (!el) return; OPEN = item;
    var c = el.closest('details.fam-case'); if (c) c.open = true;
    var up = el.querySelector('details'); if (up) up.open = true;
    el.scrollIntoView({ block: 'start' }); el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true });
  }
  /* ---------- the station worker (the owner, 17.12): three actions only. A family is reached by taking it in, or by its full phone AND full e-mail; nothing else is listed. ---------- */
  var idleT = null;
  function idle() { clearTimeout(idleT); idleT = setTimeout(function () { if (document.querySelector('.st-file')) station(U); }, 5 * 60000); }   // a family's file does not stay on a station screen
  function station(u) {
    U = u; back = null; clearTimeout(idleT);
    U.view.innerHTML = U.H('עמדת חפ״ק') + '<div class="st-acts"><a class="st-act" id="st-new" href="/kaspchem/family?station=1&amp;staff=1"><b>קליטת משפחה חדשה</b><span>ביצוע הבדיקה עם המשפחה. הפנייה נרשמת על שמך.</span></a>' +
      '<button type="button" class="st-act" id="st-find"><b>איתור משפחה קיימת</b><span>טלפון מלא ודוא״ל מלא, כפי שהמשפחה מסרה.</span></button><button type="button" class="st-act" id="st-day"><b>הפעילות שלי היום</b><span>המשפחות שקלטת או איתרת היום.</span></button></div><div id="st-body"></div>';
    $('st-find').onclick = locate; $('st-day').onclick = today; today();
  }
  function locate() {
    $('st-body').innerHTML = '<form class="panel st-form" id="st-loc" novalidate autocomplete="off"><h2>איתור משפחה קיימת</h2><p class="ia-small">שני הפרטים, מלאים ובדיוק כפי שנמסרו בפנייה. בלי חיפוש חלקי ובלי רשימה. כל איתור נרשם.</p>' +
      '<label>טלפון <input type="text" id="st-ph" inputmode="tel" dir="ltr" autocomplete="off"></label><label>דוא״ל <input type="email" id="st-em" dir="ltr" autocomplete="off"></label><p class="err" id="st-err" role="alert"></p><button class="btn">איתור</button></form>';
    $('st-ph').focus();
    $('st-loc').onsubmit = function (e) { e.preventDefault(); $('st-err').textContent = ''; api('POST', '/station/locate', { phone: $('st-ph').value, email: $('st-em').value }).then(function (r) { stationFile(r.handle); }, function (er) { if (er.status === 401 || er.status === 403) return U.fail(er); $('st-err').textContent = er.userMessage || 'לא נמצא.'; }); };
  }
  var SOURCE = { intake: 'נקלטה כאן', located: 'אותרה', assigned: 'הוקצתה' };
  function today() {
    api('GET', '/station/today').then(function (d) {
      $('st-body').innerHTML = '<h2 class="sec-h">הפעילות שלי היום (' + d.cases.length + ')</h2>' + (d.cases.length ? '<ul class="todo">' + d.cases.map(function (c) {
        return '<li><span><strong>' + U.esc(c.contact_name) + '</strong> <span dir="ltr">' + U.esc(c.contact_phone) + '</span> · ' + SOURCE[c.source] + ' · ' + c.open + ' פתוחים מתוך ' + c.services + ' <small class="wait">' + U.fdate(c.created_at) + '</small></span><button type="button" class="btn sec mini" data-stf="' + c.case_id + '">לתיק</button></li>'; }).join('') + '</ul>' : '<p class="panel">עוד לא קלטת או איתרת משפחות היום.</p>');
      all('[data-stf]').forEach(function (b) { b.onclick = function () { stationFile(b.dataset.stf); }; });
    }, oops);
  }
  // the station's file, as the server cut it: who, the services, their state, and an update or a note (the provider's own states are not offered)
  function stationFile(handle) {
    api('GET', '/families/' + handle).then(function (d) {
      var f = d.family, items = []; d.cases.forEach(function (c) { c.items.forEach(function (i) { items.push(i); }); });
      U.view.innerHTML = '<div class="st-file">' + U.H('משפחת ' + U.esc(f.name), '<button type="button" class="btn sec mini" id="st-back">סיום וחזרה לעמדה</button>') + '<p><span dir="ltr">' + U.esc(f.phone) + '</span></p>' + items.map(function (i) {
        var next = i.route === 'provider' ? i.next.filter(function (n) { return n[0] === 'cancelled'; }) : i.next;
        return '<div class="panel" id="it-' + i.id + '"><h3>' + U.esc(i.title) + ' ' + pill(i.label, i.closed ? '' : 'new') + '</h3><p>' + U.esc(i.provider || 'כספכם') + (i.persons.length ? ' · עבור: ' + U.esc(i.persons.join(' ו')) : '') + '<br><small>המשפחה רואה: ' + U.esc(i.family_label) + '</small></p>' +
          (i.closed ? '' : '<details><summary>עדכון</summary><form data-st="' + i.id + '"><label>מצב <select name="status"><option value="' + i.status + '">בלי שינוי</option>' + next.map(function (n) { return '<option value="' + n[0] + '">' + n[1] + '</option>'; }).join('') + '</select></label><label>סיבה <input type="text" name="reason" maxlength="400"></label><label>עדכון למשפחה <input type="text" name="update" maxlength="400"></label><label>הערה פנימית <input type="text" name="note" maxlength="400"></label>' +
            (i.route === 'provider' ? '<p class="ia-small">את מצב הטיפול קובע נותן השירות. כאן כותבים עדכון או הערה, או מבטלים לבקשת המשפחה.</p>' : '') + '<button class="btn mini">שמירה</button></form></details>') + '</div>';
      }).join('') + '</div>';
      $('st-back').onclick = function () { station(U); };
      all('form[data-st]').forEach(function (fm) { var v = function (n) { return fm.querySelector('[name=' + n + ']').value; }; fm.onsubmit = function (e) { e.preventDefault(); api('POST', '/items/' + fm.dataset.st + '/status', { status: v('status'), reason: v('reason'), next_action: v('reason'), family_update: v('update'), internal_note: v('note') }).then(function () { U.toast('נשמר'); stationFile(handle); }, oops); }; });
      ['click', 'keydown', 'input'].forEach(function (ev) { U.view.addEventListener(ev, idle, { passive: true }); }); idle();
      var h = U.view.querySelector('h1'); if (h) { h.setAttribute('tabindex', '-1'); h.focus(); }
    }, function (er) { if (er.status === 401 || er.status === 403) return U.fail(er); U.toast('התיק אינו זמין לך'); station(U); });
  }

  /* ---------- the staff: who may work in the administration, and in which role (a main administrator only) ---------- */
  var ROLE_WORD = { office: 'עובד משרד', station: 'עובד חפ״ק' };
  function staffScreen(u) {
    U = u; back = null;
    api('GET', '/staff').then(function (d) {
      U.view.innerHTML = U.H('צוות והרשאות') + '<p>מנהלים ראשיים נקבעים בהגדרות השרת בלבד, ואינם נוספים מכאן. עובד משרד: עבודה יומיומית בתיקים, בלי הגדרות, מחירים וייצוא. עובד חפ״ק: קליטה, איתור בשני פרטים מלאים, והפעילות שלו היום. שלילה חלה מיד, גם על חיבור פתוח.</p>' +
        (d.ready ? '' : '<p class="warn">טבלת הצוות עוד לא קיימת במסד הזה (מיגרציה 008). כרגע רק מנהלים ראשיים יכולים להיכנס.</p>') +
        '<form class="panel row" id="sf-add"><label>דוא״ל (חשבון Google) <input type="email" id="sf-em" dir="ltr" autocomplete="off"></label><label>תפקיד <select id="sf-role"><option value="office">עובד משרד</option><option value="station">עובד חפ״ק</option></select></label><button class="btn mini">הוספה</button></form>' +
        '<div class="scroll"><table class="tbl"><thead><tr><th>דוא״ל</th><th>תפקיד</th><th>נוסף</th><th>מצב</th><th></th></tr></thead><tbody>' + (d.staff.map(function (m) {
          return '<tr><td dir="ltr">' + U.esc(m.email) + '</td><td>' + ROLE_WORD[m.role] + '</td><td>' + U.fdate(m.added_at) + '<br><small dir="ltr">' + U.esc(m.added_by) + '</small></td><td>' + (m.revoked_at ? pill('נשלל ' + U.fdate(m.revoked_at), 'new') : pill('פעיל')) + '</td><td>' + (m.revoked_at ? '' : '<button type="button" class="btn sec mini" data-revoke="' + m.id + '">שלילת הגישה</button>') + '</td></tr>';
        }).join('') || '<tr><td colspan="5">אין עדיין אנשי צוות.</td></tr>') + '</tbody></table></div>';
      $('sf-add').onsubmit = function (e) { e.preventDefault(); api('POST', '/staff', { email: $('sf-em').value.trim(), role: $('sf-role').value }).then(function () { U.toast('נוסף. הכניסה היא עם חשבון ה־Google של הכתובת'); staffScreen(U); }, oops); };
      all('[data-revoke]').forEach(function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת שוללת מיד'; return; } api('POST', '/staff/' + b.dataset.revoke + '/revoke', {}).then(function () { U.toast('הגישה נשללה'); staffScreen(U); }, oops); }; });
    }, oops);
  }

  // the control centre's part from this route: what waits for someone, and four figures
  function board() { return api('GET', '/board'); }
  function reminders() { return api('POST', '/reminders', {}); }
  function mail(on) { return api('POST', on ? '/mail/start' : '/mail/stop', {}); }
  function search(q) { return api('GET', '/search?q=' + encodeURIComponent(q)); }

  // a suspected duplicate (the owner, t-1 to t-4): the earlier cases, how they matched, and the two decisions. The second click decides, as everywhere in this dashboard (no browser dialog).
  function holdHtml(i) {
    var h = i.hold; if (!h) return '';
    var how = [h.by_phone ? 'אותו טלפון' : '', h.by_email ? 'אותו דוא״ל' : ''].filter(Boolean).join(' ו');
    var earlier = h.earlier.map(function (n) { return '<a href="#" data-goto="' + n + '">תיק ' + n + '</a>'; }).join(', ');
    if (h.state !== 'held') return '<p>' + pill(h.state === 'released' ? 'נבדק: שוחרר לנותן השירות' : 'בוטל ככפולה', h.state === 'released' ? '' : 'new') + ' <small>' + U.fdate(h.decided_at) + ' · ' + U.esc(String(h.decided_by || '').replace(/^admin:/, '')) + '</small></p>';
    return '<div class="panel warn"><p><b>חשד לכפילות.</b> אותו שירות פתוח גם ב' + earlier + ' (' + how + ', אנשים חופפים, ב־90 הימים האחרונים). לא הועבר לנותן השירות. המשפחה לא רואה סימון מיוחד.</p>' +
      '<div class="row"><button type="button" class="btn mini" data-release="' + i.id + '">אינו כפילות: לשחרר לנותן השירות</button> <button type="button" class="btn sec mini" data-dup="' + i.id + '">כפילות: לבטל ולהודיע למשפחה</button></div></div>';
  }
  function itemHtml(i) {
    var ready = i.identity;
    var R = (U && U.role) || 'owner', mayDecide = R === 'owner' || i.route !== 'provider', next = mayDecide ? i.next : i.next.filter(function (n) { return n[0] === 'cancelled'; });   // a worker never sets a provider's professional state
    return '<div class="panel fam-item" id="it-' + i.id + '"><h3>' + U.esc(i.title) + ' ' + pill(i.label) + '</h3>' + (i.family_label ? '<p class="ia-small">המשפחה רואה: ' + U.esc(i.family_label) + '</p>' : '') +
      (i.erase_request ? '<p>' + pill('התבקשה מחיקת פרטי הזיהוי', 'new') + ' <small>' + U.esc(i.erase_request.by) + ' · ' + U.fdate(i.erase_request.at) + '</small>' + (R === 'owner' ? ' <button type="button" class="btn sec mini" data-erase-no="' + i.id + '">לא לבצע</button>' : '') + '</p>' : '') + holdHtml(i) + '<p>' + (i.provider ? 'נותן השירות: ' + U.esc(i.provider) : 'טיפול של כספכם (לא הועבר לנותן שירות)') + (i.persons.length ? ' · עבור: ' + U.esc(i.persons.join(' ו')) : '') + (i.start_on ? ' · צפוי להתחיל ב־' + day(i.start_on) : '') + '</p>' +
      (i.subtypes.length ? '<p>' + U.esc(i.subtypes.join(' · ')) + '</p>' : '') + (i.flags.later ? '<p>' + pill('ביקשו תזכורת לפעם אחרת, לא עכשיו') + '</p>' : '') + (i.flags.credit === 'yes' ? '<p>' + pill('ייתכן תיק מורכב: דווח על החזרות', 'new') + '</p>' : i.flags.credit === 'unk' ? '<p>' + pill('לא ידוע אם היו החזרות: לברר', 'new') + '</p>' : '') +
      (i.choose_service ? '<p><label>הסיווג שקבע היועץ <select data-svc="' + i.id + '"><option value="">עוד לא נקבע</option>' + i.choose_service.map(function (s, n) { return '<option value="' + s + '"' + (i.service_id === s ? ' selected' : '') + '>שירות ' + s + (n ? ' (חיצוני)' : ' (פנימי)') + '</option>'; }).join('') + '</select></label></p>' : '') +
      (ready ? '<p>פרטי זיהוי והרשאות: ' + ready.persons.map(function (p) { return ({ me: 'הפונה', husband: 'הבעל', wife: 'האישה' }[p.person]) + ': ' + (p.provided ? 'הושלמו' : 'חסרים') + ', ' + (p.authorization === 'signed' ? 'ההרשאה נחתמה' : 'ההרשאה לא נחתמה'); }).join(' · ') + ' · ' + (ready.qualified ? pill('ליד מלא') : pill('ממתין להשלמה', 'new')) + (ready.persons.some(function (p) { return p.waiting_here; }) ? (R === 'owner' ? ' <button type="button" class="btn sec mini" data-erase="' + i.id + '">מחיקת פרטי הזיהוי לבקשת המשפחה</button>' : i.erase_request ? '' : ' <button type="button" class="btn sec mini" data-erase-ask="' + i.id + '">בקשה למחיקת פרטי הזיהוי (מנהל ראשי מבצע)</button>') : '') + '</p>' : '') +
      (i.closed ? '<form data-re="' + i.id + '" class="row"><input type="text" placeholder="סיבה לפתיחה מחדש" aria-label="סיבה לפתיחה מחדש" maxlength="400"><button class="btn sec mini">פתיחה מחדש</button></form>'
        : '<details><summary>עדכון</summary><form data-st="' + i.id + '"><label>מצב <select name="status"><option value="' + i.status + '">בלי שינוי</option>' + next.map(function (n) { return '<option value="' + n[0] + '">' + n[1] + '</option>'; }).join('') + '</select></label><label>סיבה, או מה המשפחה צריכה לעשות <input type="text" name="reason" maxlength="400"></label><label>מועד התחלה צפוי <input type="date" name="start"></label><label>עדכון למשפחה (המשפחה ונותן השירות יראו) <input type="text" name="update" maxlength="400"></label><label>הערה פנימית <input type="text" name="note" maxlength="400"></label>' + (mayDecide ? '' : '<p class="ia-small">את מצב הטיפול קובע נותן השירות. כאן אפשר לכתוב עדכון או הערה, או לבטל לבקשת המשפחה.</p>') + '<button class="btn mini">שמירה</button></form></details>') +
      '<form data-note="' + i.id + '" class="row fa-note"><input type="text" maxlength="400" placeholder="הערה פנימית, בלי שינוי מצב" aria-label="הערה פנימית לשירות ' + U.esc(i.title) + '"><button class="btn sec mini">הוספת הערה</button></form>' +
      (i.events.length ? '<details><summary>היסטוריה (' + i.events.length + ')</summary>' + i.events.map(function (e) { return '<div class="note-i"><b>' + U.fdate(e.created_at) + '</b> · <span dir="ltr">' + U.esc(e.actor) + '</span> · ' + (e.kind === 'status' ? U.esc((e.from || '') + ' ← ' + (e.to || '')) + (e.reason ? ' (' + U.esc(e.reason) + ')' : '') : U.esc(e.body)) + ' ' + pill(e.visibility === 'family' ? 'נראה למשפחה' : 'פנימי') + '</div>'; }).join('') + '</details>' : '') + '</div>';
  }

  /* ---------- what is open, per offer ---------- */
  var WHY = { internal_only: 'פתוח כטיפול פנימי בלבד', not_opened: 'לא פתחת', no_provider: 'אין נותן שירות', provider_archived: 'נותן השירות בארכיון', provider_paused: 'נותן השירות מושהה', no_address: 'חסר דוא״ל', no_signed_agreement: 'אין הסכם חתום בקטלוג', no_price: 'אין מחיר מאושר במחירון' };
  var STATE = { open: 'פתוח', internal: 'טיפול פנימי', off: 'סגור' };
  function offers(u) { U = u; api('GET', '/offers').then(drawOffers, oops); }
  function drawOffers(d) {
    U.view.innerHTML = U.H('מוכנות שירותים') + '<p>שירות מוצג למשפחות רק אחרי שפתחת אותו וההסכם שלו חתום בקטלוג. הנחיה למשפחה נשלחת רק במייל ובאזור האישי, אחרי שהפנייה נשלחה. בלי הנחיה כתובה, לא מבקשים מהמשפחה להכין דבר.</p>' + d.offers.map(function (o) {
      return '<details class="panel"><summary><b>' + U.esc(o.title) + '</b> · ' + U.esc(o.provider || '') + ' ' + pill(STATE[o.state], o.state === 'open' ? '' : 'new') + ' <small>' + U.esc(o.why.map(function (w) { return WHY[w] || w; }).join(', ')) + '</small></summary><form data-o="' + o.key + '"><p><small>' + (o.catalog.length ? 'שירות בקטלוג: ' + o.catalog.join(' או ') : 'בלי מספר שירות בקטלוג') + (o.note ? ' · ' + U.esc(o.note) : '') + ' · המחיר: ' + (o.price ? U.esc(o.price.map(function (p) { return (p.name ? p.name + ': ' : '') + KaspPrice.line(p); }).join(' / ')) : 'אין מחיר מאושר') + ' (משנים במסך ״מחירון״)</small></p>' +
        '<label>מצב <select name="route_state">' + [['hold', 'סגור'], ['internal', 'טיפול פנימי של כספכם (מוצג ככזה)'], ['open', 'פתוח להפניה']].map(function (s) { return '<option value="' + s[0] + '"' + (o.route_state === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></label>' +
        '<label>הנחיה למשפחה אחרי השליחה (ריק = אין הנחיה) <textarea name="prep_text" maxlength="1200">' + U.esc(o.prep_text || '') + '</textarea></label><label>קישור להנחיה (לא חובה) <input type="text" dir="ltr" name="prep_url" maxlength="400" value="' + U.esc(o.prep_url || '') + '"></label>' +
        (o.credit ? '<label>למי לשלוח את ההנחיה <select name="prep_when">' + [['returns', 'רק למי שדיווח על החזרות תשלומים'], ['always', 'לכל מי שבחר בשירות']].map(function (s) { return '<option value="' + s[0] + '"' + (o.prep_when === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></label>' : '') +
        '<label>נתונים שהוא חייב לקבל בפנייה <input type="text" name="min_fields" maxlength="600" value="' + U.esc(o.min_fields || '') + '"></label><label>הערוץ הישיר למסמכים <input type="text" name="direct_channel" maxlength="200" value="' + U.esc(o.direct_channel || '') + '"></label>' +
        (o.fields.length ? '<fieldset><legend>תשובות שמותר להעביר לו (ברירת המחדל: כלום)</legend>' + o.fields.map(function (f) { return '<label><input type="checkbox" name="share" value="' + f.id + '"' + (o.share_fields.indexOf(f.id) !== -1 ? ' checked' : '') + '> ' + U.esc(f.label) + '</label>'; }).join('') + '</fieldset>' : '') + '<button class="btn mini">שמירה</button></form></details>';
    }).join('');
    all('form[data-o]').forEach(function (f) { f.onsubmit = function (e) {
      e.preventDefault(); var b = { share_fields: [] };
      [].forEach.call(f.elements, function (x) { if (!x.name) return; if (x.name === 'share') { if (x.checked) b.share_fields.push(x.value); } else b[x.name] = x.type === 'checkbox' ? x.checked : x.value; });
      api('PUT', '/offers/' + f.dataset.o, b).then(function (r) { U.toast('נשמר'); drawOffers(r); }, oops);
    }; });
  }

  /* ---------- the price list: one place, changed here, shown everywhere ---------- */
  var MODEL = [['fixed', 'מחיר קבוע'], ['percent', 'אחוז'], ['percent_min', 'אחוז עם מינימום'], ['percent_or', 'אחוז או סכום, הגבוה מביניהם'], ['range', 'טווח של אחוזים'], ['quote', 'לפי התיק, בלי מספר'], ['free', 'בחינם']], openKey = null, PRICES = null;
  function says(s) { return '<span>' + words(s) + '</span>'; }
  function words(s) { return s ? '<b>' + U.esc(s.main) + '</b>' + (s.sub ? ', ' + U.esc(s.sub) : '') + (s.terms ? '<br><small>' + U.esc(s.terms) + '</small>' : '') : '<small>אין מחיר</small>'; }
  function prices(u) { U = u; api('GET', '/prices').then(drawPrices, oops); }
  function drawPrices(d) {
    PRICES = d.prices; var by = []; d.prices.forEach(function (p) { if (by.indexOf(p.provider) === -1) by.push(p.provider); }); var ask = d.prices.filter(function (p) { return p.question; }).length;
    U.view.innerHTML = U.H('מחירון') + '<p>מקור אחד לכל המחירים. שינוי כאן מופיע מיד בטופס למשפחה, במיילים ובאזור האישי. פנייה שכבר נשלחה שומרת את המחיר שהוצג בה. העמלה של כספכם לא נרשמת כאן ולא מוצגת לאיש.</p>' + (ask ? '<p>' + pill(ask + ' מחכים להחלטה שלך', 'new') + '</p>' : '') + by.map(function (n) {
      return '<h2>' + U.esc(n || 'בלי נותן שירות') + '</h2><div class="scroll"><table class="tbl"><thead><tr><th>מס׳</th><th>שירות</th><th>מה המשפחה רואה</th><th>מצב</th><th></th></tr></thead><tbody>' + d.prices.filter(function (p) { return p.provider === n; }).map(function (p) {
        return '<tr><td>' + (p.service_id || '—') + '</td><td>' + U.esc(p.service) + (p.offered.length ? '' : '<br><small>לא מוצע בשאלון</small>') + '</td><td>' + says(p.says) + '</td><td>' + (p.shown ? pill('מוצג') : p.price ? pill('שמור, לא מוצג', 'new') : pill('חסר', 'new')) + (p.question ? '<br><small>להחלטה: ' + U.esc(p.question) + '</small>' : '') + '</td><td><button type="button" class="btn sec mini" data-price="' + p.key + '">עריכה</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    }).join('') + (openKey ? '<dialog class="fa-dlg" id="pdlg">' + priceForm(d.prices.filter(function (p) { return p.key === openKey; })[0]) + '</dialog>' : '');
    all('[data-price]').forEach(function (b) { b.onclick = function () { openKey = b.dataset.price; var y = window.scrollY; drawPrices({ prices: PRICES }); window.scrollTo(0, y); }; });
    var f = $('pform'); if (!f) return; var dlg = $('pdlg'), back = openKey; openKey = null; dlg.showModal();
    $('pcancel').onclick = function () { dlg.close(); }; dlg.onclose = function () { var b = document.querySelector('[data-price="' + back + '"]'); if (b) b.focus(); };
    var val = function (n) { var x = f.elements[n]; return x.type === 'checkbox' ? x.checked : x.value.trim(); };
    var read = function () { return { model: val('model'), price: val('price'), percent_low: val('percent_low'), percent_high: val('percent_high'), minimum_amount: val('minimum_amount'), basis_text: val('basis_text'), headline: val('headline'), terms_text: val('terms_text'), label: val('label'), question: val('question'), source: val('source'), shown: val('shown') }; };
    var draw = function () { var m = val('model'), b = read(); ['price', 'percent_low', 'percent_high', 'minimum_amount'].forEach(function (k) { b[k] = b[k] === '' ? null : Number(String(b[k]).replace(/[,\s₪%]/g, '')); }); [].forEach.call(f.querySelectorAll('[data-for]'), function (l) { l.hidden = l.dataset.for.split(' ').indexOf(m) === -1; }); $('pshow').innerHTML = says(KaspPrice.say(b)); };
    f.oninput = draw; f.onchange = draw; draw();
    f.onsubmit = function (e) { e.preventDefault(); var y = window.scrollY; api('PUT', '/prices/' + back, read()).then(function (r) { dlg.close(); U.toast('נשמר'); drawPrices(r); window.scrollTo(0, y); }, function (e) { $('perr').textContent = (e && e.userMessage) || 'לא נשמר. נסו שוב.'; }); };
  }
  function priceForm(p) {
    var v = p.price || { model: 'fixed' }, inp = function (n, label, models, max) { return '<label data-for="' + models + '">' + label + ' <input type="text" name="' + n + '" maxlength="' + (max || 12) + '"' + (max ? '' : ' inputmode="decimal" dir="ltr"') + ' value="' + U.esc(v[n] == null ? '' : v[n]) + '"></label>'; };
    return '<form id="pform"><h2>' + U.esc((p.service_id ? p.service_id + '. ' : '') + p.service) + '</h2><label>איך נקבע המחיר <select name="model">' + MODEL.map(function (m) { return '<option value="' + m[0] + '"' + (v.model === m[0] ? ' selected' : '') + '>' + m[1] + '</option>'; }).join('') + '</select></label><div class="row">' + inp('price', 'המחיר ב־₪', 'fixed') + inp('percent_low', 'אחוז', 'percent percent_min percent_or range') + inp('percent_high', 'עד אחוז', 'range') + inp('minimum_amount', 'מינימום ב־₪', 'percent_min percent_or') + '</div>' +
      inp('basis_text', 'ממה מחושב האחוז, או יחידת החיוב של מחיר קבוע (למשל: מההחזר בפועל, לכל ילד). ריק אם אין', 'fixed percent percent_min percent_or range', 80) + inp('headline', 'מה כתוב במקום מספר (למשל: לפי מורכבות התיק)', 'quote', 80) +
      '<label>תנאים שהמשפחה תראה מתחת למחיר (לא חובה) <input type="text" name="terms_text" maxlength="300" value="' + U.esc(v.terms_text || '') + '"></label>' + (p.service_id === 19 || p.service_id === 20 ? '<label>שם האפשרות, כפי שהמשפחה רואה <input type="text" name="label" maxlength="160" value="' + U.esc(p.label) + '"></label>' : '<input type="hidden" name="label" value="' + U.esc(p.label) + '">') +
      '<label>לשימוש פנימי: מאיפה המחיר <input type="text" name="source" maxlength="600" value="' + U.esc(p.source || '') + '"></label><label>לשימוש פנימי: מה עוד צריך להחליט (ריק = סגור) <input type="text" name="question" maxlength="300" value="' + U.esc(p.question || '') + '"></label>' +
      '<div class="fa-show"><small>כך המשפחה תראה</small><div id="pshow"></div></div><label class="fa-chk"><input type="checkbox" name="shown"' + (p.shown ? ' checked' : '') + '> מאושר להצגה למשפחות</label><p><small>שירות בלי מחיר מאושר לא מוצע בשאלון.</small></p><p class="err" id="perr" role="alert"></p><div class="row"><button class="btn mini">שמירה</button><button type="button" class="btn sec mini" id="pcancel">ביטול</button></div></form>';
  }

  /* ---------- who may enter as a provider, and the raw figures ---------- */
  function portals(u) {
    U = u;
    api('GET', '/providers').then(function (d) {
      U.view.innerHTML = U.H('כניסות וזמני תגובה') + '<p>מספרים בלבד. אין ציון ואין דירוג: הנוסחה עוד לא נקבעה. ״זמן תגובה״ הוא החציון מהשליחה ועד העדכון הראשון של נותן השירות.</p>' + d.providers.map(function (p) {
        var f = p.figures;
        return '<div class="panel"><h3>' + U.esc(p.name) + '</h3><p>חדשות: ' + f.fresh + ' · פתוחות: ' + f.open + ' · הסתיימו: ' + f.completed + ' · נסגרו אחרת: ' + f.closed_other + ' · באיחור: ' + f.overdue + ' · זמן תגובה: ' + (f.median_hours == null ? 'אין נתון' : f.median_hours + ' שעות') + '</p>' +
          p.accounts.map(function (a) { return '<p><span dir="ltr">' + U.esc(a.email) + '</span> ' + pill(a.revoked ? 'הכניסה בוטלה' : a.entered ? 'נכנס' : 'הוזמן, עוד לא נכנס', a.revoked ? 'new' : '') + (a.revoked ? '' : ' <button type="button" class="btn sec mini" data-off="' + a.id + '">ביטול הכניסה</button>') + '</p>'; }).join('') +
          '<form class="row" data-inv="' + p.id + '"><input type="text" dir="ltr" placeholder="name@example.com" aria-label="דוא״ל להזמנת ' + U.esc(p.name) + '"><button class="btn sec mini">אישור כניסה לכתובת</button></form></div>';
      }).join('');
      all('[data-off]').forEach(function (b) { b.onclick = function () { api('POST', '/providers/accounts/' + b.dataset.off + '/revoke', {}).then(function () { portals(U); }, oops); }; });
      all('[data-inv]').forEach(function (f) { f.onsubmit = function (e) { e.preventDefault(); api('POST', '/providers/invite', { professional_id: Number(f.dataset.inv), email: f.querySelector('input').value }).then(function () { U.toast('הכתובת יכולה להיכנס. לא נשלחה הודעה.'); portals(U); }, oops); }; });
    }, oops);
  }
  /* ---------- questionnaires in progress (s-6): apart from the requests; reading one is recorded; never passed to a provider ---------- */
  function drafts(u) {
    U = u; back = null;
    api('GET', '/drafts').then(function (d) {
      U.view.innerHTML = U.H('שאלונים בתהליך', '<button type="button" class="btn sec mini" id="drem">שליחת תזכורות לשאלונים שמורים</button>') + '<p>שאלונים שמשפחות שמרו באזור האישי ועוד לא שלחו. הם לא פניות, ולא מועברים לאף נותן שירות. כל צפייה נרשמת ביומן. התקרה לכל משפחה: ' + d.limit + ' (בהגדרה <span dir="ltr">private.family_draft_limit</span>).</p>' +
        '<div class="scroll"><table class="tbl"><thead><tr><th>שאלון</th><th>משפחה</th><th>בדיקה</th><th>עודכן</th></tr></thead><tbody>' + (d.drafts.map(function (x) {
          return '<tr class="click" data-d="' + x.id + '" tabindex="0"><td>' + x.id + (x.origin === 'station' ? ' ' + pill('חפ״ק') : '') + '</td><td><span dir="ltr">' + U.esc(x.who) + '</span></td><td>' + (x.entry === 'focus' ? 'תחום: ' + U.esc((x.areas || []).join(', ')) : 'מקיפה') + ' · ' + U.esc(x.stage) + '</td><td>' + U.fdate(x.updated_at) + '</td></tr>';
        }).join('') || '<tr><td colspan="4">אין שאלונים בתהליך</td></tr>') + '</tbody></table></div>';
      $('drem').onclick = function () { var b = $('drem'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת שולחת תזכורות רק למי שהסכים להן'; return; } b.disabled = true; api('POST', '/draft-reminders', {}).then(function (r) { U.toast(r && r.sent ? 'נשלחו ' + r.sent + ' תזכורות' : 'אין שאלונים שממתינים לתזכורת'); drafts(U); }, oops); };
      all('[data-d]').forEach(function (r) { var go = function () { draftView(r.dataset.d); }; r.onclick = go; r.onkeydown = function (e) { if (e.key === 'Enter') go(); }; });
    }, oops);
  }
  function draftView(id) {
    api('GET', '/drafts/' + id).then(function (d) {
      var x = d.draft;
      U.view.innerHTML = U.H('שאלון בתהליך ' + x.id, '<button type="button" class="btn sec mini" id="up">חזרה לרשימה</button>') + '<div class="panel"><p><span dir="ltr">' + U.esc(x.who) + '</span> · נשמר לראשונה ' + U.fdate(x.created_at) + ' · עודכן ' + U.fdate(x.updated_at) + (x.origin === 'station' ? ' · התחיל בחפ״ק' : '') + '</p>' +
        '<p>שלב: ' + U.esc(x.stage) + ' · שירותים שהוסרו: ' + U.esc((x.off || []).join(', ') || 'אין') + '</p><p>' + (x.consent ? pill('המשפחה הסכימה לתזכורות ולפניות') + ' <button type="button" class="btn sec mini" id="reach">פנייה ידנית בנוסח המאושר</button>' : pill('אין הסכמה לפניות', 'new')) + '</p><details open><summary>התשובות</summary>' + (x.readable || []).map(function (q) { return '<div class="qa"><b>' + U.esc(q.question) + '</b>' + U.esc(q.answer) + '</div>'; }).join('') + '</details></div>';
      $('up').onclick = function () { if (back) back(); else drafts(U); };
      var r = $('reach'); if (r) r.onclick = function () { if (r.dataset.sure !== '1') { r.dataset.sure = '1'; r.textContent = 'לחיצה נוספת שולחת את הפנייה'; return; } r.disabled = true; api('POST', '/drafts/' + x.id + '/contact', {}).then(function (j) { U.toast(j.state === 'sent' ? 'הפנייה נשלחה' : 'הפנייה לא נשלחה: ' + j.state); draftView(x.id); }, oops); };
    }, oops);
  }
  window.KaspFamilyAdmin = { as: as, cases: cases, drafts: drafts, offers: offers, prices: prices, portals: portals, families: families, file: file, open: function (u, h, i) { U = u; file(h, i); }, board: board, reminders: reminders, mail: mail, search: search, station: station, staff: staffScreen, taskRows: function (u, l) { U = u; return taskRows(l); }, wireTasks: function (u, root, goPrices) { U = u; wireTasks(root, goPrices); } };
})();

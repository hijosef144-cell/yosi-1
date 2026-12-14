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
  var QUEUES = [['all', 'כל התיקים', function () { return true; }], ['unsent', 'לא נשלחו או נכשלו', function (c) { return c.unsent > 0; }], ['wait', 'ממתינים לתגובת ספק', function (c) { return c.items.some(function (i) { return i.status === 'new' && i.route === 'provider'; }); }],
    ['late', 'באיחור', function (c) { return c.items.some(function (i) { return late(c, i); }); }], ['work', 'בטיפול', function (c) { return c.items.some(function (i) { return i.status === 'in_progress'; }); }], ['family', 'ממתינים למשפחה', function (c) { return c.items.some(function (i) { return i.status === 'waiting_for_family'; }); }],
    ['ours', 'לטיפול כספכם', function (c) { return c.items.some(function (i) { return i.route === 'internal' && isOpen(i); }); }], ['end', 'הסתיימו', function (c) { return !c.items.some(isOpen); }]];
  function cases(u) {
    U = u;
    api('GET', '/cases').then(function (d) {
      var cur = QUEUES.filter(function (q) { return q[0] === filter; })[0], list = d.cases.filter(cur[2]);
      U.view.innerHTML = U.H('תיקי משפחה', '<button type="button" class="btn sec mini" id="rem">שליחת תזכורות (24 שעות)</button>') + '<div class="row">' + QUEUES.map(function (q) { return '<button type="button" class="btn mini' + (q[0] === filter ? '' : ' sec') + '" data-q="' + q[0] + '">' + q[1] + ' (' + d.cases.filter(q[2]).length + ')</button>'; }).join('') + '</div>' +
        '<div class="scroll"><table class="tbl"><thead><tr><th>תיק</th><th>משפחה</th><th>שירותים</th><th>נכנס</th></tr></thead><tbody>' + (list.map(function (c) {
          return '<tr class="click" data-c="' + c.id + '" tabindex="0"><td>' + c.id + '</td><td>' + U.esc(c.contact_name) + '<br><span dir="ltr">' + U.esc(c.contact_phone) + '</span>' + (c.asked_help ? '<br>' + pill('ביקשו עזרה', 'new') : '') + '</td><td>' + c.items.map(function (i) {
            return '<div>' + U.esc(i.title) + ' · ' + U.esc(i.provider || 'כספכם') + ' ' + pill(d.labels[i.status]) + (i.route === 'provider' && i.delivery !== 'sent' ? ' ' + pill('השליחה: ' + (DELIVERY[i.delivery] || i.delivery), 'new') : '') + (late(c, i) ? ' ' + pill('באיחור', 'new') : '') + '</div>';
          }).join('') + '</td><td>' + U.fdate(c.created_at) + '</td></tr>';
        }).join('') || '<tr><td colspan="4">אין כאן תיקים</td></tr>') + '</tbody></table></div>';
      all('[data-q]').forEach(function (b) { b.onclick = function () { filter = b.dataset.q; cases(U); }; });
      all('[data-c]').forEach(function (r) { r.onclick = function () { one(r.dataset.c); }; r.onkeydown = function (e) { if (e.key === 'Enter') one(r.dataset.c); }; });
      $('rem').onclick = function () { api('POST', '/reminders', {}).then(function (r) { U.toast(r.stopped ? 'שליחת המיילים סגורה, ולכן לא נשלחו תזכורות' : r.due ? 'נשלחו ' + r.sent + ' תזכורות' : 'אין פניות שממתינות יותר מ־24 שעות'); cases(U); }, oops); };
    }, oops);
  }
  var KIND = { provider_referral: 'פנייה לנותן השירות', family_summary: 'סיכום למשפחה', provider_reminder: 'תזכורת לנותן השירות' };
  function one(id) {
    api('GET', '/cases/' + id).then(function (d) {
      var c = d.case;
      U.view.innerHTML = U.H('תיק ' + c.id + ' · ' + U.esc(c.contact_name), '<button type="button" class="btn sec mini" id="up">חזרה לתיקים</button>') +
        '<div class="panel"><p><span dir="ltr">' + U.esc(c.contact_phone) + '</span> · <span dir="ltr">' + U.esc(c.contact_email) + '</span><br>נכנס ב־' + U.fdate(c.created_at) + (c.station ? ' · בעמדה' : '') + ' · נוסח הסכמה <span dir="ltr">' + U.esc(c.consent_version) + '</span></p><details><summary>תשובות השאלון</summary>' + c.readable.map(function (q) { return '<div class="qa"><b>' + U.esc(q.question) + '</b>' + U.esc(q.answer) + '</div>'; }).join('') + '</details></div>' +
        '<h2>הודעות</h2><div class="scroll"><table class="tbl"><thead><tr><th>הודעה</th><th>מצב</th><th>ניסיונות</th><th></th></tr></thead><tbody>' + d.outbox.map(function (o) {
          return '<tr><td>' + KIND[o.kind] + (o.provider ? ' · ' + U.esc(o.provider) : '') + '</td><td>' + pill(DELIVERY[o.state], o.state === 'sent' ? '' : 'new') + (o.mail_mode === 'sink' ? ' (תיבת בדיקות)' : '') + (o.sent_at ? '<br>' + U.fdate(o.sent_at) : '') + (o.last_error ? '<br><small dir="ltr">' + U.esc(o.last_error) + '</small>' : '') + '</td><td>' + o.attempts + ' מתוך ' + d.max_attempts + '</td><td>' + (o.state !== 'sent' ? '<button type="button" class="btn sec mini" data-retry="' + o.id + '" data-sure="' + (o.state === 'unconfirmed' || o.state === 'sending' ? 1 : '') + '">שליחה חוזרת</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div><h2>שירותים</h2>' + d.items.map(function (i) { return itemHtml(i); }).join('');
      $('up').onclick = function () { cases(U); };
      all('[data-retry]').forEach(function (b) { b.onclick = function () {
        if (b.dataset.sure && !b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'בדקתי ב״נשלחו״ שלא נשלחה. לשלוח'; return; }
        api('POST', '/outbox/' + b.dataset.retry + '/retry', { confirmed: !!b.dataset.armed, family_asked: !!b.dataset.asked }).then(function () { one(id); }, function (e) { if (e.message === 'family_contact_required') { b.dataset.asked = 1; b.textContent = 'פנינו למשפחה והיא מעוניינת. לשלוח'; } oops(e); });
      }; });
      all('form[data-st]').forEach(function (f) {
        var v = function (n) { return f.querySelector('[name=' + n + ']').value; };
        f.onsubmit = function (e) { e.preventDefault(); api('POST', '/items/' + f.dataset.st + '/status', { status: v('status'), reason: v('reason'), next_action: v('reason'), expected_start_on: v('start'), family_update: v('update'), internal_note: v('note') }).then(function () { U.toast('נשמר'); one(id); }, oops); };
      });
      all('form[data-re]').forEach(function (f) { f.onsubmit = function (e) { e.preventDefault(); api('POST', '/items/' + f.dataset.re + '/reopen', { reason: f.querySelector('input').value }).then(function () { one(id); }, oops); }; });
      all('[data-svc]').forEach(function (s) { s.onchange = function () { if (s.value) api('POST', '/items/' + s.dataset.svc + '/service', { service_id: Number(s.value) }).then(function () { U.toast('הסיווג נשמר'); one(id); }, oops); }; });
    }, oops);
  }
  function itemHtml(i) {
    var ready = i.identity;
    return '<div class="panel"><h3>' + U.esc(i.title) + ' ' + pill(i.label) + '</h3><p>' + (i.provider ? 'נותן השירות: ' + U.esc(i.provider) : 'טיפול של כספכם (לא הועבר לנותן שירות)') + (i.persons.length ? ' · עבור: ' + U.esc(i.persons.join(' ו')) : '') + (i.start_on ? ' · צפוי להתחיל ב־' + day(i.start_on) : '') + '</p>' +
      (i.subtypes.length ? '<p>' + U.esc(i.subtypes.join(' · ')) + '</p>' : '') + (i.flags.complex ? '<p>' + pill('ייתכן תיק מורכב: דווח על החזרות', 'new') + '</p>' : i.flags.credit === 'unk' ? '<p>' + pill('לא ידוע אם היו החזרות: לברר', 'new') + '</p>' : '') +
      (i.choose_service ? '<p><label>הסיווג שקבע היועץ <select data-svc="' + i.id + '"><option value="">עוד לא נקבע</option>' + i.choose_service.map(function (s, n) { return '<option value="' + s + '"' + (i.service_id === s ? ' selected' : '') + '>שירות ' + s + (n ? ' (חיצוני)' : ' (פנימי)') + '</option>'; }).join('') + '</select></label></p>' : '') +
      (ready ? '<p>פרטי זיהוי והרשאות: ' + ready.persons.map(function (p) { return (p.person === 'me' ? 'הפונה' : 'הבעל או האישה') + ': ' + (p.provided ? 'הושלמו' : 'חסרים') + ', ' + (p.authorization === 'signed' ? 'ההרשאה נחתמה' : 'ההרשאה לא נחתמה'); }).join(' · ') + ' · ' + (ready.qualified ? pill('ליד מלא') : pill('ממתין להשלמה', 'new')) + '</p>' : '') +
      (i.closed ? '<form data-re="' + i.id + '" class="row"><input type="text" placeholder="סיבה לפתיחה מחדש" aria-label="סיבה לפתיחה מחדש" maxlength="400"><button class="btn sec mini">פתיחה מחדש</button></form>'
        : '<details><summary>עדכון</summary><form data-st="' + i.id + '"><label>מצב <select name="status"><option value="' + i.status + '">בלי שינוי</option>' + i.next.map(function (n) { return '<option value="' + n[0] + '">' + n[1] + '</option>'; }).join('') + '</select></label><label>סיבה, או מה המשפחה צריכה לעשות <input type="text" name="reason" maxlength="400"></label><label>מועד התחלה צפוי <input type="date" name="start"></label><label>עדכון למשפחה (המשפחה ונותן השירות יראו) <input type="text" name="update" maxlength="400"></label><label>הערה פנימית <input type="text" name="note" maxlength="400"></label><button class="btn mini">שמירה</button></form></details>') +
      (i.events.length ? '<details><summary>היסטוריה (' + i.events.length + ')</summary>' + i.events.map(function (e) { return '<div class="note-i"><b>' + U.fdate(e.created_at) + '</b> · <span dir="ltr">' + U.esc(e.actor) + '</span> · ' + (e.kind === 'status' ? U.esc((e.from || '') + ' ← ' + (e.to || '')) + (e.reason ? ' (' + U.esc(e.reason) + ')' : '') : U.esc(e.body)) + ' ' + pill(e.visibility === 'family' ? 'נראה למשפחה' : 'פנימי') + '</div>'; }).join('') + '</details>' : '') + '</div>';
  }

  /* ---------- what is open, per offer ---------- */
  var WHY = { internal_only: 'פתוח כטיפול פנימי בלבד', not_opened: 'לא פתחת', prep_not_confirmed: 'רשימת ההכנה לא אושרה', no_provider: 'אין נותן שירות', provider_archived: 'נותן השירות בארכיון', provider_paused: 'נותן השירות מושהה', no_address: 'חסר דוא״ל', no_signed_agreement: 'אין הסכם חתום בקטלוג' };
  var STATE = { open: 'פתוח', internal: 'טיפול פנימי', off: 'סגור' };
  function offers(u) { U = u; api('GET', '/offers').then(drawOffers, oops); }
  function drawOffers(d) {
    U.view.innerHTML = U.H('מוכנות שירותים') + '<p>שירות מוצג למשפחות רק אחרי שפתחת אותו, נותן השירות אישר מה להכין, וההסכם שלו חתום בקטלוג. כל שורה עומדת בפני עצמה.</p>' + d.offers.map(function (o) {
      return '<details class="panel"><summary><b>' + U.esc(o.title) + '</b> · ' + U.esc(o.provider || '') + ' ' + pill(STATE[o.state], o.state === 'open' ? '' : 'new') + ' <small>' + U.esc(o.why.map(function (w) { return WHY[w] || w; }).join(', ')) + '</small></summary><form data-o="' + o.key + '"><p><small>' + (o.catalog.length ? 'שירות בקטלוג: ' + o.catalog.join(' או ') : 'בלי מספר שירות בקטלוג') + (o.note ? ' · ' + U.esc(o.note) : '') + ' · מחיר מאושר לפרסום: ' + (o.price == null ? 'אין' : o.price + ' ₪') + '</small></p>' +
        '<label>מצב <select name="route_state">' + [['hold', 'סגור'], ['internal', 'טיפול פנימי של כספכם (מוצג ככזה)'], ['open', 'פתוח להפניה']].map(function (s) { return '<option value="' + s[0] + '"' + (o.route_state === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select></label>' +
        '<label>מה המשפחה צריכה להכין <textarea name="prep_text" maxlength="1200">' + U.esc(o.prep_text || '') + '</textarea></label>' + (o.draft && !o.prep_text ? '<p><small>טיוטה, לא מאושרת: ' + U.esc(o.draft) + ' (' + U.esc(o.draft_source) + ')</small></p>' : '') +
        '<div class="row"><label>נותן השירות אישר בתאריך <input type="date" name="prep_confirmed_on" value="' + (o.prep_confirmed_on || '') + '"></label><label>איך אישר <input type="text" name="prep_source" maxlength="200" value="' + U.esc(o.prep_source || '') + '"></label><label>גרסה <input type="text" name="prep_version" maxlength="60" value="' + U.esc(o.prep_version || '') + '"></label></div>' +
        '<label>נתונים שהוא חייב לקבל בפנייה <input type="text" name="min_fields" maxlength="600" value="' + U.esc(o.min_fields || '') + '"></label><label>הערוץ הישיר למסמכים <input type="text" name="direct_channel" maxlength="200" value="' + U.esc(o.direct_channel || '') + '"></label>' +
        (o.credit ? '<label><input type="checkbox" name="credit_prep_confirmed"' + (o.credit_prep_confirmed ? ' checked' : '') + '> היועץ אישר איזה דוח CofaceBdi, למי ומתי</label>' : '') +
        (o.fields.length ? '<fieldset><legend>תשובות שמותר להעביר לו (ברירת המחדל: כלום)</legend>' + o.fields.map(function (f) { return '<label><input type="checkbox" name="share" value="' + f.id + '"' + (o.share_fields.indexOf(f.id) !== -1 ? ' checked' : '') + '> ' + U.esc(f.label) + '</label>'; }).join('') + '</fieldset>' : '') + '<button class="btn mini">שמירה</button></form></details>';
    }).join('');
    all('form[data-o]').forEach(function (f) { f.onsubmit = function (e) {
      e.preventDefault(); var b = { share_fields: [] };
      [].forEach.call(f.elements, function (x) { if (!x.name) return; if (x.name === 'share') { if (x.checked) b.share_fields.push(x.value); } else b[x.name] = x.type === 'checkbox' ? x.checked : x.value; });
      api('PUT', '/offers/' + f.dataset.o, b).then(function (r) { U.toast('נשמר'); drawOffers(r); }, oops);
    }; });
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
  window.KaspFamilyAdmin = { as: as, cases: cases, offers: offers, portals: portals };
})();

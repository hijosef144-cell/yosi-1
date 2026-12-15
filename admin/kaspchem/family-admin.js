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
  var KIND = { provider_referral: 'פנייה לנותן השירות', family_summary: 'סיכום למשפחה', provider_reminder: 'תזכורת לנותן השירות', certificate: 'התעודה למשפחה' };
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
      all('[data-erase]').forEach(function (b) { b.onclick = function () { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לחיצה נוספת מוחקת לצמיתות'; return; } api('POST', '/items/' + b.dataset.erase + '/identity/erase', {}).then(function () { U.toast('פרטי הזיהוי נמחקו'); one(id); }, oops); }; });
      all('[data-svc]').forEach(function (s) { s.onchange = function () { if (s.value) api('POST', '/items/' + s.dataset.svc + '/service', { service_id: Number(s.value) }).then(function () { U.toast('הסיווג נשמר'); one(id); }, oops); }; });
    }, oops);
  }
  function itemHtml(i) {
    var ready = i.identity;
    return '<div class="panel"><h3>' + U.esc(i.title) + ' ' + pill(i.label) + '</h3><p>' + (i.provider ? 'נותן השירות: ' + U.esc(i.provider) : 'טיפול של כספכם (לא הועבר לנותן שירות)') + (i.persons.length ? ' · עבור: ' + U.esc(i.persons.join(' ו')) : '') + (i.start_on ? ' · צפוי להתחיל ב־' + day(i.start_on) : '') + '</p>' +
      (i.subtypes.length ? '<p>' + U.esc(i.subtypes.join(' · ')) + '</p>' : '') + (i.flags.later ? '<p>' + pill('ביקשו תזכורת לפעם אחרת, לא עכשיו') + '</p>' : '') + (i.flags.credit === 'yes' ? '<p>' + pill('ייתכן תיק מורכב: דווח על החזרות', 'new') + '</p>' : i.flags.credit === 'unk' ? '<p>' + pill('לא ידוע אם היו החזרות: לברר', 'new') + '</p>' : '') +
      (i.choose_service ? '<p><label>הסיווג שקבע היועץ <select data-svc="' + i.id + '"><option value="">עוד לא נקבע</option>' + i.choose_service.map(function (s, n) { return '<option value="' + s + '"' + (i.service_id === s ? ' selected' : '') + '>שירות ' + s + (n ? ' (חיצוני)' : ' (פנימי)') + '</option>'; }).join('') + '</select></label></p>' : '') +
      (ready ? '<p>פרטי זיהוי והרשאות: ' + ready.persons.map(function (p) { return ({ me: 'הפונה', husband: 'הבעל', wife: 'האישה' }[p.person]) + ': ' + (p.provided ? 'הושלמו' : 'חסרים') + ', ' + (p.authorization === 'signed' ? 'ההרשאה נחתמה' : 'ההרשאה לא נחתמה'); }).join(' · ') + ' · ' + (ready.qualified ? pill('ליד מלא') : pill('ממתין להשלמה', 'new')) + (ready.persons.some(function (p) { return p.waiting_here; }) ? ' <button type="button" class="btn sec mini" data-erase="' + i.id + '">מחיקת פרטי הזיהוי לבקשת המשפחה</button>' : '') + '</p>' : '') +
      (i.closed ? '<form data-re="' + i.id + '" class="row"><input type="text" placeholder="סיבה לפתיחה מחדש" aria-label="סיבה לפתיחה מחדש" maxlength="400"><button class="btn sec mini">פתיחה מחדש</button></form>'
        : '<details><summary>עדכון</summary><form data-st="' + i.id + '"><label>מצב <select name="status"><option value="' + i.status + '">בלי שינוי</option>' + i.next.map(function (n) { return '<option value="' + n[0] + '">' + n[1] + '</option>'; }).join('') + '</select></label><label>סיבה, או מה המשפחה צריכה לעשות <input type="text" name="reason" maxlength="400"></label><label>מועד התחלה צפוי <input type="date" name="start"></label><label>עדכון למשפחה (המשפחה ונותן השירות יראו) <input type="text" name="update" maxlength="400"></label><label>הערה פנימית <input type="text" name="note" maxlength="400"></label><button class="btn mini">שמירה</button></form></details>') +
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
      inp('basis_text', 'ממה מחושב האחוז (למשל: מההחזר בפועל). ריק אם עוד לא סוכם', 'percent percent_min percent_or range', 80) + inp('headline', 'מה כתוב במקום מספר (למשל: לפי מורכבות התיק)', 'quote', 80) +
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
  window.KaspFamilyAdmin = { as: as, cases: cases, offers: offers, prices: prices, portals: portals };
})();

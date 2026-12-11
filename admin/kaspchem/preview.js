/*
 * The combined preview for the administrators (1.1): the ten checks, the quick check and the extended check with the content that is not published yet.
 * Only after the administrators' sign-in. The content comes from the drafts in this site's database, or from files the administrator picks, which stay in this browser tab
 * and are not uploaded. Every request that would send or save something is answered here and never leaves the page.
 */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var q = new URLSearchParams(location.search), wanted = q.get('topic'), DEMO = q.get('services') === '1';
  var LOCAL = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var TEST = LOCAL ? q.get('test') : null; // local dev/test only; the server ignores it in production
  var FILES = 'kaspchem-preview:files';
  var TOPICS = ['lost-funds', 'tax-refunds', 'housing', 'mortgage', 'insurance-pension', 'payslip-rights', 'national-insurance', 'banking-loans', 'household', 'education-work', 'savings-investment', 'quick'];
  var real = window.fetch.bind(window);

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function admin(path) {
    var h = {}; if (TEST) h['x-test-user'] = TEST;
    return real('/api/kaspchem/admin' + path, { headers: h, credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
  }
  function fromFiles() { try { return JSON.parse(sessionStorage.getItem(FILES) || '{}') || {}; } catch (e) { return {}; } }
  // an address inside the preview, keeping its own settings
  function here(topic, more) {
    var p = new URLSearchParams(); if (topic) p.set('topic', topic);
    if (DEMO) p.set('services', '1'); if (TEST) p.set('test', TEST);
    Object.keys(more || {}).forEach(function (k) { if (more[k]) p.set(k, more[k]); else p['delete'](k); });
    var s = p.toString();
    return '/admin/kaspchem/preview.html' + (s ? '?' + s : '');
  }
  document.getElementById('pv-home').href = here('');

  // what each check is made of: a picked file, else a saved draft, else what the site serves now
  function content() {
    var files = fromFiles();
    return real('/kaspchem/content/routes.json').then(function (r) { return r.json(); }).then(function (routes) {
      return Promise.all(TOPICS.map(function (id) {
        return admin('/questionnaires/' + id).then(function (r) {
          var live = r.live, own = files[id] || (r.draft && r.draft.content) || null;
          var t = own ? Object.assign({}, live, own, { id: id, slug: live.slug, icon: live.icon, order: live.order }) : live;
          // a rule that is switched off is not shown to a family, so not here either
          t = Object.assign({}, t, { rules: (t.rules || []).filter(function (x) { return x.status !== 'inactive'; }) });
          return { topic: t, from: files[id] ? 'קובץ שנטען' : own ? 'טיוטה' : 'מה שבאתר היום' };
        });
      })).then(function (list) {
        return { list: list, deep: (routes.topics || []).filter(function (t) { return t.kind === 'deep'; })[0] };
      });
    });
  }

  function sample() { // invented providers, only to show how choosing several services looks
    return [
      { id: 901, service_id: 11, topic: 'tax-refunds', label: 'בדיקת החזר מס (דוגמה)', provider: 'נותן שירות לדוגמה א׳', price: 100, referral: true },
      { id: 902, service_id: 12, topic: 'insurance-pension', label: 'בדיקת תיק ביטוח (דוגמה)', provider: 'נותן שירות לדוגמה ב׳', price: null, referral: true },
      { id: 903, service_id: 13, topic: 'mortgage', label: 'בדיקת משכנתה (דוגמה)', provider: 'נותן שירות לדוגמה ג׳', price: null, referral: true }
    ];
  }
  function answer(body) { return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })); }

  function run(c) {
    var topics = c.list.map(function (x) { return x.topic; }).concat(c.deep ? [c.deep] : []);
    var claim = (c.deep && c.deep.lanes && c.deep.lanes.claim) || [];
    var config = { ok: true, topics: topics, settings: DEMO ? { legal_approved: true, multi_service_enabled: true } : {}, prices: DEMO ? sample() : [], claim: claim };
    window.fetch = function (u, o) {
      var url = String((u && u.url) || u), method = String((o && o.method) || (u && u.method) || 'GET').toUpperCase();
      if (method !== 'GET') return answer({ ok: false, message: 'תצוגת בדיקה: לא נשלח ולא נשמר דבר.' });
      if (url.indexOf('/api/kaspchem/config') !== -1) return answer(config);
      if (url.indexOf('/api/') !== -1) return answer({ ok: false });
      return real(u, o);
    };
    window.KASPCHEM_PREVIEW_TOPIC = wanted;
    var sc = document.createElement('script'); sc.src = '/kaspchem/assets/wizard.js'; document.body.appendChild(sc);
  }

  // links of the check screens that lead to another check stay inside the preview
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest ? ev.target.closest('a[href]') : null; if (!a) return;
    var m = /^\/kaspchem\/check\/([a-z-]+)/.exec(a.getAttribute('href') || '');
    if (m) { ev.preventDefault(); location.href = here(m[1]); } else if (a.getAttribute('href') === '/kaspchem') { ev.preventDefault(); location.href = here(''); }
  }, true);

  function index(c) {
    var rows = c.list.concat(c.deep ? [{ topic: c.deep, from: 'לפי עשרת התחומים שכאן' }] : []);
    app.innerHTML = '<h1>תצוגת בדיקה</h1><p>כאן מנסים את הבדיקות עם התוכן שעוד לא פורסם. שום דבר לא נשלח ולא נשמר.</p>' +
      '<ul class="pv-list">' + rows.map(function (r) { var t = r.topic; return '<li><a data-pv="' + esc(t.id) + '" href="' + esc(here(t.id)) + '">' + (window.KaspIcon ? window.KaspIcon(t.icon, 24) : '') + '<span><b>' + esc(t.name) + '</b><small>' + esc(r.from) + '</small></span></a></li>'; }).join('') + '</ul>' +
      '<div class="pv-opts"><label><input type="checkbox" id="pv-demo"' + (DEMO ? ' checked' : '') + '> להציג בחירה של כמה שירותים, עם נותני שירות בדויים</label>' +
      '<p><a class="btn link" href="' + esc(here('deep', { station: '1' })) + '">האבחון כמו בעמדת החפ״ק</a></p>' +
      '<p><label for="pv-file">טעינת תוכן מקובצי JSON (נשאר בלשונית הזו, לא מועלה לשום מקום)</label> <input type="file" id="pv-file" accept=".json,application/json" multiple></p>' +
      '<p id="pv-msg" role="status"></p><button type="button" class="btn link" id="pv-clear">ניקוי הקבצים שנטענו</button></div>';
    document.getElementById('pv-demo').addEventListener('change', function () { location.href = here('', { services: this.checked ? '1' : '' }); });
    document.getElementById('pv-clear').addEventListener('click', function () { sessionStorage.removeItem(FILES); location.reload(); });
    document.getElementById('pv-file').addEventListener('change', function () {
      var list = [].slice.call(this.files || []), files = fromFiles(), msg = document.getElementById('pv-msg');
      Promise.all(list.map(function (f) { return f.text().then(JSON.parse); })).then(function (docs) {
        var n = 0;
        docs.forEach(function (d) { (d && Array.isArray(d.topics) ? d.topics : [d]).forEach(function (t) { if (t && TOPICS.indexOf(t.id) !== -1 && Array.isArray(t.questions) && Array.isArray(t.rules)) { files[t.id] = t; n++; } }); });
        if (!n) { msg.textContent = 'לא נמצאו בקבצים בדיקות מוכרות.'; return; }
        sessionStorage.setItem(FILES, JSON.stringify(files)); location.reload();
      })['catch'](function () { msg.textContent = 'לא הצלחנו לקרוא את הקובץ (JSON תקין?).'; });
    });
  }

  admin('/me').then(content).then(function (c) {
    if (wanted) return run(c);
    index(c);
  })['catch'](function (e) {
    var no = e && (e.message === '401' || e.message === '403');
    app.innerHTML = no ? '<h1>תצוגת בדיקה למנהלים בלבד</h1><p><a class="btn" href="/admin/kaspchem/">כניסה לניהול</a></p><p>אחרי הכניסה חוזרים לכתובת הזו.</p>'
      : '<h1>לא הצלחנו לטעון את התצוגה</h1><p>נסו לרענן את הדף.</p>';
  });
})();

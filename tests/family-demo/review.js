/*
 * The owner's one review surface: every question, answer, drawing and branch as they will appear, who receives what, example families to walk through, the mail that was "sent", and the personal areas in one click.
 * Here the owners also correct: every wording opens for editing, answers and questions are marked for removal, a drawing is exchanged, an answer is added, anything gets a remark. It is all saved by itself beside the private
 * wording, shown at once in the local questionnaire, and exported as one file. The original wording is never overwritten. Local server only: no page of the site receives any of this.
 */
(function () {
  'use strict';
  var F = window.KaspFamily, Art = window.KaspArt, app = document.getElementById('app'), nav = document.getElementById('nav'), stat = document.getElementById('stat');
  var certN = 5, D = null, C = null, R = blank(), tab = 'start', show = 'all', saveT = null, saving = false, again = false, failed = false, savedAt = null, mailId = null, MAIL = [], CARD = {};
  var TABS = [['start', 'התחלה'], ['prices', 'המחירון'], ['questions', 'כל השאלות'], ['walks', 'תוצאות ומסלולים'], ['offers', 'מי מקבל מה'], ['cert', 'התעודה'], ['mail', 'המיילים'], ['areas', 'אזורים אישיים וניהול'], ['changes', 'התיקונים שלנו']];
  var ADMIN = '/admin/kaspchem/?test=yosi@example.test|admin';
  function blank() { return { edits: {}, icons: {}, remove: {}, add: {}, ok: {}, notes: {} }; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function all(sel, root) { return [].slice.call((root || app).querySelectorAll(sel)); }
  function toast(t) { var x = document.getElementById('toast'); x.textContent = t; x.classList.add('on'); setTimeout(function () { x.classList.remove('on'); }, 2600); }
  function api(p, b, keep) { return fetch('/__demo/' + p, b ? { method: 'POST', keepalive: !!keep, headers: { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: JSON.stringify(b) } : undefined).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw Object.assign(new Error(j.message || 'לא הצליח'), { status: r.status }); return j; }); }); }
  function q(id) { return C.questions.filter(function (x) { return x.id === id; })[0] || C.intake.filter(function (x) { return x.id === id; })[0]; }
  function offer(k) { return C.offers.filter(function (o) { return o.key === k; })[0]; }
  function provider(id) { return (D.demo.providers.filter(function (p) { return p.id === id; })[0] || {}).name; }
  function label(qid, oid) { return now('q.' + qid + '.o.' + oid, ((q(qid) || { options: [] }).options.filter(function (o) { return o.id === oid; })[0] || {}).label || oid); }
  function now(path, original) { return R.edits[path] != null ? R.edits[path] : original; }

  /* ---------- saving: by itself, shortly after every change, and at once when the page is left ---------- */
  function count() { return changes().filter(function (c) { return c.kind !== 'ok'; }).length; }
  function status() {
    var n = count(), total = C.questions.length + C.intake.length, done = C.questions.concat(C.intake).filter(function (x) { return R.ok['q.' + x.id] || R.remove['q.' + x.id]; }).length;
    stat.innerHTML = '<span>' + (failed ? '<b class="bad">לא נשמר. בודקים שוב…</b>' : saveT || saving ? 'שומר…' : savedAt ? 'הכול נשמר, ' + savedAt : 'השינויים נשמרים לבד') + '</span><span>עברתם על ' + done + ' מתוך ' + total + ' שאלות · ' + (n === 1 ? 'תיקון אחד' : n + ' תיקונים') + '</span>';
  }
  function touch() { clearTimeout(saveT); saveT = setTimeout(save, 500); status(); }
  function save(leaving) {
    clearTimeout(saveT); saveT = null; if (saving && !leaving) { again = true; return Promise.resolve(); } saving = true; status();
    return api('notes', { notes: R, rev: D.rev }, leaving === true).then(function (j) { D.rev = j.rev; saving = false; failed = false; savedAt = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); if (again) { again = false; return save(); } status(); },
      function (e) { saving = false; if (e.status === 409) { failed = false; toast('התיקונים נערכו גם בחלון אחר. טוען את הגרסה האחרונה'); return load().then(draw); } failed = true; status(); saveT = setTimeout(save, 4000); });
  }
  window.addEventListener('pagehide', function () { commitOpen(); if (saveT) save(true); });
  window.addEventListener('beforeunload', function (e) { if (failed) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- editable pieces ---------- */
  var PATHS = {};   // path -> { text, where }: what it said originally, and how the list of corrections calls it
  function T(path, original, where, cls) {
    PATHS[path] = { text: original, where: where }; var cur = now(path, original), dirty = cur !== original;
    return '<span class="rv-ed' + (cls ? ' ' + cls : '') + (dirty ? ' dirty' : '') + '" data-ed="' + esc(path) + '"><span class="rv-val">' + (cur ? esc(cur) : '<i>(ריק)</i>') + '</span><button type="button" class="rv-pen" data-edit aria-label="עריכת הנוסח: ' + esc(cur) + '" title="עריכת הנוסח">✎</button>' + (dirty ? '<small class="rv-was">היה: ' + (original ? esc(original) : '(ריק)') + ' <button type="button" class="rv-mini" data-undo>להחזיר</button></small>' : '') + '</span>';
  }
  function openEdit(span) {
    commitOpen(); var path = span.dataset.ed, cur = now(path, PATHS[path].text);
    span.innerHTML = '<textarea class="rv-edit" rows="2" maxlength="600" aria-label="הנוסח החדש"></textarea><span class="rv-row"><button type="button" class="rv-mini go" data-done>אישור</button><button type="button" class="rv-mini" data-cancel>ביטול</button></span>';
    var t = span.querySelector('textarea'); t.value = cur; t.focus(); t.setSelectionRange(cur.length, cur.length); grow(t);
  }
  function grow(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 4 + 'px'; }
  function commit(span) {
    var t = span.querySelector('textarea.rv-edit'); if (!t) return; var path = span.dataset.ed, v = t.value.replace(/\s+/g, ' ').trim();
    if (!v && PATHS[path].text) toast('נוסח ריק לא נשמר. להסרה יש כפתור ״להסיר״'); else if (v === PATHS[path].text) delete R.edits[path]; else R.edits[path] = v;
    touch(); refresh(span);
  }
  function commitOpen() { all('textarea.rv-edit').forEach(function (t) { commit(t.closest('[data-ed]')); }); }
  function noteBox(id, where) { PATHS['note.' + id] = { where: where }; return '<label class="rv-notel">הערה<textarea class="rv-note" data-note="' + esc(id) + '" rows="1">' + esc(R.notes[id] || '') + '</textarea></label>'; }
  function refresh(el) {   // draws one card again, in its place
    var card = el.closest('[data-card]'); if (!card) return draw(true); var id = card.dataset.card, box = document.createElement('div'); box.innerHTML = CARD[id](); card.replaceWith(box.firstChild); all('.rv-note').forEach(grow); status();
  }
  function cardOf(id, fn) { CARD[id] = fn; return fn(); }

  /* ---------- a condition in words ---------- */
  function words(c, top) {
    if (!c) return 'תמיד';
    if (c.q) return '״' + now('q.' + c.q + '.text', q(c.q).text) + '״: ' + c['in'].map(function (v) { return label(c.q, v); }).join(' / ');
    if (c.not) return 'לא (' + words(c.not) + ')';
    var parts = (c.all || c.any).map(function (x) { return words(x); }); return (top ? '' : '(') + parts.join(c.all ? ', וגם ' : ', או ') + (top ? '' : ')');
  }
  // What else disappears when this question (or answer) is taken out: found by running the same rules without it, not guessed
  function goesWith(path) {
    var without = applied({ remove: (function () { var r = {}; r[path] = true; return r; })() }), base = applied({ remove: {} }), lost = [];
    var reach = function (cfg) { var out = { q: {}, o: {} }; cfg.questions.forEach(function (x) { if (!never(x.showIf, cfg)) out.q[x.id] = true; }); cfg.offers.forEach(function (o) { if (o.matches.some(function (m) { return !never(m.when, cfg) && !(m.personsFrom && !alive(m.personsFrom, ['me', 'sp', 'both'], cfg)); })) out.o[o.key] = true; }); return out; };
    var a = reach(base), b = reach(without);
    C.questions.forEach(function (x) { if (a.q[x.id] && !b.q[x.id] && 'q.' + x.id !== path) lost.push('השאלה ״' + now('q.' + x.id + '.text', x.text) + '״'); });
    C.offers.forEach(function (o) { if (a.o[o.key] && !b.o[o.key]) lost.push('השירות ״' + now('offer.' + o.key + '.title', o.title) + '״'); });
    return lost;
  }
  function alive(qid, ids, cfg) { var x = cfg.questions.filter(function (y) { return y.id === qid; })[0]; return !!x && !never(x.showIf, cfg) && ids.some(function (v) { var o = x.options.filter(function (y) { return y.id === v; })[0]; return o && !never(o.showIf, cfg); }); }
  function never(c, cfg) { if (!c) return false; if (c.all) return c.all.some(function (x) { return never(x, cfg); }); if (c.any) return c.any.every(function (x) { return never(x, cfg); }); if (c.not) return false; return c.q ? !alive(c.q, c['in'], cfg) : false; }
  function applied(r) {
    var off = { any: [] }, c = JSON.parse(JSON.stringify(C));
    c.questions.forEach(function (x) { if (r.remove['q.' + x.id]) x.showIf = off; x.options.forEach(function (o) { if (r.remove['q.' + x.id + '.o.' + o.id]) o.showIf = off; }); }); return c;
  }

  /* ---------- the question cards ---------- */
  var STATE = { kept: 'כמו באפיון', changed: 'תוקנה', merged: 'אוחדה', moved: 'הועברה אחרי הבחירה', 'new': 'חדשה' };
  function optHtml(x, o) {
    var path = 'q.' + x.id + '.o.' + o.id, gone = R.remove[path], icon = R.icons[path] || o.icon, where = 'תשובה ב״' + x.text + '״';
    var go = (o.offers || []).map(function (k) { return now('offer.' + k + '.title', offer(k).title) + ' ← ' + provider(offer(k).providerId); }).join(' / '), lost = gone ? goesWith(path) : [];
    return '<li class="' + (gone ? 'gone' : '') + '"><button type="button" class="rv-icon' + (R.icons[path] ? ' dirty' : '') + '" data-icon="' + path + '" aria-label="החלפת האייקון של: ' + esc(o.label) + '" title="החלפת האייקון">' + Art.icon(icon) + '</button><div class="rv-opt">' + T(path, o.label, where) + (go ? '<small>' + esc(go) + '</small>' : '') + (o.showIf ? '<small>מוצגת רק כאשר ' + esc(words(o.showIf, true)) + '</small>' : '') + (o.note ? '<small>הערה קטנה: ' + esc(o.note) + '</small>' : '') + (o.exclusive ? '<small>מבטלת את שאר הסימונים</small>' : '') +
      (lost.length ? '<small class="rv-lost">יחד איתה ייעלמו: ' + esc(lost.join(', ')) + '</small>' : '') + '</div><button type="button" class="rv-mini' + (gone ? ' on' : '') + '" data-remove="' + path + '" aria-pressed="' + !!gone + '">' + (gone ? 'מסומנת להסרה · לבטל' : 'להסיר') + '</button></li>';
  }
  function questionCard(x, n, after) {
    var id = 'q.' + x.id, r = x.review || {}, gone = R.remove[id], lost = gone && !after ? goesWith(id) : [], where = after ? 'שאלה אחרי הבחירה' : 'שאלה ' + n;
    return '<article class="rv-card' + (gone ? ' gone' : R.ok[id] ? ' ok' : '') + '" id="q-' + x.id + '" data-card="' + id + '"><div class="rv-tags"><span class="rv-tag">' + where + '</span><span class="rv-tag' + (r.state !== 'kept' ? ' hot' : '') + '">' + STATE[r.state] + '</span>' + (x.multi ? '<span class="rv-tag">אפשר לסמן כמה</span>' : '') + '</div>' +
      '<h3>' + T(id + '.text', x.text, where) + '</h3><p class="rv-line rv-help">' + (x.help || R.edits[id + '.help'] ? T(id + '.help', x.help || '', 'הסבר מתחת לשאלה ״' + x.text + '״') : '') + '</p>' + (x.info ? '<p class="rv-line"><b>עיגול הסבר, ״' + esc(x.info.title) + '״:</b> ' + esc(x.info.lines.join(' ')) + '</p>' : '') + (x.type === 'count' ? '<p class="rv-line"><b>שני סרגלי גרירה:</b> ' + esc(x.fields.map(function (f) { return f.label; }).join(', ')) + '. למטה מופיע: ״' + esc(x.total.replace('#', 'X')) + '״.</p>' : '') + '<ul class="rv-opts">' + (x.type === 'count' ? [] : x.options).map(function (o) { return optHtml(x, o); }).join('') +
      (R.add[id] || []).map(function (t, i) { return '<li class="added"><span class="rv-plus" aria-hidden="true">+</span><div class="rv-opt"><b>' + esc(t) + '</b><small>תשובה שהוספתם. תיכנס לשאלון אחרי שנקבע מה היא מפעילה</small></div><button type="button" class="rv-mini" data-unadd="' + i + '">למחוק</button></li>'; }).join('') + '</ul>' +
      (lost.length ? '<p class="rv-lost">אם השאלה יורדת, ייעלמו איתה גם: ' + esc(lost.join(', ')) + '</p>' : '') +
      '<div class="rv-row"><button type="button" class="rv-act yes" data-ok aria-pressed="' + !!R.ok[id] + '">' + (R.ok[id] ? '✓ עברנו, מאושר' : 'מאושר') + '</button><button type="button" class="rv-act no" data-remove="' + id + '" aria-pressed="' + !!gone + '">' + (gone ? '✕ מסומנת להסרה · לבטל' : 'להסיר את השאלה') + '</button><button type="button" class="rv-act" data-add>להוסיף תשובה</button>' + (x.help || R.edits[id + '.help'] ? '' : '<button type="button" class="rv-act" data-help>להוסיף הסבר</button>') + '</div>' +
      '<p class="rv-line"><b>מתי נשאלת:</b> ' + esc(after ? ('רק אם נבחר אחד מאלה: ' + x.offers.map(function (k) { return now('offer.' + k + '.title', offer(k).title); }).join(', ')) : words(x.showIf, true)) + '</p><p class="rv-line"><b>למה היא כאן:</b> ' + esc(r.serves) + '</p>' + (r.note ? '<p class="rv-line"><b>מה השתנה:</b> ' + esc(r.note) + '</p>' : '') + noteBox(id, where + ': ״' + x.text + '״') + '</article>';
  }
  function plain(id, title, body, where) { return cardOf(id, function () { return '<article class="rv-card" data-card="' + id + '"><h3>' + title + '</h3>' + body() + noteBox(id, where || title) + '</article>'; }); }
  function touched(id) { return R.notes[id] || R.remove[id] || (R.add[id] || []).length || ['edits', 'icons', 'remove'].some(function (k) { return Object.keys(R[k]).some(function (p) { return p.indexOf(id + '.') === 0; }); }); }

  var DRAW = {
    start: function () {
      var link = function (h, t, p, b) { return '<div class="rv-card"><h3>' + t + '</h3><p>' + p + '</p><a class="btn" href="' + h + '">' + b + '</a></div>'; };
      app.innerHTML = '<h1>הגרסה המעודכנת, 15.12</h1><p>כל ההערות שלכם בפנים, כולל אלה של הלילה. הכול רץ במחשב הזה בלבד, והאתר הפעיל לא השתנה.</p><div class="rv-grid">' +
        link('/kaspchem', '1. דף הבית', 'המשפט החדש באנימציה, שני הכפתורים, באנר הפנייה במייל, ולמטה בפוטר הבועה של מצפן כלכלי.', 'לדף הבית') +
        link('/kaspchem/family', '2. הבדיקה המקצועית והמקיפה', 'מהשאלה הראשונה, דרך ״מזל טוב״, ישר לטופס ולתעודה. ממלאים פרטים מומצאים.', 'להתחיל בדיקה') +
        link('/kaspchem/topics', '3. בחירת תחום ספציפי', 'הדף הנפרד של התחומים. אחרי שליחה מוצעת הבדיקה המקיפה.', 'לדף התחומים') +
        '<div class="rv-card"><h3>4. ישר ל״מזל טוב״</h3><p>חמש משפחות לדוגמה, כבר עם כל התשובות.</p><button class="btn" data-go="walks">למשפחות לדוגמה</button></div>' +
        '<div class="rv-card"><h3>5. התעודה</h3><p>איך היא נראית עם מספר שונה של תחומים. התעודה שבמייל, עם קובץ ה־PDF, נמצאת בלשונית ״המיילים״ אחרי שליחה לדוגמה.</p><button class="btn" data-go="cert">לתעודה</button></div>' +
        link('/kaspchem/family?station=1', '6. בעמדה', 'אותה בדיקה, בלי מספרי זהות על מסך ציבורי.', 'למצב עמדה') + '</div>' +
        '<h2>אילו שירותים פתוחים בהדגמה</h2><div class="rv-tags">' + [['all', 'כולם פתוחים, כדי לראות הכול'], ['waiting', 'מה שמחכה לך סגור (22, 24 ומימון נוסף)'], ['today', 'כמו היום: שום שירות לא פתוח']].map(function (p) { return '<button class="rv-chip" data-preset="' + p[0] + '" aria-pressed="' + (D.preset === p[0]) + '">' + p[1] + '</button>'; }).join('') + '</div><p class="rv-line">תשובה שאין מאחוריה שירות פתוח לא מוצגת, ושאלה בלי אף תשובה כזו לא נשאלת.</p>' +
        plain('general', 'הערה כללית', function () { return ''; }, 'הערה כללית');
    },
    prices: function () {
      var P = D.prices, ask = P.filter(function (p) { return p.question; }), link = '<a class="btn" href="/review#sample">איך המשפחה רואה את זה</a> <a class="btn sec" href="' + ADMIN + '#prices">עריכת המחירים בניהול</a>';
      var state = function (p) { return !p.says ? ['אין מחיר, לא מוצע', ''] : !p.offered.length ? ['שמור, לא מוצע', ''] : p.question ? ['ממתין להחלטתך', 'hot'] : ['מוכן', 'good']; };
      app.innerHTML = '<h1>המחירון לאישור</h1><p>' + P.filter(function (p) { return p.service_id; }).length + ' השירותים, עם המחיר והתנאים בדיוק כמו שהמשפחה תראה אותם לפני השליחה. העמלה של כספכם לא מופיעה בשום מקום.</p><div class="rv-row">' + link + '</div>' +
        D.demo.providers.map(function (v) { var l = P.filter(function (p) { return p.professional_id === v.id; }); return l.length ? '<h2>' + esc(C.providerLabels[v.id]) + '</h2><div class="rv-prices">' + l.map(function (p) { var s = state(p);
          return '<article class="rv-card"><span class="rv-no">' + (p.service_id || '+') + '</span><div><b>' + esc(p.service) + '</b><small>' + (p.offered.length ? 'בשאלון: ' + esc(p.offered.join(', ')) : 'לא מוצע למשפחות') + '</small></div><div class="rv-sum">' + (p.says ? '<b>' + esc(p.says.main) + '</b>' + (p.says.sub ? '<span>' + esc(p.says.sub) + '</span>' : '') + (p.says.terms ? '<small>' + esc(p.says.terms) + '</small>' : '') : '<b>—</b><small>טרם נקבע</small>') + '</div><div class="rv-kind">' + (p.says ? '<span class="rv-tag">' + esc(p.says.label) + '</span>' : '') + '<span class="rv-tag ' + s[1] + '">' + s[0] + '</span></div></article>'; }).join('') + '</div>' : ''; }).join('') +
        '<h2 id="decide">מה עוד צריך החלטה שלך</h2><div class="rv-card"><ol class="rv-ask">' + D.priceNotes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + ask.map(function (p) { return '<li><b>' + (p.service_id ? p.service_id + '. ' : '') + esc(p.service) + '.</b> ' + esc(p.question) + '</li>'; }).join('') + '</ol></div>' +
        plain('prices', 'הערות על המחירון', function () { return ''; }, 'המחירון');
    },
    sample: function () {   // straight to the form of an example family, with its prices
      var f = D.demo.families[0]; sessionStorage.setItem('kaspchem:family', JSON.stringify({ a: f.answers, entry: 'family', areas: null, stage: 'form', met: true, off: [], intake: { credit: 'no' }, step: 0, sent: [] })); location.replace('/kaspchem/family');
    },
    cert: function () {
      var mods = C.modules.filter(function (m) { return m.id !== 'profile'; });
      app.innerHTML = '<h1>התעודה</h1><p>כך התעודה נראית במסך, בהדפסה, בגוף המייל ובקובץ ה־PDF המצורף.</p><div class="rv-tags">' + mods.map(function (m, i) { return '<button type="button" class="rv-chip" data-n="' + (i + 1) + '" aria-pressed="' + (certN === i + 1) + '">' + (i ? i + 1 + ' תחומים' : 'תחום אחד') + '</button>'; }).join('') + '<button type="button" class="btn" data-print>הדפסה</button></div><div id="sheet">' + window.KaspCertificate.html(mods.slice(0, certN), Art.icon) + '</div>' + plain('cert', 'הערה על התעודה', function () { return ''; }, 'התעודה');
    },
    questions: function () {
      var n = 0, fits = function (id) { return show === 'all' || (show === 'left' ? !R.ok[id] && !R.remove[id] : touched(id)); };
      var one = function (x, after) { var k = after ? 0 : ++n, id = 'q.' + x.id; return fits(id) ? cardOf(id, function () { return questionCard(x, k, after); }) : ''; };
      var groups = C.modules.map(function (m) { var h = C.questions.filter(function (x) { return x.module === m.id; }).map(function (x) { return one(x); }).join(''); return h ? '<h2>' + esc(m.name) + '</h2>' + h : ''; }).join('');
      var later = C.intake.map(function (x) { return one(x, true); }).join('');
      app.innerHTML = '<h1>כל השאלות</h1><p>' + C.questions.length + ' שאלות בשאלון המלא, ועוד ' + C.intake.length + ' שנשאלת רק אחרי בחירת שירות. אף משפחה לא רואה את כולן.' + '</p><div class="rv-tags">' + [['all', 'כל השאלות'], ['left', 'עוד לא עברנו'], ['mine', 'עם תיקון או הערה']].map(function (f) { return '<button type="button" class="rv-chip" data-show="' + f[0] + '" aria-pressed="' + (show === f[0]) + '">' + f[1] + '</button>'; }).join('') + '</div>' +
        (groups || later ? '' : '<div class="rv-card"><p>' + (show === 'left' ? 'עברתם על כל השאלות.' : 'עוד אין שאלות עם תיקון או הערה.') + '</p></div>') + groups + (later ? '<h2>אחרי בחירת השירותים</h2>' + later : '') + (show !== 'all' ? '' :
        plain('q.identity', 'פרטי זיהוי לביטוחים ופנסיה', function () { return '<p class="rv-line">נשואים: פרטי הבעל ופרטי האישה, חובה אחד מהם. לא נשואים: אדם אחד. בעמדה לא נשאל בכלל, ומשלימים מהבית. ההסכמה להעברה נמצאת בתוך תיבת ההסכמה היחידה.</p>'; }) +
        '<h2>שאלות שכבר הוסרו</h2>' + C.removed.map(function (x) { return plain('old.' + x.id, esc(x.text), function () { return '<p class="rv-line">' + esc(x.why) + '</p>'; }, 'שאלה שהוסרה: ״' + x.text + '״'); }).join(''));
    },
    walks: function () {
      var av = {}; Object.keys(D.states).forEach(function (k) { if (D.states[k].state !== 'off') av[k] = true; }); var cfg = applied(R);
      app.innerHTML = '<h1>תוצאות ומסלולים</h1><p>כל כפתור פותח את השאלון עם התשובות האלה, במסך ״מזל טוב״. התיקונים וההסרות שלכם כבר בפנים.</p><div class="rv-grid">' + D.demo.families.map(function (f) {
        var v = { available: av }, a = F.prune(cfg, f.answers, v), up = F.evaluate(cfg, a, v).offers;
        return '<div class="rv-card"><h3>' + esc(f.title) + '</h3><p>' + esc(f.about) + '</p><p class="rv-line"><b>עולים:</b> ' + (up.map(function (o) { return esc(now('offer.' + o.key + '.title', offer(o.key).title)) + (o.persons.length === 1 ? ' (' + (o.persons[0] === 'me' ? 'הפונה' : 'בן/בת הזוג') + ')' : ''); }).join(', ') || 'שום שירות') + '</p><button class="btn" data-walk="' + f.id + '">לפתוח</button></div>';
      }).join('') + '</div><h2>נוסחים</h2>' + plain('screen.result', 'המסך שאחרי השאלון', function () { return '<p class="rv-line">כשנמצא משהו: ״מזל טוב!״ עם התחומים, ואחרי 10 שניות (או בלחיצה) ישר לטופס. בלי סימון ובלי רשימת שירותים.</p><p class="rv-line"><b>כשלא נמצא דבר:</b> ' + T('msg.none', C.messages.none, 'מסך התוצאות, כשאין תוצאות') + '</p><p class="rv-line"><b>ההסתייגות:</b> ' + T('msg.prelim', C.messages.prelim, 'מסך התוצאות, הסתייגות') + '</p><p class="rv-line">את שמות השירותים עורכים בלשונית ״מי מקבל מה״.</p>'; }) +
        plain('screen.form', 'הטופס ומסך הסיום', function () { return '<p class="rv-line">רשימה קצרה של מה שנכלל בפנייה, עם ״להסיר״ ליד כל שירות. אחריה שם, טלפון, דוא״ל, פרטי זיהוי ואישור. נוסח תיבת ההסכמה הראשית אושר משפטית, ולכן אינו נערך כאן.</p>'; }) +
        '<h2>הכניסות</h2><div class="rv-grid">' + Object.keys(C.entries).filter(function (k) { return !C.entries[k].off; }).map(function (k) { var e = C.entries[k], id = 'entry.' + k; return cardOf(id, function () { return '<div class="rv-card" data-card="' + id + '"><h3>' + T(id + '.title', e.title, 'כניסה, כותרת') + '</h3><p>' + T(id + '.text', e.text, 'כניסה ״' + e.title + '״, הסבר') + '</p><a class="btn" href="' + (k === 'focus' ? '/kaspchem/topics' : '/kaspchem/family') + '">לפתוח</a>' + noteBox(id, 'כניסה: ' + e.title) + '</div>'; }); }).join('') +
        '<div class="rv-card" data-card="entry.station"><h3>בעמדה</h3><p>אותן שאלות. בלי פרטי זיהוי, בלי כניסה לאזור האישי, והמסך נמחק בסיום או אחרי שתי דקות.</p><a class="btn" href="/kaspchem/family?station=1">לפתוח</a>' + noteBox('entry.station', 'מצב עמדה') + '</div></div>';
    },
    offers: function () {
      app.innerHTML = '<h1>מי מקבל מה</h1><p>כל שירות הולך לנותן שירות אחד, לפי השירות עצמו ולא לפי התחום. משפחה שבחרה כמה שירותים אצל אותו אדם: הוא מקבל מייל אחד.</p>' + C.modules.map(function (m) {
        var list = C.offers.filter(function (o) { return o.module === m.id; }); if (!list.length) return '';
        return '<h2>' + esc(m.name) + '</h2>' + list.map(function (o) { var id = 'offer.' + o.key; return cardOf(id, function () {
          var s = D.states[o.key], p = C.prep[o.key], w = 'שירות ״' + o.title + '״';
          return '<article class="rv-card" data-card="' + id + '"><div class="rv-tags"><span class="rv-tag">' + esc(provider(o.providerId)) + '</span><span class="rv-tag hot">המשפחה רואה: ' + esc(C.providerLabels[o.providerId]) + '</span><span class="rv-tag">' + (o.catalogIds.length ? 'שירות ' + o.catalogIds.join(' או ') : 'בלי מספר שירות') + '</span><span class="rv-tag' + (s.state === 'open' ? '' : ' stop') + '">' + (s.state === 'open' ? 'פתוח בהדגמה' : s.state === 'internal' ? 'טיפול פנימי' : 'סגור') + '</span></div><h3>' + T(id + '.title', o.title, w + ', שם') + '</h3>' +
            (o.subtypeLabels ? '<p class="rv-line"><b>סוגי הבקשה:</b></p><ul class="rv-subs">' + Object.keys(o.subtypeLabels).map(function (k) { return '<li>' + T(id + '.sub.' + k, o.subtypeLabels[k], w + ', סוג בקשה') + '</li>'; }).join('') + '</ul>' : '') +
            '<p class="rv-line"><b>עולה כאשר:</b> ' + o.matches.map(function (x) { return esc(x.personsFrom ? '״' + now('q.' + x.personsFrom + '.text', q(x.personsFrom).text) + '״: מי שסומן' + (x.subtype ? ', והיה גם עצמאי' : o.key === '1' ? ', והיה שכיר בלבד' : '') : words(x.when, true)); }).join('<br>או: ') + '</p>' +
            '<p class="rv-line"><b>מה עובר אליו:</b> שם, טלפון, דוא״ל ושם השירות' + (o.subtypeLabels ? ' עם סוג הבקשה' : '') + '. ' + (o.fields.length ? 'תשובות אחרות (' + esc(o.fields.map(function (f) { return q(f).factLabel || q(f).text; }).join(', ')) + ') עוברות רק אם תאשר אותן במסך ״מוכנות שירותים״.' : 'שום תשובה אחרת.') + (o.identity ? ' מספר זהות ותאריך הנפקה: רק באזור האישי שלו.' : '') + '</p>' +
            '<p class="rv-line"><b>הנחיה אחרי השליחה:</b> ' + (p ? T(id + '.prep', p.text, w + ', הנחיה') + (p.when === 'returns' ? ' <b>(רק למי שדיווח על החזרות)</b>' : '') : 'אין.') + '</p>' + (o.note ? '<p class="rv-line">' + esc(o.note) + '</p>' : '') + noteBox(id, w) + '</article>';
        }); }).join('');
      }).join('') + '<h2>לא מוצעים במסלול הזה</h2><article class="rv-card"><p class="rv-line"><b>שירות 4</b> (תיאום מס אצל ' + esc(provider(1)) + '): לפי החלטתך תיאום מס הולך אל ' + esc(provider(2)) + '.</p><p class="rv-line"><b>שירות 21</b> (תיק משכנתא מורכב): סימון ליועץ בלבד, לא שירות שבוחרים.</p></article>';
    },
    mail: function () {
      api('mail').then(function (j) {
        if (tab !== 'mail') return; MAIL = j.mail; if (!MAIL.some(function (m) { return m.id === mailId; })) mailId = MAIL.length ? MAIL[0].id : null; var cur = MAIL.filter(function (m) { return m.id === mailId; })[0];
        app.innerHTML = '<h1>המיילים</h1><p>כך ההודעות ייראו. אף אחת מהן לא יצאה מהמחשב.</p>' + (cur ? '<div class="rv-two"><div class="rv-list">' + MAIL.map(function (m) { return '<button data-m="' + m.id + '" aria-pressed="' + (m.id === mailId) + '"><b>' + esc(m.subject) + '</b><br><small dir="ltr">' + esc(m.to) + '</small></button>'; }).join('') + '</div><div>' + cur.files.filter(function (f) { return !f.inline; }).map(function (f) { return '<p class="rv-line"><b>קובץ מצורף:</b> <a href="' + f.url + '" target="_blank" rel="noopener">' + esc(f.name) + '</a> (' + Math.round(f.size / 1024) + ' KB)</p>'; }).join('') + '<iframe class="rv-mail" title="ההודעה" sandbox></iframe></div></div>' : '<div class="rv-card"><p>עוד אין הודעות. שלחו פנייה אחת מהשאלון.</p><button class="btn" data-go="walks">לתוצאות ומסלולים</button></div>') +
          '<div id="calls"></div>' + plain('mail.family', 'המייל למשפחה', function () { return ''; }) + plain('mail.provider', 'המייל לנותן השירות', function () { return ''; });
        if (cur) app.querySelector('iframe').srcdoc = '<meta charset="utf-8"><body dir="rtl" style="margin:16px">' + cur.html;
        all('.rv-note').forEach(grow);
        api('calls').then(function (c) { var x = document.getElementById('calls'); if (x && c.calls.length) x.innerHTML = '<h2>שיחות טלפון (הדגמה)</h2><p>כך השיחה תישמע כשיחובר שירות שיחות. אף שיחה לא יצאה.</p>' + c.calls.slice(0, 3).map(function (k) { return '<div class="rv-card"><b dir="ltr">' + esc(k.to) + '</b><p>' + esc(k.text) + '</p></div>'; }).join(''); });
      });
    },
    areas: function () {
      api('people').then(function (p) {
        if (tab !== 'areas') return;
        app.innerHTML = '<h1>אזורים אישיים וניהול</h1><p>הכניסה האמיתית היא בקוד שנשלח בדוא״ל. כאן כל כפתור מבקש קוד, קורא אותו מתיבת הבדיקות ונכנס.</p><h2>משפחות</h2><div class="rv-grid">' + (p.families.map(function (f) { return '<div class="rv-card"><h3>' + esc(f.name) + '</h3><p dir="ltr">' + esc(f.email) + '</p><button class="btn" data-enter="family" data-email="' + esc(f.email) + '">לאזור של המשפחה</button></div>'; }).join('') || '<div class="rv-card"><p>עוד לא נשלחה פנייה. שלחו אחת, והמשפחה תופיע כאן.</p><button class="btn" data-go="walks">לתוצאות ומסלולים</button></div>') + '</div>' +
          '<h2>נותני שירות</h2><div class="rv-grid">' + p.providers.map(function (f) { return '<div class="rv-card"><h3>' + esc(f.name) + '</h3><button class="btn" data-enter="provider" data-email="' + esc(f.email) + '">לאזור של נותן השירות</button></div>'; }).join('') + '</div>' +
          '<h2>הניהול</h2><div class="rv-grid"><div class="rv-card"><h3>המסכים החדשים</h3><p>תחת ״פניות״: תיקי משפחה. תחת ״נותני שירות ושירותים״: מוכנות שירותים, וכניסות וזמני תגובה.</p><a class="btn" href="/admin/kaspchem/?test=yosi@example.test|admin">לניהול</a></div><div class="rv-card"><h3>תזכורת אחרי 24 שעות</h3><p>הכפתור מזיז את שעון הפניות ביממה. אחר כך לוחצים בניהול על ״שליחת תזכורות״.</p><button class="btn" data-clock>עברו 25 שעות</button></div></div><h2>הערות</h2>' +
          plain('area.family', 'האזור של המשפחה', function () { return ''; }) + plain('area.provider', 'האזור של נותן השירות', function () { return ''; }) + plain('area.admin', 'הניהול', function () { return ''; });
        all('.rv-note').forEach(grow);
      });
    },
    changes: function () {
      index(); var list = changes(), ok = list.filter(function (c) { return c.kind === 'ok'; }), rest = list.filter(function (c) { return c.kind !== 'ok'; }), left = C.questions.concat(C.intake).filter(function (x) { return !R.ok['q.' + x.id] && !R.remove['q.' + x.id]; });
      app.innerHTML = '<h1>התיקונים שלנו</h1><p>' + (rest.length ? 'זה כל מה שנכתב עד עכשיו. אפשר להמשיך לערוך ולייצא שוב.' : 'עוד אין תיקונים. כל מה שתערכו יופיע כאן.') + '</p><div class="rv-row"><button type="button" class="btn" data-export' + (rest.length || ok.length ? '' : ' disabled') + '>ייצוא לקובץ מרוכז</button></div><div id="exported"></div>' +
        KINDS.map(function (k) { var l = rest.filter(function (c) { return c.kind === k[0]; }); return l.length ? '<h2>' + k[1] + ' (' + l.length + ')</h2><div class="rv-card"><ul class="rv-chg">' + l.map(function (c) { return '<li>' + rowHtml(c) + '</li>'; }).join('') + '</ul></div>' : ''; }).join('') +
        '<h2>מאושרות (' + ok.length + ')</h2><div class="rv-card">' + (ok.length ? '<ul class="rv-chg">' + ok.map(function (c) { return '<li>' + esc(c.before) + '</li>'; }).join('') + '</ul>' : '<p>עוד לא סומנו שאלות כמאושרות.</p>') + '</div>' + (left.length ? '<h2>עוד לא עברנו (' + left.length + ')</h2><div class="rv-card"><ul class="rv-chg">' + left.map(function (x) { return '<li><a href="#q-' + x.id + '">' + esc(now('q.' + x.id + '.text', x.text)) + '</a></li>'; }).join('') + '</ul></div>' : '');
    }
  };

  /* ---------- the one list of everything that was corrected ---------- */
  var KINDS = [['remove', 'להסרה'], ['edit', 'ניסוחים'], ['add', 'תשובות להוספה'], ['icon', 'אייקונים להחלפה'], ['note', 'הערות']];
  function index() {   // names for every path, also of tabs that were not opened in this window
    C.questions.concat(C.intake).forEach(function (x, i) { var w = i < C.questions.length ? 'שאלה ' + (i + 1) : 'שאלה אחרי הבחירה', id = 'q.' + x.id; PATHS[id] = { text: x.text, where: w }; PATHS[id + '.text'] = { text: x.text, where: w }; PATHS[id + '.help'] = { text: x.help || '', where: 'הסבר מתחת לשאלה ״' + x.text + '״' }; PATHS['note.' + id] = { where: w + ': ״' + x.text + '״' }; x.options.forEach(function (o) { PATHS[id + '.o.' + o.id] = { text: o.label, icon: o.icon, where: 'תשובה ב״' + x.text + '״' }; }); });
    C.offers.forEach(function (o) { var id = 'offer.' + o.key, w = 'שירות ״' + o.title + '״'; PATHS['note.' + id] = { where: w }; PATHS[id + '.title'] = { text: o.title, where: w + ', שם' }; PATHS[id + '.reason'] = { text: o.reason, where: w + ', הסבר' }; if (C.prep[o.key]) PATHS[id + '.prep'] = { text: C.prep[o.key].text, where: w + ', מה להכין' }; Object.keys(o.subtypeLabels || {}).forEach(function (k) { PATHS[id + '.sub.' + k] = { text: o.subtypeLabels[k], where: w + ', סוג בקשה' }; }); });
    Object.keys(C.entries).forEach(function (k) { var e = C.entries[k]; PATHS['entry.' + k + '.title'] = { text: e.title, where: 'כניסה, כותרת' }; PATHS['entry.' + k + '.text'] = { text: e.text, where: 'כניסה ״' + e.title + '״, הסבר' }; PATHS['note.entry.' + k] = { where: 'כניסה: ' + e.title }; });
    Object.keys(C.messages).forEach(function (k) { PATHS['msg.' + k] = { text: C.messages[k], where: { found: 'מסך התוצאות, כותרת', none: 'מסך התוצאות, כשאין תוצאות', prelim: 'מסך התוצאות, הסתייגות', identityConsent: 'אישור העברת מספר זהות' }[k] || k }; });
    C.removed.forEach(function (x) { PATHS['note.old.' + x.id] = { where: 'שאלה שהוסרה: ״' + x.text + '״' }; });
    var rest = { general: 'הערה כללית', cert: 'התעודה', prices: 'המחירון', 'q.identity': 'פרטי זיהוי לביטוחים ופנסיה', 'screen.result': 'מסך התוצאות', 'screen.form': 'הטופס ומסך הסיום', 'entry.station': 'מצב עמדה', 'mail.family': 'המייל למשפחה', 'mail.provider': 'המייל לנותן השירות', 'area.family': 'האזור של המשפחה', 'area.provider': 'האזור של נותן השירות', 'area.admin': 'הניהול' };
    Object.keys(rest).forEach(function (k) { PATHS['note.' + k] = { where: rest[k] }; });
  }
  function changes() {
    var out = [], p = function (k) { return PATHS[k] || { where: k }; };
    Object.keys(R.remove).forEach(function (k) { out.push({ kind: 'remove', path: k, where: p(k).where, before: p(k).text }); });
    Object.keys(R.edits).forEach(function (k) { out.push({ kind: 'edit', path: k, where: p(k).where, before: p(k).text || '', after: R.edits[k] }); });
    Object.keys(R.add).forEach(function (k) { R.add[k].forEach(function (t) { out.push({ kind: 'add', path: k, where: p(k).where + ': ״' + p(k).text + '״', after: t }); }); });
    Object.keys(R.icons).forEach(function (k) { out.push({ kind: 'icon', path: k, where: p(k).where, before: p(k).text, from: p(k).icon, after: R.icons[k] }); });
    Object.keys(R.notes).forEach(function (k) { out.push({ kind: 'note', path: k, where: p('note.' + k).where, after: R.notes[k] }); });
    Object.keys(R.ok).forEach(function (k) { out.push({ kind: 'ok', path: k, where: p(k).where, before: p(k).text }); });
    return out;
  }
  function rowHtml(c) {
    var w = '<small>' + esc(c.where) + '</small>';
    if (c.kind === 'remove') return w + '<del>' + esc(c.before) + '</del>';
    if (c.kind === 'edit') return w + (c.before ? '<del>' + esc(c.before) + '</del>' : '') + '<ins>' + esc(c.after) + '</ins>';
    if (c.kind === 'add') return w + '<ins>' + esc(c.after) + '</ins>';
    if (c.kind === 'icon') return w + '<span>' + esc(c.before) + '</span><span class="rv-swap">' + Art.icon(c.from) + ' ← ' + Art.icon(c.after) + '</span>';
    return w + '<span>' + esc(c.after).replace(/\n/g, '<br>') + '</span>';
  }
  function exportAll() {
    index(); var list = changes(), d = new Date(), left = C.questions.concat(C.intake).filter(function (x) { return !R.ok['q.' + x.id] && !R.remove['q.' + x.id]; });
    var sec = function (title, l) { return l.length ? '<h2>' + title + ' (' + l.length + ')</h2><ol>' + l.map(function (c) { return '<li>' + rowHtml(c) + '</li>'; }).join('') + '</ol>' : ''; };
    var html = '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>תיקונים לשאלון המשפחתי</title><style>body{font:17px/1.6 Arial,sans-serif;max-width:50rem;margin:2rem auto;padding:0 1rem;color:#0a2a2f}h1{margin:0}h2{margin:1.8rem 0 .4rem;border-bottom:2px solid #e3b04b}li{margin:0 0 .8rem;break-inside:avoid}small{display:block;color:#3e5f63}del{display:block;color:#8c2f22}ins{display:block;color:#17604f;text-decoration:none;font-weight:bold}svg{width:44px;height:44px;vertical-align:middle;fill:none;stroke:#0a2a2f;stroke-width:2}.ill-g{fill:#e3b04b}.ill-t{fill:#8fcfc6}.ill-w{fill:#fff}.ill-bg{fill:#e7f1ef;stroke:none}</style><h1>תיקונים לשאלון המשפחתי</h1><p>' + d.toLocaleString('he-IL', { dateStyle: 'long', timeStyle: 'short' }) + ' · גרסת תוכן ' + esc(C.version) + ' · מסמך פרטי</p>' +
      KINDS.map(function (k) { return sec(k[1], list.filter(function (c) { return c.kind === k[0]; })); }).join('') + sec('מאושרות כמו שהן או אחרי התיקונים למעלה', list.filter(function (c) { return c.kind === 'ok'; }).map(function (c) { return { kind: 'note', where: c.where, after: c.before }; })) + sec('עוד לא עברנו', left.map(function (x) { return { kind: 'note', where: PATHS['q.' + x.id].where, after: x.text }; })) + '</html>';
    return save().then(function () { return api('export', { html: html, data: { kind: 'kaspchem-family-review', content: C.version, saved: d.toISOString(), changes: list, not_reviewed: left.map(function (x) { return x.id; }), state: R } }); }).then(function (j) {
      document.getElementById('exported').innerHTML = '<div class="rv-card ok" role="status"><h3>הקובץ מוכן</h3><p class="rv-line">נשמר בתיקייה <bdi dir="ltr">' + esc(j.folder) + '</bdi> בשם <bdi dir="ltr">' + esc(j.name) + '.html</bdi>. ליד הקובץ נשמר עותק בשבילי, כדי שאוכל ליישם.</p><div class="rv-row"><a class="btn" href="/__demo/exported/' + encodeURIComponent(j.name) + '.html">לפתוח את הקובץ</a><a class="btn link" download href="/__demo/exported/' + encodeURIComponent(j.name) + '.html?download=1">להוריד</a></div></div>';
    }, function (e) { toast(e.message); });
  }

  /* ---------- one place for all the taps ---------- */
  function picker(path) {
    var cur = R.icons[path] || PATHS[path].icon, box = document.getElementById('pick'); if (cur == null) { index(); cur = R.icons[path] || PATHS[path].icon; }
    box.innerHTML = '<form method="dialog"><h2>אייקון לתשובה ״' + esc(now(path, PATHS[path].text)) + '״</h2><div class="rv-icons">' + Art.keys.map(function (k) { return '<button type="button" data-k="' + k + '" aria-label="' + k + '" aria-pressed="' + (k === cur) + '">' + Art.icon(k) + '</button>'; }).join('') + '</div><button class="btn link">סגירה</button></form>';
    box.onclick = function (e) { var b = e.target.closest('[data-k]'); if (!b) return; if (b.dataset.k === PATHS[path].icon) delete R.icons[path]; else R.icons[path] = b.dataset.k; box.close(); touch(); refresh(app.querySelector('[data-icon="' + path + '"]')); };
    box.showModal();
  }
  function flip(o, k) { if (o[k]) delete o[k]; else o[k] = true; }
  app.addEventListener('click', function (e) {
    var t = e.target.closest('button, .rv-val'); if (!t) return; var d = t.dataset, span = t.closest('[data-ed]'), card = t.closest('[data-card]'), id = card && card.dataset.card;
    if (t.classList.contains('rv-val') || 'edit' in d) return openEdit(span);
    if ('done' in d) return commit(span);
    if ('cancel' in d) return refresh(span);
    if ('undo' in d) { delete R.edits[span.dataset.ed]; touch(); return refresh(span); }
    if (!span) commitOpen(); if (card && !card.isConnected) card = app.querySelector('[data-card="' + id + '"]');   // an open edit is kept before anything else happens
    if (d.icon) return picker(d.icon);
    if (d.remove) { flip(R.remove, d.remove); if (R.remove[id]) delete R.ok[id]; touch(); return refresh(card); }
    if ('ok' in d) { flip(R.ok, id); if (R.ok[id]) delete R.remove[id]; touch(); return refresh(card); }
    if ('add' in d) { var v = window.KaspAsk('מה התשובה שתרצו להוסיף?'); return v.then(function (x) { if (!x) return; (R.add[id] = R.add[id] || []).push(x); touch(); refresh(card); }); }
    if (d.unadd) { R.add[id].splice(Number(d.unadd), 1); if (!R.add[id].length) delete R.add[id]; touch(); return refresh(card); }
    if ('help' in d) { return window.KaspAsk('איזה הסבר יופיע מתחת לשאלה?').then(function (x) { if (!x) return; PATHS[id + '.help'] = { text: '', where: 'הסבר מתחת לשאלה ״' + q(id.slice(2)).text + '״' }; R.edits[id + '.help'] = x; touch(); refresh(card); }); }
    if (d.show) { show = d.show; return draw(); }
    if (d.go) return go(d.go);
    if (d.n) { certN = Number(d.n); return draw(true); }
    if ('print' in d) { var ps = document.getElementById('cert-sheet') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'cert-sheet' })); ps.innerHTML = document.getElementById('sheet').innerHTML; document.documentElement.classList.add('cert-print'); window.onafterprint = function () { document.documentElement.classList.remove('cert-print'); }; return window.print(); }
    if (d.preset) return api('preset', { name: d.preset }).then(load).then(function () { draw(); toast('עודכן'); });
    if (d.walk) return save().then(function () { var f = D.demo.families.filter(function (x) { return x.id === d.walk; })[0]; sessionStorage.setItem('kaspchem:family', JSON.stringify({ a: f.answers, entry: 'family', areas: null, stage: 'found', chosen: [], intake: {}, step: 0 })); location.href = '/kaspchem/family'; });
    if (d.m) { mailId = Number(d.m); return DRAW.mail(); }
    if (d.enter) return api('enter', { role: d.enter, email: d.email }).then(function () { location.href = d.enter === 'family' ? '/kaspchem/my' : '/kaspchem/provider'; }, function (x) { toast(x.message); });
    if ('clock' in d) return api('clock', {}).then(function () { toast('הפניות נראות כאילו נשלחו לפני יותר מיממה'); });
    if ('export' in d) return exportAll();
  });
  app.addEventListener('input', function (e) {
    var t = e.target; if (t.classList.contains('rv-edit') || t.classList.contains('rv-note')) grow(t);
    if (t.dataset.note) { if (t.value.trim()) R.notes[t.dataset.note] = t.value.trim(); else delete R.notes[t.dataset.note]; touch(); }
  });
  app.addEventListener('keydown', function (e) { if (!e.target.classList.contains('rv-edit')) return; var s = e.target.closest('[data-ed]'); if (e.key === 'Enter') { e.preventDefault(); commit(s); } else if (e.key === 'Escape') refresh(s); });
  // a small question of our own: the built-in browser answers the native one by itself
  window.KaspAsk = function (title) {
    var box = document.getElementById('pick'); return new Promise(function (done) {
      var out = null; box.innerHTML = '<form method="dialog"><h2>' + esc(title) + '</h2><textarea class="rv-edit" rows="2" maxlength="300" aria-label="' + esc(title) + '"></textarea><div class="rv-row"><button class="btn" value="ok">להוסיף</button><button class="btn link" value="">ביטול</button></div></form>';
      box.onclick = null; box.querySelector('form').onsubmit = function (e) { out = e.submitter && e.submitter.value === 'ok' ? box.querySelector('textarea').value.replace(/\s+/g, ' ').trim() : null; };
      box.addEventListener('close', function () { done(out); }, { once: true }); box.showModal(); box.querySelector('textarea').focus();
    });
  };

  function draw(stay) {
    nav.innerHTML = TABS.map(function (t) { return '<button type="button" data-t="' + t[0] + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + t[1] + '</button>'; }).join('');
    [].forEach.call(nav.children, function (b) { b.onclick = function () { go(b.dataset.t); }; });
    DRAW[tab](); all('.rv-note').forEach(grow); status(); if (!stay) window.scrollTo(0, 0);
  }
  function go(t) { if (location.hash === '#' + t) return draw(); location.hash = t; }
  function load() { return Promise.all([api('content'), api('notes')]).then(function (r) { D = r[0]; C = D.content; D.rev = r[1].rev; R = Object.assign(blank(), r[1].notes); index(); }); }
  function fromHash() {
    commitOpen(); var h = location.hash.slice(1);
    if (/^q-/.test(h)) { if (tab !== 'questions' || show !== 'all' || !document.getElementById(h)) { tab = 'questions'; show = 'all'; draw(); } var c = document.getElementById(h); if (c) setTimeout(function () { window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - nav.offsetHeight - 12); }, 30); return; }
    tab = DRAW[h] ? h : 'start'; draw();
  }
  window.addEventListener('hashchange', fromHash);
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
  load().then(fromHash, function () { app.innerHTML = '<div class="rv-card"><h1>מסך הביקורת לא נטען</h1><p>רעננו את הדף. אם זה חוזר, הפעילו מחדש את open-review.cmd.</p></div>'; });
})();

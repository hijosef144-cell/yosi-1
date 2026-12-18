/*
 * Saving a questionnaire and the three ways on from the results (the owner's decisions s-1 to s-17, 15.12.2026; spec SAVE-RESUME v3). Runs beside family.js and talks to it only through window.KaspFamilyApp.
 *  - Sign in at any point (before, during or after the questionnaire) in a window inside the page: a one-time code by e-mail; the account is made only when the code is right (s-1).
 *  - Signed in: the questionnaire is saved quietly while it is filled (the server's version wins, s-4), and continues from any device (?draft=<id>). Never a name, phone or identity detail (s-3).
 *  - "Finish and sign out" (s-13): ends the session at once and clears this tab; the saved questionnaire stays on the server.
 *  - On the services screen, a small link "send me the results by mail only" opens the approved red-and-gold window (s-9) with three ways on. Leaving is free (s-10): the window comes up at most once a visit when
 *    the pointer leaves the page upwards on a computer, and before a link of ours that leaves the screen; closing a tab shows only the browser's own warning, and only while something is not saved.
 * Words marked DRAFT wait for the owner's approval of wordings (s-15); the words of the window for a family that is not signed in are the approved ones, word for word.
 */
(function () {
  'use strict';
  var API = '/api/kaspchem/family/', DKEY = 'kaspchem:draft', SEEN = 'kaspchem:exit-shown';
  var me = { signed: null }, saving = { state: 'idle', timer: null, again: false }, leaving = false, dialogOpen = false, noted = false;
  function A() { return window.KaspFamilyApp; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function call(method, path, body) {
    return fetch(API + path, { method: method, credentials: 'same-origin', headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Kaspchem': '1' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { j.status = r.status; return j; }, function () { return { ok: false, status: r.status }; }); });
  }
  function draft() { try { return JSON.parse(sessionStorage.getItem(DKEY) || 'null'); } catch (e) { return null; } }
  function keep(d) { try { if (d) sessionStorage.setItem(DKEY, JSON.stringify({ id: d.id, rev: d.rev })); else sessionStorage.removeItem(DKEY); } catch (e) {} }
  function bodyOf(st) { return { entry: st.S.entry === 'focus' ? 'focus' : 'family', areas: st.S.areas || [], answers: st.S.a || {}, off: st.S.off || [], intake: st.S.intake || {}, stage: st.S.stage, step: st.S.step || 0, contentVersion: st.C.version, station: st.station || undefined }; }
  function worth(st) { return !!(st && st.C && st.S.entry && st.S.stage !== 'start' && st.S.stage !== 'done' && Object.keys(st.S.a || {}).length); }

  /* ---- the bar above the questionnaire ---- */
  function bar() {
    var b = document.getElementById('fam-save'), app = document.getElementById('app');
    if (!b && app) { var at = app.parentNode.classList.contains('wz-stage') ? app.parentNode : app; b = document.createElement('div'); b.id = 'fam-save'; b.className = 'fam-save'; at.parentNode.insertBefore(b, at); }   // above the stage, never one of its three columns (ring | card | jar)
    return b;
  }
  function render() {
    var b = bar(), st = A() && A().get(); if (!b || !st || !st.C) return;
    var on = st.S.entry && st.S.stage !== 'start' && st.S.stage !== 'done', form = st.S.stage === 'form', out = [];
    if (me.signed) {
      out.push('<span class="fs-state" role="status">' + esc({ idle: worth(st) ? 'נשמר באזור האישי ✓' : 'מחוברים לאזור האישי', wait: 'שומרים…', fail: 'השמירה לא הצליחה. התשובות עדיין כאן, וננסה שוב.' }[saving.state] || '') + '</span>');
      out.push('<button type="button" class="btn link fs-out" id="fs-out">סיום והתנתקות</button>');
    } else if (on && me.signed === false) out.push('<button type="button" class="btn link fs-in" id="fs-in">רוצים לעצור ולהמשיך אחר כך? שמרו את השאלון באזור האישי</button>');
    if (form) out.push('<button type="button" class="btn link fs-only" id="fs-only">שלחו לי את התוצאות במייל בלבד</button>');
    b.innerHTML = out.join(''); b.hidden = !out.length;
    if (document.getElementById('fs-in')) document.getElementById('fs-in').onclick = function () { signIn(function () { saveNow(true); }); };
    if (document.getElementById('fs-out')) document.getElementById('fs-out').onclick = signOut;
    if (document.getElementById('fs-only')) document.getElementById('fs-only').onclick = function () { paths(); };
  }

  /* ---- saving ---- */
  function changed() { render(); if (!me.signed) return; clearTimeout(saving.timer); saving.timer = setTimeout(function () { saving.timer = null; saveNow(false); }, 1200); }
  function saveNow(first) {
    var st = A().get(); if (!me.signed || !worth(st)) return render();
    if (saving.state === 'wait') { saving.again = true; return; }
    var d = draft(); saving.state = 'wait'; render();
    var p = d ? call('PUT', 'my/drafts/' + d.id, Object.assign(bodyOf(st), { rev: d.rev })) : call('POST', 'my/drafts', bodyOf(st));
    p.then(function (j) {
      if (j.ok && j.draft) { keep(j.draft); saving.state = 'idle'; if (first && !noted) notice(); }
      else if (j.error === 'draft_conflict' && j.draft) { keep(j.draft); saving.state = 'idle'; apply(j.draft, 'הבדיקה התעדכנה ממכשיר אחר. ממשיכים מהגרסה העדכנית.'); }
      else if (j.status === 404 && d) { keep(null); saving.state = 'idle'; return saveNow(first); }   // discarded elsewhere: saved again as a new one
      else if (j.status === 401) { me.signed = false; keep(null); saving.state = 'idle'; }
      else if (j.error === 'draft_limit') { saving.state = 'idle'; me.signed = true; say(j.message, true); }
      else saving.state = 'fail';
      render(); if (saving.again) { saving.again = false; saveNow(false); }
    }, function () { saving.state = 'fail'; render(); setTimeout(function () { saveNow(false); }, 15000); });
  }
  function apply(d, words) {
    var st = A().get();
    A().set({ a: d.answers || {}, entry: d.entry, areas: d.entry === 'focus' ? d.areas : null, off: d.off || [], intake: d.intake || {}, stage: d.stage, step: d.step || 0, met: d.stage !== 'q' && d.stage !== 'start', sent: [] });
    if (words) say(words);
    return st;
  }
  // n-6 (approved 17.12): said once, at the first save
  function notice() { noted = true; consentBox(); say('השאלון נשמר באזור האישי שלכם, ואפשר להמשיך ממנו מכל מכשיר. הוא לא יועבר לאף נותן שירות עד שתבחרו לשלוח פנייה. צוות כספכם המורשה יכול לעיין בשאלונים שמורים כדי לעזור ולשפר את השירות. אפשר למחוק את השאלון בכל עת.'); }
  // s-16: may we remind, and may the team write? A box never ticked in advance (words n-12 (approved 17.12))
  function consentBox() {
    var b = bar(); if (!b || document.getElementById('fs-consent')) return;
    var p = document.createElement('p'); p.className = 'fs-note fs-ask'; p.innerHTML = '<label class="check"><input type="checkbox" id="fs-consent"><span>אפשר לשלוח לי תזכורת בדוא״ל אם לא אשלים את השאלון, ולצוות כספכם לפנות אליי בדוא״ל כדי לעזור. אפשר לבטל בכל עת.</span></label>';
    b.parentNode.insertBefore(p, b.nextSibling);
    document.getElementById('fs-consent').onchange = function () { call('PUT', 'my/consents', { draft_contact: this.checked, source: 'save' }); };
  }
  function say(text, warn) {
    var b = bar(); if (!b) return; var p = document.createElement('p'); p.className = 'fs-note' + (warn ? ' warn' : ''); p.setAttribute('role', 'status'); p.textContent = text;
    var x = document.createElement('button'); x.type = 'button'; x.className = 'btn link'; x.textContent = 'סגירה'; x.onclick = function () { p.remove(); }; p.appendChild(x); b.parentNode.insertBefore(p, b.nextSibling);
  }

  /* ---- a window inside the page: focus kept inside, Esc and a close button ---- */
  function modal(cls, html, onClose) {
    var back = document.createElement('div'); back.className = 'fs-back'; back.innerHTML = '<div class="fs-dlg ' + cls + '" role="dialog" aria-modal="true" aria-labelledby="fs-t" tabindex="-1">' + html + '<button type="button" class="fs-x" aria-label="סגירה">×</button></div>';
    document.body.appendChild(back); dialogOpen = true; var was = document.activeElement, dlg = back.firstChild;
    function close(why) { back.remove(); dialogOpen = false; document.removeEventListener('keydown', key, true); if (was && was.focus) was.focus(); if (onClose) onClose(why); }
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); close('esc'); return; }
      if (e.key !== 'Tab') return; var f = dlg.querySelectorAll('button, input, a[href], select'); if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
    document.addEventListener('keydown', key, true); dlg.querySelector('.fs-x').onclick = function () { close('x'); };
    var first = dlg.querySelector('input, button:not(.fs-x)'); (first || dlg).focus();
    return { el: dlg, close: close };
  }

  /* ---- signing in (n-3 (approved 17.12)): e-mail, then the six digits ---- */
  function codeSteps(m, purpose, done) {
    var el = m.el.querySelector('.fs-steps');
    el.innerHTML = '<label for="fs-email">כתובת דוא״ל</label><input id="fs-email" type="email" dir="ltr" autocomplete="email"><p class="err" id="fs-e" role="alert"></p><button type="button" class="btn" id="fs-send">שליחת קוד</button>';
    var email = el.querySelector('#fs-email'), err = el.querySelector('#fs-e'); email.focus();
    el.querySelector('#fs-send').onclick = function () {
      var v = email.value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { err.textContent = 'נא להזין כתובת דוא״ל תקינה'; return email.focus(); }
      this.disabled = true;
      call('POST', 'code', { role: 'family', email: v, purpose: purpose }).then(function (j) {
        if (!j.ok) { err.textContent = j.message || 'לא הצלחנו לשלוח קוד. נסו שוב בעוד רגע.'; el.querySelector('#fs-send').disabled = false; return; }
        el.innerHTML = '<p>אם הכתובת תקינה, הקוד בדרך אליכם. הוא תקף 10 דקות.</p><label for="fs-code">הקלידו את 6 הספרות</label><input id="fs-code" inputmode="numeric" autocomplete="one-time-code" dir="ltr" maxlength="6"><p class="err" id="fs-e2" role="alert"></p><button type="button" class="btn" id="fs-ok">אישור</button>';
        var code = el.querySelector('#fs-code'), e2 = el.querySelector('#fs-e2'); code.focus();
        el.querySelector('#fs-ok').onclick = function () { done({ email: v, code: code.value.replace(/\D/g, ''), ticket: j.ticket }, function (msg) { e2.textContent = msg || 'הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.'; code.focus(); }); };
      }, function () { err.textContent = 'אין חיבור. התשובות לא נמחקו.'; el.querySelector('#fs-send').disabled = false; });
    };
  }
  function signIn(after) {
    var m = modal('fs-in-dlg', '<h2 id="fs-t">כניסה לאזור האישי</h2><p>נשלח לכם קוד חד־פעמי. אין צורך בסיסמה.</p><div class="fs-steps"></div>');
    codeSteps(m, undefined, function (x, bad) {
      call('POST', 'enter', { role: 'family', email: x.email, code: x.code, ticket: x.ticket }).then(function (j) {
        if (!j.ok) return bad(j.message);
        me.signed = true; m.close('signed'); render(); if (after) after();
      }, function () { bad('אין חיבור. התשובות לא נמחקו.'); });
    });
  }
  function signOut() {
    leaving = true;
    var go = function () { try { sessionStorage.clear(); } catch (e) {} location.replace(A() && A().get().station ? '/kaspchem/family?station=1' : '/kaspchem/family'); };
    call('POST', 'leave', { role: 'family' }).then(go, go);   // the saved questionnaire stays on the server; this tab keeps nothing
  }

  /* ---- the three ways on (s-9). Words for a family that is not signed in: approved, word for word (n-1); signed in: n-2 (approved 17.12) ---- */
  var WORDS = ['רגע לפני שאתם מוותרים על שלכם...', 'כבר עשיתם את הצעד הראשון וגיליתם מה אתם יכולים להרוויח (או להפסיד).'];
  function paths(then) {
    var signed = me.signed === true, d = draft();
    var text = signed ? WORDS.concat(['אם תבחרו לקבל את התוצאות במייל בלבד, תקבלו סיכום של הבדיקה שביצעתם, אך לא תישלח פנייה לנותני השירות.', 'השאלון שלכם שמור באזור האישי ויישאר שם. תוכלו לחזור אליו בכל עת ולהמשיך בדיוק מהמקום שבו עצרתם.', 'אם לא עכשיו, אז אימתי?', 'אל תוותרו על מה שעשוי להגיע לכם.'])
      : WORDS.concat(['אם תבחרו לקבל את התוצאות במייל בלבד, תקבלו סיכום של הבדיקה שביצעתם, אך לא תישלח פנייה לנותני השירות ולא יישמר השאלון להמשך.', 'כשתרצו להתקדם ולקבל שירות, תצטרכו לבצע את הבדיקה מחדש.', 'אם אתם ממהרים, תוכלו לשמור את השאלון באזור האישי ולהמשיך בדיוק מהמקום שבו עצרתם.', 'אם לא עכשיו, אז אימתי?', 'אל תוותרו על מה שעשוי להגיע לכם.']);
    try { sessionStorage.setItem(SEEN, '1'); } catch (e) {}
    var m = modal('fs-paths', '<h2 id="fs-t">' + esc(text[0]) + '</h2>' + text.slice(1).map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') +
      '<div class="fs-ways"><button type="button" class="btn fs-gold" id="fs-go">אני רוצה להתקדם ולקבל עזרה</button>' +
      '<button type="button" class="btn fs-frame" id="fs-keep">' + (signed ? 'אני ממהר... אמשיך מאוחר יותר מהאזור האישי' : 'אני ממהר... אני רוצה לשמור את השאלון באזור האישי שלי') + '</button>' +
      '<button type="button" class="btn fs-grey" id="fs-mail">' + (signed ? 'שלחו לי את התוצאות בלבד' : 'שלחו לי את התוצאות בלבד ומחקו את השאלון') + '</button></div>', function (why) { if (then && why !== 'go-on') then(); });
    m.el.querySelector('#fs-go').onclick = function () { m.close('help'); var f = document.getElementById('f-name'); if (f) f.focus(); };
    m.el.querySelector('#fs-keep').onclick = function () {
      if (signed) { m.close('go-on'); leaving = true; saveNow(false); setTimeout(function () { location.href = '/kaspchem/my'; }, 300); return; }
      m.close('go-on'); signIn(function () { saveNow(true); });
    };
    m.el.querySelector('#fs-mail').onclick = function () { m.close('go-on'); resultsOnly(signed, d); };
  }
  // n-11 (approved 17.12)
  function resultsOnly(signed, d) {
    var st = A().get(), body = { entry: st.S.entry === 'focus' ? 'focus' : 'family', areas: st.S.areas || undefined, answers: A().clean(), off: st.S.off || [], station: st.station || undefined };
    if (signed) {
      var m0 = modal('fs-res', '<h2 id="fs-t">שולחים את הסיכום…</h2>');
      return call('POST', 'results', body).then(function (j) { m0.close('go-on'); if (j.ok) say('הסיכום נשלח אל ' + j.to + '. השאלון נשאר שמור באזור האישי.'); else say(j.message || 'השליחה לא הצליחה. שום דבר לא נמחק. אפשר לנסות שוב.', true); });
    }
    var m = modal('fs-res', '<h2 id="fs-t">לאן לשלוח את הסיכום?</h2><p>נשלח קוד לאימות הכתובת, כדי שהסיכום יגיע רק אליכם.</p><div class="fs-steps"></div><p><button type="button" class="btn link" id="fs-quit">לצאת בלי לקבל סיכום</button></p>');
    m.el.querySelector('#fs-quit').onclick = function () { m.close('go-on'); quit(); };
    codeSteps(m, 'results', function (x, bad) {
      call('POST', 'results', Object.assign({ email: x.email, code: x.code, ticket: x.ticket }, body)).then(function (j) {
        if (!j.ok) return bad(j.message || 'השליחה לא הצליחה. שום דבר לא נמחק. אפשר לנסות שוב.');
        m.close('go-on'); leaving = true; A().wipe(); keep(null);
        document.getElementById('app').innerHTML = '<section class="q fam-done"><h1>הסיכום נשלח</h1><p>הסיכום נשלח אל <bdi dir="ltr">' + esc(x.email) + '</bdi>. השאלון נמחק מהמכשיר הזה.</p><p class="fam-links"><a class="btn link" href="/kaspchem">לדף הראשי</a></p></section>';
        render();
      }, function () { bad('אין חיבור. שום דבר לא נמחק. אפשר לנסות שוב.'); });
    });
  }
  function quit() {
    var m = modal('fs-quit-dlg', '<h2 id="fs-t">לצאת? התשובות שלא נשמרו יימחקו מהמכשיר הזה.</h2><div class="fs-ways"><button type="button" class="btn" id="fs-yes">כן, לצאת</button><button type="button" class="btn link" id="fs-no">חזרה</button></div>');
    m.el.querySelector('#fs-no').onclick = function () { m.close('back'); };
    m.el.querySelector('#fs-yes').onclick = function () { leaving = true; A().wipe(); keep(null); location.href = '/kaspchem'; };
  }

  /* ---- leaving is free (s-10) ---- */
  function shownOnce() { try { return sessionStorage.getItem(SEEN) === '1'; } catch (e) { return true; } }
  function onServices() { var st = A() && A().get(); return !!st && st.S.stage === 'form' && !leaving; }
  document.addEventListener('mouseout', function (e) {   // a computer with a mouse: the pointer leaves the page upwards, towards the tabs and the address bar
    if (e.relatedTarget || e.clientY > 0 || dialogOpen || shownOnce() || !onServices()) return;
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    paths();
  });
  document.addEventListener('click', function (e) {   // a link of ours that leaves the services screen: the window once, then on to where it led. Never blocked
    var a = e.target.closest && e.target.closest('a[href]'); if (!a || dialogOpen || shownOnce() || !onServices() || a.closest('.fs-dlg') || a.target === '_blank') return;
    if (a.origin !== location.origin) return;
    e.preventDefault(); var to = a.href; paths(function () { leaving = true; location.href = to; });
  }, true);
  window.addEventListener('beforeunload', function (e) {   // the browser's own warning, with its own words, only while something is not saved
    var st = A() && A().get(); if (leaving || !worth(st)) return;
    if (me.signed && saving.state === 'idle' && !saving.timer) return;   // signed in and everything saved: nothing to warn about
    e.preventDefault(); e.returnValue = '';
  });

  window.KaspSave = {
    // family.js asks before it draws anything: true means a saved questionnaire is being opened (?draft=<id>) and this module will draw it
    boot: function () {
      var id = new URLSearchParams(location.search).get('draft');
      call('GET', 'my/drafts').then(function (j) { me.signed = !!j.ok; render(); }, function () { me.signed = false; render(); });
      if (!id || !/^\d+$/.test(id)) return false;
      call('GET', 'my/drafts/' + id).then(function (j) {
        if (!j.ok) { history.replaceState(null, '', location.pathname); document.getElementById('app').innerHTML = '<div class="dp-fail" role="alert"><h1>' + esc(j.status === 401 ? 'צריך להיכנס לאזור האישי' : 'השאלון הזה כבר לא שמור') + '</h1><p class="fam-links"><a class="btn" href="/kaspchem/my">לאזור האישי</a></p></div>'; return; }
        me.signed = true; keep(j.draft); history.replaceState(null, '', location.pathname + (j.draft.entry === 'focus' && j.draft.areas[0] ? '?entry=focus&area=' + encodeURIComponent(j.draft.areas[0]) : ''));
        var st = A().get(); apply(j.draft, j.draft.contentVersion !== st.C.version ? 'השאלון עודכן מאז שעצרתם. ייתכן שנשאל כמה שאלות חדשות.' : null);
      });
      return true;
    },
    changed: changed,
    draftId: function () { var d = draft(); return me.signed && d ? d.id : undefined; },
    sent: function () { leaving = false; keep(null); clearTimeout(saving.timer); saving.timer = null; render(); },
    render: render
  };
})();

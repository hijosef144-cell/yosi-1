/*
 * The start screen of the stand (/kaspchem/station). Opening it is also the wipe: whatever an earlier person left in this tab (answers, their place in a check) is cleared before anything is shown.
 * Nothing is sent. The choices are plain links. Once the full check (the family route) is open on this site it is the one check of the stand (owner, 14.12: no quick check here either). There is no QR code and no "continue on your phone" step (owner decision, 2026-12-06: most visitors use a basic phone).
 * Wording is a DRAFT for the owner's approval.
 */
(function () {
  'use strict';
  try { sessionStorage.clear(); } catch (e) {}
  try { Object.keys(localStorage).forEach(function (k) { if (/^kaspchem/i.test(k)) localStorage.removeItem(k); }); } catch (e) {}

  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); }); // a copy restored from the back-forward cache is never shown: the page opens again and clears the tab
  var app = document.getElementById('app'), deep = false, full = false;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function render() {
    if (full) {
      app.innerHTML = '<div class="kst-start"><h1 id="kst-h">בדיקה בעמדה</h1><p>התשובות נשארות במסך הזה בלבד, ואפשר לעצור בכל שלב.</p><div class="kst-start-opts"><a class="kst-start-opt" id="kst-full" href="/kaspchem/family?station=1"><b>בדיקה מקצועית ומקיפה</b><span>שאלות קצרות, ורואים מה אפשר לבדוק לכם.</span></a></div>' +
        '<p class="kst-start-note">בסוף אפשר להדפיס תעודה. בלחיצה על ״סיום ומחיקה״ המסך מתנקה לפני האדם הבא.</p></div>';
      document.getElementById('kst-h').setAttribute('tabindex', '-1'); return;
    }
    app.innerHTML = '<div class="kst-start"><h1 id="kst-h">בדיקה בעמדה</h1>' +
      '<p>בוחרים סוג בדיקה. התשובות נשארות במסך הזה בלבד, ואפשר לעצור בכל שלב.</p>' +
      '<div class="kst-start-opts">' +
      (deep ? '<a class="kst-start-opt" id="kst-deep" href="/kaspchem/check/deep?station=1"><b>האבחון המורחב</b><span>שאלות המשך לפי המצב שלכם, ואפשר לקחת את הזמן.</span></a>'
        : '<span class="kst-start-opt" id="kst-deep" role="link" aria-disabled="true"><b>האבחון המורחב</b><span>יפתח בקרוב.</span></span>') +
      '<a class="kst-start-opt" id="kst-quick" href="/kaspchem/check/quick?station=1"><b>בדיקה מהירה</b><span>עד עשר שאלות, ותוצאה ראשונה.</span></a>' +
      '</div>' +
      '<p class="kst-start-note">העמדה לא שומרת תשובות. בסוף אפשר להדפיס סיכום, ובלחיצה על ״סיום ומחיקה״ המסך מתנקה לפני האדם הבא.</p></div>';
    var h = document.getElementById('kst-h'); h.setAttribute('tabindex', '-1');
  }

  var family = fetch('/api/kaspchem/family/content').then(function (r) { full = r.ok; }, function () {});
  fetch('/api/kaspchem/config').then(function (r) { return r.ok ? r.json() : { topics: [] }; })
    .then(function (c) { deep = (c.topics || []).some(function (t) { return t.kind === 'deep'; }); }, function () { deep = false; })
    .then(function () { return family; }).then(render);
})();

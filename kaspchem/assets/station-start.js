/*
 * The start screen of the stand (/kaspchem/station). Opening it is also the wipe: whatever an earlier person left in this tab (answers, their place in a check) is cleared before anything is shown.
 * Nothing is sent. The two choices are plain links. There is no QR code and no "continue on your phone" step (owner decision, 2026-12-06: most visitors use a basic phone).
 * Wording is a DRAFT for the owner's approval.
 */
(function () {
  'use strict';
  try { sessionStorage.clear(); } catch (e) {}
  try { Object.keys(localStorage).forEach(function (k) { if (/^kaspchem/i.test(k)) localStorage.removeItem(k); }); } catch (e) {}

  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); }); // a copy restored from the back-forward cache is never shown: the page opens again and clears the tab
  var app = document.getElementById('app'), deep = false;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function render() {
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

  fetch('/api/kaspchem/config').then(function (r) { return r.ok ? r.json() : { topics: [] }; })
    .then(function (c) { deep = (c.topics || []).some(function (t) { return t.kind === 'deep'; }); }, function () { deep = false; })
    .then(render);
})();

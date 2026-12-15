/*
 * The page of the single areas (/kaspchem/topics). Every link works by itself and leads to the questionnaire of its area. Once the family route is open on this site, an area that it covers leads to the same area there
 * (the questions and answers the owner reviewed, one form and one certificate), and the two self-help lines, which say that such a service is not here yet, lead there too. Nothing is sent or stored.
 */
(function () {
  'use strict';
  fetch('/api/kaspchem/family/content').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (!j || !j.content) return;
    var live = {}; j.content.offers.forEach(function (o) { if (o.state !== 'off') (o.modules || [o.module]).forEach(function (m) { live[m] = true; }); });
    [].forEach.call(document.querySelectorAll('a[data-area]'), function (a) {
      if (!live[a.getAttribute('data-area')]) return;
      a.href = '/kaspchem/family?entry=focus&area=' + a.getAttribute('data-area'); a.setAttribute('data-live', '1'); a.removeAttribute('aria-haspopup');   // landing.js leaves such a link alone
      var note = a.parentNode.querySelector('[data-when="diy"]'); if (note) note.remove();
    });
  }).catch(function () {});
})();

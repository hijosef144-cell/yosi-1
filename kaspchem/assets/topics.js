/*
 * The page of the single areas (/kaspchem/topics). Every link works by itself and leads to the questionnaire of its area. Once the family route is open on this site, an area that it covers leads to the same area there
 * (the questions and answers the owner reviewed, one form and one certificate), and the two self-help lines, which say that such a service is not here yet, lead there too. Nothing is sent or stored.
 */
(function () {
  'use strict';
  fetch('/api/kaspchem/family/content').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    if (!j || !j.content) return;
    var live = {}; j.content.offers.forEach(function (o) { if (o.state !== 'off') (o.modules || [o.module]).forEach(function (m) { live[m] = true; }); });
    var NEW = { tax: 'tax-refunds', ni: 'national-insurance', bureau: 'gov-areas', mort: 'mortgage', ins: 'insurance-pension', save: 'child-savings' };   // the page's older names of the areas -> the eight areas
    [].forEach.call(document.querySelectorAll('a[data-area]'), function (a) {
      var id = a.getAttribute('data-choose') === 'choose-business' ? 'business' : NEW[a.getAttribute('data-area')] || a.getAttribute('data-area');
      if (!live[id]) return;
      a.href = '/kaspchem/family?entry=focus&area=' + id; a.setAttribute('data-live', '1'); a.removeAttribute('aria-haspopup');   // landing.js leaves such a link alone
      var note = a.parentNode.querySelector('[data-when="diy"]'); if (note) note.remove();
    });
  }).catch(function () {});
})();

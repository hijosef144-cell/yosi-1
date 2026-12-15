/*
 * "וזאת לתעודה": the certificate a family receives after its request was sent (the owner, 14.12.2026, remark 12). It is made to be printed and passed on, so it says only the areas in which something came up:
 * no name, no number, no contact details, no service, no provider and no sum. The words live here once, for the page (and its print) and for the e-mail (netlify/functions/_kaspchem/family/messages.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.KaspCertificate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var COUNT = ['', 'תחום אחד', 'שני תחומים', 'שלושה תחומים', 'ארבעה תחומים', 'חמישה תחומים', 'שישה תחומים', 'שבעה תחומים', 'שמונה תחומים', 'תשעה תחומים'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function words(areas) {
    var n = areas.length, many = COUNT[n] || n + ' תחומים';
    return {
      title: 'וזאת לתעודה', praise: 'עשיתם צעד חכם לשמירה על הכסף שלכם!',
      body: 'במסגרת הבדיקה המקצועית של ארגון החסד כספכם ' + (n === 1 ? 'נמצא עבורכם תחום אחד שבו' : 'נמצאו עבורכם ' + many + ' שבהם') + ' כדאי לבדוק אפשרויות למימוש זכויות ולחיסכון כספי.',
      torah: 'התורה חסה על ממונם של ישראל', motto: 'אל תוותרו על שלכם.', invite: 'גם לכם מגיע לדעת מה מגיע לכם! עושים את הבדיקה, בחינם:'
    };
  }
  var CORNER = '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="M4 96V30C4 14 14 4 30 4h66" /><path d="M14 96V38c0-15 9-24 24-24h58" /><path class="f" d="M30 30c14-2 24 4 28 16-12 2-22-2-28-16z"/><path class="f" d="M30 30c-2 14 4 24 16 28 2-12-2-22-16-28z"/><circle class="f" cx="30" cy="30" r="6"/></svg>';
  function rays() { for (var i = 0, s = ''; i < 24; i++) s += '<path d="M60 4l5 12h-10z" transform="rotate(' + i * 15 + ' 60 60)"/>'; return s; }
  // areas: [{ name, icon }]; art(key) draws an icon (deep-art.js)
  function html(areas, art) {
    var w = words(areas), n = areas.length;
    return '<article class="cert" aria-label="תעודת כספכם"><div class="cert-in">' + [1, 2, 3, 4].map(function (i) { return '<span class="cert-c c' + i + '">' + CORNER + '</span>'; }).join('') +
      '<div class="cert-top"><img src="/kaspchem/assets/brand/03-transparent.png" width="640" height="210" alt="כספכם – אל תוותרו על שלכם."></div>' +
      '<div class="cert-seal" aria-hidden="true"><svg viewBox="0 0 120 150" focusable="false"><path class="rb" d="M38 88 26 146l20-12 14 14 14-14 20 12-12-58z"/><g class="ry">' + rays() + '</g><circle class="s1" cx="60" cy="60" r="46"/><circle class="s2" cx="60" cy="60" r="38"/></svg><b>' + n + '</b><i>' + (n === 1 ? 'תחום' : 'תחומים') + '</i></div>' +
      '<h2 class="cert-h">' + esc(w.title) + '</h2><p class="cert-p">' + esc(w.praise) + '</p><p class="cert-b">' + esc(w.body) + '</p>' +
      '<ul class="cert-a' + (n > 4 ? ' many' : n < 4 ? ' few' : ' four') + '">' + areas.map(function (a) { return '<li>' + (art ? art(a.icon) : '') + '<span>' + esc(a.name) + '</span></li>'; }).join('') + '</ul>' +
      '<p class="cert-t"><span>' + esc(w.torah) + '</span></p><p class="cert-i">' + esc(w.invite) + '</p><p class="cert-u" dir="ltr">kaspchem.com</p></div></article>';
  }
  return { words: words, html: html };
});

/*
 * Home page, small motion (owner, 4.12): the gold marker under "all of Israel" is drawn when the figures are seen; the light on the quick button rests while the
 * button is off the screen. Only transform, opacity and the length of that marker move. With reduced motion, with animations stopped here, or without this file,
 * the page is complete and still. No requests, nothing stored.
 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('mo-on') || !window.requestAnimationFrame || !('IntersectionObserver' in window)) return;
  // ---- small things ----
  function seen(el, cls, threshold) {
    if (!el) return;
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); el.classList.add(cls); } }, { threshold: threshold });
    io.observe(el);
  }
  seen(document.getElementById('impact'), 'imp-seen', .15);
  var quick = document.querySelector('a.qk-tile');
  if (quick) new IntersectionObserver(function (es) { quick.classList.toggle('mo-off', !es[es.length - 1].isIntersecting); }).observe(quick);
})();

/*
 * Home page: the magnifying glass of the logo passes over things a family can check. Decoration only (the words are aria-hidden; one plain sentence says the
 * same to a screen reader). Where each word stands is written in the page; this file only moves the glass and enlarges the word under it.
 * Like the headline, it rests at the first press, key, touch or wheel, and when the tab is left. With reduced motion or with animations stopped in the
 * accessibility tools it stands still over the first word. Without this file the words and the glass are simply there. No requests, nothing stored.
 */
(function () {
  'use strict';
  var field = document.getElementById('lens');
  if (!field || !window.requestAnimationFrame || !window.matchMedia) return;
  var lit = field.querySelector('.lens-lit'), svg = field.querySelector('svg'), glass = field.querySelector('.lens-glass');
  if (!lit || !svg || !glass) return;
  var words = lit.querySelectorAll('span'), root = document.documentElement;
  var at = { x: 0, y: 0, r: 0 }, current = 0, timer = 0, frame = 0;

  // the words shown at this width (a phone shows fewer)
  function shown() { return [].filter.call(words, function (w) { return w.offsetWidth > 0; }); }
  // where the glass stands over a word: its anchor point, and a radius that holds the whole word
  function over(word) { return { x: word.offsetLeft, y: word.offsetTop, r: Math.max(field.clientWidth * 0.165, word.offsetWidth * 1.35 / 2 + 16) }; }
  function draw() {
    var w = field.clientWidth, h = field.clientHeight;
    if (!w || !h) return;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    lit.style.clipPath = 'circle(' + at.r.toFixed(1) + 'px at ' + at.x.toFixed(1) + 'px ' + at.y.toFixed(1) + 'px)';
    glass.setAttribute('transform', 'translate(' + at.x.toFixed(1) + ' ' + at.y.toFixed(1) + ') scale(' + (at.r / 178).toFixed(4) + ')');
  }
  function place() {
    var list = shown();
    if (!list.length) return;
    if (current >= list.length) current = 0;
    at = over(list[current]);
    draw();
  }
  function move() {
    var list = shown(), n = list.length;
    if (n < 2) return;
    current = (current + (n % 3 ? 3 : 5)) % n;
    var from = { x: at.x, y: at.y, r: at.r }, to = over(list[current]), began = 0;
    function step(now) {
      began = began || now;
      var p = Math.min(1, (now - began) / 900), e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      at = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, r: from.r + (to.r - from.r) * e };
      draw();
      if (p < 1) frame = window.requestAnimationFrame(step);
    }
    frame = window.requestAnimationFrame(step);
  }

  var EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
  var watch = null;
  function rest() {
    clearInterval(timer); timer = 0; window.cancelAnimationFrame(frame);
    EVENTS.forEach(function (e) { window.removeEventListener(e, rest, true); });
    document.removeEventListener('visibilitychange', onHide);
    if (watch) watch.disconnect();
    place(); // never left half way between two words
  }
  function onHide() { if (document.hidden) rest(); }

  place();
  window.addEventListener('resize', place);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still')) return;
  EVENTS.forEach(function (e) { window.addEventListener(e, rest, { capture: true, passive: true }); });
  document.addEventListener('visibilitychange', onHide);
  if (window.MutationObserver) {
    watch = new MutationObserver(function () { if (root.classList.contains('a11y-still')) rest(); });
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });
  }
  timer = setInterval(move, 2600);
})();

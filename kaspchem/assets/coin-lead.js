/*
 * Owner, 3.12: the sentence above the quick questionnaire. A coin comes in from the right, large, shrinks into its place, and the sentence is typed beside it. Short, once per page view.
 * Owner, 4.12: the typing has the look of Aceternity UI's "TypewriterEffectSmooth", written here with plain script and CSS: it starts when the coin has landed, a blinking caret glides
 * from right to left at an even pace, each letter fades in just behind it, also over several lines, and the caret leaves when the sentence is complete.
 * With reduced motion, when animations were stopped in the accessibility tools, or without JavaScript, the coin simply stands beside the whole sentence.
 * The real sentence stays in the page all along (only invisible while a copy is typed over it), so a screen reader reads it once and whole; the typed copy and the caret are hidden from it.
 * Loaded in <head> after site-tools.js, so that the sentence never flashes before the animation. No requests, nothing stored.
 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still')) return;
  root.classList.add('qk-wait');
  function release() { root.classList.remove('qk-wait'); }
  var safety = setTimeout(release, 4000); // whatever goes wrong, the sentence is never left hidden

  function start() {
    var row = document.getElementById('qk-row'), lead = row && row.querySelector('.qk-lead'), coin = row && row.querySelector('.qk-coin');
    if (!lead || !window.MutationObserver || !window.requestAnimationFrame) return release();
    clearTimeout(safety);
    var ghost = lead.cloneNode(true), chars = [], timer = null, limit = null, frameId = 0, over = false;
    ghost.className = 'qk-ghost'; ghost.setAttribute('aria-hidden', 'true');
    (function split(node) {
      [].slice.call(node.childNodes).forEach(function (c) {
        if (c.nodeType !== 3) return split(c);
        var bag = document.createDocumentFragment();
        Array.from(c.textContent).forEach(function (letter) { var s = document.createElement('span'); s.className = 'qk-ch'; s.textContent = letter; bag.appendChild(s); chars.push(s); });
        node.replaceChild(bag, c);
      });
    })(ghost);
    var holder = lead.parentNode, caret = document.createElement('span');
    caret.className = 'qk-caret'; caret.setAttribute('aria-hidden', 'true');
    holder.appendChild(ghost); holder.appendChild(caret);
    row.classList.add('qk-typing');

    var watch = new MutationObserver(function () { if (root.classList.contains('a11y-still')) finish(); });
    function onHide() { if (document.hidden) finish(); }
    function finish() {
      if (over) return; over = true; clearTimeout(timer); clearTimeout(limit); cancelAnimationFrame(frameId); watch.disconnect(); document.removeEventListener('visibilitychange', onHide);
      ghost.remove(); caret.remove(); row.classList.remove('qk-typing'); release();
    }
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', onHide);

    // Where a letter stands now (read each time, so a font that arrives or a turned phone moves the caret with the text). null: the part shown only when requests are open, while it is hidden.
    function box(i) { var r = chars[i].getClientRects(); return r.length ? r[0] : null; }
    // The caret stands at the writing edge of a letter; "done" is the part of that letter already passed, from its right side to its left.
    function place(r, done) {
      var o = holder.getBoundingClientRect(), x = r.right - done * r.width - o.left - caret.offsetWidth - 1, y = r.top + (r.height - caret.offsetHeight) / 2 - o.top;
      caret.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    }
    function complete(r) {
      if (r) place(r, 1);
      timer = setTimeout(function () { caret.classList.add('out'); timer = setTimeout(finish, 400); }, 800); // the caret blinks a moment at the end, fades, and the sentence stays
    }
    function type() {
      var width = 0, count = 0;
      var first = null;
      for (var k = 0; k < chars.length; k++) { var b = box(k); if (b) { first = first || b; width += b.width; count++; } }
      if (!count) return finish();
      var speed = width / Math.min(3400, Math.max(1500, count * 30)); // pixels per millisecond: one even pace over all the lines
      var i = 0, passed = 0, before = null, end = null;
      function frame(now) {
        if (over) return;
        passed += before === null ? 0 : Math.min(now - before, 64) * speed; before = now;
        while (i < chars.length) {
          var r = box(i);
          chars[i].classList.add('on'); // the letter starts to fade in as the caret reaches it (CSS)
          if (r) { end = r; if (passed < r.width) { place(r, passed / r.width); frameId = requestAnimationFrame(frame); return; } passed -= r.width; }
          i++;
        }
        complete(end);
      }
      place(first, 0); caret.classList.add('on'); // already at the first letter when it is first seen
      frameId = requestAnimationFrame(frame);
    }
    function go() {
      release(); row.classList.add('qk-go');
      limit = setTimeout(finish, 9000);
      var begun = false;
      function begin() { if (begun || over) return; begun = true; if (coin) coin.removeEventListener('animationend', begin); clearTimeout(timer); type(); } // writing starts when the coin has landed
      if (coin) coin.addEventListener('animationend', begin);
      timer = setTimeout(begin, 1200); // in case the coin reports nothing
    }
    if (!('IntersectionObserver' in window)) return go();
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); timer = setTimeout(go, 250); } }, { threshold: 0.4 });
    io.observe(row);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

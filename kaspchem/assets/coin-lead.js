/*
 * Owner, 3.12: the sentence above the quick questionnaire. A coin comes in from the right, large, shrinks into its place, and the sentence is typed beside it. Short, once per page view.
 * With reduced motion, when animations were stopped in the accessibility tools, or without JavaScript, the coin simply stands beside the whole sentence.
 * The real sentence stays in the page all along (only invisible while a copy is typed over it), so a screen reader reads it once and whole; the typed copy is hidden from it.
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
    var row = document.getElementById('qk-row'), lead = row && row.querySelector('.qk-lead');
    if (!lead || !window.MutationObserver) return release();
    clearTimeout(safety);
    var ghost = lead.cloneNode(true), chars = [], timer = null, over = false;
    ghost.className = 'qk-ghost'; ghost.setAttribute('aria-hidden', 'true');
    (function split(node) {
      [].slice.call(node.childNodes).forEach(function (c) {
        if (c.nodeType !== 3) return split(c);
        var bag = document.createDocumentFragment();
        Array.from(c.textContent).forEach(function (letter) { var s = document.createElement('span'); s.className = 'qk-ch'; s.textContent = letter; bag.appendChild(s); chars.push(s); });
        node.replaceChild(bag, c);
      });
    })(ghost);
    lead.parentNode.appendChild(ghost);
    row.classList.add('qk-typing');

    var watch = new MutationObserver(function () { if (root.classList.contains('a11y-still')) finish(); });
    function onHide() { if (document.hidden) finish(); }
    function finish() {
      if (over) return; over = true; clearTimeout(timer); watch.disconnect(); document.removeEventListener('visibilitychange', onHide);
      ghost.remove(); row.classList.remove('qk-typing'); release();
    }
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', onHide);
    var i = 0, last = null;
    function type() {
      if (over) return;
      while (i < chars.length && !chars[i].getClientRects().length) i++; // the part that is shown only when requests are open takes no time while it is hidden
      if (last) last.classList.remove('cur');
      if (i >= chars.length) { timer = setTimeout(finish, 250); return; }
      last = chars[i++]; last.classList.add('on', 'cur');
      timer = setTimeout(type, 15);
    }
    function go() { release(); row.classList.add('qk-go'); timer = setTimeout(type, 620); }
    if (!('IntersectionObserver' in window)) return go();
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); timer = setTimeout(go, 250); } }, { threshold: 0.4 });
    io.observe(row);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

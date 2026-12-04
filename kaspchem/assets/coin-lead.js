/*
 * Home page, the first moment (owner, 4.12): the coin comes in from the right, about twice its size, rolling and shrinking along a light arc; it rolls a little past its place,
 * rolls back, rocks once and rests. Only then the sentence beside it is typed (gold caret, right to left). The sentence is a link to the quick questionnaire, and the quick
 * questionnaire's own button works all along: nothing here lies over anything that can be pressed.
 * With reduced motion, with animations stopped in the accessibility tools, or without JavaScript, the coin simply stands beside the whole sentence.
 * Also here: the typing itself (window.KaspType), used again for the heading further down (home-motion.js), and the two moments the rest of the page waits for:
 *   html.mo-landed - the coin is in its place (the gold light starts around the quick button)
 *   html.mo-ready  - the sentence is written (the signpost starts to sway)
 * Loaded in <head> after site-tools.js, so that nothing flashes before the animation. No requests, nothing stored.
 */
(function () {
  'use strict';
  var root = document.documentElement;
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still');

  /*
   * Types a copy of `real` over the place where it stands. The real text stays in the page all along (only invisible while the copy is typed), so a screen reader reads it
   * once and whole; the copy and the caret are hidden from it. A caret glides from right to left at an even pace, each letter fades in just behind it, also over several lines,
   * and the caret leaves when the text is complete. Returns {start, finish}; `done` is called once, however it ends.
   */
  function typeOver(real, opts) {
    var ghost = real.cloneNode(true), chars = [], timer = null, frameId = 0, over = false;
    ghost.removeAttribute('id'); ghost.className = opts.ghost; ghost.setAttribute('aria-hidden', 'true');
    (function split(node) {
      [].slice.call(node.childNodes).forEach(function (c) {
        if (c.nodeType !== 3) return split(c);
        var bag = document.createDocumentFragment();
        Array.from(c.textContent).forEach(function (letter) { var s = document.createElement('span'); s.className = 'qk-ch'; s.textContent = letter; bag.appendChild(s); chars.push(s); });
        node.replaceChild(bag, c);
      });
    })(ghost);
    var holder = real.parentNode, caret = document.createElement('span');
    caret.className = 'qk-caret'; caret.setAttribute('aria-hidden', 'true');
    holder.appendChild(ghost); holder.appendChild(caret);
    holder.classList.add('kt-on');

    var watch = window.MutationObserver ? new MutationObserver(function () { if (root.classList.contains('a11y-still')) finish(); }) : null;
    function onHide() { if (document.hidden) finish(); }
    function finish() {
      if (over) return; over = true; clearTimeout(timer); cancelAnimationFrame(frameId);
      if (watch) watch.disconnect(); document.removeEventListener('visibilitychange', onHide);
      ghost.remove(); caret.remove(); holder.classList.remove('kt-on');
      if (opts.done) opts.done();
    }
    if (watch) watch.observe(root, { attributes: true, attributeFilter: ['class'] });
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
      timer = setTimeout(function () { caret.classList.add('out'); timer = setTimeout(finish, 400); }, opts.linger || 800); // the caret blinks a moment at the end, fades, and the text stays
    }
    function start() {
      if (over) return;
      var width = 0, count = 0, first = null;
      for (var k = 0; k < chars.length; k++) { var b = box(k); if (b) { first = first || b; width += b.width; count++; } }
      if (!count) return finish();
      var speed = width / Math.min(opts.max, Math.max(opts.min, count * opts.each)); // pixels per millisecond: one even pace over all the lines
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
    return { start: start, finish: finish };
  }
  window.KaspType = typeOver;

  /*
   * The coin rolls in. Position, size and turning come from one path, so they belong to each other: the turning is the distance rolled divided by the radius at that moment
   * (left: against the clock, back to the right: with it), worked out backwards so that the coin ends exactly upright. Only transform and opacity move.
   */
  function rollIn(coin, face, landed) {
    if (!coin.animate || !face) { landed(); return { finish: function () {} }; }
    var box = coin.getBoundingClientRect(), vw = root.clientWidth, small = vw < 640;
    var radius = box.width / 2, big = small ? 1.9 : 2;
    var out = vw - box.left + radius * (big - 1) + 6;                                      // wholly beyond the right edge
    var past = Math.max(0, Math.min(vw * (small ? .4 : .19), box.left - radius));           // how far past its place it rolls before it comes back
    var lift = small ? 18 : 8, ROLL = 1750, REST = 380, TOTAL = ROLL + REST, N = 72, turn = .62;
    var smooth = function (u) { return u * u * (3 - 2 * u); };
    var x = [], y = [], k = [], tilt = [], angle = [], i, t;
    for (i = 0; i <= N; i++) {
      t = i / N;
      x[i] = t < turn ? out - (out + past) * Math.sin(Math.PI / 2 * t / turn) : -past * (1 - smooth((t - turn) / (1 - turn)));
      y[i] = -lift * Math.sin(Math.PI * Math.min(1, t / turn));
      k[i] = 1 + (big - 1) * (1 - smooth(Math.min(1, t / .94)));
      tilt[i] = 34 * (1 - smooth(Math.min(1, t / .55)));
    }
    angle[N] = 0;
    for (i = N - 1; i >= 0; i--) angle[i] = angle[i + 1] - (x[i + 1] - x[i]) / (radius * k[i]) * 180 / Math.PI;
    var body = [], spin = [];
    function frame(offset, px, py, scale, a, deg, opacity) {
      body.push({ offset: offset, opacity: opacity, transform: 'translate3d(' + px.toFixed(2) + 'px,' + py.toFixed(2) + 'px,0) scale(' + scale.toFixed(4) + ') perspective(420px) rotateY(' + a.toFixed(2) + 'deg)' });
      spin.push({ offset: offset, transform: 'rotate(' + deg.toFixed(2) + 'deg)' });
    }
    for (i = 0; i <= N; i++) frame(i / N * ROLL / TOTAL, x[i], y[i], k[i], tilt[i], angle[i], Math.min(1, i / N / .08));
    // a coin does not stop dead: a small rock to one side and the other, still rolling on its edge
    [[.3, -9], [.58, 4.5], [.82, -1.8], [1, 0]].forEach(function (s) { frame((ROLL + REST * s[0]) / TOTAL, radius * s[1] * Math.PI / 180, 0, 1, 0, s[1], 1); });
    var a1 = coin.animate(body, { duration: TOTAL, fill: 'both' }), a2 = face.animate(spin, { duration: TOTAL, fill: 'both' }), over = false;
    function finish() { if (over) return; over = true; a1.cancel(); a2.cancel(); landed(); }
    a1.onfinish = finish;
    return { finish: finish };
  }

  if (calm) return;
  root.classList.add('mo-on', 'qk-wait');
  function release() { root.classList.remove('qk-wait'); }
  function arrived() { root.classList.add('mo-landed', 'mo-ready'); }
  var safety = setTimeout(function () { release(); arrived(); }, 4000); // whatever goes wrong, the sentence is never left hidden

  function start() {
    var row = document.getElementById('qk-row'), lead = row && row.querySelector('.qk-lead'), coin = row && row.querySelector('.qk-coin');
    if (!lead || !window.MutationObserver || !window.requestAnimationFrame) { clearTimeout(safety); release(); return arrived(); }
    clearTimeout(safety);
    var flight = null, wait = null, limit = null, ended = false, going = false;
    var typing = typeOver(lead, { ghost: 'qk-ghost', min: 1500, max: 3400, each: 30, done: end });
    row.classList.add('qk-typing');
    function end() {
      if (ended) return; ended = true; clearTimeout(wait); clearTimeout(limit);
      if (flight) flight.finish();
      row.classList.remove('qk-typing'); release(); arrived();
    }
    function landed() {
      root.classList.add('mo-landed');
      if (coin) coin.classList.add('coin-landed');   // a glint runs over the coin as it comes to rest
      if (!ended) wait = setTimeout(typing.start, 180);
    }
    function go() {
      if (going || ended) return; going = true;
      release(); row.classList.add('qk-go');
      limit = setTimeout(typing.finish, 12000);
      if (!coin) return landed();
      flight = rollIn(coin, coin.querySelector('.coin-face'), landed);
    }
    // A reader who is already on the way down gets the coin in its place at once (home-motion.js takes it from there).
    window.KaspIntro = { skip: function () { if (ended) return; if (!going) { going = true; release(); row.classList.add('qk-go'); root.classList.add('mo-landed'); typing.start(); } else if (flight) flight.finish(); } };
    if (!('IntersectionObserver' in window)) return go();
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); wait = setTimeout(go, 250); } }, { threshold: 0.4 });
    io.observe(row);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

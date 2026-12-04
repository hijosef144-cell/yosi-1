/*
 * Home page, further down (owner, 4.12):
 *  1. The coin from the top rolls down with the reader to "what does Kaspchem do": it runs along the right edge, BEHIND the content (it never covers a text or a button),
 *     tied to the scrolling, and comes to rest beside the heading. Scrolling back brings it back up.
 *  2. When it has arrived the heading is written, with the same typing as at the top. A reader who jumps there, scrolls fast or simply looks at the place gets it at once:
 *     nothing stays hidden because an animation did not finish. On tall screens, where the heading is already on the first screen, it waits for the top to finish:
 *     the first scroll brings the coin down, and a reader who does not scroll gets the heading by itself a few seconds later.
 *  3. The three steps come one after the other, a little large, and settle into place as the reader goes on; when the reader stops, they finish by themselves.
 *  4. Small things: the gold marker under "all of Israel" is drawn when the figures are seen; the light on the quick button rests while the button is off the screen.
 * Only transform and opacity move, the height of the page never changes, and nothing is locked. With reduced motion, with animations stopped here, or without this file,
 * the page is complete and still. No requests, nothing stored.
 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('mo-on') || !window.requestAnimationFrame || !('IntersectionObserver' in window)) return;
  var stops = [];   // what to undo if the visitor stops animations in the middle
  var still = new MutationObserver(function () { if (root.classList.contains('a11y-still')) { still.disconnect(); stops.splice(0).forEach(function (f) { f(); }); } });
  still.observe(root, { attributes: true, attributeFilter: ['class'] });
  var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
  var smooth = function (u) { u = clamp(u); return u * u * (3 - 2 * u); };

  // ---- small things ----
  function seen(el, cls, threshold) {
    if (!el) return;
    var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); el.classList.add(cls); } }, { threshold: threshold });
    io.observe(el);
  }
  seen(document.getElementById('impact'), 'imp-seen', .15);
  var quick = document.querySelector('a.qk-tile');
  if (quick) new IntersectionObserver(function (es) { quick.classList.toggle('mo-off', !es[es.length - 1].isIntersecting); }).observe(quick);

  // ---- the coin's way down, and the heading that waits for it ----
  (function journey() {
    var main = document.getElementById('main'), from = document.querySelector('#qk-row .qk-coin'), to = document.querySelector('#how .how-coin');
    var title = document.querySelector('#how .how-title'), heading = document.getElementById('how-h');
    if (!main || !from || !to || !title || !heading || !window.KaspType) return;
    var start = heading.getBoundingClientRect().top;
    if (start < window.innerHeight * .75) return;   // the reader is already there (a reload, a link to the section, a very tall screen): everything simply stands
    var onFirstScreen = start < window.innerHeight; // then the way down starts with the very first scroll

    var rider = to.cloneNode(true);
    rider.className = 'coin-rider'; rider.hidden = true; rider.setAttribute('aria-hidden', 'true');
    var face = rider.querySelector('.coin-face');
    main.appendChild(rider);
    root.classList.add('mo-journey');
    title.classList.add('how-wait');

    var revealed = false, typing = null, lookTimer = null;
    function reveal(atOnce) {
      if (revealed) return; revealed = true; clearTimeout(lookTimer);
      if (atOnce) return title.classList.remove('how-wait');
      typing = window.KaspType(heading, { ghost: 'how-ghost', min: 850, max: 1500, each: 32, linger: 600 });
      title.classList.remove('how-wait');
      typing.start();
    }
    function look() {   // however the reader got there, the heading is never left blank in front of their eyes
      if (revealed) return;
      var r = heading.getBoundingClientRect(), vh = window.innerHeight;
      clearTimeout(lookTimer);
      if (r.bottom < 0) return reveal(true);
      if (r.top < vh * .4) return reveal(false);
      if (window.pageYOffset > 10) { if (r.top < vh * .86) lookTimer = setTimeout(function () { reveal(false); }, 1300); return; }
      if (r.top >= vh) return;                                                     // not on the screen, and nobody is on the way yet
      if (!root.classList.contains('mo-ready')) { lookTimer = setTimeout(look, 250); return; }   // the first moment belongs to the top of the page
      lookTimer = setTimeout(function () { reveal(false); }, 3500);
    }

    var progress = 0, frameId = 0, before = null, place = 'home', gone = false;
    function measure() {
      var m = main.getBoundingClientRect(), vh = window.innerHeight;
      function centre(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2 - m.left, y: r.top + r.height / 2 - m.top, d: el.offsetWidth }; }
      var a = centre(from), b = centre(to), top = m.top + window.pageYOffset;
      var s1 = Math.max(300, b.y + top - vh * .55), s0 = onFirstScreen ? 0 : Math.max(0, Math.min(a.y + top - vh * .3, s1 - 300));   // never less than 300 px of scrolling for the way
      return { a: a, b: b, width: m.width, target: clamp((window.pageYOffset - s0) / (s1 - s0)) };
    }
    // Where the coin is at a given point of its way: out of its place to the right edge, down along it, and in again beside the heading.
    function at(g, p) {
      var a = g.a, b = g.b, small = g.width < 640, d = small ? 30 : 44 * Math.max(1, a.d / 58);   // on large screens the coin grows, and so does the one that travels
      var right = a.x + a.d / 2, margin = g.width - right, edge = margin >= d + 10 ? right + margin / 2 : g.width - d / 2 - 1;
      var y = a.y + (b.y - a.y) * p, out = Math.min(170, (b.y - a.y) * .25), back = Math.min(190, (b.y - a.y) * .3), x = edge, size = d, u;
      if (y < a.y + out) { u = smooth((y - a.y) / out); x = a.x + (edge - a.x) * u; size = a.d + (d - a.d) * u; }
      else if (y > b.y - back) { u = smooth((y - (b.y - back)) / back); x = edge + (b.x - edge) * u; size = d + (b.d - d) * u; }
      return { x: x, y: y, size: size, turn: (b.y - y) / (d * .8) * 180 / Math.PI };   // rolling down: against the clock, upright on arrival
    }
    function draw(g) {
      var now = progress <= .004 ? 'home' : progress >= .996 ? 'there' : 'way';
      from.style.visibility = now === 'home' ? '' : 'hidden';
      rider.hidden = now !== 'way';
      if (now === 'way') {
        var s = at(g, progress), base = g.b.d;
        rider.style.width = rider.style.height = base + 'px';
        rider.style.transform = 'translate3d(' + (s.x - s.size / 2).toFixed(2) + 'px,' + (s.y - s.size / 2).toFixed(2) + 'px,0) scale(' + (s.size / base).toFixed(4) + ')';
        face.style.transform = 'rotate(' + s.turn.toFixed(2) + 'deg)';
      }
      to.classList.toggle('is-here', now === 'there');
      if (now === 'there' && place !== 'there') { to.classList.add('is-new'); if (!revealed) setTimeout(function () { reveal(false); }, 140); }
      if (now !== 'there') to.classList.remove('is-new');
      place = now;
    }
    function step(time) {
      frameId = 0; if (gone || !root.classList.contains('mo-landed')) { before = null; return; }   // the coin sets out only once it has come to rest at the top
      var g = measure(), dt = before === null ? 16 : Math.min(64, time - before); before = time;
      if (Math.abs(g.target - progress) > .45) progress = g.target;               // a jump (a link, the keyboard): no long chase
      else progress += (g.target - progress) * (1 - Math.exp(-dt / 140));          // follows the scrolling softly, never faster than the eye
      if (Math.abs(g.target - progress) < .003) progress = g.target;
      draw(g);
      if (progress !== g.target) request(); else before = null;
    }
    function request() { if (!frameId && !gone) frameId = requestAnimationFrame(step); }
    function onScroll() {
      if (window.pageYOffset > 40 && !root.classList.contains('mo-landed') && window.KaspIntro) window.KaspIntro.skip();
      request(); look();
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', request);
    look();
    stops.push(function () {
      gone = true; cancelAnimationFrame(frameId); clearTimeout(lookTimer);
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', request);
      rider.remove(); from.style.visibility = ''; root.classList.remove('mo-journey'); revealed = true; if (typing) typing.finish(); title.classList.remove('how-wait');
    });
  })();

  // ---- the three steps ----
  (function steps() {
    var list = document.querySelector('#how .steps');
    if (!list) return;
    var items = [].slice.call(list.children);
    if (!items.length || list.getBoundingClientRect().top < window.innerHeight * .8) return;
    root.classList.add('mo-steps');
    var done = items.map(function () { return 0; }), frameId = 0, rest = null, timers = [], gone = false;
    function set(i, value) {
      var li = items[i], row = items[0].offsetTop === items[items.length - 1].offsetTop;
      done[i] = value;
      if (value >= 1) { li.style.transform = ''; li.style.opacity = ''; li.style.zIndex = ''; li.classList.add('st-in'); return; }
      var e = 1 - Math.pow(1 - value, 3), left = 1 - e;
      var x = list.getBoundingClientRect().left + li.offsetLeft, w = li.offsetWidth, side = Math.min(x, root.clientWidth - x - w);   // "a little large" never reaches past the screen
      var wide = Math.min(1 + (row ? .17 : .075) * left, 1 + 2 * Math.max(0, side - 1) / w);
      li.style.transform = 'translate3d(0,' + ((row ? 38 : 26) * left).toFixed(2) + 'px,0) scale(' + wide.toFixed(4) + ',' + (1 + (row ? .1 : .05) * left).toFixed(4) + ')';
      li.style.opacity = clamp(value * 2.6).toFixed(3);
      li.style.zIndex = value > 0 ? 1 : '';
    }
    function update() {
      frameId = 0; if (gone) return;
      var vh = window.innerHeight, top = list.getBoundingClientRect().top, row = items[0].offsetTop === items[items.length - 1].offsetTop;
      var past = top + items[items.length - 1].offsetTop < vh * .4;   // scrolled by quickly and all of them are well in view: no waiting
      var group = clamp((vh * .84 - top) / (vh * .42));
      items.forEach(function (li, i) {
        var value = past ? 1 : row ? clamp((group - i * .25) / .5) : clamp((vh * .98 - (top + li.offsetTop)) / (vh * .3));
        if (past && done[i] < 1) li.classList.add('st-ease');
        if (value > done[i]) set(i, value);   // only forwards: what has settled stays, also when scrolling back
      });
      if (done.every(function (v) { return v >= 1; })) stop();
    }
    // the reader stopped with a step half way: it, and the ones after it, finish by themselves
    function settle() {
      var vh = window.innerHeight, top = list.getBoundingClientRect().top;
      if (top > vh * (window.pageYOffset > 10 ? .86 : 1)) return;
      if (window.pageYOffset <= 10 && (!root.classList.contains('mo-ready') || document.querySelector('#how .how-title.how-wait'))) { rest = setTimeout(settle, 600); return; }   // not scrolled yet: after the top and the heading
      if (document.querySelector('#how .how-ghost')) { rest = setTimeout(settle, 350); return; }   // one thing at a time: the heading is written first
      var n = 0;
      items.forEach(function (li, i) {
        if (done[i] >= 1 || top + li.offsetTop > vh * .96) return;
        timers.push(setTimeout(function () { if (done[i] >= 1) return; li.classList.add('st-ease'); set(i, 1); if (done.every(function (v) { return v >= 1; })) stop(); }, n++ * 230));
      });
    }
    function onScroll() {
      if (!frameId) frameId = requestAnimationFrame(update);
      clearTimeout(rest); rest = setTimeout(settle, 900);
    }
    function stop() { gone = true; window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); clearTimeout(rest); }
    items.forEach(function (li, i) { set(i, 0); });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
    stops.push(function () { stop(); timers.forEach(clearTimeout); items.forEach(function (li) { li.style.transform = ''; li.style.opacity = ''; li.style.zIndex = ''; li.classList.remove('st-ease'); }); root.classList.remove('mo-steps'); });
  })();
})();

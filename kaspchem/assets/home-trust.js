/*
 * Home page: the tour of "before you trust us" (owner, 11.12). While the reader scrolls, the area stands still and a large magnifying glass passes from
 * "who we are" to who helps, to what it costs, to a question. The four are the page's own sections: this file only decides which one is under the glass.
 * With reduced motion, with animations stopped in the accessibility tools, on a screen too small to hold a section inside the glass, or without this
 * file, the four sections simply stand one beside the other. No requests, nothing stored.
 */
(function () {
  'use strict';
  var box = document.querySelector('.hm-trust'), tour = box && box.querySelector('.hm-tour'), stage = tour && tour.querySelector('.hm-stage'), qa = stage && stage.querySelector('.hm-qa');
  if (!qa || !window.matchMedia || !window.requestAnimationFrame || !(window.CSS && CSS.supports('position', 'sticky'))) return;
  var stops = [].slice.call(qa.querySelectorAll('[data-stop]'));
  if (stops.length < 2) return;
  var root = document.documentElement, header = document.querySelector('.top'), still = window.matchMedia('(prefers-reduced-motion: reduce)'), wide = window.matchMedia('(min-width: 56.01rem)');
  var on = false, current = -1, step = 0, headH = 0, frame = 0;
  function make(tag, cls) { var e = document.createElement(tag); e.className = cls; return e; }

  // the stops by name (also the way to jump to one), the glass with its handle, and the sign that there is more below
  var names = make('div', 'hm-stops'); names.setAttribute('role', 'group'); names.setAttribute('aria-label', 'חלקי ההיכרות');
  var buttons = stops.map(function (s, i) { var b = make('button', ''); b.type = 'button'; b.textContent = s.getAttribute('data-stop'); b.addEventListener('click', function () { go(i); }); names.appendChild(b); return b; });
  var bar = names.appendChild(make('span', 'hm-bar')); bar.setAttribute('aria-hidden', 'true');
  var glass = make('div', 'hm-glass'); glass.setAttribute('aria-hidden', 'true'); glass.appendChild(make('span', 'hm-handle')); glass.appendChild(make('span', 'hm-rim'));
  var cue = make('button', 'hm-cue'); cue.type = 'button'; cue.textContent = 'תמשיכו לשאלות הנפוצות';   // the owner's words; pressing it goes there
  cue.addEventListener('click', function () { var q = box.querySelector('.hm-faq'); if (q) window.scrollTo({ top: q.getBoundingClientRect().top + window.pageYOffset - headH - 16, behavior: still.matches ? 'instant' : 'smooth' }); });
  stage.insertBefore(names, qa); qa.insertBefore(glass, qa.firstChild); stage.appendChild(cue);

  function top() { return tour.getBoundingClientRect().top + window.pageYOffset; }
  function go(i, how) { if (on) window.scrollTo({ top: Math.ceil(top() - headH + i * step), behavior: how || (still.matches ? 'instant' : 'smooth') }); }
  function show(i) {
    if (i === current) return;
    current = i;
    stops.forEach(function (s, k) { s.classList.toggle('is-current', k === i); });
    buttons.forEach(function (b, k) { if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    glass.classList.remove('pop'); void glass.offsetWidth; glass.classList.add('pop');
  }
  function update() {
    frame = 0;
    if (!on) return;
    var passed = Math.max(0, headH - tour.getBoundingClientRect().top), i = Math.min(stops.length - 1, Math.floor(passed / step + 0.5));
    show(i);
    // every turn of the wheel shows: the line fills and the glass leans, so the page never looks stuck
    var part = Math.max(-0.5, Math.min(0.5, passed / step - i));
    glass.style.setProperty('--sway', (part * 26).toFixed(1) + 'px');
    names.style.setProperty('--done', Math.min(1, passed / (step * (stops.length - 1))).toFixed(3));
  }
  function ask() { if (!frame) frame = window.requestAnimationFrame(update); }

  function off() {
    on = false; current = -1;
    box.classList.remove('tour', 'tight');
    tour.style.height = '';
    ['--d', '--h', '--w', '--stage', '--head'].forEach(function (v) { tour.style.removeProperty(v); });
    stops.forEach(function (s) { s.classList.remove('is-current'); });
  }
  // sizes the glass to the screen; gives up (false) when a section would not fit inside it
  function fit() {
    headH = header ? header.offsetHeight : 0;
    var stageH = window.innerHeight - headH, d, h, w, max;
    box.classList.add('tour');
    box.classList.remove('tight');
    tour.style.setProperty('--head', headH + 'px');
    tour.style.setProperty('--stage', stageH + 'px');
    if (wide.matches) {
      if (stageH < 480) return false;
      var room = tour.clientWidth - parseFloat(getComputedStyle(root).fontSize) * 21;
      d = Math.floor(Math.min((stageH - 30) / 1.08, room / 1.1, 660)); h = d; w = Math.floor(d * 0.7); max = d * 0.7;
      if (d < 420) return false;
    } else {
      var used = stage.querySelector('h2').offsetHeight + names.offsetHeight + cue.offsetHeight + 56;
      d = Math.floor(Math.min(tour.clientWidth, 480)); h = Math.floor(Math.min(stageH - used, d * 1.3)); w = Math.floor(d * 0.8); max = h * 0.8;
      if (h < 330) return false;
    }
    tour.style.setProperty('--d', d + 'px'); tour.style.setProperty('--h', h + 'px'); tour.style.setProperty('--w', w + 'px');
    var fits = function () { return stops.every(function (s) { return s.offsetHeight <= max; }); };
    if (!fits()) { box.classList.add('tight'); if (!fits()) return false; }
    step = Math.max(300, Math.round(stageH * 0.72));
    tour.style.height = (stageH + step * (stops.length - 1) + Math.round(stageH * 0.3)) + 'px';
    tour.setAttribute('data-step', step); tour.setAttribute('data-top', headH);
    return true;
  }
  function arrange() {
    if (still.matches || root.classList.contains('a11y-still')) return off();
    var was = current;
    if (!fit()) return off();
    on = true; current = -1;
    update();
    if (was >= 0 && current !== was && tour.getBoundingClientRect().top < headH && tour.getBoundingClientRect().bottom > window.innerHeight) go(was, 'instant');
  }

  function stopOf(el) { for (var i = 0; i < stops.length; i++) if (el && stops[i].contains(el)) return i; return -1; }
  function stopOfHash(hash) { var t = hash && hash.length > 1 ? document.getElementById(hash.slice(1)) : null; return stopOf(t); }
  // a link to one of the four ("who we are" and "a question" in the header) arrives at its place in the tour
  document.addEventListener('click', function (e) {
    var a = on && e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var i = stopOfHash(a.getAttribute('href'));
    if (i < 0) return;
    e.preventDefault();
    if (window.history && history.pushState) history.pushState(null, '', a.getAttribute('href'));
    go(i);
  });
  function arrive() { var i = stopOfHash(location.hash); if (i >= 0) go(i, 'instant'); }
  window.addEventListener('hashchange', arrive);
  // opened straight at one of the four: the browser scrolls to the section by its place in the page, so the tour corrects it once the page has loaded
  window.addEventListener('load', function () { if (stopOfHash(location.hash) >= 0) { setTimeout(arrive, 0); setTimeout(arrive, 350); } });
  // the keyboard reaches every link of every section: the glass follows the focus
  qa.addEventListener('focusin', function (e) { var i = stopOf(e.target); if (on && i >= 0 && i !== current) go(i, 'instant'); });

  var again = 0;
  function later() { clearTimeout(again); again = setTimeout(arrange, 120); }
  window.addEventListener('scroll', ask, { passive: true });
  window.addEventListener('resize', later);
  if (still.addEventListener) still.addEventListener('change', later);
  if (window.MutationObserver) new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ['class'] });
  if (window.ResizeObserver) { var seen = new ResizeObserver(function () { var heights = stops.map(function (s) { return s.firstElementChild ? s.scrollHeight : 0; }).join(); if (heights !== seen.last) { seen.last = heights; later(); } }); stops.forEach(function (s) { seen.observe(s); }); }
  arrange();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { arrange(); arrive(); });
})();

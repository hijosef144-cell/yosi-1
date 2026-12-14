/*
 * Impact counter on the home page. Reads the public totals (/api/kaspchem/impact: families, amount, as_of) and fills the section that is baked into
 * the page as hidden. Without JavaScript, when the counter is switched off, when the answer is empty or when anything fails, the section simply stays
 * hidden: no zeros, no placeholder. Nothing in this file contains a figure; every number comes from the endpoint.
 *
 * There is no honest "currently saving" number any more, so the headline's sentence 3 stays off: the headline is always told "no number" (see settle()).
 */
(function () {
  'use strict';
  var sec = document.getElementById('impact');
  var done = false;
  var HINT = 'kasp:imp';
  // Remember (this browser only, no personal data) whether the counter was shown and how tall the section was at this width, so that the next
  // visit can reserve exactly that space before the answer arrives (see impact-hint.js). Forgotten as soon as the counter is off.
  function collapse() { sec.classList.add('imp-off'); document.documentElement.classList.remove('imp-expect'); } // give back reserved space when there is nothing to show
  function remember(on) { try { if (on) localStorage.setItem(HINT, JSON.stringify({ w: window.innerWidth, h: Math.round(sec.getBoundingClientRect().height) })); else localStorage.removeItem(HINT); } catch (e) {} }
  // Always "no number": sentence 3 of the headline stays off. The call only lets the headline stop waiting.
  function settle() { if (done) return; done = true; try { if (window.KaspHeadline && window.KaspHeadline.impact) window.KaspHeadline.impact(null); } catch (e) {} }
  if (!sec || !window.fetch) { settle(); return; }

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var num = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0; };

  function valid(d) {
    if (!d || d.ok !== true || d.enabled !== true || !num(d.families) || Math.floor(d.families) !== d.families || !num(d.amount)) return false;
    if (isNaN(Date.parse(d.as_of))) return false;
    return d.families > 0 || d.amount > 0; // never present an empty counter as a claim
  }
  // Exact amounts: whole shekels have no decimals; any agorot are shown in full (never rounded).
  function fmt(v, dec) { return v.toLocaleString('he-IL', { minimumFractionDigits: dec, maximumFractionDigits: dec }); }
  var decimals = function (v) { return Math.round(v * 100) % 100 === 0 ? 0 : 2; };

  // A number is two stacked copies: .imp-fin is the real text (read once by screen readers, fixes the width), .imp-v is the animated decoration.
  function put(box, finalText) {
    box.querySelector('.imp-fin').textContent = finalText;
    box.querySelector('.imp-v').textContent = finalText;
  }
  // Rolling digits: every digit of the final text becomes a small window with a reel that turns from 0 and stops on that digit, each a little after the one before it.
  // The reel is a pseudo-element that CSS draws from an attribute of the window, so the text of the element (also as copied) is exactly the final figure all the time.
  var STEP = 1.1; // em, the height of one digit window (see .od in the stylesheet)
  function span(cls, textValue) { var n = document.createElement('span'); n.className = cls; if (textValue != null) n.textContent = textValue; return n; }
  function buildReels(box, finalText) {
    var el = box.querySelector('.imp-v'), m = /^([\d.,]+)(.*)$/.exec(finalText), reels = [];
    if (!m) return null;
    var run = span('od-run'), i = 0;
    Array.from(m[1]).forEach(function (ch) {
      if (!/\d/.test(ch)) { run.appendChild(span('od-s', ch)); return; }
      var cell = span('od'), seq = [], turns = i === 0 ? 1 : 2, last = 10 * turns + Number(ch);
      for (var k = 0; k <= last; k++) seq.push(String(k % 10));
      cell.setAttribute('data-reel', seq.join('\n'));
      cell.style.setProperty('--od-t', (1.15 + i * 0.16).toFixed(2) + 's');
      cell.appendChild(span('od-real', ch)); run.appendChild(cell);
      reels.push({ cell: cell, to: '-' + (last * STEP).toFixed(2) + 'em' }); i++;
    });
    el.textContent = ''; el.appendChild(run); if (m[2]) el.appendChild(span('od-cur', m[2]));
    return { reels: reels, ms: (1.15 + Math.max(i - 1, 0) * 0.16) * 1000 };
  }
  function roll(box, built) {
    var fig = box.parentNode;
    fig.classList.add('imp-go');
    void box.offsetHeight; // the reels are drawn at 0 before they are told to turn
    built.reels.forEach(function (r) { r.cell.style.setProperty('--od-y', r.to); });
    return setTimeout(function () { fig.classList.add('imp-done', 'imp-flash'); }, built.ms);   // a short gold light on the figure as it stops
  }
  function rest(box) { box.parentNode.classList.add('imp-done'); }

  function render(d) {
    var jobs = [];
    var fam = document.getElementById('imp-fam'), money = document.getElementById('imp-money');
    if (d.families > 0) {
      var n = d.families, box = fam.querySelector('.imp-num'), rf = function (v) { return fmt(v, 0); };
      put(box, rf(n));
      fam.querySelector('.imp-cap').textContent = n === 1 ? 'משפחה נעזרה' : 'משפחות נעזרו';
      fam.hidden = false;
      jobs.push({ box: box, text: rf(n) });
    } else fam.hidden = true;
    if (d.amount > 0) {
      var v = d.amount, dec = decimals(v), mbox = money.querySelector('.imp-num'), rm = function (x) { return fmt(x, dec) + ' ₪'; };
      put(mbox, rm(v));
      money.hidden = false;
      jobs.push({ box: mbox, text: rm(v) });
    } else money.hidden = true;

    var upd = document.getElementById('imp-upd');
    var hhmm = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' }).format(new Date(d.as_of));
    // "today" only when the figures really were computed today, by the clock of Israel; otherwise their date is said
    var day = function (d2) { return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Asia/Jerusalem' }).format(d2); }, of = day(new Date(d.as_of));
    upd.textContent = (of === day(new Date()) ? 'נכון להיום' : 'נכון ל־' + of) + ' בשעה ' + hhmm;
    upd.setAttribute('data-as-of', d.as_of);

    sec.classList.remove('imp-off');
    // measured once the web fonts are in, so the remembered height is the settled one
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () { requestAnimationFrame(function () { remember(true); }); });
    // no motion (the system asks for less, or the visitor stopped animations): the final figures are already in place
    if (reduce || document.documentElement.classList.contains('a11y-still') || !('IntersectionObserver' in window)) { jobs.forEach(function (j) { rest(j.box); }); return; }
    jobs.forEach(function (j) { j.built = buildReels(j.box, j.text); if (j.built) j.box.parentNode.classList.add('imp-ready'); });
    // Each figure rolls when it itself scrolls into view (so a tall section on a phone never animates out of sight).
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); jobs.filter(function (j) { return j.box === e.target; }).forEach(function (j) { if (j.built) roll(j.box, j.built); else rest(j.box); }); } });
    }, { threshold: 0.6 });
    jobs.forEach(function (j) { io.observe(j.box); });
    again(jobs, io);
  }
  // "See the figures again" (owner, 4.12): only the counting is shown again, over the very figures already on the page. Nothing is fetched and nothing changes.
  function again(jobs, io) {
    var btn = document.getElementById('imp-again'), counting = false;
    if (!btn || !jobs.some(function (j) { return j.built; })) return;
    btn.hidden = false;
    btn.addEventListener('click', function () {
      if (counting || document.documentElement.classList.contains('a11y-still')) return;
      counting = true; btn.setAttribute('aria-busy', 'true'); io.disconnect();
      var longest = 0;
      jobs.forEach(function (j) { j.box.parentNode.classList.remove('imp-go', 'imp-done', 'imp-flash'); j.built = buildReels(j.box, j.text); if (j.built) j.box.parentNode.classList.add('imp-ready'); });
      void sec.offsetWidth;
      jobs.forEach(function (j, i) { if (!j.built) return rest(j.box); setTimeout(function () { roll(j.box, j.built); }, i * 200); longest = Math.max(longest, j.built.ms + i * 200); });
      setTimeout(function () { counting = false; btn.removeAttribute('aria-busy'); jobs.forEach(function (j) { j.box.parentNode.classList.remove('imp-flash'); }); }, longest + 1000);
    });
  }

  var ctl = window.AbortController ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctl) ctl.abort(); collapse(); settle(); }, 4000);
  fetch('/api/kaspchem/impact', { cache: 'no-store', headers: { Accept: 'application/json' }, credentials: 'same-origin', signal: ctl ? ctl.signal : undefined })
    .then(function (r) { return r.ok ? r.json() : { __failed: true }; })
    .then(function (d) {
      clearTimeout(timer);
      if (d && d.__failed) { collapse(); settle(); return; }                // a failed answer says nothing about the switch: keep the hint
      if (!valid(d)) { remember(false); collapse(); settle(); return; }     // an answer that says "off" (or is empty): forget the hint
      settle();
      render(d);
    })
    .catch(function () { clearTimeout(timer); collapse(); settle(); });    // the hint is kept: a failed answer says nothing about the switch
})();

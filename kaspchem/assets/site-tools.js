/*
 * Two small helpers of the Kaspchem pages (owner list, issue #19):
 *  1. Accessibility tools: a small round button floating at the lower LEFT corner, on the pages whose footer links to the accessibility statement. It opens a
 *     short list of display choices (larger text, underlined links, no animations). The choices are kept in this browser only. These tools are an addition; they
 *     do not replace accessible pages.
 *  2. An arrow back to the top of the page, floating at the lower RIGHT corner, shown after scrolling. Only on pages whose script tag carries data-totop (not on the question screens,
 *     where nothing should float over the answer buttons).
 * Loaded in <head> so that saved display choices apply before the first paint. No personal data, no requests.
 */
(function () {
  'use strict';
  var KEY = 'kasp:a11y', root = document.documentElement, self = document.currentScript;
  var CHOICES = [['large', 'טקסט גדול יותר'], ['links', 'קו תחתון לכל הקישורים'], ['still', 'עצירת אנימציות']];
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { saved = {}; }
  function apply() { CHOICES.forEach(function (c) { root.classList.toggle('a11y-' + c[0], saved[c[0]] === true); }); }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) {} }
  apply();

  // The header of the public pages (kaspchem.css, .hd): transparent while the page is at its very top, soft glass once it has scrolled, and light glass wherever a light section is under it.
  // Only two classes on the root change (hdr-flat, hdr-lite), never a size.
  function headerState() {
    var bar = document.querySelector('.top.hd'), flat = (window.pageYOffset || 0) < 8, dark = false, y;
    root.classList.toggle('hdr-flat', flat);
    if (!bar) return;
    y = bar.getBoundingClientRect().bottom / 2;
    [].forEach.call(document.querySelectorAll('.on-dark:not(.top)'), function (s) { var r = s.getBoundingClientRect(); if (r.top <= y && r.bottom > y) dark = true; });
    root.classList.toggle('hdr-lite', !flat && !dark);
  }
  headerState();
  window.addEventListener('scroll', headerState, { passive: true });
  window.addEventListener('resize', headerState, { passive: true });
  document.addEventListener('DOMContentLoaded', headerState);

  function el(tag, attrs, text) { var n = document.createElement(tag); Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); }); if (text) n.textContent = text; return n; }

  function buildTools() {
    // Netlify serves this link without ".html" (it rewrites internal links when it deploys), so only the start of the address is matched
    var statement = document.querySelector('.foot a[href^="/accessibility"]');
    if (!statement || document.getElementById('a11y-btn')) return;
    var btn = el('button', { type: 'button', id: 'a11y-btn', class: 'a11y-btn', 'aria-expanded': 'false', 'aria-controls': 'a11y-panel', 'aria-label': 'כלי נגישות', title: 'כלי נגישות' });
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="4" r="2" fill="currentColor" stroke="none"/><path d="M4.5 8.4c2.4.8 4.9 1.2 7.5 1.2s5.1-.4 7.5-1.2M12 9.6v5M12 14.6L8.7 21M12 14.6l3.3 6.4"/></svg>';
    var panel = el('div', { id: 'a11y-panel', class: 'a11y-panel', role: 'group', 'aria-label': 'כלי נגישות' });
    panel.hidden = true;
    panel.appendChild(el('p', { class: 'a11y-title', 'aria-hidden': 'true' }, 'כלי נגישות'));
    CHOICES.forEach(function (c) {
      var label = el('label', {}), box = el('input', { type: 'checkbox', id: 'a11y-' + c[0] });
      box.checked = saved[c[0]] === true;
      box.addEventListener('change', function () {
        saved[c[0]] = box.checked; store(); apply();
        if (c[0] === 'still' && box.checked && window.KaspHeadline) window.KaspHeadline.still();
      });
      label.appendChild(box); label.appendChild(el('span', {}, c[1])); panel.appendChild(label);
    });
    var reset = el('button', { type: 'button', class: 'a11y-reset' }, 'איפוס');
    reset.addEventListener('click', function () { saved = {}; store(); apply(); [].forEach.call(panel.querySelectorAll('input'), function (i) { i.checked = false; }); });
    panel.appendChild(reset);
    function close(back) { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (back) btn.focus(); }
    btn.addEventListener('click', function () {
      if (!panel.hidden) return close(false);
      panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); panel.querySelector('input').focus();
    });
    panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(true); });
    btn.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(false); });
    document.addEventListener('click', function (e) { if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) close(false); });
    // right after the skip link: floating on screen, and early in the keyboard order, where someone who needs it will meet it first
    var skip = document.querySelector('.skip');
    if (skip) skip.insertAdjacentElement('afterend', btn); else document.body.insertBefore(btn, document.body.firstChild);
    btn.insertAdjacentElement('afterend', panel);
    root.classList.add('has-fab');
  }

  function buildToTop() {
    if (!self || !self.hasAttribute('data-totop')) return;
    var up = el('button', { type: 'button', id: 'to-top', class: 'to-top', 'aria-label': 'חזרה לראש העמוד', title: 'חזרה לראש העמוד' });
    up.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 15l6-6 6 6"/></svg>';
    up.hidden = true;
    function show() { var on = window.pageYOffset > 600; if (up.hidden === on) up.hidden = !on; }
    up.addEventListener('click', function () {
      var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still');
      window.scrollTo({ top: 0, behavior: calm ? 'instant' : 'smooth' });
      // the keyboard goes up with the page, to the start of the content
      var main = document.getElementById('main') || document.querySelector('main');
      if (main) { if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1'); main.focus({ preventScroll: true }); }
    });
    window.addEventListener('scroll', show, { passive: true });
    root.classList.add('has-totop');
    document.body.appendChild(up);
    show();
  }

  function build() { buildTools(); buildToTop(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();

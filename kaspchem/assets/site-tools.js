/*
 * Two small helpers of the Kaspchem pages (owner list, issue #19):
 *  1. Accessibility tools: a small button beside the link to the accessibility statement. It opens a short list of display choices (larger text,
 *     underlined links, no animations). The choices are kept in this browser only. These tools are an addition; they do not replace accessible pages.
 *  2. An arrow back to the top of the page, shown after scrolling. Only on pages whose script tag carries data-totop (not on the question screens,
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

  function el(tag, attrs, text) { var n = document.createElement(tag); Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); }); if (text) n.textContent = text; return n; }

  function buildTools() {
    // Netlify serves this link without ".html" (it rewrites internal links when it deploys), so only the start of the address is matched
    var statement = document.querySelector('.foot a[href^="/accessibility"]');
    if (!statement || document.getElementById('a11y-btn')) return;
    var btn = el('button', { type: 'button', id: 'a11y-btn', class: 'a11y-btn', 'aria-expanded': 'false', 'aria-controls': 'a11y-panel' }, 'כלי נגישות');
    var panel = el('div', { id: 'a11y-panel', class: 'a11y-panel', role: 'group', 'aria-label': 'כלי נגישות' });
    panel.hidden = true;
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
    statement.insertAdjacentElement('afterend', btn);
    statement.parentNode.insertAdjacentElement('afterend', panel);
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

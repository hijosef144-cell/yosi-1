(function () {
  'use strict';
  var list = document.getElementById('tiles');

  // The area tiles (owner, 4.12): they arrive gently while the visitor scrolls, a soft light follows the mouse, and some of them open a short choice. Tiles are baked into the
  // HTML (no layout shift, and each one is a plain link before this script and without it). Nothing here sends or stores anything.
  var root = document.documentElement;
  function calm() { return window.matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still'); }
  function arrive() {
    if (!list || calm() || !('IntersectionObserver' in window)) return;
    var watch = new IntersectionObserver(function (entries) {
      var n = 0; // those that come into view together come one after the other
      entries.forEach(function (e) { if (!e.isIntersecting) return; e.target.style.setProperty('--d', (n++ * 90) + 'ms'); e.target.classList.add('in'); watch.unobserve(e.target); });
    }, { threshold: 0.12 });
    list.classList.add('reveal');
    [].forEach.call(list.children, function (li) { watch.observe(li); });
  }
  function light() {
    if (!list || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    list.addEventListener('pointermove', function (e) {
      var tile = e.target.closest && e.target.closest('.tile');
      if (!tile || calm()) return;
      var r = tile.getBoundingClientRect();
      tile.style.setProperty('--mx', Math.round(e.clientX - r.left) + 'px'); tile.style.setProperty('--my', Math.round(e.clientY - r.top) + 'px');
    });
  }
  function choices() {
    [].forEach.call(document.querySelectorAll('[data-choose]'), function (link) {
      var box = document.getElementById(link.getAttribute('data-choose'));
      if (!box || typeof box.showModal !== 'function') return; // an old browser keeps the plain link
      link.setAttribute('aria-haspopup', 'dialog');
      link.addEventListener('click', function (e) {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // "open in a new tab" stays what it is
        e.preventDefault(); box.showModal();
      });
      box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('.ch-x, a.out')) box.close(); }); // outside the panel, the close button, or a page that opens beside this one
      box.addEventListener('close', function () { link.focus({ preventScroll: true }); });
      window.addEventListener('pagehide', function () { if (box.open) box.close(); }); // "back" does not return to an open panel
    });
  }
  document.addEventListener('touchstart', function () {}, { passive: true }); // lets a phone show the pressed state of a tile
  arrive(); light(); choices();

  // Live config only supplies what is open (requests, the deep check) and optional legal-entity details.
  fetch('/api/kaspchem/config').then(function (r) { return r.ok ? r.json() : null; })
    .then(function (c) {
      if (!c) return;
      // Requests are really open only when some check would actually offer one: the legal approval AND an offered price (approved, public, backed by an active provider: what the config returns)
      // that belongs to one of the regular checks served now. The same rule as the question screens (referralReady in wizard.js): a general price, or one of a route that offers no request, opens nothing.
      // Only then do the sentences that speak of leaving a request or being connected appear; otherwise the page keeps the sentences that are true today.
      var checks = (c.topics || []).filter(function (t) { return t.kind !== 'router' && t.kind !== 'deep'; }).map(function (t) { return t.id; });
      var offered = (c.prices || []).some(function (p) { return !!p && checks.indexOf(p.topic) !== -1; });
      document.documentElement.classList.toggle('kasp-open', !!(c.settings && c.settings.legal_approved === true) && offered);
      // The deep check tile (stage 5): shown only when the config says it is switched on. This browser remembers that (a flag, nothing personal) so the next visit reserves the tile's place before the answer arrives.
      var dpTile = document.getElementById('dp-tile'), dpFeat = document.getElementById('dp-feat'), dpOn = !!(c.settings && c.settings.deep_enabled === true && (c.topics || []).some(function (t) { return t.kind === 'deep'; }));
      if (dpTile && dpFeat) {
        dpTile.hidden = !dpOn; dpFeat.classList.toggle('dp-on', dpOn); document.documentElement.classList.remove('dp-expect');
        try { if (dpOn) localStorage.setItem('kasp:dp', '1'); else localStorage.removeItem('kasp:dp'); } catch (e) {}
      }
      // Legal-entity details are shown only if an admin entered them (nothing is assumed about registration or who receives payments).
      var d = c.settings && c.settings.org_details;
      if (d) ['org-details', 'org-details-foot'].forEach(function (id) { var el = document.getElementById(id); if (el) { el.textContent = d; el.hidden = false; } });
    })
    .catch(function () {});
})();

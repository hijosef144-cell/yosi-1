(function () {
  'use strict';
  // A link that opens a short choice: the two self-help lines of the page of the areas. Nothing here sends or stores anything.
  function chooser(link, box) {
    if (!link || !box || typeof box.showModal !== 'function') return; // an old browser keeps the plain link
    link.addEventListener('click', function (e) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // "open in a new tab" stays what it is
      if (link.getAttribute('data-live')) return; // the service is here now (topics.js): the plain link
      e.preventDefault(); box.showModal();
    });
    box.addEventListener('click', function (e) { if (e.target === box || e.target.closest('.ch-x, a.out')) box.close(); }); // outside the panel, the close button, or a page that opens beside this one
    box.addEventListener('close', function () { link.focus({ preventScroll: true }); });
    window.addEventListener('pagehide', function () { if (box.open) box.close(); }); // "back" does not return to an open panel
  }
  function choices() {
    [].forEach.call(document.querySelectorAll('[data-choose]'), function (link) {
      link.setAttribute('aria-haspopup', 'dialog');
      chooser(link, document.getElementById(link.getAttribute('data-choose')));
    });
  }
  // The main button leads straight to the full check (owner, 14.12): no choice between two checks.
  try { localStorage.removeItem('kasp:dp'); } catch (e) {}
  // the address: one press copies it. The button appears only where copying works; the address itself is always on the page and selects with one press.
  function copying() {
    var btn = document.getElementById('contact-copy'), mail = document.getElementById('contact-mail'), said = document.getElementById('contact-said'), back = 0;
    if (!btn || !mail || !(navigator.clipboard && navigator.clipboard.writeText)) return;
    var label = btn.textContent; btn.hidden = false;
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(mail.textContent.trim()).then(function () {
        btn.textContent = said.textContent = 'הכתובת הועתקה';
        clearTimeout(back); back = setTimeout(function () { btn.textContent = label; said.textContent = ''; }, 4000);
      }).catch(function () {});
    });
  }
  // who gives a service: only what the config offers right now for a regular check (an approved price of an active provider), and only while requests are open
  function providers(c, checks) {
    var list = document.getElementById('prov-list');
    if (!list) return;
    var names = {}; (c.topics || []).forEach(function (t) { names[t.id] = t.name; });
    var rows = (c.prices || []).filter(function (p) { return p && p.provider && checks.indexOf(p.topic) !== -1; });
    list.textContent = '';
    rows.forEach(function (p) {
      var li = document.createElement('li'), price = p.price != null && isFinite(Number(p.price)) ? Number(p.price).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪' : 'המחיר נקבע לאחר בדיקה';
      [['b', p.provider], ['span', p.label + (names[p.topic] ? ' · ' + names[p.topic] : '')], ['span', price], ['span', 'נותן שירות עצמאי שמשתף איתנו פעולה']].forEach(function (x) { var el = document.createElement(x[0]); el.textContent = x[1]; li.appendChild(el); });
      list.appendChild(li);
    });
    list.hidden = !rows.length;
  }
  document.addEventListener('touchstart', function () {}, { passive: true }); // lets a phone show the pressed state of a button
  choices(); copying();

  // Live config only supplies what is open (requests, the deep check) and optional legal-entity details.
  fetch('/api/kaspchem/config').then(function (r) { return r.ok ? r.json() : null; })
    .then(function (c) {
      if (!c) return;
      // Requests are open once the legal approval is in: every regular check then offers one, a provider's service where there is an offered price and otherwise a plain request to Kaspchem
      // (referralReady and askReady in wizard.js). Only then do the sentences that speak of leaving a request appear; otherwise the page keeps the sentences that are true today.
      // A provider is named only where the config offers its price for a regular check.
      var checks = (c.topics || []).filter(function (t) { return t.kind !== 'router' && t.kind !== 'deep'; }).map(function (t) { return t.id; });
      var open = !!(c.settings && c.settings.legal_approved === true);
      document.documentElement.classList.toggle('kasp-open', open);
      if (open) providers(c, checks);
      // Legal-entity details are shown only if an admin entered them (nothing is assumed about registration or who receives payments).
      var d = c.settings && c.settings.org_details;
      if (d) ['org-details', 'org-details-foot'].forEach(function (id) { var el = document.getElementById(id); if (el) { el.textContent = d; el.hidden = false; } });
    })
    .catch(function () {});
})();

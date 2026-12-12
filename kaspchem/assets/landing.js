(function () {
  'use strict';
  // A link that opens a short choice: the two self-help lines under the questionnaires, and the main button. Nothing here sends or stores anything.
  function chooser(link, box, when) {
    if (!link || !box || typeof box.showModal !== 'function') return; // an old browser keeps the plain link
    link.addEventListener('click', function (e) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // "open in a new tab" stays what it is
      if (when && !when()) return; // nothing to choose from: the plain link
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
  // The main button (owner, 11.12): while the extended check is open it asks which of the two checks. This browser remembers that it was open (a flag, nothing
  // personal), so a returning visitor gets the choice even before the config answers.
  var main = document.querySelector('a.qk-tile'), pick = document.getElementById('choose-check'), deepOpen = false;
  function offerChoice(on) {
    deepOpen = on;
    if (!main || !pick) return;
    if (on) main.setAttribute('aria-haspopup', 'dialog'); else { main.removeAttribute('aria-haspopup'); if (pick.open) pick.close(); }
  }
  chooser(main, pick, function () { return deepOpen; });
  try { offerChoice(localStorage.getItem('kasp:dp') === '1'); } catch (e) {}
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
      // Requests are really open only when some check would actually offer one: the legal approval AND an offered price (approved, public, backed by an active provider: what the config returns)
      // that belongs to one of the regular checks served now. The same rule as the question screens (referralReady in wizard.js): a general price, or one of a route that offers no request, opens nothing.
      // Only then do the sentences that speak of leaving a request or being connected appear; otherwise the page keeps the sentences that are true today.
      var checks = (c.topics || []).filter(function (t) { return t.kind !== 'router' && t.kind !== 'deep'; }).map(function (t) { return t.id; });
      var offered = (c.prices || []).some(function (p) { return !!p && checks.indexOf(p.topic) !== -1; });
      var open = !!(c.settings && c.settings.legal_approved === true) && offered;
      document.documentElement.classList.toggle('kasp-open', open);
      if (open) providers(c, checks);
      // The extended check (stage 5) is offered only when the config says it is switched on and can run.
      var dpOn = !!(c.settings && c.settings.deep_enabled === true && (c.topics || []).some(function (t) { return t.kind === 'deep'; }));
      offerChoice(dpOn);
      try { if (dpOn) localStorage.setItem('kasp:dp', '1'); else localStorage.removeItem('kasp:dp'); } catch (e) {}
      // Legal-entity details are shown only if an admin entered them (nothing is assumed about registration or who receives payments).
      var d = c.settings && c.settings.org_details;
      if (d) ['org-details', 'org-details-foot'].forEach(function (id) { var el = document.getElementById(id); if (el) { el.textContent = d; el.hidden = false; } });
    })
    .catch(function () {});
})();

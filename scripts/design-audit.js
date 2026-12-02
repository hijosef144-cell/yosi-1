/* Browser-side design audit for the Kaspchem pages (a development tool: nothing deployed calls it).
   Load it in a page served by the local demo or test server and run it:
     await (0, eval)(await (await fetch('/scripts/design-audit.js')).text());
     KaspAudit.audit()                      -> { vw, hscroll, issues[] } for the screen as it is now
     await KaspAudit.familyFlow('mortgage') -> audits the first question, the result (with the professional option when it is shown) and the open request form
   It reports: sideways scrolling, boxes that leave the screen, tap targets under 36px, text under 13.5px and clipped text. It changes nothing on the page except clicking the answers of the planned path. */
(function () {
  'use strict';
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function vis(e) { var r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0' && !e.closest('[hidden]') && !e.closest('.hp'); }
  function name(e) { return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + (e.innerText || e.value || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30) + '"'; }
  function audit() {
    var out = { url: location.pathname, vw: innerWidth, hscroll: document.documentElement.scrollWidth > innerWidth + 1, issues: [] }, seen = {};
    function add(kind, e, extra) { var k = kind + name(e); if (seen[k]) return; seen[k] = 1; out.issues.push(kind + ' ' + name(e) + (extra ? ' ' + extra : '')); }
    document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary').forEach(function (e) {
      if (!vis(e) || e.closest('.skip') || e.matches('input[type=checkbox],input[type=radio]')) return;
      var r = e.getBoundingClientRect();
      if ((r.height < 36 || r.width < 36) && !(e.tagName === 'A' && getComputedStyle(e).display === 'inline')) add('small-target', e, Math.round(r.width) + 'x' + Math.round(r.height));
    });
    document.querySelectorAll('body *').forEach(function (e) {
      if (!vis(e) || (e.closest('svg') && e.tagName !== 'svg')) return;
      var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if ((r.right > innerWidth + 1 || r.left < -1) && cs.position !== 'fixed') add('offscreen', e, Math.round(r.left) + '..' + Math.round(r.right));
      if (e.children.length === 0 && e.textContent.trim() && parseFloat(cs.fontSize) < 13.5) add('tiny-text', e, cs.fontSize);
      if (e.children.length === 0 && e.scrollWidth > e.clientWidth + 2 && cs.overflowX === 'hidden') add('clipped', e, e.scrollWidth + '>' + e.clientWidth);
    });
    return out;
  }
  async function familyFlow(topicId, plan) {
    var cfg = await fetch('/api/kaspchem/config').then(function (r) { return r.json(); });
    var topic = cfg.topics.find(function (t) { return t.id === topicId; });
    plan = plan || { has: 'yes', when: 'old', reviewed: 'no', know: 'yes' };
    var res = { offers: (cfg.prices || []).filter(function (p) { return p.topic === topicId; }).length, gate: cfg.settings.legal_approved };
    await sleep(1200); res.firstQuestion = audit();
    for (var i = 0; i < 12; i++) {
      var h = document.querySelector('.q h1'); if (!h) break;
      var q = topic.questions.find(function (x) { return h.textContent.trim().indexOf(x.text.trim().slice(0, 12)) === 0; }) || topic.questions[i];
      var opt = q.options.find(function (o) { return o.id === plan[q.id]; }) || q.options[0];
      var radio = [].slice.call(document.querySelectorAll('[role=radio]')).find(function (r) { return r.textContent.trim() === opt.label.trim(); });
      if (!radio) { res.stuck = q.id + ':' + opt.label; break; }
      var prev = h.textContent; radio.click();
      for (var k = 0; k < 20; k++) { await sleep(150); var h2 = document.querySelector('.q h1'); if (!h2 || h2.textContent !== prev) break; }
    }
    await sleep(1500); res.result = audit(); res.professionalOption = !!document.querySelector('.paths'); res.cta = !!document.getElementById('cta');
    var cta = document.getElementById('cta'); if (cta) { cta.click(); await sleep(800); res.form = audit(); res.formOpen = !!document.getElementById('lead'); }
    return res;
  }
  window.KaspAudit = { audit: audit, familyFlow: familyFlow };
})();

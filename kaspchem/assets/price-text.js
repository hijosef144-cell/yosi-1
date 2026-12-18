/*
 * One price, in words. The same words everywhere a price is shown: the form of the family, its e-mail, its personal area, the provider's side, and the preview in the administration. Nothing is calculated and nothing is added:
 * what the row of the price list does not say (what a percentage is taken from, for instance) is not said here either.
 *   { model, price, percent_low, percent_high, minimum_amount, basis_text, headline, terms_text }
 * percent_min: "8% מההחזר בפועל, מינימום 800 ₪"; percent_or: "1% מסכום המשכנתא או 8,000 ₪, הגבוה מביניהם" (the same rule, in the owner's two wordings); free: "בחינם".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.KaspPrice = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KINDS = { fixed: 'מחיר קבוע', percent: 'באחוזים', percent_min: 'באחוזים', percent_or: 'באחוזים', range: 'באחוזים', quote: 'לפי התיק', free: 'ללא תשלום' };
  var EITHER = 'רק אחד מהם. נותן השירות יבדוק איתכם מה מתאים.';   // one service, two possible prices (a refinance)
  function shekel(n) { n = Number(n); return n.toLocaleString('he-IL', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₪'; }
  function pct(n) { return Number(n).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + '%'; }
  // -> { kind, label, main, sub, terms } or null when the row is not complete
  function say(p) {
    if (!p || !KINDS[p.model]) return null;
    var basis = p.basis_text ? ' ' + p.basis_text : '', main = null, sub = null;
    if (p.model === 'fixed' && p.price != null) main = shekel(p.price) + basis;   // with its unit when there is one (18.12): "1,400 ₪ לכל דוח ולכל שנת מס"
    if (p.model === 'percent' && p.percent_low != null) main = pct(p.percent_low) + basis;
    if (p.model === 'range' && p.percent_low != null && p.percent_high != null) main = pct(p.percent_low) + '–' + pct(p.percent_high) + basis;
    if (p.model === 'percent_min' && p.percent_low != null && p.minimum_amount != null) { main = basis ? pct(p.percent_low) + basis : pct(p.percent_low) + ' או ' + shekel(p.minimum_amount); sub = basis ? 'מינימום ' + shekel(p.minimum_amount) : 'הגבוה מביניהם'; }
    if (p.model === 'percent_or' && p.percent_low != null && p.minimum_amount != null) { main = pct(p.percent_low) + basis + ' או ' + shekel(p.minimum_amount); sub = 'הגבוה מביניהם'; }
    if (p.model === 'quote' && p.headline) main = p.headline;
    if (p.model === 'free') main = 'בחינם';
    return main ? { kind: p.model === 'fixed' || p.model === 'free' ? 'fixed' : p.model === 'quote' ? 'quote' : 'percent', label: KINDS[p.model], main: main, sub: sub, terms: p.terms_text || null } : null;
  }
  function line(s) { return s.main + (s.sub ? ', ' + s.sub : '') + (s.terms ? '. ' + s.terms : ''); }   // in one line, for a letter
  return { say: say, line: line, shekel: shekel, KINDS: KINDS, EITHER: EITHER };
});

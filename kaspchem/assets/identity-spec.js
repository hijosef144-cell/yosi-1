/*
 * Which identity details a family gives, for whom, and what is required: ONE definition for the page and the server (the owner's decisions 7, 11, 12, 13, z-1 option D, t-5 to t-7, 15-16.12.2026).
 *  - 23 (insurance and pension): number, issue date and date of birth (the agency's request, approved by the owner 17.12.2026); the couple (husband and wife) or one person; ONE of the couple in full is enough to send. Only when the content marks the offer `identity`.
 *  - 13 (work grant, quick check): number, issue date, a valid Israeli passport (yes/no), abroad in the last three years (yes/no); every person the service was chosen for; ALL four required.
 *    Only while the owner's switch is on (private.grant_identity_enabled, off until the legal and launch approvals): while it is off, 13 asks nothing, exactly as before.
 * A person who needs details for two services types them ONCE (decision 12): the blocks are per person, with the union of the fields, and each says whose details they are (draft n-23).
 * Who "me" is in a married couple is asked only where it cannot be known (decision z-1 D): 23 is chosen and 13 is for ONE of the two; then one question, "the work grant is for: the husband / the wife" (draft n-24).
 * Nothing here is stored or sent: it only plans the form and checks it. The values are checked in detail on the server (identity.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KaspIdentity = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SPEC = {
    '23': { fields: ['id', 'issued', 'born'], persons: 'couple', require: 'one', authorization: true, store: 'item_identity', name: 'בדיקת ביטוחים ופנסיה' },
    '13': { fields: ['id', 'issued', 'passport', 'abroad3'], persons: 'item', require: 'all', authorization: false, store: 'grant_identity', switchName: 'grant', name: 'מענק עבודה' }
  };
  var ORDER = ['id', 'issued', 'born', 'passport', 'abroad3'];
  var LABEL = { me: 'את/ה', sp: 'בן/בת הזוג', husband: 'הבעל', wife: 'האישה' };
  // the four questions approved word for word (t-5). The same words for every person: the heading of the block says whose they are.
  var QUESTION = { id: 'מהו מספר תעודת הזהות?', issued: 'מהו תאריך הנפקת תעודת הזהות?', born: 'מהו תאריך הלידה?', passport: 'האם יש לך דרכון ישראלי בתוקף?', abroad3: 'האם יצאת לחו״ל במהלך שלוש השנים האחרונות?' };
  var YESNO = ['passport', 'abroad3'];

  // offer: the content's offer (its `identity` flag), on: { grant: true|false }
  function specOf(key, offer, on) {
    var s = SPEC[key];
    if (!s) return null;
    if (s.switchName) return on && on[s.switchName] === true ? s : null;
    return offer && offer.identity ? s : null;
  }

  // items: [{ key, persons }] (only services that are really sent to a provider), married: boolean, o: { on, offerOf(key), who: 'husband'|'wife'|undefined }
  // returns { blocks: [{ person, label, fields, services: [key] }], ask: boolean (the one question of z-1 is needed and not answered), needs: [{ key, require, persons }] }
  function plan(items, married, o) {
    var opts = o || {}, needs = [], ask = false;
    items.forEach(function (it) { var s = specOf(it.key, opts.offerOf ? opts.offerOf(it.key) : null, opts.on); if (s) needs.push({ key: it.key, spec: s, item: it }); });
    var couple = married && needs.some(function (n) { return n.spec.persons === 'couple'; });
    var out = needs.map(function (n) {
      var ps;
      if (n.spec.persons === 'couple') ps = married ? ['husband', 'wife'] : ['me'];
      else {
        ps = (n.item.persons && n.item.persons.length ? n.item.persons : ['me']).slice();
        if (couple) {
          if (ps.length > 1) ps = ['husband', 'wife'];   // for both of them: no question, the two blocks of the couple carry everything
          else if (opts.who === 'husband' || opts.who === 'wife') ps = [opts.who];
          else { ask = true; ps = []; }
        }
      }
      return { key: n.key, require: n.spec.require, fields: n.spec.fields, persons: ps };
    });
    var blocks = [];
    out.forEach(function (n) {
      n.persons.forEach(function (p) {
        var b = blocks.filter(function (x) { return x.person === p; })[0];
        if (!b) { b = { person: p, label: LABEL[p], fields: [], services: [] }; blocks.push(b); }
        n.fields.forEach(function (f) { if (b.fields.indexOf(f) === -1) b.fields.push(f); });
        if (b.services.indexOf(n.key) === -1) b.services.push(n.key);
      });
    });
    var rank = { husband: 0, wife: 1, me: 0, sp: 1 };
    blocks.forEach(function (b) { b.fields.sort(function (a, c) { return ORDER.indexOf(a) - ORDER.indexOf(c); }); });
    blocks.sort(function (a, c) { return rank[a.person] - rank[c.person]; });
    return { blocks: blocks, ask: ask, needs: out };
  }

  var filled = function (v, f) { return YESNO.indexOf(f) >= 0 ? v === true || v === false : v != null && String(v).trim() !== ''; };
  // given: [{ person, id, issued, passport, abroad3 }]. Returns the problems in words the family reads, or [] (presence only; the values themselves are checked on the server).
  function check(p, given) {
    var list = Array.isArray(given) ? given : [], of = function (person) { return list.filter(function (g) { return g && g.person === person; })[0] || {}; }, problems = [];
    if (p.ask) problems.push({ code: 'grant_who', message: 'יש לבחור עבור מי מבוקש מענק העבודה.' });
    p.blocks.forEach(function (b) {
      var g = of(b.person), some = b.fields.some(function (f) { return filled(g[f], f); }), all = b.fields.every(function (f) { return filled(g[f], f); });
      if (some && !all) problems.push({ code: 'identity_partial', person: b.person, message: 'חסרים פרטים של ' + b.label + '.' });
    });
    p.needs.forEach(function (n) {
      var full = n.persons.filter(function (person) { var g = of(person); return n.fields.every(function (f) { return filled(g[f], f); }); });
      if (n.require === 'all' && full.length < n.persons.length) problems.push({ code: 'identity_required', service: n.key, message: 'בשירות "' + SPEC[n.key].name + '" יש למלא את כל הפרטים של כל מי שעבורו נבחר.' });
      if (n.require === 'one' && n.persons.length && !full.length) problems.push({ code: 'identity_required', service: n.key, message: n.persons.length > 1 ? 'יש למלא מספר זהות, תאריך הנפקה ותאריך לידה של הבעל או של האישה.' : 'יש למלא מספר זהות, תאריך הנפקה ותאריך לידה.' });
    });
    return problems;
  }
  // what is stored for each service: only its own fields, only for its own persons (decision 12: the agency of 23 never receives the passport or travel answers)
  function split(p, given) {
    var list = Array.isArray(given) ? given : [], out = {};
    p.needs.forEach(function (n) {
      out[n.key] = n.persons.map(function (person) {
        var g = list.filter(function (x) { return x && x.person === person; })[0]; if (!g) return null;
        if (!n.fields.every(function (f) { return filled(g[f], f); })) return null;
        var row = { person: person }; n.fields.forEach(function (f) { row[f] = g[f]; }); return row;
      }).filter(Boolean);
    });
    return out;
  }
  return { SPEC: SPEC, LABEL: LABEL, QUESTION: QUESTION, YESNO: YESNO, specOf: specOf, plan: plan, check: check, split: split };
});

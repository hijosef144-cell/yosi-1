/*
 * The family route: which questions are asked, which services come up, in which areas, and what is still missing after a service was chosen.
 * Runs in the browser (what the family sees) and on the server (the authoritative recomputation on submit), over the same content.
 * Conditions are the ones of engine.js ({ q, in } / all / any / not): data only, nothing is evaluated as code.
 *
 * A "view" says what is being asked right now:
 *   { modules: ['mort', ...] | null, questions: ['work', ...] | null, available: { '17': true, ... } }
 * modules / questions narrow the same question bank (the focused and the quick entrance); `available` is the list of offers that can really be given.
 * The owner's rule of 9.12: while there is no service behind an answer, the answer is not shown, and a question with nothing behind it is not asked.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.KaspFamily = factory(root.KaspchemEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  var PEOPLE = ['me', 'sp'], ORDER = ['me', 'sp', 'kids'];   // 'kids': a service for the children (the child savings, 7-3), never a person with conditions of their own

  function arr(v) { return v == null ? [] : [].concat(v); }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  function answered(v) { return v != null && !(Array.isArray(v) && !v.length); }
  function ok(view, key) { return !view || !view.available || view.available[key] === true; }
  function married(answers) { return answers.spouse === 'yes' || answers.f6spouse === 'yes'; }   // the family questionnaire, or the insurance area (the same question)
  function offer(cfg, key) { return cfg.offers.filter(function (o) { return o.key === key; })[0] || null; }
  function question(cfg, id) { return cfg.questions.filter(function (q) { return q.id === id; })[0] || null; }

  /* ---- a question of numbers (how many children, below 18 and above): two sliders, one answer ----
   * The answer is a list, so that the rules read it like any other: ['yes', 'minor:3', 'adult:2']. The first word is the one the rules ask about (is there anyone in the field named by `flag`). */
  function countValue(q, nums) { return [(nums[q.flag] || 0) > 0 ? 'yes' : 'no'].concat(q.fields.map(function (f) { return f.id + ':' + (nums[f.id] || 0); })); }
  function counts(q, v) {
    var out = {};
    q.fields.forEach(function (f) { out[f.id] = null; arr(v).forEach(function (x) { var m = /^([a-z]+):(\d{1,2})$/.exec(x); if (m && m[1] === f.id && Number(m[2]) <= f.max) out[f.id] = Number(m[2]); }); });
    return out;
  }
  function countOk(q, v) { return Array.isArray(v) && JSON.stringify(v) === JSON.stringify(countValue(q, counts(q, v))); }
  // an answer in words, the same everywhere: the result screen, the administration, what a provider is told
  function say(q, v) {
    if (q.type === 'count') { var n = counts(q, v); return q.fields.filter(function (f) { return n[f.id]; }).map(function (f) { return f.say.replace('#', n[f.id]); }).join(' · ') || q.none; }
    return arr(v).map(function (id) { return (q.options.filter(function (o) { return o.id === id; })[0] || { label: id }).label; }).join(' · ');
  }

  // the modules that have at least one offer that can be given now
  function liveModules(cfg, view) {
    var m = {}; cfg.offers.forEach(function (o) { if (ok(view, o.key)) (o.modules || [o.module]).forEach(function (x) { m[x] = true; }); });
    return m;
  }
  function optionsOf(q, answers, view) {
    var list = q.options.filter(function (o) { return (!o.offers || o.offers.some(function (k) { return ok(view, k); })) && E.check(o.showIf, answers); });
    return list.some(function (o) { return !o.exclusive && !o.no; }) ? list : [];   // only "no / none" is left: there is nothing to ask
  }
  function inView(q, view, live) {
    var scope = q.scope || [q.module];
    // a question of a focused area (focus: true) belongs to that area alone: never in the family questionnaire, the quick check or another area
    if (q.focus && !(view && (view.bank || (view.modules && scope.some(function (m) { return view.modules.indexOf(m) !== -1; }))))) return false;   // view.bank: the whole bank of answers, when it is cleaned
    if (!scope.some(function (m) { return live[m]; })) return false;
    if (view && view.questions) return view.questions.indexOf(q.id) !== -1;
    if (view && view.modules) return scope.some(function (m) { return view.modules.indexOf(m) !== -1; });
    return true;
  }
  function visible(cfg, answers, view) {
    var live = liveModules(cfg, view);
    return cfg.questions.filter(function (q) { return inView(q, view, live) && E.check(q.showIf, answers) && optionsOf(q, answers, view).length > 0; })
      .map(function (q) { return Object.assign({}, q, { options: optionsOf(q, answers, view) }); });
  }
  function next(cfg, answers, view) { return visible(cfg, answers, view).filter(function (q) { return !answered(answers[q.id]); })[0] || null; }
  function progress(cfg, answers, view) {
    var v = visible(cfg, answers, view);
    return { done: v.filter(function (q) { return answered(answers[q.id]); }).length, total: v.length };
  }
  // Answers of questions (or options) that are no longer there are dropped, until nothing changes: a changed answer never leaves a stale one behind it.
  function prune(cfg, answers, view) {
    var cur = Object.assign({}, answers), changed = true, guard = 0;
    while (changed && guard++ < 50) {
      changed = false;
      var vis = Object.create(null); visible(cfg, cur, view).forEach(function (q) { vis[q.id] = q; });
      Object.keys(cur).forEach(function (k) {
        var q = vis[k];
        if (!q) { delete cur[k]; changed = true; return; }
        if (q.type === 'count') { if (!countOk(q, cur[k])) { delete cur[k]; changed = true; } return; }
        var ids = q.options.map(function (o) { return o.id; });
        if (!!q.multi !== Array.isArray(cur[k])) { delete cur[k]; changed = true; return; }
        var kept = arr(cur[k]).filter(function (x) { return ids.indexOf(x) !== -1; });
        if (kept.length !== arr(cur[k]).length) { changed = true; if (q.multi && kept.length) cur[k] = kept; else delete cur[k]; }
      });
    }
    return cur;
  }
  function validate(cfg, answers, view) {
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return false;
    var vis = visible(cfg, answers, view), by = Object.create(null); vis.forEach(function (q) { by[q.id] = q; });
    var fine = Object.keys(answers).every(function (k) {
      var q = by[k], v = answers[k]; if (!q) return false;
      var has = function (id) { return q.options.some(function (o) { return o.id === id; }); };
      if (q.type === 'count') return countOk(q, v);
      if (!q.multi) return typeof v === 'string' && has(v);
      return Array.isArray(v) && v.length > 0 && uniq(v).length === v.length && v.every(has) && !(v.length > 1 && v.some(function (id) { return q.options.some(function (o) { return o.id === id && o.exclusive; }); })) && !clash(q, v);
    });
    return fine && vis.every(function (q) { return answered(answers[q.id]); });
  }

  // two answers that cannot be marked together in one multiple choice (an option's `conflicts`), e.g. "employed and self-employed" with "employed" alone
  function clash(q, v) { return arr(v).some(function (id) { var o = q.options.filter(function (x) { return x.id === id; })[0]; return !!o && (o.conflicts || []).some(function (c) { return arr(v).indexOf(c) !== -1; }); }); }
  // persons named by an answer ("me" / "sp" / "both", or a multiple choice of them and "kids"), each kept only when its own condition holds: the classification is per person, never per family
  function personsFrom(value, only, answers) {
    var p = [];
    arr(value).forEach(function (v) { (v === 'both' ? PEOPLE : ORDER.indexOf(v) !== -1 ? [v] : []).forEach(function (x) { if (p.indexOf(x) === -1) p.push(x); }); });
    return p.filter(function (x) { return !only || !only[x] || E.check(only[x], answers); });
  }
  // What came up. One entry per offer, in the order of the content: { key, module, persons, subtypes: [{ id, persons }] }. `persons` is filled only where an answer of the questionnaire named them
  function evaluate(cfg, answers, view) {
    var out = [], waiting = [];
    cfg.offers.forEach(function (o) {
      var subs = [], persons = [], hit = false, reason = null;
      (o.matches || []).forEach(function (m) {
        if (!E.check(m.when, answers)) return;
        var p = [];
        if (m.personsFrom) { p = personsFrom(answers[m.personsFrom], m.only, answers); if (!p.length) return; }
        hit = true; persons = uniq(persons.concat(p)); if (!reason && m.reason) reason = m.reason;   // a focused area says why in its own words
        if (m.subtype) subs.push({ id: m.subtype, persons: p });
      });
      if (!hit) return;
      var e = { key: o.key, module: o.module, persons: ORDER.filter(function (x) { return persons.indexOf(x) !== -1; }), subtypes: subs };
      if (reason) e.reason = reason;
      (ok(view, o.key) ? out : waiting).push(e);
    });
    return { offers: out, waiting: waiting };
  }

  // The areas in which something came up, in the order of the questionnaire: what the family sees first, and what its certificate says
  function areas(cfg, found) {
    return cfg.modules.filter(function (m) { return found.some(function (f) { return f.module === m.id; }); }).map(function (m) { return { id: m.id, name: m.name, icon: m.icon }; });
  }
  // Whose identity details the insurance agency needs: a married couple has two places (one of them in full is enough to send), anyone else has one
  function idPersons(answers) { return married(answers) ? ['husband', 'wife'] : ['me']; }
  // a focused area where nothing came up: the first of its approved texts whose condition holds (the content's module.none), or null outside a focused area
  function noneOf(cfg, answers, view) {
    if (!view || !view.modules || view.modules.length !== 1) return null;
    var m = cfg.modules.filter(function (x) { return x.id === view.modules[0]; })[0];
    return m && Array.isArray(m.none) ? m.none.filter(function (n) { return E.check(n.when, answers); })[0] || null : null;
  }

  /* ---- after the choice: only what the chosen services need ---- */
  // the questions that belong to a chosen service only: [{ kind: 'credit' }]
  function intake(cfg, answers, chosen) {
    return (cfg.intake || []).filter(function (q) { return chosen.some(function (c) { return q.offers.indexOf(c.key) !== -1; }); }).map(function (q) { return { kind: q.id }; });
  }
  function intakeOk(cfg, answers, chosen, given) {
    given = given || {};
    var steps = intake(cfg, answers, chosen);
    return steps.every(function (s) { return cfg.intake.filter(function (q) { return q.id === s.kind; })[0].options.some(function (o) { return o.id === given[s.kind]; }); }) && Object.keys(given).every(function (k) { return steps.some(function (s) { return s.kind === k; }); });
  }
  // The work items of a submission: one per chosen offer. "later": the family asked to be reminded another time, and nothing else about this service.
  function items(cfg, answers, chosen, given) {
    given = given || {};
    return chosen.map(function (c) {
      var o = offer(cfg, c.key), it = { key: c.key, persons: c.persons.slice(), subtypes: c.subtypes.map(function (s) { return { id: s.id, persons: s.persons }; }), flags: {} };
      if (o.creditCheck && given.credit) it.flags.credit = given.credit;
      if (it.subtypes.length && it.subtypes.every(function (s) { return s.id === 'later'; })) it.flags.later = true;
      return it;
    });
  }
  // The facts an offer may ever carry (its `fields`), limited to the persons it is for. What is actually passed on is decided on the server, per offer.
  function facts(cfg, answers, key, persons) {
    var o = offer(cfg, key); if (!o) return [];
    return (o.fields || []).map(function (id) {
      var q = question(cfg, id); if (!q || !answered(answers[id])) return null;
      if (q.person && persons.length && persons.indexOf(q.person) === -1) return null;
      return { q: id, label: q.factLabel || q.text, value: say(q, answers[id]) };
    }).filter(Boolean);
  }

  /* ---- what a content file must satisfy ---- */
  function lint(cfg) {
    var errs = [], qs = {}, keys = {};
    cfg.questions.forEach(function (q) {
      if (qs[q.id]) errs.push('duplicate question ' + q.id); qs[q.id] = q;
      var ids = q.options.map(function (o) { return o.id; });
      if (uniq(ids).length !== ids.length) errs.push(q.id + ': duplicate option');
      q.options.forEach(function (o) { if (!o.label || !o.icon) errs.push(q.id + '.' + o.id + ': label or icon missing'); });
      if (q.type === 'count' && (!(q.fields || []).length || !q.fields.some(function (f) { return f.id === q.flag; }) || q.fields.some(function (f) { return !f.label || !f.say || !(f.max > 0); }) || !q.none)) errs.push(q.id + ': incomplete count');
      if (q.multi && !q.free && !q.options.some(function (o) { return o.exclusive; })) errs.push(q.id + ': multi without an exclusive option');
      q.options.forEach(function (o) { (o.conflicts || []).forEach(function (c) { if (ids.indexOf(c) === -1) errs.push(q.id + '.' + o.id + ': conflicts with no option ' + c); }); });
    });
    cfg.offers.forEach(function (o) { if (keys[o.key]) errs.push('duplicate offer ' + o.key); keys[o.key] = o; });
    function refs(c, where) {
      if (!c) return;
      (c.all || c.any || []).forEach(function (x) { refs(x, where); });
      if (c.not) refs(c.not, where);
      if (c.q) { var q = qs[c.q]; if (!q) errs.push(where + ': no question ' + c.q); else (c['in'] || []).forEach(function (v) { if (!q.options.some(function (o) { return o.id === v; })) errs.push(where + ': no option ' + c.q + '.' + v); }); }
    }
    var order = cfg.questions.map(function (q) { return q.id; });
    cfg.questions.forEach(function (q, i) {
      refs(q.showIf, q.id);
      E.condQs(q.showIf, function (id) { if (order.indexOf(id) >= i) errs.push(q.id + ': depends on a later question ' + id); });
      q.options.forEach(function (o) { refs(o.showIf, q.id + '.' + o.id); (o.offers || []).forEach(function (k) { if (!keys[k]) errs.push(q.id + '.' + o.id + ': no offer ' + k); }); });
    });
    cfg.offers.forEach(function (o) {
      if (!(o.matches || []).length) errs.push('offer ' + o.key + ' never comes up');
      (o.matches || []).forEach(function (m) {
        refs(m.when, 'offer ' + o.key); if (m.only) PEOPLE.forEach(function (p) { refs(m.only[p], 'offer ' + o.key); });
        if (m.subtype && !(o.subtypeLabels || {})[m.subtype]) errs.push('offer ' + o.key + ': subtype without a label ' + m.subtype);
      });
      (o.fields || []).forEach(function (f) { if (!qs[f]) errs.push('offer ' + o.key + ': no field ' + f); });
    });
    (cfg.intake || []).forEach(function (q) { if (!(q.offers || []).length) errs.push('after the choice: ' + q.id + ' belongs to no offer'); (q.offers || []).forEach(function (k) { if (!keys[k]) errs.push('after the choice: ' + q.id + ': no offer ' + k); }); });
    return errs;
  }

  return { visible: visible, optionsOf: optionsOf, next: next, progress: progress, prune: prune, validate: validate, evaluate: evaluate, areas: areas, idPersons: idPersons, noneOf: noneOf, clash: clash, intake: intake, intakeOk: intakeOk, items: items, facts: facts, countValue: countValue, counts: counts, say: say, offer: offer, question: question, married: married, lint: lint, PEOPLE: PEOPLE };
});

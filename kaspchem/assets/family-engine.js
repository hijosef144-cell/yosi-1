/*
 * The family route: which questions are asked, which services come up, for whom, and what is still missing after a service was chosen.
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
  var PEOPLE = ['me', 'sp'];

  function arr(v) { return v == null ? [] : [].concat(v); }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  function answered(v) { return v != null && !(Array.isArray(v) && !v.length); }
  function ok(view, key) { return !view || !view.available || view.available[key] === true; }
  function married(answers) { return answers.spouse === 'yes'; }
  function offer(cfg, key) { return cfg.offers.filter(function (o) { return o.key === key; })[0] || null; }
  function question(cfg, id) { return cfg.questions.filter(function (q) { return q.id === id; })[0] || null; }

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
      if (!q.multi) return typeof v === 'string' && has(v);
      return Array.isArray(v) && v.length > 0 && uniq(v).length === v.length && v.every(has) && !(v.length > 1 && v.some(function (id) { return q.options.some(function (o) { return o.id === id && o.exclusive; }); }));
    });
    return fine && vis.every(function (q) { return answered(answers[q.id]); });
  }

  // persons named by an answer ("me" / "sp" / "both"), each kept only when its own condition holds: the classification is per person, never per family
  function personsFrom(value, only, answers) {
    var p = value === 'both' ? PEOPLE.slice() : PEOPLE.indexOf(value) !== -1 ? [value] : [];
    return p.filter(function (x) { return !only || E.check(only[x], answers); });
  }
  // What came up. One entry per offer, in the order of the content: { key, module, persons, subtypes: [{ id, persons }], ask }
  function evaluate(cfg, answers, view) {
    var out = [], waiting = [];
    cfg.offers.forEach(function (o) {
      var subs = [], persons = [], hit = false;
      (o.matches || []).forEach(function (m) {
        if (!E.check(m.when, answers)) return;
        var p = [];
        if (m.personsFrom) { p = personsFrom(answers[m.personsFrom], m.only, answers); if (!p.length) return; }
        hit = true; persons = uniq(persons.concat(p));
        if (m.subtype) subs.push({ id: m.subtype, persons: p });
      });
      if (!hit) return;
      var e = { key: o.key, module: o.module, persons: PEOPLE.filter(function (x) { return persons.indexOf(x) !== -1; }), subtypes: subs, ask: !!o.askWho && (!o.askWhoFor || subs.some(function (s) { return o.askWhoFor.indexOf(s.id) !== -1; })) };   // askWhoFor: only these kinds need the question, the others already name their person
      (ok(view, o.key) ? out : waiting).push(e);
    });
    return { offers: out, waiting: waiting };
  }

  /* ---- after the choice: only what the chosen services need ---- */
  // [{ kind: 'who', offers: [...] }, { kind: 'refundIncome', person }, { kind: 'credit' }]
  function intake(cfg, answers, chosen) {
    var list = [], who = married(answers) ? chosen.filter(function (c) { return c.ask; }) : [];
    if (who.length) list.push({ kind: 'who', offers: who.map(function (c) { return c.key; }) });
    (cfg.intake || []).forEach(function (q) {
      if (q.perSubtype) chosen.forEach(function (c) {
        c.subtypes.filter(function (s) { return s.id === q.perSubtype; }).forEach(function (s) { s.persons.forEach(function (p) { list.push({ kind: q.id, person: p }); }); });
      });
      else if (chosen.some(function (c) { return (q.offers || []).indexOf(c.key) !== -1; })) list.push({ kind: q.id });
    });
    return list;
  }
  function slot(step) { return step.kind + (step.person ? '.' + step.person : ''); }
  function intakeOk(cfg, answers, chosen, given) {
    given = given || {};
    var steps = intake(cfg, answers, chosen), allowed = Object.create(null);
    var fine = steps.every(function (s) {
      var id = slot(s), v = given[id]; allowed[id] = true;
      if (s.kind === 'who') return !!v && typeof v === 'object' && Object.keys(v).every(function (k) { return s.offers.indexOf(k) !== -1; }) && s.offers.every(function (k) {
        return Array.isArray(v[k]) && v[k].length > 0 && uniq(v[k]).length === v[k].length && v[k].every(function (p) { return PEOPLE.indexOf(p) !== -1; });
      });
      var q = cfg.intake.filter(function (x) { return x.id === s.kind; })[0];
      return q.options.some(function (o) { return o.id === v; });
    });
    return fine && Object.keys(given).every(function (k) { return allowed[k]; });
  }
  // The work items of a submission: one per offer. A person who turned out to have been only an employee in the years in question moves to the employees' service; everyone else stays where the accountant decides.
  function items(cfg, answers, chosen, given, view) {
    given = given || {};
    var out = {}, order = [];
    function put(key, persons, sub) {
      if (!out[key]) { out[key] = { key: key, persons: [], subtypes: [], flags: {} }; order.push(key); }
      out[key].persons = PEOPLE.filter(function (p) { return out[key].persons.concat(persons).indexOf(p) !== -1; });
      if (sub && !out[key].subtypes.some(function (s) { return s.id === sub.id; })) out[key].subtypes.push({ id: sub.id, persons: sub.persons });
    }
    chosen.forEach(function (c) {
      var o = offer(cfg, c.key), asked = c.ask ? (married(answers) ? ((given.who || {})[c.key] || []) : ['me']) : [], moved = [];
      c.subtypes.forEach(function (s) {
        var m = (o.matches || []).filter(function (x) { return x.subtype === s.id; })[0] || {}, stay = s.persons;
        if (m.clarify) {
          var go = s.persons.filter(function (p) { return m.clarify.on.indexOf(given[m.clarify.intake + '.' + p]) !== -1 && ok(view, m.clarify.moveTo); });
          if (go.length) { put(m.clarify.moveTo, go); moved = moved.concat(go); }
          stay = s.persons.filter(function (p) { return go.indexOf(p) === -1; });
          if (!stay.length) return;
        }
        put(c.key, stay.concat(asked), { id: s.id, persons: stay.length ? stay : asked });
      });
      if (!c.subtypes.length) put(c.key, c.persons.concat(asked));
    });
    return order.map(function (k) {
      var it = out[k], o = offer(cfg, k);
      if (o.creditCheck && given.credit) { it.flags.credit = given.credit; if (given.credit === 'yes') it.flags.complex = true; }
      (o.matches || []).forEach(function (m) { if (m.clarify) it.persons.forEach(function (p) { var v = given[m.clarify.intake + '.' + p]; if (v) it.flags[m.clarify.intake + '.' + p] = v; }); });
      return it;
    });
  }
  // The facts an offer may ever carry (its `fields`), limited to the persons it is for. What is actually passed on is decided on the server, per offer.
  function facts(cfg, answers, key, persons) {
    var o = offer(cfg, key); if (!o) return [];
    return (o.fields || []).map(function (id) {
      var q = question(cfg, id); if (!q || !answered(answers[id])) return null;
      if (q.person && persons.length && persons.indexOf(q.person) === -1) return null;
      return { q: id, values: arr(answers[id]) };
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
      if (q.multi && !q.options.some(function (o) { return o.exclusive; })) errs.push(q.id + ': multi without an exclusive option');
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
        if (m.clarify && !keys[m.clarify.moveTo]) errs.push('offer ' + o.key + ': moves to an unknown offer');
        if (m.subtype && !(o.subtypeLabels || {})[m.subtype]) errs.push('offer ' + o.key + ': subtype without a label ' + m.subtype);
      });
      (o.fields || []).forEach(function (f) { if (!qs[f]) errs.push('offer ' + o.key + ': no field ' + f); });
    });
    return errs;
  }

  return { visible: visible, optionsOf: optionsOf, next: next, progress: progress, prune: prune, validate: validate, evaluate: evaluate, intake: intake, slot: slot, intakeOk: intakeOk, items: items, facts: facts, offer: offer, question: question, married: married, lint: lint, PEOPLE: PEOPLE };
});

// Adds the SPOUSE MODULE (alternative C3, short form) to a V6 content file, from CONTENT only. The engine is not touched.
//
// What it adds, inside two topics of the V6 file (kept private: docs/research is git-ignored):
//   tax-refunds     questions kind_sp (derived, never asked), events_sp, letters_sp      rule tx-jobs-sp   (the tax-refund check of the spouse)
//   payslip-rights  questions emp_sp (derived, never asked), sen_sp, slip_sp, lines_sp   rule ps-pen-sp    (the employer pension line in the spouse's current payslip)
// Every added question and rule carries `subject: "spouse"`. The route (kaspchem/content/routes.json) adds the ONE profile question that is asked, the fact that derives
// kind_sp / emp_sp from it, the classification, `tune` and `unverified`.
//
// The legal content of the two cards is the content of the approved cards tx-jobs and ps-pen: same conditions on the same facts, same official links, same steps and
// referral text. Only the grammar changes (the spouse is the person), plus one factual sentence on the joint tax file (Tax Authority guide, research 1, section 6.1).
// The payslip questions carry `noGate: true` (the engine's own flag for questions about another person): the topic gate g-payslip is about the RESPONDENT's work and must
// not hide the questions about the spouse's payslip (a self-employed or retired respondent can have an employed spouse).
// Two deliberate narrowings, both in the direction of asking less:
//   - the option "reserve" is not in events_sp (a spouse's reserve service is already asked in the reserve group of the family question), and events_sp is not asked at all when
//     that group already asked whether the spouse worked as an employee (`tax-refunds.kind@spouse` = emp): the group then raises the spouse's tax card by itself
//     (tax-refunds.tx-jobs@spouse), so the spouse never gets two tax cards and is never asked the filing question twice;
//   - slip_sp is asked only of a current employee (the only case where a card depends on it).
//
// Usage: node scripts/add-spouse-module.js [--strip] [path-to-V6-file]      (default file: docs/research/drafts-v6/PUBLISHABLE-v6.draft.json, rewritten in place)
// Idempotent: earlier spouse items (ids ending _sp / -sp) are removed first. Self-employed spouses are NOT part of this module.
// DEEP-ONLY: the spouse items exist for the extended check only (its route derives them from the profile question). In a standalone topic questionnaire they would be asked and fired
// without that context, so every item is marked `deepOnly: true`, and `--strip` writes the file back WITHOUT them (the exact inverse). Any step that publishes the V6 topics
// as standalone questionnaires must run the stripped variant; tests/spouse-module.test.js proves that adding and then stripping returns the original bytes.
// Also usable as a module: require('./add-spouse-module.js') gives { addModule(doc), stripModule(doc) } over a parsed V6 file (both mutate and return the doc).
'use strict';
const fs = require('fs');
const path = require('path');

const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------- the wording ----------
// The questions, answers, finding texts and notes of the module are DRAFT content of the private V6 set and are NOT in this file (the repository is public and the V6 bodies are kept out of it until the owner approves them).
// They are read from docs/research/drafts-v6/spouse-module.texts.json (git-ignored with the rest of docs/research), or from the file named in the environment variable SPOUSE_TEXTS.
// Structure (ids, which options exist, conditions) is derived from the existing V6 questions and rules; only the Hebrew text of the third-person copies comes from that file.
const TEXTS_FILE = process.env.SPOUSE_TEXTS || path.join(__dirname, '..', 'docs', 'research', 'drafts-v6', 'spouse-module.texts.json');
function texts() {
  if (!fs.existsSync(TEXTS_FILE)) throw new Error('the private wording file of the spouse module is not here: ' + TEXTS_FILE + ' (set SPOUSE_TEXTS to its path)');
  return JSON.parse(fs.readFileSync(TEXTS_FILE, 'utf8'));
}
const TAX_EVENTS = ['jobs', 'gap', 'retire', 'family', 'newstat', 'pay']; // the approved list, without "reserve"


// ---------- helpers ----------
// a condition rewritten onto the spouse questions: question ids are mapped, and an option list may be replaced
function mapCond(c, map, optionFix) {
  if (!c) return c;
  if (c.all) return { all: c.all.map((x) => mapCond(x, map, optionFix)) };
  if (c.any) return { any: c.any.map((x) => mapCond(x, map, optionFix)) };
  if (c.not) return { not: mapCond(c.not, map, optionFix) };
  if (c.q && map[c.q]) return { q: map[c.q], in: (optionFix && optionFix[c.q]) || c.in };
  return c;
}
function spouseQuestion(orig, id, spec, map, optionFix, noGate) {
  const c = clone(orig);
  if (noGate) c.noGate = true; // about someone else: the topic gate on the respondent's own status (g-payslip) must not hide it (the engine's own flag for person copies)
  c.id = id; c.subject = 'spouse'; c.deepOnly = true; c.text = spec.text;
  if (spec.help) c.help = spec.help; else delete c.help;
  if (spec.explain) c.explain = spec.explain; else delete c.explain; // never the respondent's explanation on a question about the spouse
  c.options = c.options.filter((o) => spec.optionLabels[o.id] !== undefined).map((o) => Object.assign({}, o, { label: spec.optionLabels[o.id] }));
  c.showIf = mapCond(orig.showIf, map, optionFix);
  if (!c.showIf) delete c.showIf;
  return c;
}

const topicOf = (doc, id) => { const t = doc.topics.find((x) => x.id === id); if (!t) throw new Error('topic not found: ' + id); return t; };
const find = (arr, id, what) => { const o = arr.find((x) => x.id === id); if (!o) throw new Error(what + ' not found: ' + id); return o; };
const isSpouseItem = (o) => o.deepOnly === true && (/_sp$/.test(o.id) || /-sp$/.test(o.id));

// removes every spouse item (idempotent); returns the doc
function stripModule(doc) {
  let removed = 0;
  doc.topics.forEach((t) => {
    const nq = t.questions.length, nr = t.rules.length;
    t.questions = t.questions.filter((q) => !/_sp$/.test(q.id));
    t.rules = t.rules.filter((r) => !/-sp$/.test(r.id));
    removed += (nq - t.questions.length) + (nr - t.rules.length);
  });
  Object.defineProperty(doc, '_removed', { value: removed, enumerable: false, configurable: true });
  return doc;
}

function addModule(doc) {
  const { Q, TX_WHY, TX_STEP, PEN_WHY, PEN_STEP, TX_TITLE, TX_NOTE, PEN_TITLE, PEN_NOTE, TX_PRINT, PEN_PRINT } = texts();
  // the short text of the printed summary: the copy never keeps the original's, which speaks to the respondent
  const printAs = (r, p) => { if (p) r.finding.print = clone(p); else delete r.finding.print; };
  stripModule(doc);
  // ---------- tax-refunds ----------
  {
    const t = topicOf(doc, 'tax-refunds');
    const kind = find(t.questions, 'kind', 'question'), events = find(t.questions, 'events', 'question'), letters = find(t.questions, 'letters', 'question');
    const map = { kind: 'kind_sp', events: 'events_sp', letters: 'letters_sp' };
    const fix = { events: TAX_EVENTS }; // the approved lists minus "reserve"
    const eventsSp = spouseQuestion(events, 'events_sp', Q.events_sp, map, null);
    // the reserve group of the family question asks the spouse's work (kind@spouse) and raises tx-jobs@spouse when the spouse is an employee: then this module stays out
    eventsSp.showIf = { all: [eventsSp.showIf, { not: { q: 'kind@spouse', in: ['emp'] } }] };
    t.questions.push(
      spouseQuestion(kind, 'kind_sp', Q.kind_sp, map, null),
      eventsSp,
      spouseQuestion(letters, 'letters_sp', Q.letters_sp, map, fix));
    const o = find(t.rules, 'tx-jobs', 'rule'), r = clone(o);
    r.id = 'tx-jobs-sp'; r.subject = 'spouse'; r.deepOnly = true; r.when = mapCond(o.when, map, fix);
    r.finding.title = TX_TITLE;
    r.finding.why = TX_WHY; r.finding.step = TX_STEP; printAs(r, TX_PRINT);
    r.adminNote = TX_NOTE;
    delete r.mergedFrom;
    t.rules.push(r);
  }
  // ---------- payslip-rights ----------
  {
    const t = topicOf(doc, 'payslip-rights');
    const emp = find(t.questions, 'emp', 'question'), sen = find(t.questions, 'sen', 'question'), slip = find(t.questions, 'slip', 'question'), lines = find(t.questions, 'lines', 'question');
    const map = { emp: 'emp_sp', sen: 'sen_sp', slip: 'slip_sp', lines: 'lines_sp' };
    const slipSp = spouseQuestion(slip, 'slip_sp', Q.slip_sp, map, { emp: ['now'] }, true); // only a current employee: the only case in which a card depends on it
    t.questions.push(
      spouseQuestion(emp, 'emp_sp', Q.emp_sp, map, null, true),
      spouseQuestion(sen, 'sen_sp', Q.sen_sp, map, null, true),
      slipSp,
      spouseQuestion(lines, 'lines_sp', Q.lines_sp, map, null, true));
    const o = find(t.rules, 'ps-pen', 'rule'), r = clone(o);
    r.id = 'ps-pen-sp'; r.subject = 'spouse'; r.deepOnly = true; r.when = mapCond(o.when, map, null);
    r.finding.title = PEN_TITLE;
    r.finding.why = PEN_WHY; r.finding.step = PEN_STEP; printAs(r, PEN_PRINT);
    r.adminNote = PEN_NOTE;
    t.rules.push(r);
  }
  return doc;
}

module.exports = { addModule, stripModule, isSpouseItem };

if (require.main === module) {
  const ARGS = process.argv.slice(2), STRIP = ARGS.indexOf('--strip') !== -1, POS = ARGS.filter((a) => a !== '--strip');
  const FILE = POS[0] || path.join(__dirname, '..', 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
  const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (STRIP) {
    stripModule(doc); fs.writeFileSync(FILE, JSON.stringify(doc, null, 2));
    console.log('spouse items stripped from ' + FILE + ': ' + doc._removed + ' removed');
  } else {
    addModule(doc); fs.writeFileSync(FILE, JSON.stringify(doc, null, 2));
    const added = doc.topics.reduce((n, t) => n + t.questions.filter(isSpouseItem).length + t.rules.filter(isSpouseItem).length, 0);
    console.log('spouse module written to ' + FILE + ': ' + added + ' items added');
  }
}

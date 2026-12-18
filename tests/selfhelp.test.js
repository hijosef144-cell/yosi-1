'use strict';
// Version 1.0 has no contact form and no personal help: a family that gets a finding must be able to act by itself. These tests pin that:
// every rule of the ten topics carries a next step and an official link, no text promises help from Kaspchem, no text asserts an entitlement,
// the public pages carry no help button or form, and the main site does not link to Kaspchem.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const topics = JSON.parse(read('kaspchem/content/topics.json')).topics;
const routes = JSON.parse(read('kaspchem/content/routes.json')).topics;
const rules = [];
topics.forEach((t) => t.rules.forEach((r) => rules.push({ topic: t.id, id: r.id, f: r.finding })));

// Rules for which no official page exists (the step is then the whole help). Keep this list empty unless the owner approved an exception.
const NO_LINK_ALLOWED = ['hh-bills', 'hh-mobile']; // no government comparison tool for telecom or electricity prices exists; the step alone is the help
const HOST_OK = (h) => h === 'gov.il' || h.endsWith('.gov.il') || h === 'boi.org.il' || h.endsWith('.boi.org.il') || h === 'che.org.il'; // che.org.il: the Council for Higher Education, a statutory body
const strings = (x, out, p) => {
  if (typeof x === 'string') out.push([p, x]);
  else if (Array.isArray(x)) x.forEach((v, i) => strings(v, out, p + '[' + i + ']'));
  else if (x && typeof x === 'object') Object.keys(x).forEach((k) => strings(x[k], out, p + '.' + k));
  return out;
};

test('all 48 rules (the two renewals of 1.1 and the savings and investment questionnaire of 11.12 included): a next step in plain Hebrew and an official https link on a government or Bank of Israel domain, with the date it was checked', () => {
  assert.equal(rules.length, 48);
  const checkLink = (id, o) => {
    assert.ok(o && typeof o === 'object', id + ' official');
    const u = new URL(o.url);
    assert.equal(u.protocol, 'https:', id + ' https');
    assert.ok(HOST_OK(u.hostname), id + ' host ' + u.hostname);
    assert.ok(typeof o.label === 'string' && o.label.length >= 6 && o.label.length <= 110, id + ' label');
    assert.match(o.checked, /^2026-1[12]-\d\d$/, id + ' checked date');
  };
  rules.forEach(({ id, f }) => {
    assert.equal(typeof f.step, 'string', id + ' step');
    // one paragraph per situation (employee / self-employed, illness / work injury, ...), separated by a line break
    const paras = f.step.split(String.fromCharCode(10));
    assert.ok(paras.length <= 3 && f.step.length <= 720, id + ' step size');
    paras.forEach((p) => { assert.ok(p.length >= 25 && p.length <= 300, id + ' paragraph length ' + p.length); assert.match(p, /^[\u0590-\u05ff]/, id + ' paragraph starts with a Hebrew word'); });
    if (NO_LINK_ALLOWED.includes(id)) { assert.ok(!f.official && !f.officialMore, id + ' has no link by decision'); return; }
    checkLink(id, f.official);
    const more = f.officialMore || [];
    assert.ok(Array.isArray(more) && more.length <= 4, id + ' officialMore');
    more.forEach((o) => checkLink(id + ' more', o));
    const labels = [f.official].concat(more).map((o) => o.label); assert.equal(new Set(labels).size, labels.length, id + ' links must have different labels, each saying what it is or who it is for');
  });
});

// Owner list of 3.12 (issue #19): the home page may speak of leaving a request ONLY inside elements of class "when-open", which are hidden unless requests are
// really open (legal approval AND an approved public price with an active provider; see tests/home-owner-list.test.js). Everything else is read as before.
function withoutGatedHome(html) {
  const rest = html.replace(/<(p|span) class="when-open">[\s\S]*?<\/\1>/g, '');
  assert.ok(!rest.includes('class="when-open"'), 'every gated sentence is a closed element');
  assert.match(read('kaspchem/assets/kaspchem.css'), /^\.when-open \{ display: none; \}\r?$/m, 'hidden by default');
  return rest.replace('אנחנו נשמח לשמוע ממך הערות והארות.', '')   // the owner's own words (11.12): an invitation to comment, not an offer of help
    .replace('שלחו לנו מייל, כתבו לנו בחופשיות במה אתם זקוקים לעזרה, ונשמח לסייע לכם בסייעתא דשמיא.', '');   // the owner's own words (14.12, remark 9): a letter to Kaspchem's mailbox, which a person reads
}

test('no text on the public pages promises help, a call back or personal advice from Kaspchem', () => {
  const BAD = /נעזור|נחזור אליכם|נטפל|נסייע|נלווה|נשמח|אשמח|להשאיר פרטים|השארת פרטים|יחזרו אליכם|נציג(ה|י)? (כספכם|שלנו|מטעמנו)|ייעוץ אישי|הכוונה אישית|אני רוצה עזרה/;
  const all = strings(topics, [], 'topics').concat(strings(routes, [], 'routes'));
  all.forEach(([p, s]) => assert.doesNotMatch(s, BAD, p + ': ' + s.slice(0, 80)));
  ['kaspchem/index.html', 'kaspchem/topics.html', 'kaspchem/check.html', 'kaspchem/assets/wizard.js', 'kaspchem/assets/deep.js', 'kaspchem/assets/deep-lanes.js', 'kaspchem/assets/landing.js', 'kaspchem/assets/headline.js'].forEach((f) => {
    assert.doesNotMatch(f.endsWith('wizard.js') ? withoutGatedReferral(read(f)) : /(index|topics)\.html$/.test(f) ? withoutGatedHome(read(f)) : read(f), BAD, f);
  });
});

test('no finding asserts an entitlement or promises a result', () => {
  const BAD = /(מגיע|מגיעים|מגיעות) (לכם|לך)|אתם זכאים|את\/ה זכאי|(?<![֐-׿])(תקבלו|תקבל\/י|בוודאות|מובטח|ללא ספק)/;
  const fields = [];
  rules.forEach(({ id, f }) => { fields.push([id + '.title', f.title], [id + '.why', f.why], [id + '.step', f.step || ''], [id + '.label', (f.official && f.official.label) || '']); });
  strings(routes.find((r) => r.id === 'quick').rules, fields, 'quick');
  fields.forEach(([p, s]) => assert.doesNotMatch(s, BAD, p + ': ' + s));
});

// Since 1.12 (owner's launch brief) the result screen may offer a professional service, but ONLY behind two conditions: the lead gate is open
// (public.legal_approved, after the legal approval) and the topic has a price that an administrator approved AND made public (owner decision of 3.11).
// The rest of the result code still carries no help button, form or call-back wording.
function withoutGatedReferral(src) {
  const cut = (s, from, to) => { const a = s.indexOf(from), b = s.indexOf(to, a); assert.ok(a > 0 && b > a, 'gated block not found: ' + from); return s.slice(0, a) + s.slice(b); };
  const SLOT = "if (referralReady() && outcome === 'found') html += '<div id=\"lead-slot\"></div>';";   // 1.1: `outcome` is res.outcome after findings whose last day passed are left out
  const WIRE = "var cta = document.getElementById('cta'); if (cta) cta.addEventListener('click', openForm);";   // acts only when the gated block put a #cta on the screen
  assert.ok(src.includes(SLOT), 'the form slot is guarded'); assert.ok(src.includes(WIRE));
  return cut(cut(src.replace(SLOT, '').replace(WIRE, ''),'/* ---- the way on from a result', '/* ---- the quick check'), '/* ---------- the request form', '  function countUp');
}
test('the professional option and the form exist only behind the lead gate AND an approved public price for the topic', () => {
  const wiz = read('kaspchem/assets/wizard.js');
  assert.ok(wiz.includes('function leadOpen() { return settings.legal_approved === true; }'));
  assert.ok(wiz.includes('function referralReady() { return !multiOn() && leadOpen() && topicPrices().length > 0; }'));
  // 1.1 item 16: the list of several services is behind the same gate, and behind its own switch (the boolean true only), with offers from the approved and public rows
  assert.ok(wiz.includes('function multiOn() { return leadOpen() && settings.multi_service_enabled === true && !STATION && offered().length > 1 && topicPrices().every(referable); }'));
  assert.ok(wiz.includes('function offered() { return prices.filter(function (p) { return referable(p) && p.topic; }); }'));
  assert.ok(wiz.includes("return prices.filter(function (p) { return p && p.topic === topic.id; });"), "only prices of this topic (the config returns approved AND public rows only)");
  // 12.12 (owner): where no provider is active in the field, a plain request to Kaspchem, behind the same gate and never on the stand
  assert.ok(wiz.includes("function askReady() { return leadOpen() && !STATION && topic.kind !== 'router' && topic.kind !== 'deep' && topicPrices().length === 0; }"));
  assert.ok(wiz.includes('if (!leadOpen() || STATION || !before || ids.some('), 'the extended check: the same gate, never on the stand');
  assert.equal(wiz.split('leadOpen()').length - 1, 6, 'the gate is tested in five places (referralReady, multiOn, askReady, offerAsk and the offer of help written on an answer), besides its definition');
  // 1.1: "... and help me get it" is written on an answer only when the gate is open AND there is an approved public price for the subject; never at the stand
  assert.ok(wiz.includes('if (!o.helpLabel || STATION || !leadOpen()) return o.label;'));
  assert.ok(wiz.includes('return prices.some(function (p) { return p && subjects.indexOf(p.topic) !== -1; }) ? o.helpLabel : o.label;'));
  assert.equal(wiz.split('pathsHtml()').length - 1, 2, 'the block is rendered in one place only, besides its definition');
  assert.ok(!wiz.includes('c-mkt') && !/consentMarketing/.test(wiz), 'no marketing consent box and nothing sent for marketing');
});

test('the result screens and the landing page have no help button, contact form or call-back wording', () => {
  const wiz = withoutGatedReferral(read('kaspchem/assets/wizard.js')) + read('kaspchem/assets/deep.js') + read('kaspchem/assets/deep-lanes.js');
  ['id="cta"', 'lead-slot', '/api/kaspchem/lead', 'openForm', 'c-contact', 'f-phone'].forEach((s) => assert.ok(!wiz.includes(s), 'still in the result code: ' + s));
  const home = withoutGatedHome(read('kaspchem/index.html'));
  assert.ok(!home.includes('נחזור'), 'landing page promises a call back');
  assert.ok(!/שם וטלפון/.test(home), 'landing page asks for name and phone');
});

test('the main site home page points to Kaspchem only through the two approved lines (owner, 15.12-16.12, SEO-2 / ה7): no nav item or entry card', () => {
  const full = read('index.html');
  assert.deepEqual([...full.matchAll(/href="([^"]*kaspchem[^"]*)"/gi)].map((m) => m[1]), ['https://kaspchem.com/kaspchem/about', 'https://kaspchem.com/'], 'only the card in "מי אני?" and the footer line link to Kaspchem');
  const home = full.replace(/<a href="https:\/\/kaspchem\.com\/(?:kaspchem\/about)?"[^>]*>כספכם – ארגון חסד<\/a>/g, '');
  // the temporary invite redirect that production already has (kc-invite-redirect, a script and not a link) may stay; links, nav items and cards may not
  assert.ok(!/href="[^"]*kaspchem/i.test(home), 'index.html links to kaspchem');
  assert.ok(!/kc-cta/.test(home), 'index.html has the Kaspchem entry card'); assert.equal((home.match(/kc-identity-shim/g) || []).length, 1, 'exactly one Identity link handler (owner approved, 4.11.2026)'); assert.ok(!home.includes('kc-invite-redirect'), 'the temporary invite redirect must be gone');
  const map = fs.existsSync(path.join(root, 'sitemap.xml')) ? read('sitemap.xml') : '';
  assert.ok(!/kaspchem/i.test(map), 'sitemap.xml lists kaspchem');
});

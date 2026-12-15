'use strict';
// Station mode (the stand): the parts that can be proven without a browser. The behavior on a screen (wipe, idle warning, shield, print) is in tests/e2e/station.spec.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const S = require('../kaspchem/assets/station.js');
const E = require('../kaspchem/assets/engine.js');
const qrcode = require('../kaspchem/assets/vendor/qrcode-generator.js');
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const SKIP_V6 = fs.existsSync(V6F) ? false : 'V6 draft not available in this checkout (the private research folder is not linked)';
const ROUTE = require('../kaspchem/content/routes.json').topics.find((t) => t.kind === 'deep');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('the sheet number is random-looking, has a fixed shape, and uses no look-alike characters', () => {
  const a = S.sheetNo([0, 1, 2, 3]), b = S.sheetNo([250, 251, 252, 253]);
  assert.match(a, /^K-[A-Z2-9]{4}$/); assert.match(b, /^K-[A-Z2-9]{4}$/);
  assert.doesNotMatch(a + b, /[0O1IL]/, 'no 0/O/1/I/L: easy to misread on paper');
});

test('the date on the sheet is written the Israeli way', () => { assert.equal(S.heDate(new Date(2026, 11, 6)), '06.12.2026'); });

test('the QR is switched OFF on the stand (owner decision: basic phones); the dormant support still builds a clean code for later', () => {
  assert.equal(S.FEATURES.qr, false);
  const svg = S.qrSvg(qrcode, 'https://kaspchem.com/kaspchem/check/deep', 'קוד');
  assert.match(svg, /^<svg [^>]*viewBox="-3 -3 \d+ \d+"/);
  assert.equal((svg.match(/<path /g) || []).length, 1);
  assert.doesNotMatch(svg, /style=|<script|onload|href=/i);
  assert.ok(svg.length > 800, 'a real matrix, not an empty shape');
  const again = S.qrSvg(qrcode, 'https://kaspchem.com/kaspchem/check/deep', 'קוד');
  assert.equal(svg, again, 'the same address always gives the same code');
  assert.notEqual(svg, S.qrSvg(qrcode, 'https://kaspchem.com/kaspchem/check/quick', 'קוד'));
});

test('the sheet: title, date, number, disclaimer, grouped findings with official address, a tick box each, next steps, QR and footer; text is escaped', () => {
  const html = S.sheetHtml({
    date: '06.12.2026', no: 'K-7QX4', withWhy: true,
    groups: [{ name: 'ביטוחים ופנסיה', items: [{ kind: 'full', title: 'כדאי <b>לבדוק</b> דמי ניהול', why: ['למה אחת'], step: ['צעד אחד', 'צעד שני'], url: 'https://harb.cma.gov.il/' }, { kind: 'private' }] }, { name: 'ריק', items: [] }],
    qr: { svg: '<svg class="kst-qrsvg"></svg>', url: 'https://kaspchem.com/kaspchem/check/deep' }
  });
  assert.match(html, /id="kst-sheet"/); assert.match(html, /06\.12\.2026/); assert.match(html, /K-7QX4/);
  assert.ok(html.includes(S.T.sheetTitle) && html.includes(S.T.sheetDisc) && html.includes(S.T.sheetFoot));
  assert.ok(html.includes('&lt;b&gt;לבדוק&lt;/b&gt;'), 'the title is escaped');
  assert.equal((html.match(/kst-sh-box/g) || []).length, 1, 'one tick box, for the one full finding');
  assert.ok(html.includes('harb.cma.gov.il')); assert.equal((html.match(/<h2>/g) || []).length, 1, 'one card, headed by its title; the empty group prints nothing');
  assert.ok(html.includes(S.T.sheetFirst) && !html.includes(S.T.sheetRest), 'one finding: no second page');
  assert.ok(!html.includes('ריק'), 'the name of an empty group is not printed');
  // the owner's sheet of 7.12: the official logo on a drawn dark band, the number of topics, the preliminary wording and the signature
  assert.match(html, /<svg class="kst-sh-band"[^>]*><rect[^>]*fill="#0e3b41"/); assert.ok(html.includes('src="/kaspchem/assets/brand/03-transparent.png"'));
  assert.match(html, /<p class="kst-sh-count"><b>1<\/b>/); assert.ok(html.includes('כספכם – אל תוותרו על שלכם.') && html.includes('kaspchem.com'));
  assert.ok(html.includes(S.T.sheetDo) && html.includes('למה אחת') && html.includes('צעד אחד'));
  assert.doesNotMatch(html, /assets\/logos\/|<button|<a /, 'no logo of a public body, no buttons or links of the web page');
  assert.ok(html.includes('kst-sh-priv') && html.includes(S.T.sheetPrivItem));
  assert.ok(html.includes('kst-qrsvg') && html.includes(S.T.sheetNext2));
  const noQr = S.sheetHtml({ date: 'x', no: 'K-AAAA', groups: [], qr: null });
  assert.doesNotMatch(noQr, /kst-qrsvg/); assert.ok(!noQr.includes(S.T.sheetNext2), 'no QR, no sentence about scanning it');
});

test('without a short text of its own, a finding is printed with one sentence of explanation, and an address that can be typed (the site, and what to look for on it)', () => {
  const m = { date: 'x', no: 'K-AAAA', groups: [{ name: 'g', items: [{ kind: 'full', title: 'T1', why: ['LONGWHY'], step: ['S1'], url: 'https://boi.org.il/information/very/long/path/', label: 'קו המשווה להלוואות (בנק ישראל)' }] }], qr: null };
  const short = S.sheetHtml(m); assert.match(short, /LONGWHY/); assert.match(short, /S1/);   // every card says in a sentence why it came up, and what to do
  assert.match(S.sheetHtml({ date: 'x', no: 'K-AAAA', qr: null, groups: [{ name: 'g', items: [{ kind: 'full', title: 'T', why: ['משפט ראשון. משפט שני.'], step: [], url: '' }] }] }), /<p class="kst-sh-why">משפט ראשון\.<\/p>/);
  // 1.1: only the first sentence of every line of the next step, and the address without its prefix
  assert.deepEqual(S.firstSentences(['שכירים: בדקו באתר. אחר כך הגישו.\nעצמאים: בדקו דוח שנתי (טופס 1301). ועוד משפט.', 'בלי נקודה']), ['שכירים: בדקו באתר.', 'עצמאים: בדקו דוח שנתי (טופס 1301).', 'בלי נקודה']);
  assert.equal(S.where('https://www.btl.gov.il/benefits/Pages/%D7%90.aspx', 'דמי לידה: תנאי הזכאות (ביטוח לאומי)'), 'btl.gov.il · לחפש ״דמי לידה: תנאי הזכאות״');
  assert.equal(S.where('https://www.nevo.co.il/law_html/law00/70305.htm', 'חוק'), '', 'a page of law text is no address for a family');
  assert.equal(S.where('https://www.btl.gov.il/Laws1/00_0082_000000.pdf', 'חוק'), '', 'nor is a document');
  assert.equal(S.where('kaspchem.com/kaspchem/check/mortgage', 'משכנתאות'), 'kaspchem.com · בוחרים ״משכנתאות״', 'the quick check sends to our own site');
  assert.ok(short.includes('<bdi dir="ltr">boi.org.il</bdi> · לחפש ״קו המשווה להלוואות״') && !short.includes('very/long/path'), 'no long address on paper');
  const aside = 'במצבים כאלה (' + 'עבודה אצל כמה מעסיקים, '.repeat(3) + 'ועוד) המס שנוכה לא תמיד תואם את המצב בפועל, ולכן כדאי לבדוק את זה מול רשות המסים לפני שמוותרים על החזר.';
  assert.equal(S.brief(aside + ' משפט שני.'), 'במצבים כאלה המס שנוכה לא תמיד תואם את המצב בפועל, ולכן כדאי לבדוק את זה מול רשות המסים לפני שמוותרים על החזר.');
  assert.equal(S.shownUrl('https://x/%E0%A4%A'), 'https://x/%E0%A4%A', 'a broken code is left as it is');
});

test('the short text of the content: it replaces the screen text, a folded card joins its rules, and a title is written as a line of a list', () => {
  const one = S.paper({ title: 'כדאי לבדוק דבר', why: ['ארוך'], step: ['ארוך'], url: 'https://x.gov.il/a', print: [{ why: 'קצר', do: 'עושים', at: 'gov.il · לחפש ״א״' }] });
  assert.deepEqual(one, { title: 'לבדוק דבר', why: 'קצר', act: ['עושים'], at: 'gov.il · לחפש ״א״' });
  const two = S.paper({ title: 'כדאי לבדוק מענק', print: [{ why: 'לשנת א.', do: 'מגישים.', at: 'gov.il' }, { why: 'לשנת ב.', do: 'מגישים.', at: 'gov.il' }] });
  assert.deepEqual(two, { title: 'לבדוק מענק', why: 'לשנת א. לשנת ב.', act: ['מגישים.'], at: 'gov.il' });
  assert.equal(S.paper({ title: 'T', why: ['מן המסך.'], step: ['צעד.'], url: '', print: [{ why: 'a', do: 'b', at: 'c' }, null] }).why, 'מן המסך.', 'a card whose rules do not all have one keeps the screen text');
  assert.equal(S.paper({ title: 'כדאי לבדוק', print: [{ title: 'כותרת קצרה', why: 'a', do: 'b', at: 'c' }] }).title, 'כותרת קצרה');
});

test('the order of the screen is kept: five findings with room on the first page, the others after them, and no steps there when they are very many', () => {
  const sheet = (n) => S.sheetHtml({ date: 'x', no: 'K-AAAA', qr: null, groups: Array.from({ length: n }, (_, i) => ({ name: 'תחום', items: [{ kind: 'full', title: 'ממצא ' + i, why: ['למה ' + i + '.'], step: ['צעד ' + i + '.'], url: '' }] })) });
  const seven = sheet(7);
  assert.ok(seven.includes(S.T.sheetRest) && seven.indexOf('ממצא 4') < seven.indexOf(S.T.sheetRest) && seven.indexOf('ממצא 5') > seven.indexOf(S.T.sheetRest));
  assert.equal((seven.match(/kst-sh-why/g) || []).length, 5, 'the explanation is on the first page only');
  assert.ok(seven.includes('צעד 6.'));
  assert.ok(!sheet(21).includes('צעד 20.') && sheet(21).includes('ממצא 20'), 'very many: the others keep title and address, in letters of the same size');
  assert.doesNotMatch(sheet(21), /kst-many|kst-few/);
});

test('on the private V6 content: every active finding has its short text, and no text of the pension check sends to Har HaKesef for deposits', { skip: SKIP_V6 }, () => {
  const V6 = JSON.parse(fs.readFileSync(V6F, 'utf8')).topics;
  V6.forEach((t) => t.rules.filter((r) => r.status !== 'inactive').forEach((r) => {
    const p = r.finding.print;
    assert.ok(p && p.why && p.do && p.at, r.id + ' has a short text');
    assert.ok(p.why.length <= 100 && p.do.length <= 110 && p.at.length <= 70, r.id + ' is short: ' + [p.why.length, p.do.length, p.at.length].join('/'));
    assert.doesNotMatch(JSON.stringify(p), /https?:|\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+/, r.id + ' has no long address');
  }));
  const pay = V6.find((t) => t.id === 'payslip-rights');
  pay.rules.concat([{ id: 'messages', finding: { step: JSON.stringify(pay.messages) } }]).forEach((r) => assert.doesNotMatch((r.finding.step || '') + ((r.finding.print || {}).do || ''), /\(או ב(ה)?הר הכסף\)|ובהר הכסף/, r.id));
});

test('a private item prints no title, no reason and no address', () => {
  const html = S.sheetHtml({ date: 'x', no: 'K-AAAA', groups: [{ name: 'ביטוח לאומי', items: [{ kind: 'private', title: 'סודי', why: ['סיבה'], step: ['צעד'], url: 'https://secret.example/' }] }], qr: null });
  assert.doesNotMatch(html, /סודי|סיבה|צעד|secret\.example/);
});

test('norm: one flat shape for a single rule and for a folded card; only an https official address is kept', () => {
  const single = S.norm({ id: 'a.b', topicId: 'a', title: 'T', why: 'W', step: 'S', official: { url: 'https://x.gov.il/', label: 'L' } });
  assert.deepEqual(single.why, ['W']); assert.deepEqual(single.step, ['S']); assert.equal(single.url, 'https://x.gov.il/');
  const folded = S.norm({ id: 'g', title: 'G', parts: [{ id: 'g1', topicId: 't', why: 'W1', step: 'S1', official: { url: 'https://y.gov.il/' } }, { id: 'g2', why: 'W2' }] });
  assert.deepEqual(folded.why, ['W1', 'W2']); assert.deepEqual(folded.step, ['S1']); assert.equal(folded.url, 'https://y.gov.il/'); assert.equal(folded.topicId, 't');
  assert.equal(S.norm({ id: 'c', title: 'T', official: { url: 'http://insecure.example/' } }).url, '', 'no address that is not https');
});

test('a finding is personal when its rule depends on a sensitive question; an unknown rule is treated as personal; a finding about another person is personal', () => {
  const cfg = { questions: [{ id: 'q.s', sensitive: true }, { id: 'q.p' }], rules: [{ id: 'r.s', when: { all: [{ q: 'q.p', in: ['x'] }, { q: 'q.s', in: ['y'] }] } }, { id: 'r.p', when: { q: 'q.p', in: ['x'] } }, { id: 'r.m#2', when: { any: [{ q: 'q.s', in: ['y'] }] } }] };
  assert.equal(S.ruleSensitive(cfg, 'r.s'), true); assert.equal(S.ruleSensitive(cfg, 'r.p'), false);
  assert.equal(S.ruleSensitive(cfg, 'r.m#2'), true, 'a copy for one person'); assert.equal(S.ruleSensitive(cfg, 'r.missing'), true);
  assert.equal(S.cardSensitive(cfg, { id: 'r.p' }), false); assert.equal(S.cardSensitive(cfg, { id: 'r.p', subject: 'spouse' }), true);
  assert.equal(S.cardSensitive(cfg, { id: 'f', parts: [{ id: 'r.p' }, { id: 'r.s' }] }), true, 'one personal part makes the folded card personal');
});

test('on the real V6 deep check: every sensitive question is covered, and personal findings exist on real paths', { skip: SKIP_V6 }, () => {
  const V6 = JSON.parse(fs.readFileSync(V6F, 'utf8')).topics;
  const cfg = E.buildDeep(ROUTE, V6);
  assert.ok(cfg.questions.filter((q) => q.sensitive).length >= 15);
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let sens = 0, plain = 0;
  for (let run = 0; run < 40; run++) {
    const answers = {};
    for (let i = 0; i < 120; i++) { const q = E.deepNext(cfg, answers); if (!q) break; const ops = q.options.filter((o) => !o.unknown); const p = ops[Math.floor(rnd() * ops.length)]; answers[q.id] = q.multi ? [(ops.filter((o) => !o.exclusive)[0] || p).id] : p.id; }
    E.evaluateDeep(cfg, answers).highCards.forEach((c) => { if (S.cardSensitive(cfg, c)) sens++; else plain++; });
  }
  assert.ok(sens > 0 && plain > 0, 'both kinds appear: ' + sens + ' personal, ' + plain + ' ordinary');
});

test('no QR code and no phone step on the stand: nothing on the start screen, the result tools or the printed sheet mentions one (and no e-mail or hand-over is offered yet)', () => {
  const st = read('kaspchem/assets/station.js'), start = read('kaspchem/assets/station-start.js'), html = read('kaspchem/station.html');
  const code = (src) => src.slice(src.indexOf('*/') + 2); // the explanatory header comment may say "no QR"
  assert.doesNotMatch(code(start) + html, /qr|QR|סורק|בטלפון|kst-phone/i, 'the start screen has no QR or phone step');
  assert.ok(st.includes('var FEATURES = { qr: false };'), 'the switch is off');
  assert.ok(st.includes("(FEATURES.qr ? '<button"), 'the QR button exists only behind the switch');
  assert.ok(st.includes('if (FEATURES.qr) loadQr(build); else build();'), 'the library is loaded only behind the switch');
  assert.doesNotMatch(S.T.toolsP + S.T.sheetNext1 + S.T.sheetFoot, /QR|קוד|סרקו|בטלפון/, 'the wording always shown has no QR or phone step');
  assert.doesNotMatch(code(st) + code(start), /mailto:|sendMail|[/]api[/]kaspchem[/](lead|request|email)/i, 'no e-mail or hand-over is wired in');
});

test('privacy: the station scripts send nothing anywhere (no POST, no beacon, no socket, no analytics); the start screen reads only the public configuration', () => {
  const st = read('kaspchem/assets/station.js'), start = read('kaspchem/assets/station-start.js');
  for (const [name, src] of [['station.js', st], ['station-start.js', start]]) {
    assert.doesNotMatch(src, /XMLHttpRequest|sendBeacon|WebSocket|EventSource|\.postMessage|document\.cookie|indexedDB/, name + ' does not talk to anything');
    assert.doesNotMatch(src, /method\s*:\s*['"]POST|localStorage\.setItem|sessionStorage\.setItem/, name + ' sends and stores nothing');
  }
  assert.doesNotMatch(st, /\bfetch\s*\(/, 'station.js makes no request of its own (it only loads its own style and the QR script)');
  assert.deepEqual([...start.matchAll(/fetch\(\s*'([^']+)'/g)].map((m) => m[1]), ['/api/kaspchem/family/content', '/api/kaspchem/config'], 'two public reads: is the full check open, and the configuration');
  assert.doesNotMatch(st + start, /https?:\/\/(?!www\.w3\.org)[a-z0-9.-]+\.[a-z]{2,}/i, 'no outside address is written in the scripts');
});

test('the vendored QR library keeps its licence header (MIT) and the site never loads it from outside', () => {
  const lib = read('kaspchem/assets/vendor/qrcode-generator.js');
  assert.match(lib.slice(0, 600), /Licensed under the MIT license/); assert.match(lib.slice(0, 600), /Kazuhiko Arase/);
  for (const f of ['kaspchem/station.html', 'kaspchem/check.html']) assert.doesNotMatch(read(f), /src="https?:\/\//, f + ' loads no outside script');
});

test('the wizard loads station mode only when the address asks for it (and the normal pages stay as before)', () => {
  const w = read('kaspchem/assets/wizard.js').replace(/\r\n/g, '\n');
  assert.match(w, /var STATION = \/\(\?:\^\|\[\?&\]\)station=1\(\?:&\|\$\)\/\.test\(location\.search\)/);
  assert.match(w, /if \(!STATION \|\| stationOn\) return next\(\);/);
  assert.doesNotMatch(read('kaspchem/check.html'), /station/i, 'check.html is untouched: the script comes only from wizard.js on request');
});

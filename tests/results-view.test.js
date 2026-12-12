'use strict';
// The cards of a result screen (1.1, item 14), proven in node: dates, order, steps, links. The screen itself is in tests/e2e.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const R = require('../kaspchem/assets/results-view.js');
const E = require('../kaspchem/assets/engine.js');
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const SKIP_V6 = fs.existsSync(V6F) ? false : 'V6 draft not available in this checkout (the private research folder is not linked)';
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const f = (id, o) => Object.assign({ id, title: id }, o);
const rules = (map) => Object.keys(map).map((id) => ({ id, finding: { title: id, until: map[id] } }));
const ids = (cards) => cards.map((c) => (c.parts ? c.parts.map((p) => p.id).join('+') : c.id));

test('today is the date in Israel, whatever the device is set to', () => {
  assert.equal(R.today(new Date('2026-12-31T21:30:00Z')), '2026-12-31', '23:30 in Israel is still the last day');
  assert.equal(R.today(new Date('2026-12-31T22:30:00Z')), '2027-01-01', 'after midnight in Israel the day is over');
});

test('a finding whose last day passed is not shown; on the last day itself it is; the date comes from the rule that produced the finding', () => {
  const cards = [f('a'), f('b'), f('c')], r = rules({ a: '2026-12-31', b: '2027-12-31' });
  assert.deepEqual(ids(R.current(cards, '2026-12-31', r)), ['a', 'b', 'c']);
  assert.deepEqual(ids(R.current(cards, '2027-01-01', r)), ['b', 'c']);
  assert.deepEqual(ids(R.current(cards, '2028-01-01', r)), ['c']);
  assert.equal(cards[0].until, undefined, 'the engine result is not changed');
  assert.equal(R.current(cards, '2026-12-01', r)[0].until, '2026-12-31');
  assert.deepEqual(ids(R.current([f('d', { until: 'soon' })], '2099-01-01', rules({ d: 'soon' }))), ['d'], 'only a real date counts');
});

test('a card of several years keeps only the years that are still open, and leaves when none is', () => {
  const folded = { group: 'g', title: 'G', parts: [f('y24'), f('y25')] }, r = rules({ y24: '2026-12-31', y25: '2027-12-31' });
  assert.deepEqual(ids(R.current([folded], '2026-06-01', r)), ['y24+y25']);
  assert.deepEqual(ids(R.current([folded], '2027-01-01', r)), ['y25']);
  assert.deepEqual(R.current([folded], '2028-01-01', r), []);
  assert.equal(folded.parts.length, 2);
});

test('where to start: the nearest last day first, then what is filed as a claim, then the rest, each in the engine\'s order', () => {
  const cards = [f('plain1'), f('claim1'), f('late', { until: '2027-12-31' }), f('plain2'), f('soon', { until: '2026-12-31' }), f('claim2')];
  const out = R.order(cards, (c) => /^claim/.test(c.id));
  assert.deepEqual(ids(out), ['soon', 'late', 'claim1', 'claim2', 'plain1', 'plain2']);
  assert.equal(R.withDate(cards), 2);
  assert.equal(R.nearest({ parts: [f('a', { until: '2027-12-31' }), f('b', { until: '2026-12-31' })] }), '2026-12-31');
});

test('what to do: sentences become numbered steps, lines become one line per situation, one sentence stays a sentence; text is escaped', () => {
  assert.match(R.stepsHtml('אוספים תלושים. בודקים באתר. מגישים.'), /^<ol class="rs-steps">(<li>[^<]+<\/li>){3}<\/ol>$/);
  assert.match(R.stepsHtml('שכירים: מבקשים טופס.\nעצמאים: פונים לרואה חשבון.'), /^<ul class="rs-lines"><li><b>שכירים:<\/b> /);
  assert.match(R.stepsHtml('בודקים באתר בגיל 6.5 את הזכאות.'), /^<p class="rs-step">/, 'a number with a point is not the end of a sentence');
  assert.doesNotMatch(R.stepsHtml('<img src=x onerror=alert(1)>'), /<img/);
  assert.equal(R.stepsHtml(''), '');
});

test('links: only https, each address once, a button that names the body; the long label sits in the folded details', () => {
  const official = { url: 'https://www.gov.il/a', label: 'טופס 101 (רשות המסים)', checked: '2026-11-01' };
  const links = R.linksOf([{ official }, { official, officialMore: [{ url: 'http://insecure.example', label: 'x' }, { url: 'javascript:alert(1)', label: 'y' }] }]);
  assert.equal(links.length, 1);
  assert.match(R.goHtml(links), />לבדיקה באתר רשות המסים<\/a>/);
  assert.match(R.goHtml([{ url: 'https://www.gov.il/b', label: 'עמוד' }]), />לבדיקה באתר הרשמי<\/a>/);
  const more = R.moreHtml(links, 'אפשר לבד.');
  assert.match(more, /<summary>עוד פרטים וטפסים<\/summary>/);
  assert.match(more, /טופס 101 \(רשות המסים\).*הקישור נבדק 01\.11\.2026/);
});

test('the open card is short: the last day, why it came up, the steps, ONE button; the long explanation, the other pages and who can help are folded', () => {
  const a = { url: 'https://www.gov.il/a', label: 'א (רשות המסים)' }, b = { url: 'https://www.gov.il/b', label: 'ב' };
  const card = f('x', { why: 'הסבר ארוך. '.repeat(40), step: 'אוספים. בודקים.', official: a, officialMore: [b], refer: 'אפשר לבד.', until: '2026-12-31' });
  const h = R.bodyHtml(card, { because: '<div class="dp-because">B</div>' });
  const open = h.slice(0, h.indexOf('<details class="rs-more">')), more = h.slice(h.indexOf('<details class="rs-more">'));
  assert.match(open, /מועד אחרון:<\/b> 31\.12\.2026/);
  assert.equal(open.split('class="go-official"').length - 1, 1);
  assert.doesNotMatch(open, /rs-why/);
  assert.match(more, /איך זה עובד.*rs-why.*gov\.il\/a.*gov\.il\/b.*מי יכול לעזור/);
  const short = R.bodyHtml(f('y', { why: 'משפט קצר.', step: 'בודקים.' }));
  assert.ok(short.indexOf('rs-why') >= 0 && short.indexOf('rs-more') < 0, 'a short explanation stays open, with nothing to fold');
});

test('a card is closed unless asked; the words for the rest and for missing answers', () => {
  assert.doesNotMatch(R.cardHtml({ title: 'T', body: 'B' }), /<details class="rs-det" open>/);
  assert.match(R.cardHtml({ title: 'T', open: true, body: 'B' }), /<details class="rs-det" open>/);
  assert.equal(R.moreLabel(1), 'עוד נושא אחד'); assert.equal(R.moreLabel(3), 'עוד 3 נושאים');
  assert.equal(R.missingCount(1), 'חסרה תשובה אחת'); assert.equal(R.missingCount(4), 'חסרות 4 תשובות');
});

test('the view module touches nothing but the markup it returns', () => {
  const src = read('kaspchem/assets/results-view.js');
  assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.|https?:\/\/[a-z]/);
});

test('on the V6 package: the two work-grant findings carry their last day, and both leave the result after it', { skip: SKIP_V6 }, () => {
  const topics = JSON.parse(fs.readFileSync(V6F, 'utf8')).topics, tax = topics.find((t) => (t.rules || []).some((r) => r.id === 'tx-grant-2024'));
  const mine = tax.rules.filter((r) => /^tx-grant-202[45]$/.test(r.id));
  assert.deepEqual(mine.map((r) => r.finding.until), ['2026-12-31', '2027-12-31']);
  const cards = mine.map((r) => ({ id: r.id, title: r.finding.title }));
  assert.equal(R.current(cards, '2026-12-31', tax.rules).length, 2);
  assert.deepEqual(ids(R.current(cards, '2027-01-01', tax.rules)), ['tx-grant-2025']);
  assert.equal(R.current(cards, '2028-01-01', tax.rules).length, 0);
  // the engine hands the rule id through, which is what the date is found by
  const deep = E.buildDeep(require('../kaspchem/content/routes.json').topics.find((t) => t.kind === 'deep'), topics);
  assert.ok(deep.rules.some((r) => r.localId === 'tx-grant-2024' && r.finding.until === '2026-12-31'), 'the date survives into the extended check');
});

test('item 13: the check lens exists only for the two public bodies, says Kaspchem is not part of them, and uses no official emblem', () => {
  assert.equal(R.badge('mortgage', ''), ''); assert.equal(R.badge(null, ''), ''); assert.equal(R.badge('deep', ''), '');
  const tax = R.badge('tax-refunds'), ni = R.badge('national-insurance');
  assert.ok(tax.includes('עוזרים לך לבדוק זכויות מול רשות המסים') && tax.includes('כספכם אינו חלק מרשות המסים ואינו פועל מטעמה.'));
  assert.ok(ni.includes('עוזרים לך לבדוק זכויות מול ביטוח לאומי') && ni.includes('כספכם אינו חלק מביטוח לאומי ואינו פועל מטעמו.'));
  for (const h of [tax, ni]) { assert.ok(h.includes('את הפעולה מול הגוף עושים בעצמך, באתר הרשמי.')); assert.equal(h.split('<img ').length - 1, 1, 'one logo, the body\'s own'); assert.match(h, /alt=""/); }
  assert.ok(tax.includes('/kaspchem/assets/logos/tax-authority.png') && ni.includes('/kaspchem/assets/logos/btl.png'));
});

test('an official logo goes only with the address of that site, and its file is there', () => {
  const of = (url, label) => R.logoOf({ url, label: label || '' });
  assert.equal(of('https://www.btl.gov.il/benefits/children/Pages/default.aspx'), 'btl');
  assert.equal(of('https://harb.cma.gov.il/'), 'har-habituach');
  assert.match(R.bodyHtml({ id: 'x', step: 'בדקו.', official: { url: 'https://harb.cma.gov.il/', label: 'כל הפוליסות (רשות שוק ההון)' } }), /לבדיקה באתר הר הביטוח<\/a>/);
  assert.equal(of('https://www.misim.gov.il/gmtrumot/startPage1.aspx'), 'tax-authority');
  assert.equal(of('https://www.gov.il/he/service/itc135'), 'tax-authority');
  assert.equal(of('https://www.gov.il/he/service/tax-credit', 'מחשבון (רשות המסים)'), 'tax-authority');
  assert.equal(of('https://www.gov.il/he/service/assistance-rent-or-public-housing', 'בקשה לסיוע (משרד הבינוי והשיכון)'), 'housing');
  assert.equal(of('https://www.gov.il/he/pages/tax', 'הנחות בארנונה (משרד הפנים)'), 'gov-il');
  for (const url of ['https://boi.org.il/x', 'https://itur.mof.gov.il/home/bank', 'https://www.taasuka.gov.il/', 'https://btl.gov.il.evil.example/', 'https://example.com/he/service/itc135', 'http://www.btl.gov.il/']) assert.equal(of(url, 'x (רשות המסים)'), '', url);
  const fs = require('node:fs'), path = require('node:path');
  for (const n of ['btl', 'tax-authority', 'housing', 'gov-il', 'har-habituach']) assert.ok(fs.existsSync(path.join(__dirname, '..', 'kaspchem/assets/logos', n + '.png')), n);
});

test('a button says what it opens: a private site with a law or a guide is never called official, and a note in a label is never read as a body', () => {
  const text = (url, label) => R.goText({ url, label: label || '' });
  assert.equal(text('https://www.nevo.co.il/law_html/law00/71689.htm', 'חוק הגנת השכר (נוסח באתר נבו)'), 'לנוסח החוק (אתר נבו)');
  assert.equal(text('https://www.nevo.co.il/x', 'תקנות (נבו)'), 'לנוסח החוק (אתר נבו)');
  assert.equal(text('https://taxes2025.mag.calltext.co.il/pages/65', 'מדריך'), 'למדריך של רשות המסים');
  assert.equal(text('https://www.gov.il/he/service/itc135', 'בקשה (טופס 135)'), 'לבדיקה באתר הרשמי');
  assert.equal(text('https://www.boi.org.il/x', 'מחזור משכנתה (הודעה לעיתונות, 2023)'), 'לבדיקה באתר בנק ישראל');
  assert.equal(text('https://www.btl.gov.il/x', 'תלוש (חובת תלוש ותוכנו)'), 'לבדיקה באתר ביטוח לאומי');
  assert.equal(text('https://hit.cma.gov.il/', 'מחשבון (רשות שוק ההון, בהרצה)'), 'לבדיקה באתר רשות שוק ההון');
  assert.equal(text('https://www.jerusalem.muni.il/x', 'נכס ריק'), 'לבדיקה באתר העירייה');
  assert.equal(text('https://example.com/x', 'עמוד'), 'לעמוד המקור');
  assert.equal(R.authorityOf('טופס 101 (טופס 135)'), '');
});

test('on the V6 package: every button of a finding names a body, the law or the guide', { skip: SKIP_V6 }, () => {
  const ok = /^(לבדיקה באתר (הרשמי|הר הביטוח|העירייה|רשות המסים|ביטוח לאומי|משרד [^ ]+( והשיכון)?|רשות שוק ההון|בנק ישראל|המועצה להשכלה גבוהה|שירות התעסוקה|האגף לחיילים משוחררים( ומילואים)?)|לנוסח החוק \(אתר נבו\)|למדריך של רשות המסים)$/;
  JSON.parse(fs.readFileSync(V6F, 'utf8')).topics.forEach((t) => t.rules.forEach((r) => R.linksOf([r.finding]).forEach((o) => assert.match(R.goText(o), ok, t.id + '.' + r.id + ' ' + o.url))));
});

test('the same finding for both spouses is one card, with the spouse\'s own wording inside it; anything else stays apart', () => {
  const c = (id, o) => Object.assign({ id, base: id.replace(/@.*$/, ''), topicId: id.split('.')[0], title: id, step: 'בודקים ' + id + '.' }, o);
  const mine = c('t.tx-jobs'), sp = c('t.tx-jobs-sp', { subject: 'spouse', why: 'לגבי בן/בת הזוג.' }), other = c('t.ps-pen-sp', { subject: 'spouse' });
  const copy = c('n.ni-unemp@spouse', { subject: 'spouse' }), me = c('n.ni-unemp', { subject: 'me' }), child = c('n.ni-unemp@child', { subject: 'child' });
  const out = R.pairSpouses([sp, mine, other, me, copy, child]);
  assert.deepEqual(out.map((x) => x.id), ['t.tx-jobs', 't.ps-pen-sp', 'n.ni-unemp', 'n.ni-unemp@child']);
  assert.equal(out[0].also, sp); assert.equal(out[0].subject, 'both'); assert.equal(out[2].also, copy);
  assert.equal(out[1], other, 'only the spouse has it: the card is the spouse\'s, as before');
  assert.equal(mine.also, undefined, 'the engine result is not changed');
  const h = R.bodyHtml(out[0], {});
  assert.match(h, /<details class="rs-more rs-also"><summary>ומה לגבי בן\/בת הזוג<\/summary>.*לגבי בן\/בת הזוג\..*בודקים t\.tx-jobs-sp\./);
});

'use strict';
// SEO before the public launch (owner, 15.12-16.12.2026; SEO package DEV-PACKAGE-FINAL-2026-12-16, items L1, L2 and R1).
// L1: the home page carries the approved title and search description, a larger icon, and no hidden area; the topics page has its sharing tags.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const dims = (f) => { const b = fs.readFileSync(path.join(ROOT, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const TITLE = 'כספכם | אל תוותרו על שלכם';
const DESC = 'כספכם – ארגון חסד המסייע למשפחות בציבור החרדי לאתר זכויות, לקבל החזרים ולחסוך בהוצאות. בדיקה ראשונית ללא עלות בתחומי המס, ביטוח לאומי, משכנתאות, ביטוחים, פנסיה וחסכונות.';
// the areas hidden from the public (owner, 15.12): the home page does not name them
const HIDDEN = ['סיוע בשכר דירה', 'ארנונה', 'כספים אבודים', 'כסף אבוד', 'תלוש', 'הוצאות הבית'];

test('L1: the home title and the search description are the owner\'s words, the same in the page and in the sharing tags', () => {
  const home = read('kaspchem/index.html');
  assert.equal(home.split('<title>' + TITLE + '</title>').length - 1, 1);
  assert.ok(home.includes('<meta property="og:title" content="' + TITLE + '">'));
  assert.ok(home.includes('<meta name="description" content="' + DESC + '">'));
  assert.ok(home.includes('<meta property="og:description" content="' + DESC + '">'));
});

test('L1: the home page names no hidden area, in the visible text, the hidden text or the tags', () => {
  const home = read('kaspchem/index.html');
  for (const w of HIDDEN) assert.ok(!home.includes(w), 'the home page names a hidden area: ' + w);
});

test('L1: an icon larger than 48 px (the 180 px coin) beside the 48 px one, and the square 512 px logo of the structured data', () => {
  const home = read('kaspchem/index.html');
  assert.ok(home.includes('<link rel="icon" href="/kaspchem/favicon-48.png" type="image/png" sizes="48x48">'));
  assert.ok(home.includes('<link rel="icon" href="/kaspchem/apple-touch-icon.png" type="image/png" sizes="180x180">'));
  assert.deepEqual(dims('kaspchem/apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(dims('kaspchem/logo-512.png'), [512, 512]);
});

test('L1: the topics page has the sharing tags and the site name, pointing at its own address and at Kaspchem\'s share picture', () => {
  const t = read('kaspchem/topics.html');
  assert.ok(t.includes('<meta property="og:site_name" content="כספכם">'));
  assert.ok(t.includes('<meta property="og:url" content="https://kaspchem.com/kaspchem/topics">'));
  assert.ok(t.includes('<meta property="og:image" content="https://kaspchem.com/kaspchem/og-image.png">'));
  assert.match(t, /<meta property="og:title" content="[^"]+ – כספכם">/);
});

// L2 (owner, 16.12): the about page, in the approved wording, indexable, in the sitemap, linked from the public footer
const ABOUT_TEXT = [
  'כספכם הוא ארגון חסד שעוזר לבדוק כסף וזכויות שאתה מפספס ומפסיד, ובדרך גם להרוויח, כי התורה חסה על ממונם של ישראל.',
  'במטרה לחסוך ולהרוויח לכל יהודי, אנחנו מפעילים חפ״קים ברחבי הערים ובקהילות, וגם כאן באתר. אנחנו מקבלים תמיכות מיהודים טובים, שמאפשרות לנו להפעיל את כל המערך.',
  'אם יוצע שירות בתשלום, המחיר והתנאים יוצגו מראש, לפני כל התחייבות.',
  'שירות מקצועי יינתן על ידי בעל מקצוע עצמאי, מהמקצועיים בשוק. בבחירת נותני השירות אנחנו שואפים להתאמה ולאיכות, ולא רק למחיר הזול ביותר.',
  'האתר כולו נבנה ונערך, והשאלונים החכמים נבנו, עם הידע המקצועי ובניהול של מצפן כלכלי.',
  'נשתדל להשיב בתוך שני ימי עסקים.',
];
const textOf = (h) => h.replace(/<span class="sr">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

test('L2: the about page has the approved wording, one canonical address, the sharing tags and indexable', () => {
  const h = read('kaspchem/about.html');
  assert.ok(h.includes('<title>מי אנחנו – כספכם</title>'));
  assert.ok(h.includes('<link rel="canonical" href="https://kaspchem.com/kaspchem/about">'));
  assert.ok(h.includes('<meta property="og:site_name" content="כספכם">'));
  assert.ok(!/noindex/.test(h));
  assert.equal((h.match(/<h1>/g) || []).length, 1);
  const t = textOf(h);
  for (const line of ABOUT_TEXT) assert.ok(t.includes(line), 'missing the approved sentence: ' + line);
  assert.doesNotMatch(t, /₪|עמלה|עמלות|נחסכו|הושגו עבור/, 'no prices, commissions or activity figures (decision ה6)');
});

test('L2: the about page data is an AboutPage about the one organisation, with a breadcrumb, and no claimed tie to another body', () => {
  const h = read('kaspchem/about.html');
  const m = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(m.length, 1);
  const g = JSON.parse(m[0][1])['@graph'];
  assert.deepEqual(g.map((x) => x['@type']), ['AboutPage', 'BreadcrumbList']);
  assert.deepEqual(g[0].about, { '@id': 'https://kaspchem.com/#org' });
  assert.doesNotMatch(m[0][1], /parentOrganization|memberOf|matzpenkalkali|author/);
  assert.equal((h.match(/<script(?![^>]*(src=|application\/ld\+json))[^>]*>/g) || []).length, 0, 'no inline script');
  assert.equal(h.split('<script src="/kaspchem/assets/site-tools.js"').length - 1, 1);
  assert.match(h, /<header class="top on-dark">/);
});

test('L2: links to the other site are fixed addresses with nothing personal in them (decision ה12), and open in a new tab without a referrer', () => {
  const h = read('kaspchem/about.html');
  const out = [...h.matchAll(/<a href="(https:\/\/matzpenkalkali\.com[^"]*)"([^>]*)>/g)];
  assert.deepEqual(out.map((x) => x[1]), ['https://matzpenkalkali.com/', 'https://matzpenkalkali.com/knowledge/']);
  for (const x of out) { assert.doesNotMatch(x[1], /[?#]/); assert.match(x[2], /rel="noopener noreferrer"/); }
});

test('L2: the public footer of the home and topics pages links the about page; the sitemap lists it after the home page', () => {
  for (const f of ['kaspchem/index.html', 'kaspchem/topics.html']) {
    const foot = /<footer class="foot on-dark">([\s\S]*?)<\/footer>/.exec(read(f))[1];
    assert.ok(foot.includes('<a href="/kaspchem/about">מי אנחנו</a>'), f);
  }
  const locs = [...read('kaspchem/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs.slice(0, 2), ['https://kaspchem.com/', 'https://kaspchem.com/kaspchem/about']);
});

// R1 (owner, 15.12-16.12, SEO-2 / ה7): the home page of Matzpen Kalkali names Kaspchem in the approved sentence, in the footer and in "מי אני?", with plain followed links
test('R1: the Matzpen home page says the approved sentence in the footer (to the Kaspchem home page) and in "מי אני?" (to the about page), with no nofollow', () => {
  const h = read('index.html');
  const SENT = 'מצפן כלכלי הוא הגוף המקצועי של כספכם – ארגון חסד';
  const foot = /<footer class="bg-white[^"]*">([\s\S]*?)<\/footer>/.exec(h)[1];
  assert.ok(textOf(foot).includes(SENT), 'the footer sentence');
  assert.match(foot, /<a href="https:\/\/kaspchem\.com\/" target="_blank" rel="noopener"[^>]*>כספכם – ארגון חסד<\/a>/);
  const about = h.slice(h.indexOf('<section id="about"'), h.indexOf('</section>', h.indexOf('<section id="about"')));
  assert.ok(textOf(about).includes(SENT), 'the sentence in "מי אני?"');
  assert.match(about, /<a href="https:\/\/kaspchem\.com\/kaspchem\/about" target="_blank" rel="noopener"[^>]*>כספכם – ארגון חסד<\/a>/);
  assert.doesNotMatch(foot + about, /kaspchem\.com[^"]*"[^>]*nofollow/, 'the links are followed');
  assert.ok(h.includes('kc-identity-shim'), 'the Identity shim of the page is untouched');
});

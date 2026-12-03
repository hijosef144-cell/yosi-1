'use strict';
// Owner list of 3.12 (issue #19): the home page and site fixes, checked in the files themselves.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\r\n').join('\n');
const home = read('kaspchem/index.html');
const PAGES = ['kaspchem/index.html', 'kaspchem/check.html', 'kaspchem/privacy.html', 'kaspchem/terms.html'];
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('the headline types three fixed sentences, none of which depends on a number', () => {
  const js = read('kaspchem/assets/headline.js');
  assert.ok(js.includes("S3 = 'למה לתת להם לקחת?'"));
  assert.ok(js.includes('return third ? [S1, S2, S3, third] : [S1, S2, S3];'));
});

test('every link to Matzpen Kalkali opens in a new tab without a way back into this page; no internal link does', () => {
  let outside = 0;
  for (const f of PAGES) {
    for (const m of read(f).matchAll(/<a\b[^>]*>/g)) {
      const href = (/href="([^"]*)"/.exec(m[0]) || [])[1] || '';
      if (/^https:\/\/matzpenkalkali\.com/.test(href)) { outside++; assert.match(m[0], /target="_blank"/, f + ' ' + m[0]); assert.match(m[0], /rel="noopener noreferrer"/, f + ' ' + m[0]); }
      else if (/^(\/|#)/.test(href)) assert.ok(!/target=/.test(m[0]), f + ' internal link opens a new tab: ' + m[0]);
    }
  }
  assert.equal(outside, 3, 'header, "who we are" and footer');
});

test('"yesh lekha she\'ela": exactly the owner\'s three questions, with the owner\'s wording', () => {
  const faq = home.slice(home.indexOf('<section class="section faq"'), home.indexOf('</section>', home.indexOf('<section class="section faq"')));
  assert.ok(faq.includes('<h2 id="faq-h">יש לך שאלה?</h2>'));
  assert.deepEqual([...faq.matchAll(/<summary>(.*?)<\/summary>/g)].map((m) => m[1]),
    ['האם זה עולה כסף?', 'האם כספכם מבקש פרטים אישיים?', 'אפשר לדבר עם מישהו אנושי, בטלפון או במייל?']);
  assert.ok(faq.includes('<p>אנחנו קודם כול בודקים. לאחר מכן תוכלו לפעול בעצמכם, או לבחור בשירות מקצועי בתשלום. אם יוצע שירות בתשלום, המחיר והתנאים יוצגו מראש, לפני כל התחייבות.</p>'));
  assert.ok(faq.includes('זה בידיים שלכם. תוכלו לבצע את הבדיקה בלי למסור פרטי קשר; בסיום תוכלו לבחור אם להשאיר פרטים לצורך טיפול או פנייה לנותן שירות.'));
  assert.ok(faq.includes('<p class="when-open">כן, אפשר להשאיר פנייה כאן, ונחזור אליכם בסייעתא דשמיא בהקדם האפשרי.</p>'));
});

test('what speaks of leaving a request is hidden unless requests are really open, and a truthful sentence stands in its place', () => {
  const css = read('kaspchem/assets/kaspchem.css'), landing = read('kaspchem/assets/landing.js');
  assert.match(css, /^\.when-open \{ display: none; \}$/m);
  assert.ok(landing.includes("document.documentElement.classList.toggle('kasp-open', !!(c.settings && c.settings.legal_approved === true) && offered);"));
  assert.ok(landing.includes("var checks = (c.topics || []).filter(function (t) { return t.kind !== 'router' && t.kind !== 'deep'; })"), 'only a price of a regular check counts');
  assert.equal(landing.split('kasp-open').length - 1, 1, 'nothing else switches it on, and nothing remembers it');
  assert.ok(!/class="[^"]*kasp-open/.test(home), 'the page starts closed');
  assert.equal((home.match(/class="when-open"/g) || []).length, 3, 'the end of the lead sentence and two answers');
  assert.equal((home.match(/class="when-closed"/g) || []).length, 2);
  const closed = text(home.replace(/<(p|span) class="when-open">[\s\S]*?<\/\1>/g, ''));
  assert.doesNotMatch(closed, /ונוכל לחבר|נחזור אליכם|להשאיר פרטים/);
  assert.ok(closed.includes('כרגע עדיין אי אפשר להשאיר כאן פנייה.'));
});

test('the headings, the steps, the providers section and the link to the quick check', () => {
  assert.ok(home.includes('<h2 id="how-h">מה כספכם עושה? זה מסובך? ממש לא!</h2>'));
  assert.ok(home.includes('או את <a href="/kaspchem/check/quick">השאלון המהיר שלנו</a>'));
  assert.ok(text(home).includes('זו אינה זכאות מאומתת.'));
  assert.ok(home.includes('<h2 id="prov-h">מי נותני השירות שלנו ואיך נבחרו?</h2>'));
  const providers = text(home.slice(home.indexOf('<section class="section providers"'), home.indexOf('</section>', home.indexOf('<section class="section providers"'))));
  assert.ok(providers.includes('שירות מקצועי, כשיוצע דרך כספכם, יינתן על ידי בעל מקצוע עצמאי.') && providers.includes('אנחנו שואפים להתאמה ולאיכות'));
  assert.doesNotMatch(providers, /ניסיון|ותק|מוסמך|הסמכה|נבדק|מומלץ|אחראים/, 'no claim about experience, checks or responsibility that nothing backs yet');
  assert.ok(home.includes('<h2 id="imp-h">שנגלה לכם כמה עזרנו עד היום?...</h2>'));
  assert.ok(home.includes('<section class="imp imp-off on-dark" id="impact"'), 'the figures stay hidden until verified data arrives');
  assert.ok(text(home).includes('רוצים עזרה מהירה ויעילה? מלאו שאלון חכם ודיסקרטי. נבדוק אילו זכויות וכספים כדאי לכם לברר'));
});

test('only topics with a usable questionnaire and results that point to an official source have a tile, and each of them has one', () => {
  const topics = JSON.parse(read('kaspchem/content/topics.json')).topics;
  const ready = (t) => (t.questions || []).length > 0 && (t.rules || []).some((r) => r.finding && r.finding.official && /^https:\/\//.test(r.finding.official.url));
  const tiles = [...home.slice(home.indexOf('<!--tiles:start-->'), home.indexOf('<!--tiles:end-->')).matchAll(/href="\/kaspchem\/check\/([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tiles, topics.filter(ready).map((t) => t.id));
});

test('the helpers are loaded from this site on every Kaspchem page; the arrow is not on the question screens; no inline script was added', () => {
  for (const f of PAGES) assert.equal(read(f).split('<script src="/kaspchem/assets/site-tools.js"').length - 1, 1, f);
  assert.ok(!/site-tools\.js" data-totop/.test(read('kaspchem/check.html')));
  for (const f of ['kaspchem/index.html', 'kaspchem/privacy.html', 'kaspchem/terms.html']) assert.ok(read(f).includes('site-tools.js" data-totop></script>'), f);
  assert.equal((home.match(/<script>(?!<)/g) || []).length, 1, 'only the older inline script is there');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(read('kaspchem/assets/site-tools.js')), 'the helpers send nothing');
});

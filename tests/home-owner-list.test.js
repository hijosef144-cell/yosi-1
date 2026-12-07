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
  assert.ok(home.includes('<li><b>עונים על שאלות ממוקדות</b><span>ובסיום יופיע לכם סיכום ראשוני בלבד.</span></li>'));
  assert.doesNotMatch(home.slice(home.indexOf('<ol class="steps">'), home.indexOf('</ol>', home.indexOf('<ol class="steps">'))), /ייעוץ/);
  assert.ok(text(home).includes('היא אינה ייעוץ פיננסי'), 'the longer disclaimer of the page stays');
  assert.ok(home.includes('<h2 id="prov-h">מי נותני השירות שלנו ואיך נבחרו?</h2>'));
  const providers = text(home.slice(home.indexOf('<section class="section providers"'), home.indexOf('</section>', home.indexOf('<section class="section providers"'))));
  assert.ok(providers.includes('שירות מקצועי, כשיוצע דרך כספכם, יינתן על ידי בעל מקצוע עצמאי.') && providers.includes('אנחנו שואפים להתאמה ולאיכות'));
  assert.doesNotMatch(providers, /ניסיון|ותק|מוסמך|הסמכה|נבדק|מומלץ|אחראים/, 'no claim about experience, checks or responsibility that nothing backs yet');
  assert.equal(text(/<h2 id="imp-h">.*?<\/h2>/.exec(home)[0]), 'כמה עזרנו בס״ד עד היום לכלל ישראל?...', "the owner's heading of 4.12, word for word");
  assert.ok(home.includes('<section class="imp imp-off on-dark" id="impact"'), 'the figures stay hidden until verified data arrives');
  assert.ok(text(home).includes('רוצים עזרה מהירה ויעילה? מלאו שאלון חכם ודיסקרטי. נבדוק אילו זכויות וכספים כדאי לכם לברר'));
});

// The five tiles of 4.12, with the owner's corrections of 5.12: the owner's wording, word for word, one person addressed (masculine singular).
const TILES = [
  ['mortgage', 'אתה משלם יותר מדי על המשכנתא? לא חבל?', 'ההחזר החודשי חונק אותך? או שאתה בכלל צריך משכנתא בשביל לקנות דירה? בוא נראה מה אפשר לעשות.', 'בוא נבדוק מה אפשר לעשות עם המשכנתא שלך'],
  ['taxes', 'למה שתשלם למס הכנסה שקל אחד יותר ממה שצריך?', 'אולי מגיע לך החזר מס? אולי פספסת הטבות או נקודות זיכוי? יכול להיות שיש כסף ששווה לך לבדוק!', 'בוא נבדוק אם מגיע לך החזר'],
  ['insurance', 'כל חודש יורד לך כסף על ביטוחים. אתה בכלל יודע על מה?', 'אולי אתה משלם פעמיים על אותו ביטוח? ומה עם הפנסיה — בדקת שהמעסיק שלך מפריש כמו שצריך? אל תיתן לכסף שלך להיעלם סתם!', 'בוא נעשה סדר בביטוחים ובפנסיה שלך'],
  ['bureaucracy', 'מס הכנסה? ביטוח לאומי? נמאס לך להסתבך עם הבירוקרטיה הזאת?', 'צריך תיאום מס? קוד אישי? לפתוח אזור אישי בביטוח לאומי? לא חייבים לשבור את הראש לבד!', 'בוא נבדוק איך לסדר את זה'],
  ['business', 'יש לך עסק? לא פתחת אותו בשביל לרדוף אחרי טפסים!', 'צריך לפתוח תיק עצמאי? הדוח השנתי כבר יושב לך על הראש? מס הכנסה דורש הצהרת הון? אתה תתמקד בעסק שלך — ובוא נראה מה צריך לסדר בניירת.', 'בוא נראה מאיפה מתחילים בעסק שלך'],
];
const part = (name) => home.slice(home.indexOf('<!--' + name + ':start-->'), home.indexOf('<!--' + name + ':end-->'));

test('five tiles in the owner\'s wording, each with its own icon, one button and one link; the heading above them', () => {
  assert.ok(home.includes('<h2 class="tiles-title" id="pick">מה הכי מטריד אותך בכסף שלך? <span>בוא נתחיל משם.</span></h2>'));
  const baked = part('tiles');
  const got = [...baked.matchAll(/<article class="tile" data-tile="([a-z]+)">.*?<h3[^>]*>(.*?)<\/h3><p>(.*?)<\/p>(?:<p class="tile-note">.*?<\/p>)?<a class="tile-go"[^>]*><span>(.*?)<\/span>/g)].map((m) => m.slice(1, 5));
  assert.deepEqual(got, TILES);
  assert.deepEqual([...baked.matchAll(/data-tile="([a-z]+)">(?:(?!<\/article>).)*?<p class="tile-note">(.*?)<\/p>/g)].map((m) => m.slice(1, 3)), [['business', 'בינתיים: הכוונה לעשייה עצמאית בלבד.']], 'the business tile says that for now it is guidance for doing it oneself');
  assert.equal((baked.match(/<a /g) || []).length, 5, 'one link per tile');
  const icons = [...baked.matchAll(/<span class="tile-ico"><svg[^>]*>(.*?)<\/svg>/g)].map((m) => m[1]);
  assert.equal(new Set(icons).size, 5, 'a different icon for every area');
});

test('a tile leads only to a questionnaire that exists or to an official page an approved questionnaire already points to; no service, provider, price or promise', () => {
  const approved = read('kaspchem/content/topics.json');
  const all = ['topics.json', 'routes.json'].flatMap((f) => JSON.parse(read('kaspchem/content/' + f)).topics);
  const ready = (t) => !!t && (t.questions || []).length > 0;
  const baked = part('tiles') + part('tile-extras');
  const hrefs = [...baked.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    const check = /^\/kaspchem\/check\/([a-z-]+)$/.exec(href);
    if (check) assert.ok(ready(all.find((t) => t.id === check[1])), href);
    else { assert.match(href, /^https:\/\/www\.gov\.il\//, href); assert.ok(approved.includes('"' + href + '"'), 'not a page of the approved content: ' + href); }
  }
  assert.deepEqual([...part('tiles').matchAll(/href="\/kaspchem\/check\/([a-z-]+)"/g)].map((m) => m[1]), ['mortgage', 'tax-refunds', 'insurance-pension', 'national-insurance', 'quick'], 'where each tile leads without JavaScript');
  for (const m of baked.matchAll(/<a class="ch-item out"[^>]*>/g)) { assert.match(m[0], /target="_blank"/); assert.match(m[0], /rel="noopener noreferrer"/); }
  assert.doesNotMatch(baked, /אסקל|ורטהיימר|פרויליך|₪\s*\d|\d+\s*(₪|ש"ח|%)|מובטח|זכאי|נחסוך|תחסוך/, 'no provider, price, entitlement or saving is claimed');
  // owner, 5.12: what is not here is listed apart, where the choice is made, and nothing in that list can be pressed
  const off = (id) => { const d = baked.slice(baked.indexOf('id="choose-' + id + '"'), baked.indexOf('</dialog>', baked.indexOf('id="choose-' + id + '"'))); const box = /<div class="ch-off">(.*?)<\/div>/.exec(d)[1]; assert.ok(!/<a |<button/.test(box)); return text(box.replace(/<\/(h3|li)>/g, ' ')); };
  assert.equal(off('bureaucracy'), 'עדיין אין כאן בעל מקצוע שיטפל בזה במקומך, כולל תיאום מס. שירות כזה עדיין לא פעיל דרך כספכם. קישור או שאלון לקוד אישי ולפתיחת אזור אישי בביטוח לאומי.');
  assert.equal(off('business'), 'עדיין אין כאן ליווי של בעל מקצוע לעסק. שירות כזה עדיין לא פעיל דרך כספכם. קישור או שאלון לפתיחת תיק עצמאי ולהצהרת הון.');
  assert.ok(baked.includes('את הבקשות וההגשה אתה עושה בעצמך.') && baked.includes('בינתיים זו הכוונה לעשייה עצמאית בלבד: את הניירת אתה מגיש בעצמך.'));
});

test('every question area of the system stays reachable from the home page or from the quick check; nothing was deleted', () => {
  const topics = JSON.parse(read('kaspchem/content/topics.json')).topics;
  assert.equal(topics.filter((t) => t.kind !== 'router' && t.kind !== 'deep').length, 10);
  for (const id of ['housing', 'mortgage', 'tax-refunds', 'education-work', 'insurance-pension', 'payslip-rights', 'national-insurance']) assert.ok(home.includes('href="/kaspchem/check/' + id + '"'), id);
});

test('the generator of the tiles gives exactly what is baked into the page', () => {
  const before = read('kaspchem/index.html'), copy = require('os').tmpdir();
  const dir = fs.mkdtempSync(path.join(copy, 'kasp-tiles-'));
  for (const f of ['scripts/render-tiles.js', 'kaspchem/index.html', 'kaspchem/content/topics.json', 'kaspchem/content/routes.json']) { fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(dir, f)); }
  require('child_process').execFileSync(process.execPath, [path.join(dir, 'scripts/render-tiles.js')]);
  assert.equal(fs.readFileSync(path.join(dir, 'kaspchem/index.html'), 'utf8').split('\r\n').join('\n'), before);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the coin beside the quick-questionnaire sentence: loaded from this site on the home page only, sends nothing, and the sentence stays in the page', () => {
  const js = read('kaspchem/assets/coin-lead.js');
  assert.equal(home.split('<script src="/kaspchem/assets/coin-lead.js"></script>').length - 1, 1);
  for (const f of PAGES.slice(1)) assert.ok(!read(f).includes('coin-lead.js'), f);
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage/.test(js));
  assert.ok(js.includes("matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still')") && js.includes('if (calm) return;'), 'no motion for those who asked for less');
  assert.ok(js.includes('setTimeout(function () { release(); arrived(); }, 4000)'), 'the sentence is never left hidden');
  assert.ok(home.includes('<a class="qk-text qk-say" href="/kaspchem/check/quick"><p class="qk-lead">'), 'the whole sentence leads to the quick questionnaire');
  const motion = read('kaspchem/assets/home-motion.js') + read('kaspchem/assets/home-motion.css');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|https?:\/\//.test(motion), 'the motion of the page sends and stores nothing');
  assert.ok(home.indexOf('class="qk-coin"') < home.indexOf('class="qk-lead"'), 'the coin is first, so in a right-to-left row it stands on the right');
});

test('the helpers are loaded from this site on every Kaspchem page; the arrow is not on the question screens; no inline script was added', () => {
  for (const f of PAGES) assert.equal(read(f).split('<script src="/kaspchem/assets/site-tools.js"').length - 1, 1, f);
  assert.ok(!/site-tools\.js" data-totop/.test(read('kaspchem/check.html')));
  for (const f of ['kaspchem/index.html', 'kaspchem/privacy.html', 'kaspchem/terms.html']) assert.ok(read(f).includes('site-tools.js" data-totop></script>'), f);
  assert.equal((home.match(/<script>(?!<)/g) || []).length, 0, 'no inline script: the page policy would block it (the older one moved to impact-hint.js)');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(read('kaspchem/assets/site-tools.js')), 'the helpers send nothing');
});

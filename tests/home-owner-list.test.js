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
  assert.ok(faq.includes('<p class="when-open">כן. אפשר להשאיר פנייה כאן, ונחזור אליכם בסייעתא דשמיא בהקדם האפשרי. אפשר גם לכתוב אל fxpfofxpfo@gmail.com.</p>'));
  assert.ok(faq.includes('<p class="when-closed">אפשר לכתוב לנו במייל: fxpfofxpfo@gmail.com. נשתדל להשיב בתוך שני ימי עסקים. טופס פנייה באתר עדיין לא פתוח.</p>'));
});

test('what speaks of leaving a request is hidden unless requests are really open, and a truthful sentence stands in its place', () => {
  const css = read('kaspchem/assets/kaspchem.css'), landing = read('kaspchem/assets/landing.js');
  assert.match(css, /^\.when-open \{ display: none; \}$/m);
  assert.ok(landing.includes('var open = !!(c.settings && c.settings.legal_approved === true) && offered;') && landing.includes("document.documentElement.classList.toggle('kasp-open', open);"));
  assert.ok(landing.includes('if (open) providers(c, checks);'), 'providers are listed only while requests are open');
  assert.ok(landing.includes("var checks = (c.topics || []).filter(function (t) { return t.kind !== 'router' && t.kind !== 'deep'; })"), 'only a price of a regular check counts');
  assert.equal(landing.split('kasp-open').length - 1, 1, 'nothing else switches it on, and nothing remembers it');
  assert.ok(!/class="[^"]*kasp-open/.test(home), 'the page starts closed');
  assert.equal((home.match(/class="when-open"/g) || []).length, 4, 'two parts of the third step and two answers');
  assert.equal((home.match(/class="when-closed"/g) || []).length, 3);
  assert.ok(home.includes('<p class="prov-state when-closed" id="prov-none"><strong>כרגע אין באתר שירות מקצועי פעיל.</strong></p>'));
  const closed = text(home.replace(/<(p|span) class="when-open">[\s\S]*?<\/\1>/g, ''));
  assert.doesNotMatch(closed, /ונוכל לחבר|נחזור אליכם|להשאיר פרטים|מקבלים הכוונה וטיפול/);
  assert.ok(closed.includes('טופס פנייה באתר עדיין לא פתוח.') && closed.includes('ואינן נשלחות אלינו.'));
});

const section = (start) => home.slice(home.indexOf(start), home.indexOf('</section>', home.indexOf(start)));

test('1.1: one card says what Kaspchem is, with the button and the three steps; the page has one main heading', () => {
  assert.equal((home.match(/<h1\b/g) || []).length, 1);
  assert.ok(home.includes('<p class="hero-line" id="h">'), 'the typed line is not the heading');
  assert.ok(home.includes('<h1 class="what-h" id="what-h">ארגון חסד שעוזר למשפחה לבדוק כסף וזכויות שאולי היא מפספסת.</h1>'));
  const card = home.slice(home.indexOf('<div class="what" id="what">'), home.indexOf('<h2 class="sr" id="pick">'));
  assert.ok(card.includes('<p class="qk-lead">מה זה כספכם?</p>') && card.includes('<a class="qk-tile" href="/kaspchem/check/quick">') && card.includes('<span class="qk-sub">כעשר שאלות קצרות</span>'));
  assert.deepEqual([...card.matchAll(/<li><span class="ws-ico">.*?<\/span><b>(.*?)<\/b>/g)].map((m) => text(m[1].replace(/<span class="when-open">.*?<\/span>/, ''))), ['בודקים', 'מגלים', 'מקבלים הכוונה']);
  assert.ok(text(card).includes('זו בדיקה ראשונית, לא קביעת זכאות.') && text(card).includes('הבדיקה בחינם. טיפול של בעל מקצוע, כשיוצע ואם תבחר בו, בתשלום ובמחיר שרואים מראש.'));
  assert.ok(home.indexOf('id="what"') < home.indexOf('id="tiles"') && home.indexOf('id="tiles"') < home.indexOf('id="impact"') && home.indexOf('id="impact"') < home.indexOf('id="about"'), 'headline, card, cubes, figures, who');
});

test('1.1: the foot of the page: who, what is free, who gives a service, how to reach us, and what Kaspchem is not', () => {
  assert.ok(text(section('<section class="section" id="about"')).includes('כספכם הוא ארגון חסד שמסייע לאתר הזדמנויות כלכליות.'));
  assert.ok(!text(home).includes('עמותה'));
  const free = text(section('<section class="section" id="free"'));
  assert.ok(free.includes('מה בחינם ומה בתשלום') && free.includes('בתשלום, רק אם תבחר') && free.includes('היא אינה ייעוץ פיננסי'), 'the longer disclaimer of the page stays');
  assert.ok(home.includes('<h2 id="prov-h">מי נותני השירות שלנו ואיך נבחרו?</h2>'));
  const providers = text(section('<section class="section providers"'));
  assert.ok(providers.includes('שירות מקצועי, כשיוצע דרך כספכם, יינתן על ידי בעל מקצוע עצמאי.') && providers.includes('אנחנו שואפים להתאמה ולאיכות'));
  assert.doesNotMatch(providers, /ניסיון|ותק|מוסמך|הסמכה|נבדק|מומלץ|אחראים/, 'no claim about experience, checks or responsibility that nothing backs yet');
  const faq = section('<section class="section faq"');
  assert.ok(faq.includes('<p class="contact-mail" id="contact-mail" dir="ltr">fxpfofxpfo@gmail.com</p>') && faq.includes('href="mailto:fxpfofxpfo@gmail.com"') && faq.includes('id="contact-copy" hidden>העתקת הכתובת</button>'));
  assert.ok(faq.includes('אין לשלוח במייל מספר זהות, תלושים או פרטי בנק.'));
  const foot = home.slice(home.indexOf('<footer'), home.indexOf('</footer>'));
  assert.ok(foot.includes('לפניות: <a href="mailto:fxpfofxpfo@gmail.com">') && foot.includes('כספכם אינו גוף ממשלתי. אין לו שיתוף פעולה, חסות או אישור מרשות המסים') && foot.includes('>הצהרת נגישות (מצפן כלכלי)</a>'));
  assert.equal(text(/<h2 id="imp-h">.*?<\/h2>/.exec(home)[0]), 'כמה עזרנו בס״ד עד היום לכלל ישראל?...', "the owner's heading of 4.12, word for word");
  assert.ok(home.includes('<section class="imp imp-off on-dark" id="impact"'), 'the figures stay hidden until verified data arrives');
});

// 1.1, item 9: ten cubes, one per questionnaire, in this order. Name, one bold sentence, one short line.
const CUBES = [
  ['lost-funds', 'כספים אבודים', 'יש כסף על שמך ששכחת?'], ['tax-refunds', 'מסים והחזרים', 'אף שקל מיותר למס.'], ['national-insurance', 'ביטוח לאומי', 'מה שלא ביקשת, אולי לא קיבלת.'],
  ['insurance-pension', 'ביטוחים ופנסיה', 'על מה אתה משלם כל חודש?'], ['mortgage', 'משכנתא', 'ההחזר חונק? תבדוק.'], ['housing', 'דיור וארנונה', 'ארנונה מלאה? אולי לא חייבים.'],
  ['banking-loans', 'בנק והלוואות', 'המינוס לא ייסגר מעצמו.'], ['payslip-rights', 'תלוש וזכויות עובדים', 'התלוש שלך. תקרא אותו.'], ['household', 'הוצאות הבית', 'משלם על מה שכבר לא צריך?'],
  ['education-work', 'לימודים ותעסוקה', 'לפני שמשלמים על קורס, בודקים.'],
];
// the two self-help windows of 4.12-5.12 stay as two strips under the cubes, with the owner's titles and buttons
const STRIPS = [
  ['bureaucracy', 'מס הכנסה? ביטוח לאומי? נמאס לך להסתבך עם הבירוקרטיה הזאת?', 'בוא נבדוק איך לסדר את זה'],
  ['business', 'יש לך עסק? לא פתחת אותו בשביל לרדוף אחרי טפסים!', 'בוא נראה מאיפה מתחילים בעסק שלך'],
];
const part = (name) => home.slice(home.indexOf('<!--' + name + ':start-->'), home.indexOf('<!--' + name + ':end-->'));

test('ten cubes, each with its own drawing and one link to its questionnaire; no title above them', () => {
  assert.ok(home.includes('<h2 class="sr" id="pick">תחומי הבדיקה</h2>'));
  assert.ok(!home.includes('מה הכי מטריד אותך'));
  const baked = part('tiles');
  const got = [...baked.matchAll(/<a class="tile" data-tile="([a-z-]+)" href="\/kaspchem\/check\/\1">.*?<h3 class="tile-name">(.*?)<\/h3><span class="tile-hook">(.*?)<\/span>/g)].map((m) => m.slice(1, 4));
  assert.deepEqual(got, CUBES);
  assert.equal((baked.match(/<a /g) || []).length, 10, 'one link per cube');
  const icons = [...baked.matchAll(/<span class="tile-ico"><svg[^>]*>(.*?)<\/svg>/g)].map((m) => m[1]);
  assert.equal(new Set(icons).size, 10, 'a different drawing for every area');
  assert.doesNotMatch(text(baked), /עמלות|סלולר/, 'a cube does not promise what the check no longer asks');
  const strips = [...part('tile-extras').matchAll(/<li class="strip" data-strip="([a-z]+)"><h3[^>]*>(.*?)<\/h3>(?:<p class="strip-note">.*?<\/p>)?<a class="strip-go"[^>]*><span>(.*?)<\/span>/g)].map((m) => m.slice(1, 4));
  assert.deepEqual(strips, STRIPS);
  assert.ok(part('tile-extras').includes('<p class="strip-note">בינתיים: הכוונה לעשייה עצמאית בלבד.</p>'), 'the business strip says that for now it is guidance for doing it oneself');
});

test('a cube or a strip leads only to a questionnaire that exists or to an official page an approved questionnaire already points to; no service, provider, price or promise', () => {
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
  assert.deepEqual([...part('tiles').matchAll(/href="\/kaspchem\/check\/([a-z-]+)"/g)].map((m) => m[1]), CUBES.map((c) => c[0]), 'where each cube leads, with or without JavaScript');
  assert.deepEqual([...part('tile-extras').matchAll(/<a class="strip-go" href="\/kaspchem\/check\/([a-z-]+)"/g)].map((m) => m[1]), ['national-insurance', 'quick'], 'where each strip leads without JavaScript');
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
  for (const t of topics.filter((x) => x.kind !== 'router' && x.kind !== 'deep')) assert.ok(part('tiles').includes('href="/kaspchem/check/' + t.id + '"'), t.id);
});

test('the generator of the cubes gives exactly what is baked into the page', () => {
  const before = read('kaspchem/index.html'), copy = require('os').tmpdir();
  const dir = fs.mkdtempSync(path.join(copy, 'kasp-tiles-'));
  for (const f of ['scripts/render-tiles.js', 'kaspchem/index.html', 'kaspchem/content/topics.json', 'kaspchem/content/routes.json', 'kaspchem/assets/icons.js']) { fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(dir, f)); }
  require('child_process').execFileSync(process.execPath, [path.join(dir, 'scripts/render-tiles.js')]);
  assert.equal(fs.readFileSync(path.join(dir, 'kaspchem/index.html'), 'utf8').split('\r\n').join('\n'), before);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the coin beside "what is Kaspchem": loaded from this site on the home page only, sends nothing, and the sentence stays in the page', () => {
  const js = read('kaspchem/assets/coin-lead.js');
  assert.equal(home.split('<script src="/kaspchem/assets/coin-lead.js"></script>').length - 1, 1);
  for (const f of PAGES.slice(1)) assert.ok(!read(f).includes('coin-lead.js'), f);
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage/.test(js));
  assert.ok(js.includes("matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still')") && js.includes('if (calm) return;'), 'no motion for those who asked for less');
  assert.ok(js.includes('setTimeout(function () { release(); arrived(); }, 4000)'), 'the sentence is never left hidden');
  assert.ok(home.includes('<div class="qk-text"><p class="qk-lead">מה זה כספכם?</p></div>'));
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

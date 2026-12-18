'use strict';
// Owner list of 3.12 (issue #19): the home page and site fixes, checked in the files themselves.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\r\n').join('\n');
const home = read('kaspchem/index.html'), areas = read('kaspchem/topics.html');   // owner, 14.12: the areas moved to a page of their own
const PAGES = ['kaspchem/index.html', 'kaspchem/topics.html', 'kaspchem/check.html', 'kaspchem/privacy.html', 'kaspchem/terms.html'];
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('the headline types four fixed sentences, none of which depends on a number', () => {
  const js = read('kaspchem/assets/headline.js');
  assert.ok(js.includes("S3 = 'למה לתת להם לקחת?'"));
  assert.ok(js.includes("S1 = 'אתה זורק כסף לפח...', ASK = 'לא חבל?', S2 = 'כולם חוגגים על הכסף שלך!'"));
  assert.ok(js.includes('return third ? [S1, ASK, S2, S3, third] : [S1, ASK, S2, S3];'));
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
  assert.equal(outside, 3, 'home: "who we are" and the bubble of the footer; the page of the areas: the bubble');
  for (const p of [home, areas]) { const foot = p.slice(p.indexOf('<footer'), p.indexOf('</footer>')), head = p.slice(p.indexOf('<header'), p.indexOf('</header>')); assert.ok(!/matzpen/.test(head), 'owner, 15.12: not in the header'); assert.ok(text(foot).includes('האתר כולו נבנה ונערך, והשאלונים החכמים נבנו, עם הידע המקצועי ובניהול של מצפן כלכלי.') && foot.includes('למעבר לחצו')); assert.match(foot, /<a class="foot-pro" href="https:\/\/matzpenkalkali\.com" [^>]*>\s*<img src="\/kaspchem\/assets\/logos\/matzpen-kalkali\.svg"[^>]*alt="מצפן כלכלי"/, 'its own logo'); }
  const own = read('images/לוגו.svg'), copy = read('kaspchem/assets/logos/matzpen-kalkali.svg'), body = (s) => s.slice(s.indexOf('<defs>')); assert.equal(body(copy), body(own), 'the original drawing: only the empty margins around it are smaller');
});

test('"yesh lekha she\'ela": exactly the owner\'s three questions, with the owner\'s wording', () => {
  const faq = home.slice(home.indexOf('<section class="section faq"'), home.indexOf('<p class="pay-note">'));   // the contact stands in the tour, the three questions right under it
  assert.ok(faq.includes('<h3 id="faq-h">יש לך שאלה?</h3>'));
  assert.deepEqual([...faq.matchAll(/<summary>(.*?)<\/summary>/g)].map((m) => m[1]),
    ['האם זה עולה כסף?', 'האם כספכם מבקש פרטים אישיים?', 'אפשר לדבר עם מישהו אנושי, בטלפון או במייל?']);
  assert.ok(faq.includes('<p>אנחנו קודם כול בודקים. לאחר מכן תוכלו לפעול בעצמכם, או לבחור בשירות מקצועי בתשלום. אם יוצע שירות בתשלום, המחיר והתנאים יוצגו מראש, לפני כל התחייבות.</p>'));
  assert.ok(faq.includes('זה בידיים שלכם. תוכלו לבצע את הבדיקה בלי למסור פרטי קשר; בסיום תוכלו לבחור אם להשאיר פרטים לצורך טיפול או פנייה לנותן שירות.'));
  assert.ok(faq.includes('<p class="when-open">כן. אפשר להשאיר פנייה כאן, ונחזור אליכם בסייעתא דשמיא בהקדם האפשרי. אפשר גם לכתוב אל A2682426824@gmail.com.</p>'));
  assert.ok(faq.includes('<p class="when-closed">אפשר לכתוב לנו במייל: A2682426824@gmail.com. נשתדל להשיב בתוך שני ימי עסקים. טופס פנייה באתר עדיין לא פתוח.</p>'));
});

test('what speaks of leaving a request is hidden unless requests are really open, and a truthful sentence stands in its place', () => {
  const css = read('kaspchem/assets/kaspchem.css'), landing = read('kaspchem/assets/landing.js');
  assert.match(css, /^\.when-open \{ display: none; \}$/m);
  assert.ok(landing.includes('var open = !!(c.settings && c.settings.legal_approved === true);') && landing.includes("document.documentElement.classList.toggle('kasp-open', open);"));
  assert.ok(landing.includes('if (open) providers(c, checks);'), 'providers are listed only while requests are open');
  assert.ok(landing.includes("var checks = (c.topics || []).filter(function (t) { return t.kind !== 'router' && t.kind !== 'deep'; })"), 'only a price of a regular check counts');
  assert.equal(landing.split('kasp-open').length - 1, 1, 'nothing else switches it on, and nothing remembers it');
  assert.ok(!/class="[^"]*kasp-open/.test(home), 'the page starts closed');
  assert.equal((home.match(/class="when-open"/g) || []).length, 2, 'two answers');
  assert.equal((home.match(/class="when-closed"/g) || []).length, 2);
  const closed = text(home.replace(/<(p|span) class="when-open">[\s\S]*?<\/\1>/g, ''));
  assert.doesNotMatch(closed, /ונוכל לחבר|נחזור אליכם|להשאיר פרטים|מקבלים הכוונה וטיפול/);
  assert.ok(closed.includes('טופס פנייה באתר עדיין לא פתוח.') && closed.includes('ואינן נשלחות אלינו.'));
});

const section = (start) => home.slice(home.indexOf(start), home.indexOf('</section>', home.indexOf(start)));

// concept A (owner, 10.12): the entrance, what one can start with, the figures, what a family asks before trusting
test('the entrance: the typed line, one sentence as the page heading, one button and the glass; the page has one main heading', () => {
  assert.equal((home.match(/<h1\b/g) || []).length, 1);
  assert.ok(home.includes('<p class="hero-line" id="h">'), 'the typed line is not the heading');
  assert.ok(home.includes('<h1 class="what-h" id="what-h">כספכם הוא ארגון חסד שעוזר לבדוק כסף וזכויות שאתה מפספס ומפסיד, ובדרך גם להרוויח, כי התורה חסה על ממונם של ישראל.</h1>'));
  const hero = home.slice(home.indexOf('<section class="hero hm-hero'), home.indexOf('<script src="/kaspchem/assets/headline.js">'));
  assert.ok(hero.includes('<a class="qk-tile" href="/kaspchem/family"><span class="qk-h">בדיקה מקצועית ומקיפה</span></a>') && hero.includes('<span class="qk-sub">הבדיקה חינם,</span>'));
  assert.ok(text(hero).includes('יש לנו גם שירותים מקצועיים בתשלום.'));
  assert.ok(hero.includes('<a class="hm-else" href="/kaspchem/topics">בחירת תחום ספציפי</a>') && !home.includes('hm-topics') && !home.includes('id="tiles"') && areas.includes('<section class="hm-topics" id="topics"'));
  assert.ok(!home.includes('check/quick') && !areas.includes('check/quick') && !home.includes('choose-check'), 'no quick check and no choice between two checks');
  for (const p of [home, areas]) assert.ok(text(p).includes('זקוקים לעזרה בתחום מסוים?') && p.includes('<a class="btn" href="mailto:A2682426824@gmail.com">'));
  assert.ok(!text(home).includes('זו בדיקה ראשונית'), 'the short line was removed by the owner (11.12); the long disclaimer under the page stays');
  const at = (x) => { const i = home.indexOf(x); assert.ok(i > -1, x); return i; };
  assert.ok(at('id="what-h"') < at('id="ask-us"') && at('id="ask-us"') < at('id="impact"') && at('id="impact"') < at('id="about"'), 'entrance, a letter to us, figures, trust');
  assert.ok(!home.includes('id="guides"'), 'the guides row waits for approved content');
});

test('1.1: the foot of the page: who, what is free, who gives a service, how to reach us, and what Kaspchem is not', () => {
  assert.ok(text(section('<section class="section" id="about"')).includes('כספכם הוא ארגון חסד. במטרה לחסוך ולהרוויח לכל יהודי'));
  assert.ok(!text(home).includes('עמותה'));
  const free = text(section('<section class="section" id="free"'));
  assert.ok(free.includes('כמה זה עולה') && free.includes('הבדיקה והשאלונים, ההסברים וההדרכה המקצועית: בחינם') && free.includes('קבלת שירות על ידי אנשי מקצוע הראשונים בתחום מוצגת ליד כל פריט, וכמובן עם מחיר המיוחד שעל ידי ארגון החסד של כספכם: בתשלום :-)'));
  assert.ok(text(home).includes('היא אינה ייעוץ פיננסי, פנסיוני, ביטוחי, משפטי או מיסויי, ואינה מבטיחה זכאות, החזר או חיסכון.'), 'the longer disclaimer of the page stays');
  assert.ok(home.includes('<h3 id="prov-h">מי נותני השירות שיעזרו לך?</h3>'));
  const providers = text(section('<section class="section providers"'));
  assert.ok(providers.includes('שירות מקצועי, יינתן על ידי בעל מקצוע עצמאי, מהמקצועיים בשוק.') && providers.includes('אנחנו שואפים להתאמה ולאיכות'));
  assert.doesNotMatch(providers, /ניסיון|ותק|מוסמך|הסמכה|נבדק|מומלץ|אחראים/, 'no claim about experience, checks or responsibility that nothing backs yet');
  const faq = section('<section class="section faq"');
  assert.ok(faq.includes('<p class="contact-mail" id="contact-mail" dir="ltr">A2682426824@gmail.com</p>') && faq.includes('href="mailto:A2682426824@gmail.com"') && faq.includes('id="contact-copy" hidden>העתקת האימייל</button>'));
  assert.ok(faq.includes('<p class="contact-fine">אנחנו נשמח לשמוע ממך הערות והארות.</p>'));
  const foot = home.slice(home.indexOf('<footer'), home.indexOf('</footer>'));
  assert.ok(foot.includes('לפניות: <a href="mailto:A2682426824@gmail.com">') && foot.includes('כספכם אינו גוף ממשלתי. אין לו שיתוף פעולה, חסות או אישור מרשות המסים') && foot.includes('>הצהרת נגישות (מצפן כלכלי)</a>'));
  assert.equal(text(/<h2 id="imp-h">.*?<\/h2>/.exec(home)[0]), 'כמה עזרנו בס״ד עד היום לכלל ישראל?...', "the owner's heading of 4.12, word for word");
  assert.ok(home.includes('<section class="imp imp-off on-dark" id="impact"'), 'the figures stay hidden until verified data arrives');
});

// three wide rows (two each) and a short line of two. The names are the owner's of 11.12; banking and studies were taken off the page on that day (no such service).
// SEO L3 (owner approved 16.12.2026): the page of the areas shows the eight areas, each card leading to the area's own page (kaspchem/content/area-pages.json)
const AREAS = JSON.parse(fs.readFileSync(path.join(ROOT, 'kaspchem/content/area-pages.json'), 'utf8')).areas.map((a) => [a.slug, a.name]);
// the two self-help windows of 4.12-5.12 stay as two lines under the questionnaires, with the owner's titles and buttons
const STRIPS = [
  ['bureaucracy', 'מס הכנסה? ביטוח לאומי? נמאס לך להסתבך עם הבירוקרטיה הזאת?', 'בוא נבדוק איך לסדר את זה'],
  ['business', 'יש לך עסק? לא פתחת אותו בשביל לרדוף אחרי טפסים!', 'בוא נראה מאיפה מתחילים בעסק שלך'],
];
const part = (name) => areas.slice(areas.indexOf('<!--' + name + ':start-->'), areas.indexOf('<!--' + name + ':end-->'));
const topicList = () => areas.slice(areas.indexOf('<h1 id="pick">'), areas.indexOf('<!--tile-extras:start-->'));

test('what one can start with: the eight areas, one card each leading to the area page (SEO L3), and the two self-help lines', () => {
  const list = topicList();
  assert.ok(list.includes('<h1 id="pick">בחר את התחום שאתה רוצה להתחיל</h1>'));
  assert.ok(!home.includes('מה הכי מטריד אותך'));
  assert.deepEqual([...list.matchAll(/<li><h3>(.*?)<\/h3><p>[^<]+<\/p><span class="hm-do"><a class="tile" href="\/kaspchem\/topics\/([a-z-]+)">לפרטים ולבדיקה<span class="sr"> בתחום \1<\/span><\/a><\/span><\/li>/g)].map((m) => [m[2], m[1]]), AREAS);
  assert.equal((list.match(/<a /g) || []).length, 8, 'one link per area');
  assert.ok(!/<!--/.test(list), 'no hidden paths kept as comments in the list');
  for (const [slug] of AREAS) assert.ok(fs.existsSync(path.join(ROOT, 'kaspchem/topics/' + slug + '.html')), slug + ': the area page exists');
  assert.doesNotMatch(text(list), /עמלות|סלולר/, 'the list does not promise what the check no longer asks');
  const strips = [...part('tile-extras').matchAll(/<li class="strip" data-strip="([a-z]+)"><h3[^>]*>(.*?)<\/h3>(?:<p class="strip-note"[^>]*>.*?<\/p>)?<a class="strip-go"[^>]*><span>(.*?)<\/span>/g)].map((m) => m.slice(1, 4));
  assert.deepEqual(strips, STRIPS);
  assert.ok(part('tile-extras').includes('<p class="strip-note" data-when="diy">בינתיים: הכוונה לעשייה עצמאית בלבד.</p>'), 'the business line says that for now it is guidance for doing it oneself');
});

test('a link or a self-help line leads only to a questionnaire that exists or to an official page an approved questionnaire already points to; no service, provider, price or promise', () => {
  const approved = read('kaspchem/content/topics.json');
  const all = ['topics.json', 'routes.json'].flatMap((f) => JSON.parse(read('kaspchem/content/' + f)).topics);
  const ready = (t) => !!t && (t.questions || []).length > 0;
  const baked = topicList() + part('tile-extras');
  const hrefs = [...baked.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    const check = /^\/kaspchem\/check\/([a-z-]+)$/.exec(href);
    if (href === '/kaspchem/family') continue;   // the full check
    const area = /^\/kaspchem\/topics\/([a-z-]+)$/.exec(href);
    if (area) { assert.ok(AREAS.some((a) => a[0] === area[1]), href); continue; }   // an area page (SEO L3)
    if (check) assert.ok(ready(all.find((t) => t.id === check[1])), href);
    else { assert.match(href, /^https:\/\/www\.gov\.il\//, href); assert.ok(approved.includes('"' + href + '"'), 'not a page of the approved content: ' + href); }
  }
  assert.deepEqual([...topicList().matchAll(/href="\/kaspchem\/topics\/([a-z-]+)"/g)].map((m) => m[1]), AREAS.map((c) => c[0]), 'where each card leads, with or without JavaScript');
  assert.deepEqual([...part('tile-extras').matchAll(/<a class="strip-go" href="([^"]+)"/g)].map((m) => m[1]), ['/kaspchem/check/national-insurance', '/kaspchem/family'], 'where each strip leads without JavaScript');
  for (const m of baked.matchAll(/<a class="ch-item out"[^>]*>/g)) { assert.match(m[0], /target="_blank"/); assert.match(m[0], /rel="noopener noreferrer"/); }
  assert.doesNotMatch(baked, /₪\s*\d|\d+\s*(₪|ש"ח|%)|מובטח|זכאי|נחסוך|תחסוך/, 'no price, entitlement or saving is claimed');
  // no provider's name either: the names are read from the private content when it is here, never written in this public repository
  const priv = [process.env.FAMILY_DIR, path.join(ROOT, 'docs', 'research', 'handoff-v10'), path.join(ROOT, '..', 'yosi-1', 'docs', 'research', 'handoff-v10')].filter(Boolean).map((x) => path.join(x, 'family-content.json')).find((f) => fs.existsSync(f));
  for (const w of priv ? Object.values(JSON.parse(fs.readFileSync(priv, 'utf8')).providerLabels || {}).map((n) => String(n).split(' ')[0]).filter((x) => x.length > 2 && x !== 'משרד') : []) assert.ok(!baked.includes(w), 'no provider is named');
  // owner, 5.12: what is not here is listed apart, where the choice is made, and nothing in that list can be pressed
  const off = (id) => { const d = baked.slice(baked.indexOf('id="choose-' + id + '"'), baked.indexOf('</dialog>', baked.indexOf('id="choose-' + id + '"'))); const box = /<div class="ch-off">(.*?)<\/div>/.exec(d)[1]; assert.ok(!/<a |<button/.test(box)); return text(box.replace(/<\/(h3|li)>/g, ' ')); };
  assert.equal(off('bureaucracy'), 'עדיין אין כאן בעל מקצוע שיטפל בזה במקומך, כולל תיאום מס. שירות כזה עדיין לא פעיל דרך כספכם. קישור או שאלון לקוד אישי ולפתיחת אזור אישי בביטוח לאומי.');
  assert.equal(off('business'), 'עדיין אין כאן ליווי של בעל מקצוע לעסק. שירות כזה עדיין לא פעיל דרך כספכם. קישור או שאלון לפתיחת תיק עצמאי ולהצהרת הון.');
  assert.ok(baked.includes('את הבקשות וההגשה אתה עושה בעצמך.') && baked.includes('בינתיים זו הכוונה לעשייה עצמאית בלבד: את הניירת אתה מגיש בעצמך.'));
});

test('every question area of the system still exists; the two the owner took off the home page keep their questionnaires', () => {
  const topics = JSON.parse(read('kaspchem/content/topics.json')).topics;
  assert.equal(topics.filter((t) => t.kind !== 'router' && t.kind !== 'deep').length, 11);
  const off = ['banking-loans', 'education-work'];
  // SEO L3 (owner 16.12): the cards lead to the eight area pages, not to the older questionnaires, which stay in place
  for (const t of topics.filter((x) => x.kind !== 'router' && x.kind !== 'deep')) assert.ok(!topicList().includes('href="/kaspchem/check/' + t.id + '"'), t.id);
  assert.ok(off.every((id) => topics.some((t) => t.id === id)), 'the two questionnaires the owner took off still exist');
});

test('the glass of the entrance: loaded from this site on the home page only, sends nothing, still for those who asked, and the words are not read twice', () => {
  const js = read('kaspchem/assets/home-lens.js');
  assert.equal(home.split('<script src="/kaspchem/assets/home-lens.js"></script>').length - 1, 1);
  for (const f of PAGES.slice(1)) assert.ok(!read(f).includes('home-lens.js') && (f === 'kaspchem/topics.html' || !read(f).includes('home.css')), f);
  const tour = read('kaspchem/assets/home-trust.js');
  assert.equal(home.split('<script src="/kaspchem/assets/home-trust.js"></script>').length - 1, 1);
  assert.ok(tour.includes("if (still.matches || root.classList.contains('a11y-still')) return off();"), 'no tour for those who asked for less motion');
  const motion = js + tour + read('kaspchem/assets/home-motion.js') + read('kaspchem/assets/home-motion.css') + read('kaspchem/assets/home.css');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|https?:\/\/(?!www\.w3\.org)/.test(motion), 'the motion of the page sends and stores nothing');
  assert.ok(js.includes("matchMedia('(prefers-reduced-motion: reduce)').matches || root.classList.contains('a11y-still')) return;"), 'no motion for those who asked for less');
  assert.equal((home.match(/<div class="lens-words [a-z-]+" aria-hidden="true">/g) || []).length, 2, 'the drawn words are decoration');
  assert.ok(home.includes('<p class="sr">למשל: מענק לידה, החזר מס, משיכת חסכונות, בירוקרטיה, חיסכון לכל ילד, מחזור משכנתא.</p>'));   // owner, 15.12 (ה9): rent aid is a hidden area, so the home page no longer names it
  assert.ok(!home.includes('coin-lead.js') && !fs.existsSync(path.join(ROOT, 'kaspchem/assets/coin-lead.js')));
});

test('the helpers are loaded from this site on every Kaspchem page; the arrow is not on the question screens; no inline script was added', () => {
  for (const f of PAGES) assert.equal(read(f).split('<script src="/kaspchem/assets/site-tools.js"').length - 1, 1, f);
  assert.ok(!/site-tools\.js" data-totop/.test(read('kaspchem/check.html')));
  for (const f of ['kaspchem/index.html', 'kaspchem/topics.html', 'kaspchem/privacy.html', 'kaspchem/terms.html']) assert.ok(read(f).includes('site-tools.js" data-totop></script>'), f);
  assert.equal((home.match(/<script>(?!<)/g) || []).length, 0, 'no inline script: the page policy would block it (the older one moved to impact-hint.js)');
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(read('kaspchem/assets/site-tools.js')), 'the helpers send nothing');
});

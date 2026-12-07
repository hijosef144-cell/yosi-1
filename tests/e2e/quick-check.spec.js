const { test, expect } = require('@playwright/test');

// Stage 4: the quick check. Runs at 360 / 390 / 768 / 1440 (all projects) against the local test server (in-memory database); nothing real is touched.
const ADM = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1' };

const L = {
  kollel: 'אברך כולל', employee: 'שכיר/ה (גם מלמד/ת, מורה, גננת)', self: 'עצמאי/ת', seeking: 'לא עובד/ת כרגע', retired: 'בגיל פרישה או בפנסיה', student: 'לימודי מקצוע, סמינר או תואר, או סיום שירות',
  homeworkYes: 'כן',
  mortgageOld: 'בדירה שלנו, עם משכנתה מלפני חמש שנים או יותר', mortgageNew: 'בדירה שלנו, עם משכנתה מחמש השנים האחרונות', owned: 'בדירה שלנו, בלי משכנתה', rent: 'בשכירות', other: 'אצל ההורים או משהו אחר',
  // while an active approved service exists in a topic (another spec adds one to the shared test server) the "no" answer offers help
  hbYes: 'אני כבר מקבל הנחה', hbNo: /^אני לא מקבל(, ורוצה לבדוק| - תעזרו לי לקבל)$/, rentNo: /^אני לא מקבל(, ורוצה לבדוק| - תעזרו לי לקבל)$/, skip: 'דלג על השאלה',
  birth: 'נולד או אומץ ילד', health: 'מחלה או פגיעה שעצרה את העבודה', job: 'פיטורים או סיום עבודה', none: 'שום דבר מאלה', jobs: 'עבדתי ביותר ממקום אחד', oldacc: 'נשארו חשבונות בנק ישנים',
  coverRecent: 'בדקנו בשלוש השנים האחרונות', coverOld: 'עברו יותר משלוש שנים', coverNever: 'לא זוכרים שבדקנו',
  recent: 'בדקנו בשנה האחרונה', old: 'עברה יותר משנה', never: 'אף פעם לא בדקנו',
  taxYes: 'הוגש דוח, או שקיבלנו החזר', taxNo: /^(לא הגשנו ולא קיבלנו|לא - תעזרו לי לבדוק)$/, payYes: 'עוברים עליו כל חודש', payNo: 'כמעט לא מסתכלים'
};

const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(2); // Edge phone emulation: see nothingSticksOut
// (the honeypot field of the lead form is deliberately parked off-screen.) Edge's phone emulation can report a layout viewport 2px wider than the page, so we check that no element sticks out by more than that 2px (tolerance 2.5) instead.
const nothingSticksOut = async (page) => expect(await page.evaluate(() => { const vw = document.documentElement.clientWidth; return [].filter.call(document.querySelectorAll('body *'), (e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > vw + 2.5 || r.left < -2.5) && !e.closest('#kp-defs') && !e.closest('.hp') && !e.closest('.qk-coin'); }).map((e) => e.tagName + '.' + String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className)); })).toEqual([]);
const frac = (page) => page.locator('.kp-ring:visible').first().getAttribute('data-frac').then(Number);
const coins = (page) => page.locator('.kp-jar:visible').first().getAttribute('data-coins').then(Number);
const h1 = (page) => page.locator('.q h1').first().textContent();
// Version 1.0: a result screen has no call to action and no contact form; the only way on (besides the topic cards) is the link "לבדוק תחום אחר" (at least 44px tall).
const noHelpOffer = async (page) => {
  for (const sel of ['#cta', '#lead', '#lead-slot', '#send', '#f-name', '#f-phone', '#f-email', '#c-contact', '#c-mkt', '#done', '#result .more']) await expect(page.locator(sel), sel).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'אני רוצה עזרה בבדיקה' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'אני רוצה עזרה בבדיקה' })).toHaveCount(0);
  const text = await page.locator('#app').innerText();
  expect(text).not.toContain('נחזור'); expect(text).not.toContain('השארת פרטים');
  const other = page.getByRole('link', { name: 'לבדוק תחום אחר', exact: true });
  await expect(other).toBeVisible();
  await expect(other).toHaveAttribute('href', '/kaspchem');
  expect((await other.boundingBox()).height).toBeGreaterThanOrEqual(44);
};

async function open(page) {
  await page.goto('/kaspchem/check/quick');
  await page.evaluate(() => sessionStorage.clear()); await page.reload();
  await page.locator('.opt').first().waitFor();
}
async function changed(page, prev) { await page.waitForFunction((p) => { const h = document.querySelector('.q h1'); return !h || h.textContent !== p; }, prev); }
// "דלג על השאלה" is a link under the cards; the rare answers sit behind "עוד מצבים"
async function pick(page, label) {
  const prev = await h1(page);
  if (label === L.skip) await page.locator('#dp-skip').click();
  else {
    const card = page.getByRole('radio', { name: label, exact: true }).first();
    if (!(await card.isVisible())) await page.locator('.opts-more summary').click();
    await card.click();
  }
  await changed(page, prev);
}
async function multi(page, labels) {
  const prev = await h1(page);
  for (const l of labels) await page.getByRole('checkbox', { name: l, exact: true }).click();
  await page.locator('#mgo').click(); await changed(page, prev);
}
// A whole path. `a` = { work, home, hb?, events, lost, cover, bills, tax?, pay? } (labels)
async function answer(page, a) {
  await pick(page, a.work); await pick(page, a.home);
  if (a.hb) await pick(page, a.hb);
  await multi(page, a.events); await multi(page, a.lost);
  await pick(page, a.cover); await pick(page, a.bills);
  if (a.tax) await pick(page, a.tax);
  if (a.pay) await pick(page, a.pay);
}
const result = (page) => page.locator('#result h1').waitFor({ timeout: 8000 });
const MORTGAGE_FIRST = require('../../kaspchem/content/topics.json').topics.find((t) => t.id === 'mortgage').questions[0].text;
const NONE_PATH = { work: L.employee, home: L.owned, hb: L.hbYes, events: [L.none], lost: [L.none], cover: L.coverRecent, bills: L.recent, tax: L.taxYes, pay: L.payYes };
const BIG_PATH = { work: L.employee, home: L.mortgageOld, hb: L.hbNo, events: [L.birth, L.job], lost: [L.jobs, L.oldacc], cover: L.coverOld, bills: L.never, tax: L.taxNo, pay: L.payNo };

test('home page: the featured quick tile is above the topic tiles and is not one of them', async ({ page }) => {
  await page.goto('/kaspchem');
  const tile = page.locator('a.qk-tile');
  await expect(tile).toBeVisible();
  await expect(tile).toHaveAttribute('href', '/kaspchem/check/quick');
  await expect(tile).toContainText('אני לא יודע מה מגיע לי — תבדקו אותי');
  await expect(tile).toContainText('כעשר שאלות קצרות');
  await expect(page.locator('.tile')).toHaveCount(10);                                  // the ten areas of the home page
  await expect(page.locator('#tiles .qk-tile')).toHaveCount(0);                          // the quick tile is not one of the cubes
  await expect(page.locator('#tiles > li')).toHaveCount(10);
  await expect(page.locator('.qk-tile.tile')).toHaveCount(0);
  // one snapshot of the three boxes (measured in the same frame, so a moving page cannot skew the comparison)
  const { t, card, first } = await page.evaluate(() => { const r = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }; return { t: r(document.querySelector('a.qk-tile')), card: r(document.querySelector('#what')), first: r(document.querySelector('#tiles > li')) }; });
  expect(t.y + t.height).toBeLessThanOrEqual(first.y);                                   // above the grid, no overlap
  expect(t.height).toBeGreaterThanOrEqual(44);
  expect(t.x).toBeGreaterThanOrEqual(card.x); expect(t.x + t.width).toBeLessThanOrEqual(card.x + card.width + 1);      // inside the top card
  if (page.viewportSize().width < 700) expect(t.width).toBeGreaterThan(page.viewportSize().width - 80);
  await nothingSticksOut(page);
  expect(await page.evaluate(() => document.querySelector('.qk-arrow').getBoundingClientRect().left < document.querySelector('.qk-h').getBoundingClientRect().left)).toBe(true); // RTL: the arrow is at the end (left)
});

test('home page: the quick tile is reachable and works by keyboard', async ({ page }) => {
  await page.goto('/kaspchem');
  let reached = false;
  for (let i = 0; i < 12 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('qk-tile')); }
  expect(reached, 'Tab reaches the quick tile before the topic tiles').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/kaspchem\/check\/quick$/);
  await expect(page.locator('.crumb')).toContainText('בדיקה מהירה');
});

test('questions: the ten-question path of an avrech, with live progress (ring and jar rise, step back lowers), branching and no horizontal overflow', async ({ page }) => {
  await open(page);
  await expect(page.locator('.pmeta')).toContainText('שאלה 1 מתוך 6');
  await expect(page.locator('.q')).toContainText('עד עשר שאלות קצרות');                // the topic intro on the first screen
  expect(await frac(page)).toBe(0); expect(await coins(page)).toBe(0);
  const seen = [0];
  const rise = async () => { await expect.poll(() => frac(page)).toBeGreaterThan(seen[seen.length - 1]); seen.push(await frac(page)); };
  await pick(page, L.kollel); await rise();
  await expect(page.locator('.pmeta')).toContainText('שאלה 2 מתוך 8');                  // an avrech: who works at home, and the tax question
  await expect(page.locator('.q h1')).toContainText('ובבית, מישהו עובד/ת כשכיר/ה');
  await pick(page, L.homeworkYes); await rise();
  await expect(page.locator('.pmeta')).toContainText('שאלה 3 מתוך 9');                  // someone employed at home: the payslip too
  await pick(page, L.mortgageOld); await rise();
  await expect(page.locator('.pmeta')).toContainText('שאלה 4 מתוך 10');                 // an owner also gets the arnona question
  await nothingSticksOut(page);
  await pick(page, L.hbNo); await rise();
  await expect(page.locator('.q h1')).toContainText('מה קרה בשנה האחרונה');
  await multi(page, [L.birth, L.job]); await rise();
  await expect(page.locator('.q h1')).toContainText('כסף שאולי שכחתם');
  await multi(page, [L.jobs, L.oldacc]); await rise();
  await pick(page, L.coverOld); await rise();
  await pick(page, L.never); await rise();
  await expect(page.locator('.pmeta')).toContainText('שאלה 9 מתוך 10');
  await pick(page, L.taxNo); await rise();
  await expect(page.locator('.pmeta')).toContainText('שאלה 10 מתוך 10');
  await expect(page.locator('.q h1')).toContainText('תלוש השכר');
  expect(await coins(page)).toBe(Math.round(seen[seen.length - 1] * 20));
  // step back: allowed to lower the progress
  const before = await frac(page);
  await page.getByRole('button', { name: 'חזרה לשאלה הקודמת' }).click();
  await expect.poll(() => frac(page)).toBeLessThan(before);
  await expect(page.locator('.q h1')).toContainText('החזר מס');
  await pick(page, L.taxNo); await pick(page, L.payNo);
  await result(page);
  await expect.poll(() => frac(page)).toBe(1);
  expect(await coins(page)).toBe(20);
  await noHScroll(page); await nothingSticksOut(page);
});

test('branching: a retiree skips the tax and payslip questions; "other" housing skips the housing-benefit question', async ({ page }) => {
  await open(page);
  await pick(page, L.retired); await pick(page, L.other);
  await expect(page.locator('.pmeta')).toContainText('שאלה 3 מתוך 6');
  await expect(page.locator('.q h1')).toContainText('מה קרה בשנה האחרונה');                // straight to the events question: no housing question
  await multi(page, [L.none]); await multi(page, [L.none]);
  await pick(page, L.coverRecent);
  await expect(page.locator('.pmeta')).toContainText('שאלה 6 מתוך 6');
  await pick(page, L.recent);                                                          // six questions and done: no tax report / payslip question
  await result(page);
  // a retiree with everything else benign: the status alone is NOT a finding, only a needs-info pointer
  await expect(page.locator('#result h1')).toHaveText('חסר לנו מידע — כדאי להמשיך לבדיקה בתחומים הבאים');
  expect(await page.locator('#result').innerText()).not.toContain('זיהינו');
  await expect(page.locator('.qk-sentence')).toHaveCount(0);
  await expect(page.locator('#result .qk-top .find')).toHaveCount(0);
  await expect(page.locator('.qk-infocard')).toHaveCount(1);
  await expect(page.locator('.qk-infocard')).toContainText('ביטוח לאומי');
  await expect(page.locator('.qk-infocard a.qk-go')).toHaveText('להמשך הבדיקה: ביטוח לאומי');
  await expect(page.locator('.qk-infocard a.qk-go')).toHaveAttribute('href', '/kaspchem/check/national-insurance');
  expect(((await page.locator('#result').innerText()).match(/תוצאות ראשוניות בלבד/g) || []).length).toBe(1);
  await expect(page.locator('#result')).not.toContainText(/מגיע(ים|ות)? לכם|זכאים|אושר/);
  await nothingSticksOut(page);
});

test('retiree with a health event: a FIRM national-insurance card whose reason is the health one; no needs-info section', async ({ page }) => {
  await open(page);
  await pick(page, L.retired); await pick(page, L.other);
  await multi(page, [L.health]); await multi(page, [L.none]);
  await pick(page, L.coverRecent); await pick(page, L.recent);
  await result(page);
  await expect(page.locator('#result h1')).toHaveText('זיהינו תחום אחד שכדאי להתחיל בו');
  await expect(page.locator('.qk-sentence')).toHaveText('לפי התשובות שלכם, כדאי להתחיל בביטוח לאומי.');
  await expect(page.locator('#result .find')).toHaveCount(1);
  await expect(page.locator('#result .find .qk-reasons li')).toHaveCount(1);
  await expect(page.locator('#result .find .qk-reasons li')).toContainText('מחלה או פגיעה');
  await expect(page.locator('#result .find .qk-reasons li')).not.toContainText('פרישה');
  await expect(page.locator('.qk-info')).toHaveCount(0);
});

test('multi-select screens fit, long labels wrap, tap targets are large, and the checkboxes work by keyboard (Space toggles, Enter on continue)', async ({ page }) => {
  await open(page);
  await pick(page, L.student); await pick(page, L.mortgageOld);
  // the home question has the longest labels: they wrap inside their button
  // (already answered; go back to look at it)
  await page.getByRole('button', { name: 'חזרה לשאלה הקודמת' }).click();
  await expect(page.locator('.q h1')).toContainText('איפה אתם גרים');
  const opts = await page.locator('.opt:visible').evaluateAll((els) => els.map((e) => ({ w: e.scrollWidth, c: e.clientWidth, h: e.getBoundingClientRect().height, r: e.getBoundingClientRect().right, l: e.getBoundingClientRect().left })));
  for (const o of opts) { expect(o.w).toBeLessThanOrEqual(o.c + 1); expect(o.h).toBeGreaterThanOrEqual(44); }
  await pick(page, L.mortgageOld);
  await pick(page, L.hbYes);
  // now the multi-select screen by keyboard
  await expect(page.locator('.q h1')).toContainText('מה קרה בשנה האחרונה');
  await expect(page.locator('.multihint')).toContainText('יותר מתשובה אחת');
  await expect(page.locator('#mgo')).toBeDisabled();
  await nothingSticksOut(page);
  for (const o of await page.locator('.opt:visible').all()) expect((await o.boundingBox()).height).toBeGreaterThanOrEqual(44);
  const tab = async (until) => { for (let i = 0; i < 20; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(until)) return true; } return false; };
  expect(await tab(() => document.activeElement.classList.contains('opt'))).toBe(true);
  await page.keyboard.press('Space');                                                   // first option: "birth"
  await expect(page.getByRole('checkbox', { name: L.birth, exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#mgo')).toBeEnabled();
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');                   // skip one, "job" is the third option
  await page.keyboard.press('Enter');
  await expect(page.getByRole('checkbox', { name: L.job, exact: true })).toHaveAttribute('aria-checked', 'true');
  expect(await tab(() => document.activeElement.id === 'mgo')).toBe(true);
  const prev = await h1(page);
  await page.keyboard.press('Enter');
  await changed(page, prev);
  await expect(page.locator('.q h1')).toContainText('כסף שאולי שכחתם');
  // exclusive option clears the others
  await page.getByRole('checkbox', { name: L.jobs, exact: true }).click();
  await page.getByRole('checkbox', { name: L.none, exact: true }).click();
  await expect(page.getByRole('checkbox', { name: L.jobs, exact: true })).toHaveAttribute('aria-checked', 'false');
  await nothingSticksOut(page);
});

test('wide screens: the progress ring and the coin jar sit beside the card; narrow screens show the compact pair in the header', async ({ page }) => {
  await open(page);
  const vw = page.viewportSize().width, card = await page.locator('#app').boundingBox();
  await page.waitForTimeout(900);
  if (vw >= 1180) {
    const ring = await page.locator('#kp-ring .kp-ring').boundingBox(), jar = await page.locator('#kp-jar .kp-jar').boundingBox();
    expect(ring.x).toBeGreaterThanOrEqual(card.x + card.width); expect(jar.x + jar.width).toBeLessThanOrEqual(card.x);
    await expect(page.locator('.kp-mini')).toBeHidden();
  } else {
    await expect(page.locator('#kp-ring')).toBeHidden();
    const mini = await page.locator('.kp-mini').boundingBox();
    expect(mini.x).toBeGreaterThanOrEqual(card.x - 1); expect(mini.x + mini.width).toBeLessThanOrEqual(card.x + card.width + 1);
  }
  await expect(page.locator('[role=progressbar]')).toBeVisible();
  await nothingSticksOut(page);
});

test('result: personal heading and one sentence, a card per topic with a real link to that topic\'s check, the caveat once, and no help button or contact form', async ({ page }) => {
  await open(page);
  await answer(page, BIG_PATH);
  await result(page);
  await expect(page.locator('#result h1')).toHaveText('זיהינו 8 תחומים שכדאי להתחיל בהם');
  await expect(page.locator('.qk-sentence')).toHaveText('לפי התשובות שלכם, כדאי להתחיל בכספים אבודים, במסים והחזרים ובביטוח לאומי, ויש עוד 5 תחומים ברשימה.');
  await expect(page.locator('#result .find')).toHaveCount(8);                           // all eight are in the page...
  await expect(page.locator('#result .qk-top .find')).toHaveCount(4);                    // ...four are shown, in the fixed priority order
  await expect(page.locator('#qk-more')).toBeHidden();                                   // the rest is hidden (not deleted) until expanded
  await expect(page.locator('#qk-more')).toHaveAttribute('hidden', '');
  await expect(page.locator('#result .find:visible')).toHaveCount(4);
  const tog = page.locator('#qk-tog');
  await expect(tog).toHaveText('הצגת כל התחומים שזוהו (4)');
  await expect(tog).toHaveAttribute('aria-expanded', 'false'); await expect(tog).toHaveAttribute('aria-controls', 'qk-more');
  expect((await tog.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await tog.click();
  await expect(tog).toHaveAttribute('aria-expanded', 'true'); await expect(tog).toHaveText('הצגת פחות');
  await expect(page.locator('#result .find:visible')).toHaveCount(8);
  const hrefs = await page.locator('a.qk-go').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual(['lost-funds', 'tax-refunds', 'national-insurance', 'mortgage', 'insurance-pension', 'household', 'housing', 'payslip-rights'].map((t) => '/kaspchem/check/' + t));
  // every card: the topic name as title, one line per reason, a button that names the topic; nothing from the ordinary cards
  const titles = await page.locator('#result .find > div > b').allTextContents();
  const btns = await page.locator('a.qk-go').allTextContents();
  titles.forEach((tt, i) => expect(btns[i]).toBe('לבדיקה מלאה: ' + tt));
  const payslip = page.locator('#result .find', { hasText: 'תלושי שכר וזכויות עובדים' });
  await expect(payslip.locator('.qk-reasons li')).toHaveCount(2);                        // two reasons, one card
  await expect(page.locator('#result .fxd, #result .fx, #result .big, #result a[target=_blank]')).toHaveCount(0); // no cost details, steps, official links, big number
  const txt = await page.locator('#result').innerText();
  expect((txt.match(/תוצאות ראשוניות בלבד/g) || []).length).toBe(1);
  // version 1.0: no help button and no contact form at all; the row at the end only offers "check another topic"
  await noHelpOffer(page);
  for (const b of await page.locator('a.qk-go').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(page.locator('#result a.btn.link')).toHaveAttribute('href', '/kaspchem');
  await noHScroll(page); await nothingSticksOut(page);
});

test('result: the link on a card really opens that topic\'s own questionnaire', async ({ page }) => {
  await open(page);
  await answer(page, BIG_PATH);
  await result(page);
  await page.locator('a.qk-go[href$="/mortgage"]').click();
  await expect(page).toHaveURL(/\/kaspchem\/check\/mortgage$/);
  await expect(page.locator('.q h1')).toHaveText(MORTGAGE_FIRST);
  await page.goBack();
  await page.goto('/kaspchem/check/quick');                                              // the quick check remembers the answers: straight back to the result
  await result(page);
  await expect(page.locator('#result .find')).toHaveCount(8);
  for (const t of ['housing', 'payslip-rights', 'tax-refunds']) {
    if ((await page.locator('#qk-tog').getAttribute('aria-expanded')) === 'false') await page.locator('#qk-tog').click();   // housing and payslip rights are behind the expander
    await page.locator('a.qk-go[href$="/' + t + '"]').click();
    await expect(page.locator('.q h1')).toBeVisible();
    await expect(page.locator('#app h1')).not.toContainText('לא נמצא');
    await page.goto('/kaspchem/check/quick'); await result(page);
  }
});

test('result: nothing recognised ("none") uses the topic\'s own messages and offers another topic; the caveat appears once', async ({ page }) => {
  await open(page);
  await answer(page, NONE_PATH);
  await result(page);
  await expect(page.locator('#result h1')).toHaveText('כרגע לא זיהינו תחום מסוים שכדאי להתחיל בו');
  await expect(page.locator('#result .sub')).toContainText('אפשר לבדוק כל אחד מעשרת התחומים בנפרד');
  await expect(page.locator('#result .find')).toHaveCount(0);
  await expect(page.locator('#result a.btn[href="/kaspchem"]')).toHaveText('לבדוק תחום אחר');
  expect(((await page.locator('#result').innerText()).match(/תוצאות ראשוניות בלבד/g) || []).length).toBe(1);
  await expect(page.locator('#fix')).toBeVisible();
  await nothingSticksOut(page);
  await page.locator('#fix').click();                                                    // back to fix: the last answer is asked again
  await expect(page.locator('.q h1')).toContainText('תלוש השכר');
});

test('result: "not sure" about the tax report with nothing else leaves "insufficient" (the topic\'s own message), with a way back to fix', async ({ page }) => {
  await open(page);
  await answer(page, Object.assign({}, NONE_PATH, { tax: L.skip }));
  await result(page);
  await expect(page.locator('#result h1')).toHaveText('חסר לנו מידע — כדאי להמשיך לבדיקה בתחומים הבאים');
  expect(await page.locator('#result').innerText()).not.toContain('זיהינו');
  await expect(page.locator('.qk-infocard')).toHaveCount(1);
  await expect(page.locator('.qk-infocard')).toContainText('לא ציינתם אם הוגש דוח שנתי');
  await expect(page.locator('.qk-infocard a.qk-go')).toHaveText('להמשך הבדיקה: מסים והחזרים');
  await expect(page.locator('#fix')).toBeVisible();
  expect(((await page.locator('#result').innerText()).match(/תוצאות ראשוניות בלבד/g) || []).length).toBe(1);
  await page.locator('#fix').click();
  await expect(page.locator('.q h1')).toContainText('תלוש השכר');
});

test('no help button or contact form on the result; the server still refuses a request without consent or with a bad e-mail and accepts an empty e-mail; the request reaches the dashboard with the recommended topics', async ({ page, request }, ti) => {
  await open(page);
  await answer(page, BIG_PATH);
  await result(page);
  await noHelpOffer(page);                                                               // nothing to press: no #cta, no #lead, no thank-you panel
  await nothingSticksOut(page); await noHScroll(page);
  // the backend is unchanged: post the request the browser form used to send, with the answers the visitor just gave
  const answers = await page.evaluate(() => JSON.parse(sessionStorage.getItem('kaspchem:quick')).a);
  expect(Object.keys(answers).length).toBeGreaterThanOrEqual(8);
  const name = 'בודק מהיר ' + ti.project.name + ' ' + Math.floor(Math.random() * 1e9);
  const phone = '05' + (2 + (ti.project.name.length % 6)) + String(Math.floor(1e6 + Math.random() * 9e6));
  const send = (over) => request.post('/api/kaspchem/lead', { data: Object.assign({ topic: 'quick', answers, name, phone, email: 'family@example.test', website: '', consentContact: true, consentMarketing: false }, over) });
  const noConsent = await send({ consentContact: false });                               // no consent
  expect(noConsent.status()).toBe(400); expect((await noConsent.json()).error).toBe('consent_required');
  const badMail = await send({ email: 'not-an-email' });
  expect(badMail.status()).toBe(400); expect((await badMail.json()).error).toBe('bad_email');
  const none = await (await request.get('/api/kaspchem/admin/requests?topic=quick&q=' + encodeURIComponent(name), { headers: ADM })).json();
  expect(none.requests.length).toBe(0);                                                  // the refusals stored nothing
  const sent = await send({});                                                           // e-mail is optional
  expect(sent.status()).toBe(200); expect((await sent.json()).ok).toBe(true);
  // the dashboard side
  const list = await (await request.get('/api/kaspchem/admin/requests?topic=quick&q=' + encodeURIComponent(name), { headers: ADM })).json();
  expect(list.requests.length).toBe(1);
  expect(list.requests[0].topic).toBe('quick'); expect(list.requests[0].outcome).toBe('found');
  const d = (await (await request.get('/api/kaspchem/admin/requests/' + list.requests[0].id, { headers: ADM })).json()).request;
  expect(d.findingTitles.length).toBe(12);                                               // the 12 rules that fire on this path
  expect(d.findingTitles.some((t) => t.startsWith('מסים והחזרים: '))).toBe(true);
  expect(d.findingTitles.some((t) => t.startsWith('תלושי שכר וזכויות עובדים: '))).toBe(true);
  expect(d.consent_marketing).toBe(false);
});

test('session: a reload resumes the quick check where it was; a stale or malformed saved shape is dropped', async ({ page }) => {
  await open(page);
  await pick(page, L.employee); await pick(page, L.rent); await pick(page, L.rentNo);
  await page.reload();
  await expect(page.locator('.q h1')).toContainText('מה קרה בשנה האחרונה');
  await expect(page.locator('.pmeta')).toContainText('שאלה 4 מתוך 9');
  expect(await page.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem('kaspchem:quick')).a))).toEqual(['work', 'home', 'rentaid']);
  // a saved multi answer of the wrong shape, an option that no longer exists, and an answer to a question that is no longer shown: all dropped
  await page.evaluate(() => sessionStorage.setItem('kaspchem:quick', JSON.stringify({ a: { work: 'employee', home: 'rent', rentaid: 'gone', events: 'job', lost: ['jobs'], payslip: 'yes' }, o: ['work', 'home', 'rentaid', 'events', 'lost', 'payslip'] })));
  await page.reload();
  await expect(page.locator('.q h1')).toContainText('סיוע בשכר דירה');                    // rentaid (removed option) is asked again
  await expect(page.locator('.pmeta')).toContainText('שאלה 5 מתוך 9');                   // work, home, lost and payslip survived
  await pick(page, L.rentNo);
  await expect(page.locator('.q h1')).toContainText('מה קרה בשנה האחרונה');            // events (wrong shape) was dropped too, so it is asked
  // finished answers resume straight at the result
  await page.evaluate(() => sessionStorage.setItem('kaspchem:quick', JSON.stringify({ a: { work: 'retired', home: 'other', events: ['none'], lost: ['none'], cover: 'recent', bills: 'recent' }, o: ['work', 'home', 'events', 'lost', 'cover', 'bills'] })));
  await page.reload(); await result(page);
  await expect(page.locator('#result h1')).toContainText('חסר לנו מידע');               // a retiree with nothing else: the needs-info result
});

test('reduced motion: the whole flow works without waiting for animations and nothing is cut off', async ({ browser, baseURL }, ti) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: ti.project.use.viewport, locale: 'he-IL' });
  const page = await ctx.newPage();
  await page.goto(baseURL + '/kaspchem');
  await page.waitForTimeout(1500);
  await expect(page.locator('#tiles')).not.toHaveClass(/reveal/);
  await expect(page.locator('a.qk-tile')).toBeVisible();
  await page.goto(baseURL + '/kaspchem/check/quick'); await page.locator('.opt').first().waitFor();
  await answer(page, BIG_PATH);
  await page.locator('#result h1').waitFor({ timeout: 1500 });                           // no 1.3 s "summing up" pause
  await expect(page.locator('#result .find')).toHaveCount(8);
  expect(parseFloat(await page.locator('#result .find').first().evaluate((e) => getComputedStyle(e).animationDuration))).toBeLessThan(0.01);
  await nothingSticksOut(page);
  await ctx.close();
});

// ---- stage 4b: second tier and the expander ----
const MIXED = { work: L.employee, home: L.owned, hb: L.skip, events: [L.birth], lost: [L.none], cover: L.coverNever, bills: L.recent, tax: L.taxYes, pay: L.payYes };

test('result: firm cards first, then a separate "needs information" section with its own links; N and the sentence count firm topics only', async ({ page }) => {
  await open(page);
  await answer(page, MIXED);
  await result(page);
  await expect(page.locator('#result h1')).toHaveText('זיהינו 2 תחומים שכדאי להתחיל בהם');                // tax (family) and national insurance (birth): firm only
  await expect(page.locator('.qk-sentence')).toHaveText('לפי התשובות שלכם, כדאי להתחיל במסים והחזרים ובביטוח לאומי.');
  await expect(page.locator('#result .qk-top .find')).toHaveCount(2);
  await expect(page.locator('#qk-tog')).toHaveCount(0);                                                // two cards: no expander
  const info = page.locator('.qk-info');
  await expect(info.locator('h2')).toHaveText('חסר מידע — כדאי להמשיך לבדיקה');
  await expect(info.locator('.qk-infocard')).toHaveCount(2);
  await expect(info.locator('a.qk-go')).toHaveText(['להמשך הבדיקה: ביטוחים ופנסיה', 'להמשך הבדיקה: דיור וארנונה']);
  await expect(info).toContainText('לא זוכר/ת מתי נבדקו הביטוחים והפנסיה');
  await expect(info).toContainText('לא ציינתם אם אתם מקבלים הנחה בארנונה');
  expect(await page.locator('#result').innerText()).toContain('זיהינו');
  expect(((await page.locator('#result').innerText()).match(/זיהינו/g) || []).length).toBe(1);        // only in the heading
  expect(((await page.locator('#result').innerText()).match(/תוצאות ראשוניות בלבד/g) || []).length).toBe(1);
  // order on the page: firm cards, then the needs-info section, then the closing "check another topic" row (and no help button or form)
  const y = (sel) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top + scrollY);
  expect(await y('.qk-top')).toBeLessThan(await y('.qk-info')); expect(await y('.qk-info')).toBeLessThan(await y('.cta-row'));
  await noHelpOffer(page);
  await nothingSticksOut(page); await noHScroll(page);
  for (const b of await page.locator('a.qk-go').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

test('result: long results show four topics, the expander works by keyboard, nothing is lost, and the needs-info section and the "check another topic" row stay in order, with no help button or form', async ({ page }) => {
  await open(page);
  await answer(page, Object.assign({}, BIG_PATH, { hb: L.skip }));          // seven firm topics (housing becomes needs-info)
  await result(page);
  await expect(page.locator('#result h1')).toHaveText('זיהינו 7 תחומים שכדאי להתחיל בהם');       // N counts every firm topic, also the ones still hidden
  await expect(page.locator('.qk-sentence')).toContainText('ויש עוד 4 תחומים ברשימה');
  await expect(page.locator('#result .find:visible')).toHaveCount(4 + 1);                         // four firm + the one needs-info card
  const tog = page.locator('#qk-tog');
  await expect(tog).toHaveText('הצגת כל התחומים שזוהו (3)');
  const y = (sel) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top + scrollY);
  expect(await y('#qk-tog')).toBeLessThan(await y('.qk-info')); expect(await y('.qk-info')).toBeLessThan(await y('.cta-row'));
  // keyboard: Tab to the expander, Enter opens, Enter again closes; focus stays on the button
  await page.locator('#qk-tog').focus();
  await page.keyboard.press('Enter');
  await expect(tog).toHaveAttribute('aria-expanded', 'true'); await expect(page.locator('#qk-more')).toBeVisible();
  await expect(page.locator('#result .find:visible')).toHaveCount(7 + 1);
  expect(await page.evaluate(() => document.activeElement.id)).toBe('qk-tog');
  expect(await y('#qk-more')).toBeLessThan(await y('#qk-tog')); expect(await y('#qk-tog')).toBeLessThan(await y('.qk-info')); expect(await y('.qk-info')).toBeLessThan(await y('.cta-row'));
  await nothingSticksOut(page);
  await page.keyboard.press('Space');
  await expect(tog).toHaveAttribute('aria-expanded', 'false'); await expect(page.locator('#qk-more')).toBeHidden();
  await expect(tog).toHaveText('הצגת כל התחומים שזוהו (3)');
  await expect(page.locator('#result .find')).toHaveCount(7 + 1);                                  // never deleted
  // still no help button or contact form after expanding and collapsing
  await noHelpOffer(page);
});

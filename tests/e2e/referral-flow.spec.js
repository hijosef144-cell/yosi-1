// The family path of the automatic referral (3.12), in a real browser, on the local referral demo (tests/referral-demo-server.js): invented data, a mail SINK as the only mailbox, nothing leaves the machine.
// First question to the "e-mail" the provider would get: result, the service chooser, the form with its two consents, the success message with the request number, and what the administration shows.
const { test, expect } = require('@playwright/test');
const { startReferralDemo } = require('../referral-demo-server');

const PORT = Number(process.env.REFERRAL_DEMO_PORT) || 4362, BASE = 'http://localhost:' + PORT;
let demo;
test.beforeAll(async () => { demo = await startReferralDemo(PORT); });
test.afterAll(async () => { await demo.close(); });
test.beforeEach(async ({ request }) => { await request.get(BASE + '/__demo/switch?open=1'); });

const FAMILY = { name: 'דנה לוי', phone: '0501234567', email: 'dana.levi@example.test' };
const TAX = ['עבדתי חלק מהשנה', 'כן', 'לא', 'לא', 'לא'];
async function toResult(page, answers, opts) {
  await page.goto(BASE + '/kaspchem/check/tax-refunds');
  for (const a of answers) { await page.locator('button', { hasText: new RegExp('^\\s*' + a + '\\s*$') }).first().click(); await page.waitForTimeout(150); }
  await page.waitForSelector('.paths');
  if (!(opts && opts.closed)) { const wb = page.locator('#wb-pro'); if (await wb.count()) await wb.click(); }   // the way "I want help from a professional" opens the services
}
const sink = async (request) => (await (await request.get(BASE + '/__demo/sink.json')).json());
const ledgerRows = async (request) => (await (await request.get(BASE + '/__demo/ledger.json')).json());
const fillAll = async (page) => { await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email); };

test('the whole path: choose a service, give both consents, see the request number and the truth about the transfer, and the provider\'s message is in the sink (and only there)', async ({ page, request }) => {
  const google = []; page.on('request', (r) => { if (/google/.test(new URL(r.url()).host)) google.push(r.url()); });
  const before = (await sink(request)).length;
  await toResult(page, TAX);
  // the chooser: both services of the topic, each with its provider and price, none chosen, the next step disabled
  const rows = page.locator('label.svc'); await expect(rows).toHaveCount(2);
  await expect(page.locator('#cta')).toBeDisabled();
  await expect(rows.first()).toContainText('נותן שירות לדוגמה'); await expect(page.locator('.paths')).toContainText('המחיר שמוצג הוא המחיר המוסכם לשירות, והתשלום הוא ישירות אליו');
  await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await expect(page.locator('#cta')).toBeEnabled();
  await page.locator('#cta').click(); await page.waitForSelector('#lead');
  await expect(page.locator('#sel-sum')).toContainText('תיאום מס'); await expect(page.locator('#cs-text')).toContainText('נותן שירות לדוגמה'); await expect(page.locator('#cs-line')).toContainText('לא יועברו מספר זהות, מסמכים או התשובות המלאות שלי');
  await expect(page.locator('.abroad')).toContainText('מחוץ לישראל (אירופה וארצות הברית)');
  // ONE tick is required (draft wording, version single-2026-12-v1): the two earlier boxes are not in the form, and the tick is not pre-checked
  await expect(page.locator('#c-contact')).toHaveCount(0); await expect(page.locator('#c-transfer')).toHaveCount(0); await expect(page.locator('#c-consent')).not.toBeChecked();
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email);
  await page.click('#send'); await expect(page.locator('#e-consent')).toHaveText('כדי שנוכל להעביר את הפנייה לנותן השירות, יש לאשר את תיבת ההסכמה.'); expect((await sink(request)).length).toBe(before);
  await page.check('#c-consent'); await page.click('#send'); await page.waitForSelector('#done');
  await expect(page.locator('#done')).toContainText('מספר פנייה'); await expect(page.locator('#done')).toContainText('מצב הדגמה'); await expect(page.locator('#done')).toContainText('לא נשלח דבר לנותן שירות אמיתי'); await expect(page.locator('#done')).not.toContainText('נשלחו אל');   // a test mailbox is never called "sent"
  const box = await sink(request); expect(box.length).toBe(before + 1); const m = box[box.length - 1];
  expect(m.to).toBe('demo-provider@example.test'); expect(m.replyTo).toBe(FAMILY.email); expect(m.text).toContain(FAMILY.name); expect(m.text).toContain('תיאום מס'); expect(m.text).toContain('עבודה חלקית או אצל כמה מעסיקים'); expect(m.text).not.toContain('עבדתי חלק מהשנה');
  expect(google).toEqual([]);   // no request to Google at all (the fonts are this site's own)
});

test('changing the choice after the form opened updates the summary and the consent, and the consent must be given again', async ({ page }) => {
  await toResult(page, TAX);
  await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead'); await page.check('#c-consent');
  await page.locator('label.svc', { hasText: 'בדיקת והגשת החזר מס' }).click();
  await expect(page.locator('#sel-sum')).toContainText('בדיקת והגשת החזר מס'); await expect(page.locator('#cs-text')).toContainText('בדיקת והגשת החזר מס'); await expect(page.locator('#c-consent')).not.toBeChecked();
});

test('the stop: with the switch closed the family is not offered a choice (the earlier card), and a submit that was already open is refused politely with nothing sent', async ({ page, request, browser }) => {
  await toResult(page, TAX); await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead');
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email); await page.check('#c-consent');
  const before = (await sink(request)).length;
  await request.get(BASE + '/__demo/switch?open=0');   // an administrator presses the stop while the family is filling the form
  await page.click('#send'); await expect(page.locator('#form-err')).toContainText('כרגע אינו זמין'); expect((await sink(request)).length).toBe(before);
  // a NEW visitor (a new browser context: the public answer is cached for up to a minute, so a visitor who loaded it earlier may still see the choice, and the server refuses it then, as above)
  const ctx2 = await browser.newContext({ viewport: page.viewportSize(), locale: 'he-IL' }); const p2 = await ctx2.newPage();
  await toResult(p2, TAX); await expect(p2.locator('label.svc')).toHaveCount(0); await expect(p2.locator('#cta')).toContainText('אני רוצה שיחזרו אליי');   // the earlier, approved card
  await ctx2.close();
});

test('the administration shows the referral: state, attempts, the stop switch with its confirmation, and the request page', async ({ page, request }) => {
  await toResult(page, TAX); await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead');
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', '0509876543'); await page.fill('#f-email', FAMILY.email); await page.check('#c-consent'); await page.click('#send'); await page.waitForSelector('#done');
  await page.goto(BASE + '/admin/kaspchem/?test=yosi@example.test|admin'); await page.getByRole('button', { name: 'הפניות לספקים', exact: true }).click(); await page.waitForSelector('#refstate');
  await expect(page.locator('#refstate')).toContainText('פתוחה'); await expect(page.locator('#refstate')).toContainText('תיבת בדיקות בלבד');
  await expect(page.locator('#reftbl tbody tr').first()).toContainText('נשמרה בתיבת בדיקות'); await expect(page.locator('#reftbl tbody tr').first()).toContainText('1 מתוך 3');
  // the intended recipient is shown to the administrators; date and time on two lines, left to right
  await expect(page.locator('#reftbl tbody tr').first()).toContainText('demo-provider@example.test');
  const dt = page.locator('#reftbl tbody tr').first().locator('.dt'); expect((await dt.innerText()).replace(/\s+/g, ' ')).toMatch(/^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/); expect(await dt.locator('br').count()).toBe(1);
  await page.locator('button[data-open]').first().click(); await page.waitForSelector('#refarea table'); await expect(page.locator('#refarea')).toContainText('single-2026-12-v1'); await expect(page.locator('#refarea')).toContainText('לא הועברו מספר זהות');
  await page.locator('#x').click();
  await page.locator('#refstop').click(); await page.waitForSelector('#refgo'); await expect(page.locator('#refstate')).toContainText('עצורה');
  await page.locator('#refgo').click(); await expect(page.locator('#refstate')).toContainText('עצורה');   // opening needs the confirmation box: without it nothing changes
  await page.locator('#refok').check(); await page.locator('#refgo').click(); await page.waitForSelector('#refstop'); await expect(page.locator('#refstate')).toContainText('פתוחה');
});

test('no horizontal scroll and no clipped text on the chooser and the form at this width', async ({ page }) => {
  await toResult(page, TAX); await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead');
  const over = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(over.sw).toBeLessThanOrEqual(over.cw + 1);
});

// ---- the UX round of 3.12 (owner's review of the screens): a short result, the choice kept apart from the findings, a short two-consent form, honest words after sending ----------------------------------
async function toForm(page, svc) { await toResult(page, TAX); await page.locator('label.svc', { hasText: svc || 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead'); }

test('the result is short: what came up, then two ways on; nothing long is shown until the family chooses one', async ({ page }) => {
  await toResult(page, TAX, { closed: true });
  const sum = page.locator('.summary'); await expect(sum).toBeVisible(); await expect(sum.locator('.sumlist li')).toHaveCount(2);
  await expect(sum).toContainText('אינם אבחון, ואינם קובעים זכאות או צורך בשירות');   // general findings, not a diagnosis and not an entitlement
  const y = async (sel) => (await page.locator(sel).first().boundingBox()).y;
  expect(await y('.summary')).toBeLessThan(await y('#wb-self')); expect(await y('#wb-self')).toBeLessThan(await y('#wb-pro'));   // the summary, then the two ways
  await expect(page.locator('#wb-self')).toContainText('אני רוצה לבדוק ולטפל בעצמי'); await expect(page.locator('#wb-pro')).toContainText('אני רוצה עזרה מנותן שירות מקצועי');
  await expect(page.locator('#way-self')).toBeHidden(); await expect(page.locator('#way-pro')).toBeHidden();   // neither is open: no explanation, no price list forced on anyone
  if (page.viewportSize().width < 700) { const h = (await page.locator('#result').boundingBox()).height; expect(h).toBeLessThan(1150); }   // the closed result block was about 2800 px tall on a phone before the short layout
  // the first way: every next step and every official link, as one simple action each
  await page.locator('#wb-self').click(); await expect(page.locator('#wb-self')).toHaveAttribute('aria-expanded', 'true'); await expect(page.locator('#way-self')).toBeVisible(); await expect(page.locator('#way-pro')).toBeHidden();
  await expect(page.locator('#way-self')).toContainText('הצעד הבא'); const go = page.locator('#way-self .go-official').first(); await expect(go).toBeVisible(); await expect(go).toHaveText(/^לבדיקה באתר /); await expect(go).toHaveAttribute('href', /^https:\/\//);
  // the long label with the form number and the date the link was checked are kept, one tap away
  const more = page.locator('#way-self .links-more').first(); await expect(more).toHaveJSProperty('open', false); await more.locator('summary').click(); await expect(more).toContainText('הקישור נבדק');
  // the second way: the services, the prices, the way to the form; the first closes
  await page.locator('#wb-pro').click(); await expect(page.locator('#way-pro')).toBeVisible(); await expect(page.locator('#way-self')).toBeHidden(); await expect(page.locator('label.svc')).toHaveCount(2); await expect(page.locator('#cta')).toBeVisible();
  await page.locator('#wb-pro').click(); await expect(page.locator('#way-pro')).toBeHidden();   // pressing the open one closes it
});

test('the headline is warm but not a promise; the chip still says the results are preliminary', async ({ page }) => {
  await toResult(page, TAX, { closed: true });
  await expect(page.locator('#rt')).toHaveText('יפה! מצאנו 2 נושאים שכדאי לכם לבדוק'); await expect(page.locator('.warm')).toHaveText('ייתכן שמגיעים לכם כספים או הטבות שלא ניצלתם!');
  await expect(page.locator('.prelim')).toHaveText('תוצאות ראשוניות בלבד');
  for (const bad of ['זכאים', 'נמצאו כספים', 'קיבלתם', 'בוודאות']) await expect(page.locator('.head')).not.toContainText(bad);
});

test('a general finding is not a service: the choice is the family\'s own, nothing is pre-selected or called a need, the price is stated once, and the no-payment sentence is there', async ({ page }) => {
  await toResult(page, TAX);
  await expect(page.locator('input[name=svc]:checked')).toHaveCount(0);
  const pro = page.locator('#way-pro'); await expect(pro).toContainText('זו בחירה שלכם, והבדיקה אינה קובעת שאתם זקוקים לשירות מסוים');
  await expect(pro).toContainText('המחיר שמוצג הוא המחיר המוסכם לשירות, והתשלום הוא ישירות אליו');
  await expect(pro).toContainText('בחירת השירות והשארת הפרטים אינן מחייבות בתשלום');
  for (const bad of ['המחיר הסופי נקבע', 'מומלץ', 'מתאים לכם', 'הכי מתאים']) await expect(page.locator('body')).not.toContainText(bad);
  await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead');
  await expect(page.locator('#sel-sum')).toContainText('80 ₪ (מחיר מוסכם)'); await expect(page.locator('body')).not.toContainText('המחיר הסופי נקבע');
});

test('the progress bar: a check inside each finished step and a visible percentage, on a phone too, nothing clipped', async ({ page }) => {
  await page.goto(BASE + '/kaspchem/check/tax-refunds');
  await expect(page.locator('.pmeta .pct b')).toHaveText('0%'); await expect(page.locator('.progress.segs span .ck')).toHaveCount(0);
  await page.locator('button', { hasText: /^\s*עבדתי חלק מהשנה\s*$/ }).first().click(); await expect(page.locator('.progress.segs span.done .ck')).toHaveCount(1);
  const pct = page.locator('.pmeta .pct b'); await expect(pct).toHaveText(/^[1-9]\d?%$/);
  await page.locator('button', { hasText: /^\s*כן\s*$/ }).first().click(); await expect(page.locator('.progress.segs span.done .ck')).toHaveCount(2);
  // the percentage is inside the screen and not cut; the step line ("question X of Y") is for screen readers only, so it does not repeat the bar
  const vw = page.viewportSize().width; const box = await pct.boundingBox(); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(vw);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vw + 1);
  await expect(page.locator('.pmeta .sr')).toContainText('שאלה 3 מתוך'); expect(await page.locator('.pmeta .sr').evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(2);
  await expect(page.locator('.progress.segs')).toHaveAttribute('role', 'progressbar');   // the real accessible progress is unchanged
});

test('the success screen: a short coin animation under the tick, once, still for reduced motion, and nothing in it about money found', async ({ page }) => {
  await toForm(page);
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email); await page.check('#c-consent');
  await page.click('#send'); await page.waitForSelector('#done');
  await expect(page.locator('.coinpile')).toHaveAttribute('aria-hidden', 'true'); await expect(page.locator('.coinpile .cp')).toHaveCount(6);
  expect(await page.locator('.coinpile .cp').first().evaluate((e) => getComputedStyle(e).animationIterationCount)).toBe('1');   // once
  await expect(page.locator('#done .tick')).toBeVisible(); await expect(page.locator('#done')).not.toContainText('נמצא כסף');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.locator('.coinpile .cp').first().evaluate((e) => getComputedStyle(e).animationName)).toBe('none');   // reduced motion: the pile is simply there
});

test('the form: ONE tick (draft wording), not pre-checked, no other consent box, the provider and the service named, what is sent visible, price, payment and rights one tap away, the storage abroad stated', async ({ page }) => {
  await toForm(page);
  await expect(page.locator('#c-consent')).toBeVisible(); await expect(page.locator('#c-consent')).not.toBeChecked(); await expect(page.locator('#c-contact')).toHaveCount(0); await expect(page.locator('#c-transfer')).toHaveCount(0);
  await expect(page.locator('#sel-sum')).toContainText('נותן השירות: [דמו] נותן שירות לדוגמה'); await expect(page.locator('#sel-sum')).toContainText('[דמו] תיאום מס');   // the chosen provider and service are clear above the form
  const label = (await page.locator('#cs-text').innerText()).replace(/\s+/g, ' ').trim();
  expect(label).toBe('אני מאשר/ת שכספכם ישמרו את הפרטים שלי ויעבירו אותם אוטומטית, בדוא״ל, אל [דמו] נותן שירות לדוגמה (נותן שירות עצמאי), כדי שייצור איתי קשר בנושא [דמו] תיאום מס בלבד, בהתאם למדיניות הפרטיות.');
  await expect(page.locator('#cs-text a')).toHaveAttribute('href', '/kaspchem/privacy'); await expect(page.locator('#cs-text a')).toHaveAttribute('target', '_blank');
  await expect(page.locator('#cs-line')).toBeVisible(); expect((await page.locator('#cs-line').innerText()).replace(/\s+/g, ' ').trim()).toBe('יועברו: שם, טלפון, דוא״ל, השירות שבחרתי וכותרות הממצאים מהבדיקה בלבד. לא יועברו מספר זהות, מסמכים או התשובות המלאות שלי.');
  const more = page.locator('.tr-more'); await expect(more).toHaveJSProperty('open', false);
  await more.locator('summary').click(); await expect(page.locator('#tr-more')).toContainText('המחיר שמוצג, 80 ₪, הוא המחיר המוסכם לשירות הזה'); await expect(page.locator('#tr-more')).toContainText('התשלום הוא ישירות לנותן השירות ולא דרך כספכם'); await expect(page.locator('#tr-more')).toContainText('תיקון או מחיקה');
  await expect(page.locator('.abroad')).toHaveText('בשליחה אתם מסכימים שהמידע יישמר ויעובד גם מחוץ לישראל (אירופה וארצות הברית), כמפורט במדיניות הפרטיות.');
  // the details follow a changed choice, and the tick must be given again
  await page.check('#c-consent'); await page.locator('label.svc', { hasText: 'בדיקת והגשת החזר מס' }).click();
  await expect(page.locator('#c-consent')).not.toBeChecked(); await expect(page.locator('#tr-more')).toContainText('המחיר שמוצג, 120 ₪'); await expect(page.locator('#cs-text')).toContainText('[דמו] בדיקת והגשת החזר מס');
});

test('one tick, one message to the server: nothing is posted before the tick; after it exactly one request says consentMode single with both consents true; the tick text is fully visible and the page does not scroll sideways', async ({ page }) => {
  const posts = []; page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/kaspchem\/lead/.test(r.url())) posts.push(JSON.parse(r.postData() || '{}')); });
  await toForm(page);
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email);
  await page.click('#send'); await expect(page.locator('#e-consent')).toContainText('יש לאשר את תיבת ההסכמה'); expect(posts.length).toBe(0);   // an unticked form is refused in the browser and nothing is sent
  const vw = page.viewportSize().width; const t = page.locator('#cs-text'); const box = await t.boundingBox(); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(vw + 1);
  expect(await t.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)).toBe(true);   // nothing of the sentence is cut
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vw + 1);
  await page.check('#c-consent'); await page.click('#send'); await page.waitForSelector('#done');
  expect(posts.length).toBe(1); expect(posts[0].consentMode).toBe('single'); expect(posts[0].consentContact).toBe(true); expect(posts[0].consentTransfer).toBe(true); expect(typeof posts[0].pricingId).toBe('number');
});

test('double submit: two quick clicks and two presses of Enter on the ticked form reach the lead endpoint ONCE, and leave ONE message in the sink and ONE ledger row', async ({ page, request }) => {
  const calls = []; await page.route('**/api/kaspchem/lead', async (route) => { calls.push(route.request().method()); await new Promise((r) => setTimeout(r, 900)); await route.continue(); });   // the answer is slow, so the form is still on the screen while the second click and the Enters arrive
  const sink0 = (await sink(request)).length, led0 = (await ledgerRows(request)).length;
  await toForm(page); await fillAll(page); await page.check('#c-consent');
  await page.locator('#send').dblclick();                      // two clicks in a row
  await expect(page.locator('#send')).toBeDisabled();           // the first one disabled the button while the answer is on its way
  await page.locator('#f-name').focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');   // and two Enters: the form's default button is disabled, so nothing is submitted
  await page.waitForSelector('#done');
  expect(calls.length).toBe(1); expect((await sink(request)).length).toBe(sink0 + 1); expect((await ledgerRows(request)).length).toBe(led0 + 1);
  const last = (await ledgerRows(request)).slice(-1)[0]; expect([last.status, last.consent_mode, last.consent_version]).toEqual(['sunk', 'single', 'single-2026-12-v1']);
});

test('refusal and errors: unticked sends nothing; a network failure keeps the typed fields and the tick and shows the form error; a retry sends exactly one message', async ({ page, request }) => {
  let calls = 0, abortFirst = true; await page.route('**/api/kaspchem/lead', async (route) => { calls++; if (abortFirst) { abortFirst = false; return route.abort('failed'); } return route.continue(); });
  const sink0 = (await sink(request)).length, led0 = (await ledgerRows(request)).length;
  await toForm(page); await fillAll(page);
  // not ticked: the single error text, no request, nothing in the sink
  await page.click('#send'); await expect(page.locator('#e-consent')).toHaveText('כדי שנוכל להעביר את הפנייה לנותן השירות, יש לאשר את תיבת ההסכמה.');
  expect(calls).toBe(0); expect((await sink(request)).length).toBe(sink0); expect((await ledgerRows(request)).length).toBe(led0);
  // ticked, but the connection fails: the form stays, with the typed fields and the tick, and says so
  await page.check('#c-consent'); await page.click('#send');
  await expect(page.locator('#form-err')).toContainText('לא הצלחנו לקלוט את הפנייה'); expect(calls).toBe(1);
  await expect(page.locator('#f-name')).toHaveValue(FAMILY.name); await expect(page.locator('#f-phone')).toHaveValue(FAMILY.phone); await expect(page.locator('#f-email')).toHaveValue(FAMILY.email); await expect(page.locator('#c-consent')).toBeChecked();
  await expect(page.locator('#send')).toBeEnabled(); await expect(page.locator('#send')).toHaveText('שליחה');
  expect((await sink(request)).length).toBe(sink0); expect((await ledgerRows(request)).length).toBe(led0);   // the failed attempt never reached the server
  // the retry works and sends exactly one message
  await page.click('#send'); await page.waitForSelector('#done');
  expect(calls).toBe(2); expect((await sink(request)).length).toBe(sink0 + 1); expect((await ledgerRows(request)).length).toBe(led0 + 1);
});

test('the older route is unchanged: with the stop switch closed the form has the single contact box with the earlier wording and no transfer wording', async ({ page, request, browser }) => {
  await request.get(BASE + '/__demo/switch?open=0');
  const ctx = await browser.newContext({ viewport: page.viewportSize(), locale: 'he-IL' }); const p = await ctx.newPage();
  await toResult(p, TAX); await p.locator('#cta').click(); await p.waitForSelector('#lead');
  await expect(p.locator('#c-contact')).toBeVisible(); await expect(p.locator('#c-consent')).toHaveCount(0); await expect(p.locator('.abroad')).toHaveCount(0);
  expect((await p.locator('label.check').first().innerText()).replace(/\s+/g, ' ').trim()).toBe('אני מאשר/ת שכספכם יחזרו אליי בנושא הבדיקה וישמרו את הפרטים שלי לצורך הטיפול בבקשה, בהתאם למדיניות הפרטיות. הפרטים שלי יועברו לנותן שירות רק אחרי שאאשר זאת.');
  await ctx.close();
});

for (const [status, must, mustNot] of [
  ['sent', ['נמסרו לשירות הדואר', 'אין לנו אישור שההודעה הגיעה אליו או שנקראה', 'אמור ליצור איתכם קשר', 'מספר פנייה'], ['נשלחו אל', 'והוא יפנה', 'מצב הדגמה']],
  ['failed', ['ההעברה אל', 'טרם הושלמה', 'לא הועברו לאף גורם אחר', 'אין צורך למלא את הטופס שוב'], ['נשלחו אל', 'נמסרו לשירות הדואר']]
]) {
  test('the message after sending says what is true when the state is "' + status + '" (handed to the mail service is not delivered; a failure is not hidden)', async ({ page }) => {
    await page.route('**/api/kaspchem/lead', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ref: 7, referral: { status, provider: 'נותן שירות לדוגמה', service: 'תיאום מס', mail_mode: status === 'sent' ? 'live' : null } }) }));   // the answer only: no request reaches the server, no message anywhere
    await toForm(page);
    await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email); await page.check('#c-consent');
    await page.click('#send'); await page.waitForSelector('#done');
    for (const m of must) await expect(page.locator('#done')).toContainText(m);
    for (const m of mustNot) await expect(page.locator('#done')).not.toContainText(m);
  });
}

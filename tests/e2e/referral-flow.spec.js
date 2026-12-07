// The family path of the automatic referral (3.12), in a real browser, on the local referral demo (tests/referral-demo-server.js): invented data, a mail SINK as the only mailbox, nothing leaves the machine.
// First question to the "e-mail" the provider would get: result, the service chooser, the form with its one consent box (the lawyer, 4.12), the success message with the request number, and what the administration shows.
const { test, expect } = require('@playwright/test');
const { openScreen } = require('./admin-nav');
const { startReferralDemo } = require('../referral-demo-server');

const PORT = 4362, BASE = 'http://localhost:' + PORT;
let demo;
test.beforeAll(async () => { demo = await startReferralDemo(PORT); });
test.afterAll(async () => { await demo.close(); });
test.beforeEach(async ({ request }) => { await request.get(BASE + '/__demo/switch?open=1'); });

const FAMILY = { name: 'דנה לוי', phone: '0501234567', email: 'dana.levi@example.test' };
const TAX = ['שכיר/ה חלק מהשנה (גם בשילוב עם לימוד)', 'יותר ממעסיק אחד באותה שנה', /^(לא הוגש ולא קיבלנו|לא - תעזרו לי לבדוק)$/, 'לא היה שינוי', 'לא'];
async function toResult(page, answers, opts) {
  await page.goto(BASE + '/kaspchem/check/tax-refunds');
  for (const a of answers) { await page.getByRole('radio', { name: a, exact: true }).first().click(); await page.waitForTimeout(150); }
  await page.waitForSelector('.paths');
  if (!(opts && opts.closed)) { const wb = page.locator('#wb-pro'); if (await wb.count()) await wb.click(); }   // the way "I want help from a professional" opens the services
}
const sink = async (request) => (await (await request.get(BASE + '/__demo/sink.json')).json());

test('the whole path: choose a service, give the consent, see the request number and the truth about the transfer, and the provider\'s message is in the sink (and only there)', async ({ page, request }) => {
  const google = []; page.on('request', (r) => { if (/google/.test(new URL(r.url()).host)) google.push(r.url()); });
  const before = (await sink(request)).length;
  await toResult(page, TAX);
  // the chooser: both services of the topic, each with its provider and price, none chosen, the next step disabled
  const rows = page.locator('label.svc'); await expect(rows).toHaveCount(2);
  await expect(page.locator('#cta')).toBeDisabled();
  await expect(rows.first()).toContainText('נותן שירות לדוגמה'); await expect(page.locator('.paths')).toContainText('המחיר שמוצג הוא המחיר המוסכם לשירות, והתשלום הוא ישירות אליו');
  await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await expect(page.locator('#cta')).toBeEnabled();
  await page.locator('#cta').click(); await page.waitForSelector('#lead');
  await expect(page.locator('#sel-sum')).toContainText('תיאום מס'); await expect(page.locator('#sel-sum')).toContainText('נותן שירות לדוגמה'); await expect(page.locator('#sel-sum .sent-line')).toContainText('יועברו לנותן השירות: שם, טלפון, דוא״ל, השירות שבחרתם וכותרות הממצאים מהבדיקה');
  // one box, and without it nothing is sent
  await expect(page.locator('#lead input[type=checkbox]')).toHaveCount(1);
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email);
  await page.click('#send'); await expect(page.locator('#e-consent')).not.toBeEmpty(); expect((await sink(request)).length).toBe(before);
  await page.check('#c-consent'); await page.click('#send'); await page.waitForSelector('#done');
  await expect(page.locator('#done')).toContainText('מספר פנייה'); await expect(page.locator('#done')).toContainText('מצב הדגמה'); await expect(page.locator('#done')).toContainText('לא נשלח דבר לנותן שירות אמיתי'); await expect(page.locator('#done')).not.toContainText('נשלחו אל');   // a test mailbox is never called "sent"
  const box = await sink(request); expect(box.length).toBe(before + 1); const m = box[box.length - 1];
  expect(m.to).toBe('demo-provider@example.test'); expect(m.replyTo).toBe(FAMILY.email); expect(m.text).toContain(FAMILY.name); expect(m.text).toContain('תיאום מס'); expect(m.text).toContain('עבודה חלקית או אצל כמה מעסיקים'); expect(m.text).not.toContain('עבדתי חלק מהשנה');
  expect(google).toEqual([]);   // no request to Google at all (the fonts are this site's own)
});

test('changing the choice after the form opened updates the summary, and the consent must be given again', async ({ page }) => {
  await toResult(page, TAX);
  await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead'); await page.check('#c-consent');
  await page.locator('label.svc', { hasText: 'בדיקת והגשת החזר מס' }).click();
  await expect(page.locator('#sel-sum')).toContainText('בדיקת והגשת החזר מס'); await expect(page.locator('#c-consent')).not.toBeChecked();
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
  await page.goto(BASE + '/admin/kaspchem/?test=yosi@example.test|admin'); await openScreen(page, 'referrals'); await page.waitForSelector('#refstate');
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
  await expect(page.locator('#way-self')).toContainText('מה עושים'); const go = page.locator('#way-self .go-official').first(); await expect(go).toBeVisible(); await expect(go).toHaveText(/^לבדיקה באתר /); await expect(go).toHaveAttribute('href', /^https:\/\//);
  // the long label with the form number and the date the link was checked are kept, one tap away
  const more = page.locator('#way-self .rs-more').first(); await expect(more).toHaveJSProperty('open', false); await more.locator('summary').click(); await expect(more).toContainText('הקישור נבדק');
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
  await page.getByRole('radio', { name: 'שכיר/ה חלק מהשנה (גם בשילוב עם לימוד)', exact: true }).first().click(); await expect(page.locator('.progress.segs span.done .ck')).toHaveCount(1);
  const pct = page.locator('.pmeta .pct b'); await expect(pct).toHaveText(/^[1-9]\d?%$/);
  await page.getByRole('radio', { name: 'יותר ממעסיק אחד באותה שנה', exact: true }).first().click(); await expect(page.locator('.progress.segs span.done .ck')).toHaveCount(2);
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

test('the form: one consent box in the lawyer\'s words, no marketing said in bold, the privacy policy one tap away, what is passed on named beside the choice', async ({ page }) => {
  await toForm(page);
  await expect(page.locator('#lead input[type=checkbox]')).toHaveCount(1); await expect(page.locator('#c-consent')).toBeVisible();
  const text = await page.locator('#consent-text').innerText();
  for (const must of ['אני מאשר/ת שכספכם או נותן השירות מטעמם הפועל כעצמאי', 'ייצור איתי קשר בנושאים שהוצגו לי', 'בהתאם למדיניות הפרטיות', 'אנחנו לא שולחים מיילים שיווקיים כלל!']) expect(text).toContain(must);
  await expect(page.locator('#consent-text a')).toHaveAttribute('href', '/kaspchem/privacy');
  expect(Number(await page.locator('#consent-text .no-mkt').evaluate((e) => getComputedStyle(e).fontWeight))).toBeGreaterThanOrEqual(700);
  await expect(page.locator('#sel-sum')).toContainText('80 ₪ (מחיר מוסכם)'); await expect(page.locator('#sel-sum .sent-line')).toContainText('יועברו לנותן השירות');
  // the summary follows a changed choice, and the consent must be given again
  await page.check('#c-consent'); await page.locator('label.svc', { hasText: 'בדיקת והגשת החזר מס' }).click();
  await expect(page.locator('#c-consent')).not.toBeChecked(); await expect(page.locator('#sel-sum')).toContainText('120 ₪');
});

test('an e-mail address that cannot take mail is returned to the family before anything is stored or sent', async ({ page, request }) => {
  const before = (await sink(request)).length;
  await toForm(page);
  await page.fill('#f-name', 'מאיה רון'); await page.fill('#f-phone', '0504447766'); await page.fill('#f-email', 'maya@nodomain.example.test'); await page.check('#c-consent');
  await page.click('#send'); await expect(page.locator('#e-email')).toContainText('לא מצאנו תיבות דואר'); await expect(page.locator('#done')).toHaveCount(0); await expect(page.locator('#send')).toBeEnabled();
  expect((await sink(request)).length).toBe(before);
  await page.fill('#f-email', 'maya@example.test'); await page.click('#send'); await page.waitForSelector('#done'); expect((await sink(request)).length).toBe(before + 1);
});

for (const [status, must, mustNot] of [
  ['sent', ['נמסרו לשירות הדואר', 'אין לנו אישור שההודעה הגיעה אליו או שנקראה', 'אמור ליצור איתכם קשר', 'מספר פנייה'], ['נשלחו אל', 'והוא יפנה', 'מצב הדגמה']],
  ['failed', ['הפנייה נשמרה אצלנו', 'לא קיבלנו אישור שההודעה אל', 'אין צורך למלא את הטופס שוב'], ['נשלחו אל', 'נמסרו לשירות הדואר', 'לא הועברו']],
  ['unconfirmed', ['הפנייה נשמרה אצלנו', 'לא קיבלנו אישור שההודעה אל', 'נבדוק ונטפל בהעברה'], ['נשלחו אל', 'נמסרו לשירות הדואר', 'לא הועברו']]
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

// ---- audit F2 (3.12): the same details asking for the same service again are told only that such a request was already received (the server found it; nothing new was created or sent) --------------------------------
const DUPLICATE_SAYS = ['פנייה עם אותם פרטים לשירות הזה כבר התקבלה לאחרונה', 'לא יצרנו פנייה נוספת', 'לא שלחנו הודעה נוספת', 'אין צורך למלא את הטופס שוב'];
test('a duplicate answer shows no request number and nothing about the state of the earlier request, even if the answer carried them, and promises no time', async ({ page }) => {
  await page.route('**/api/kaspchem/lead', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ref: 7, duplicate: true, referral: { status: 'sent', provider: 'נותן שירות לדוגמה', service: 'תיאום מס', mail_mode: 'live' } }) }));   // the answer only: no request reaches the server
  await toForm(page);
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email); await page.check('#c-consent');
  await page.click('#send'); await page.waitForSelector('#done');
  const done = page.locator('#done');
  for (const m of DUPLICATE_SAYS) await expect(done).toContainText(m);
  await expect(done.locator('.refno')).toHaveCount(0);
  for (const m of ['מספר פנייה', 'נמסרו לשירות הדואר', 'טרם הושלמה', 'נותן שירות לדוגמה']) await expect(done).not.toContainText(m);
  expect((await done.innerText())).not.toMatch(/מיד|בקרוב|תוך d|עוד היום|שעות/);
});

test('on the real route: a repeat of the same details for the same service is not saved or sent again; another service, and another person on the same phone, are new requests', async ({ page, request }) => {
  test.setTimeout(200000);   // four full paths in one test (about 12 s each)
  await demo.pg.query('DELETE FROM rate_limits');   // the server of this spec keeps the real limit of 5 requests an hour per address, and the tests above have used most of it
  const DUP = { name: 'יעל ברק', phone: '0503339911', email: 'yael.barak@example.test' };
  const SIBLING = { name: 'עומר ברק', phone: DUP.phone, email: 'omer.barak@example.test' };
  const before = (await sink(request)).length;
  const submit = async (who, service) => {
    await toForm(page, service);
    await page.fill('#f-name', who.name); await page.fill('#f-phone', who.phone); await page.fill('#f-email', who.email); await page.check('#c-consent');
    await page.click('#send'); await page.waitForSelector('#done');
    const no = page.locator('#done .refno strong');
    return { text: await page.locator('#done').innerText(), no: (await no.count()) ? await no.innerText() : null };
  };
  const first = await submit(DUP, 'בדיקת והגשת החזר מס'); expect(first.text).not.toContain('כבר התקבלה לאחרונה'); expect(first.no).toBeTruthy(); expect((await sink(request)).length).toBe(before + 1);
  const second = await submit(DUP, 'בדיקת והגשת החזר מס');
  for (const m of DUPLICATE_SAYS) expect(second.text).toContain(m);
  expect(second.no).toBeNull();
  expect((await sink(request)).length).toBe(before + 1);   // still one message
  // another service for the same person is a new request
  const other = await submit(DUP, 'תיאום מס'); expect(other.text).not.toContain('כבר התקבלה לאחרונה'); expect((await sink(request)).length).toBe(before + 2);
  // another person with the same phone number, the same service: a new request, told nothing about the first person's request
  const sib = await submit(SIBLING, 'בדיקת והגשת החזר מס');
  expect(sib.text).not.toContain('כבר התקבלה לאחרונה'); expect(sib.text).not.toContain(DUP.name); expect(sib.no).toBeTruthy(); expect(sib.no).not.toBe(first.no);
  expect((await sink(request)).length).toBe(before + 3);
  const last = (await sink(request)).slice(-1)[0], all = JSON.stringify(last);
  expect(all).toContain(SIBLING.email); expect(all).not.toContain(DUP.email);
});

// ---- audit F3 (3.12): a referral held because the details on the applicant record differ from the confirmed ones is explained in Hebrew; there is nothing to retry ----------------------------------------------
test('the administration explains a referral held for different contact details (contact_changed) and offers no retry for it, while an ordinary hold still offers one', async ({ page }) => {
  const row = (rid, why) => JSON.stringify({ v: 1, request_id: rid, applicant_id: 1, service_id: 502, service_name: '[דמו] תיאום מס', pricing_id: 602, price: 80, professional_id: 701, provider_name: '[דמו] נותן שירות לדוגמה', recipient: 'demo-provider@example.test', consent_version: 'x', consent_at: new Date().toISOString(), fields_sent: [], status: 'held', attempts: 0, last_error: why, created_at: new Date().toISOString() });
  for (const [rid, why] of [[9001, 'contact_changed'], [9002, 'contact_unverified'], [9003, 'mail_blocked:stop_switch_closed']]) await demo.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, 'test')", ['private.referral.' + rid + '.502', row(rid, why)]);
  try {
    await page.goto(BASE + '/admin/kaspchem/?test=yosi@example.test|admin'); await openScreen(page, 'referrals'); await page.waitForSelector('#reftbl');
    const tr = (rid) => page.locator('#reftbl tbody tr', { has: page.locator('button[data-open="' + rid + '"]') });
    await expect(tr(9001)).toContainText('לא נשלחה: פרטי הפונה ברשומה (שם או דוא״ל) שונים מהפרטים שהפונה אישר'); await expect(tr(9001).locator('button[data-retry]')).toHaveCount(0);
    await expect(tr(9002)).toContainText('לא נשלחה: אי אפשר לאמת שפרטי הפונה ברשומה הם אלה שאושרו'); await expect(tr(9002).locator('button[data-retry]')).toHaveCount(0);
    await expect(tr(9003)).toContainText('מתג העצירה סגור'); await expect(tr(9003).locator('button[data-retry]')).toHaveCount(1);
    for (const rid of [9001, 9002]) await expect(tr(rid).locator('.pill')).toContainText('מוחזקת, לא נשלחה');
  } finally { await demo.pg.query("DELETE FROM settings WHERE key LIKE 'private.referral.900_.502'"); }
});

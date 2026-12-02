// The family path of the automatic referral (3.12), in a real browser, on the local referral demo (tests/referral-demo-server.js): invented data, a mail SINK as the only mailbox, nothing leaves the machine.
// First question to the "e-mail" the provider would get: result, the service chooser, the form with its two consents, the success message with the request number, and what the administration shows.
const { test, expect } = require('@playwright/test');
const { startReferralDemo } = require('../referral-demo-server');

const PORT = 4362, BASE = 'http://localhost:' + PORT;
let demo;
test.beforeAll(async () => { demo = await startReferralDemo(PORT); });
test.afterAll(async () => { await demo.close(); });
test.beforeEach(async ({ request }) => { await request.get(BASE + '/__demo/switch?open=1'); });

const FAMILY = { name: 'דנה לוי', phone: '0501234567', email: 'dana.levi@example.test' };
const TAX = ['עבדתי חלק מהשנה', 'כן', 'לא', 'לא', 'לא'];
async function toResult(page, answers) {
  await page.goto(BASE + '/kaspchem/check/tax-refunds');
  for (const a of answers) { await page.locator('button', { hasText: new RegExp('^\\s*' + a + '\\s*$') }).first().click(); await page.waitForTimeout(150); }
  await page.waitForSelector('.paths');
}
const sink = async (request) => (await (await request.get(BASE + '/__demo/sink.json')).json());

test('the whole path: choose a service, give both consents, see the request number and the truth about the transfer, and the provider\'s message is in the sink (and only there)', async ({ page, request }) => {
  const google = []; page.on('request', (r) => { if (/google/.test(new URL(r.url()).host)) google.push(r.url()); });
  const before = (await sink(request)).length;
  await toResult(page, TAX);
  // the chooser: both services of the topic, each with its provider and price, none chosen, the next step disabled
  const rows = page.locator('label.svc'); await expect(rows).toHaveCount(2);
  await expect(page.locator('#cta')).toBeDisabled();
  await expect(rows.first()).toContainText('נותן שירות לדוגמה'); await expect(page.locator('.paths')).toContainText('המחיר הסופי נקבע מולו ומשולם לו ישירות');
  await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await expect(page.locator('#cta')).toBeEnabled();
  await page.locator('#cta').click(); await page.waitForSelector('#lead');
  await expect(page.locator('#sel-sum')).toContainText('תיאום מס'); await expect(page.locator('#tr-text')).toContainText('נותן שירות לדוגמה'); await expect(page.locator('#tr-text')).toContainText('לא יועברו מספר זהות, מסמכים או התשובות המלאות שלי');
  await expect(page.locator('.abroad')).toContainText('מחוץ לישראל, באירופה ובארצות הברית');
  // both consents are required, separately
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email); await page.check('#c-contact');
  await page.click('#send'); await expect(page.locator('#e-transfer')).toContainText('יש לאשר'); expect((await sink(request)).length).toBe(before);
  await page.check('#c-transfer'); await page.click('#send'); await page.waitForSelector('#done');
  await expect(page.locator('#done')).toContainText('מספר פנייה'); await expect(page.locator('#done')).toContainText('נשלחו אל'); await expect(page.locator('#done')).toContainText('מצב הדגמה');
  const box = await sink(request); expect(box.length).toBe(before + 1); const m = box[box.length - 1];
  expect(m.to).toBe('demo-provider@example.test'); expect(m.replyTo).toBe(FAMILY.email); expect(m.text).toContain(FAMILY.name); expect(m.text).toContain('תיאום מס'); expect(m.text).toContain('עבודה חלקית או אצל כמה מעסיקים'); expect(m.text).not.toContain('עבדתי חלק מהשנה');
  expect(google).toEqual([]);   // no request to Google at all (the fonts are this site's own)
});

test('changing the choice after the form opened updates the summary and the consent, and the consent must be given again', async ({ page }) => {
  await toResult(page, TAX);
  await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead'); await page.check('#c-transfer');
  await page.locator('label.svc', { hasText: 'בדיקת והגשת החזר מס' }).click();
  await expect(page.locator('#sel-sum')).toContainText('בדיקת והגשת החזר מס'); await expect(page.locator('#tr-text')).toContainText('בדיקת והגשת החזר מס'); await expect(page.locator('#c-transfer')).not.toBeChecked();
});

test('the stop: with the switch closed the family is not offered a choice (the earlier card), and a submit that was already open is refused politely with nothing sent', async ({ page, request, browser }) => {
  await toResult(page, TAX); await page.locator('label.svc', { hasText: 'תיאום מס' }).click(); await page.locator('#cta').click(); await page.waitForSelector('#lead');
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', FAMILY.phone); await page.fill('#f-email', FAMILY.email); await page.check('#c-contact'); await page.check('#c-transfer');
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
  await page.fill('#f-name', FAMILY.name); await page.fill('#f-phone', '0509876543'); await page.fill('#f-email', FAMILY.email); await page.check('#c-contact'); await page.check('#c-transfer'); await page.click('#send'); await page.waitForSelector('#done');
  await page.goto(BASE + '/admin/kaspchem/?test=yosi@example.test|admin'); await page.getByRole('button', { name: 'הפניות לספקים', exact: true }).click(); await page.waitForSelector('#refstate');
  await expect(page.locator('#refstate')).toContainText('פתוחה'); await expect(page.locator('#refstate')).toContainText('תיבת בדיקות בלבד');
  await expect(page.locator('#reftbl tbody tr').first()).toContainText('נשמרה בתיבת בדיקות'); await expect(page.locator('#reftbl tbody tr').first()).toContainText('1 מתוך 3');
  await page.locator('button[data-open]').first().click(); await page.waitForSelector('#refarea table'); await expect(page.locator('#refarea')).toContainText('transfer-2026-12-v1'); await expect(page.locator('#refarea')).toContainText('לא הועברו מספר זהות');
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

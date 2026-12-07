// 1.1 item 16 in a real browser, on the local referral demo (tests/referral-demo-server.js): invented providers, a mail SINK as the only mailbox, nothing leaves the machine.
// Several services after a result: nothing ticked, one form, a box for each provider, a request and a message for each, and each provider learns only about its own service.
const { test, expect } = require('@playwright/test');
const { openScreen } = require('./admin-nav');
const { startReferralDemo } = require('../referral-demo-server');

const PORT = 4366, BASE = 'http://localhost:' + PORT;
let demo;
test.beforeAll(async () => { demo = await startReferralDemo(PORT, { multi: true }); });
test.afterAll(async () => { await demo.close(); });
test.beforeEach(async ({ request }) => { await request.get(BASE + '/__demo/switch?open=1'); await request.get(BASE + '/__demo/multi?on=1'); });

const TAX = ['עבדתי חלק מהשנה', 'כן', 'לא', 'לא', 'לא'];
const sink = async (request) => (await (await request.get(BASE + '/__demo/sink.json')).json());
async function toResult(page) {
  await page.goto(BASE + '/kaspchem/check/tax-refunds');
  for (const a of TAX) { await page.locator('button', { hasText: new RegExp('^\\s*' + a + '\\s*$') }).first().click(); await page.waitForTimeout(150); }
  await page.waitForSelector('#result h1');
}
const row = (page, name) => page.locator('label.svc', { hasText: name });
const noScroll = async (page) => { const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })); expect(o.sw).toBeLessThanOrEqual(o.cw + 2); };
async function fill(page, phone) { await page.fill('#f-name', 'דנה לוי'); await page.fill('#f-phone', phone); await page.fill('#f-email', 'dana.levi@example.test'); }

test('two services of two providers: nothing ticked, one form, a box for each provider, two requests and two separate messages', async ({ page, request }) => {
  const before = (await sink(request)).length;
  await toResult(page);
  await expect(page.locator('#svm label.svc')).toHaveCount(3);
  await expect(page.locator('#svm input:checked')).toHaveCount(0);
  await expect(page.locator('#svm-go')).toBeDisabled();
  await expect(page.locator('#svm')).toContainText('בתחום שבדקתם'); await expect(page.locator('#svm')).toContainText('שירותים בתחומים נוספים');
  await expect(page.locator('.svm-quick')).toHaveCount(0);
  await expect(page.locator('#wb-pro')).toHaveCount(0);   // the single choice is not offered next to it
  await row(page, 'תיאום מס').click(); await row(page, 'תנאי המשכנתה').click();
  await expect(page.locator('#svm-go')).toContainText('2 שירותים');
  await noScroll(page);
  await page.locator('#svm-go').click(); await page.waitForSelector('#lead');
  await expect(page.locator('.c-prov')).toHaveCount(2);
  await expect(page.locator('#multi-consent')).toContainText('נותן שירות לדוגמה'); await expect(page.locator('#multi-consent')).toContainText('יועץ משכנתאות לדוגמה');
  await expect(page.locator('#multi-consent .sent-line')).toContainText('לכל נותן שירות יועברו רק');
  await fill(page, '0501234567');
  await page.check('#c-consent'); await page.locator('.c-prov').first().check();   // one provider's box left open
  await page.click('#send'); await expect(page.locator('#e-consent')).toContainText('כל תיבות האישור'); expect((await sink(request)).length).toBe(before);
  await noScroll(page);
  await page.locator('.c-prov').nth(1).check(); await page.click('#send'); await page.waitForSelector('#done');
  await expect(page.locator('.multi-done li')).toHaveCount(2); await expect(page.locator('#done')).toContainText('מצב הדגמה'); await expect(page.locator('#svm')).toBeHidden();
  await noScroll(page);
  const box = (await sink(request)).slice(before); expect(box.map((m) => m.to).sort()).toEqual(['demo-mortgage@example.test', 'demo-provider@example.test']);
  const mortgage = box.find((m) => m.to === 'demo-mortgage@example.test'), tax = box.find((m) => m.to === 'demo-provider@example.test');
  expect(tax.text).toContain('עבודה חלקית או אצל כמה מעסיקים'); expect(tax.text).not.toContain('משכנתה');
  expect(mortgage.text).not.toContain('עבודה חלקית'); expect(mortgage.text).not.toContain('תיאום מס');

  // the administration: each request on its own, and the family's other request beside it
  await page.goto(BASE + '/admin/kaspchem/?test=yosi@example.test|admin'); await openScreen(page, 'requests');
  await page.locator('tr.click').first().click(); await page.waitForSelector('#family');
  await expect(page.locator('#family')).toContainText('בקשות נוספות של המשפחה'); await expect(page.locator('#family [data-sib]')).toHaveCount(1); await expect(page.locator('#family')).toContainText('שליחה:');
});

test('changing the choice after the form opened asks for every confirmation again', async ({ page }) => {
  await toResult(page);
  await row(page, 'תיאום מס').click(); await page.locator('#svm-go').click(); await page.waitForSelector('#lead');
  await page.check('#c-consent'); await page.locator('.c-prov').check();
  await row(page, 'תנאי המשכנתה').click();
  await expect(page.locator('.c-prov')).toHaveCount(2); await expect(page.locator('#multi-consent input:checked')).toHaveCount(0);
});

test('with the switch off the screen is the single choice as before, and no list of several appears', async ({ page, request }) => {
  await request.get(BASE + '/__demo/multi?on=0');
  await toResult(page);
  await expect(page.locator('#svm')).toHaveCount(0);
  await page.locator('#wb-pro').click(); await expect(page.locator('label.svc')).toHaveCount(2); await expect(page.locator('input[name=svc]')).toHaveCount(2);
});

test('after the quick check the list says it only points at topics, and nothing is ticked', async ({ page }) => {
  await page.goto(BASE + '/kaspchem/check/quick');
  await page.locator('.opt').first().waitFor();
  for (let i = 0; i < 20; i++) {
    if (await page.locator('#result').count()) break;
    const before = await page.locator('.q h1').first().textContent();
    if (await page.locator('#mgo').count()) { await page.getByRole('checkbox').first().click(); await page.locator('#mgo').click(); }
    else await page.getByRole('radio').first().click();
    await page.waitForFunction((p) => { const h = document.querySelector('.q h1'); return !h || h.textContent !== p; }, before);
  }
  await page.locator('#result h1').waitFor();
  if (!(await page.locator('.qk-top').count())) return;   // no topic was pointed at: nothing is offered
  await expect(page.locator('.svm-quick')).toContainText('אינה קובעת זכאות');
  await expect(page.locator('#svm input:checked')).toHaveCount(0);
});

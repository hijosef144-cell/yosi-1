const { test, expect } = require('@playwright/test');
const fs = require('fs');

const shot = async (page, testInfo, name) => {
  fs.mkdirSync('tests/shots', { recursive: true });
  await page.screenshot({ path: `tests/shots/${testInfo.project.name}-${name}.png`, fullPage: true });
};
const pick = async (page, label) => {
  const prev = await page.locator(".q h1").first().textContent();
  if (label === "דלג על השאלה") await page.locator("#dp-skip").click(); else await page.getByRole("radio", { name: label, exact: true }).first().click();
  await page.waitForFunction((p) => { const h = document.querySelector(".q h1"); return !h || h.textContent !== p; }, prev);
};
const noHScroll = async (page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'horizontal overflow').toBeLessThanOrEqual(0);
};
// Version 1.0: a result screen has no call to action and no contact form; the only way on is the link "לבדוק תחום אחר" (at least 44px tall).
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

// The two tests that use noHelpOffer are about the self-help screen as it is while requests are closed. Since 12.12 an open gate adds a plain request where a field has no provider
// (tests/e2e/inquiry-no-provider.spec.js), so the page's configuration is answered here with the gate closed.
const closeGate = (page) => page.route('**/api/kaspchem/config', async (route) => { const res = await route.fetch({ maxRetries: 3 }); const j = await res.json(); await route.fulfill({ response: res, json: { ...j, settings: { ...j.settings, legal_approved: false } } }); });

test('the page of the areas: RTL, no horizontal scroll', async ({ page }, ti) => {
  await page.goto('/kaspchem/topics');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('.tile')).toHaveCount(8);   // the eight areas, each to its own page (SEO L3, the owner's h5); areas with no service and rent aid stay hidden (owner, 15.12)
  for (const gone of ['housing', 'lost-funds', 'payslip-rights', 'household']) await expect(page.locator('a[href="/kaspchem/check/' + gone + '"]')).toHaveCount(0);
  await noHScroll(page);
  await shot(page, ti, 'landing');
});

test('landing: reduced motion keeps tiles static', async ({ browser, baseURL }, ti) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: ti.project.use.viewport });
  const page = await ctx.newPage(); await page.goto(baseURL + '/kaspchem/topics');
  await expect(page.locator('.tile')).toHaveCount(8);
  await expect(page.locator('#tiles')).not.toHaveClass(/reveal/);
  await expect(page.locator('#tiles > li').last()).toHaveCSS('opacity', '1');
  await ctx.close();
});

test('wizard: found result, back/forward, branching; while requests are closed the result has no help button, contact form or thank-you panel', async ({ page }, ti) => {
  await closeGate(page);
  await page.goto('/kaspchem/check/mortgage');
  await expect(page.locator('h1')).toContainText('משכנתה');
  await expect(page.locator('.pmeta')).toContainText('שאלה 1');
  await pick(page, 'יש לנו');
  await expect(page.locator('h1')).toContainText('מתי לקחתם');
  await page.waitForTimeout(500);
  await shot(page, ti, 'question');
  await page.getByRole('button', { name: 'חזרה לשאלה הקודמת' }).click();
  await expect(page.locator('h1')).toHaveText('משכנתה');
  await pick(page, 'יש לנו');
  await pick(page, 'לפני יותר מחמש שנים');
  await pick(page, 'עוד לא בדקנו');
  await pick(page, 'אנחנו יודעים מה יש לנו'); // know tracks
  await expect(page.locator('#result h1')).toContainText('נושא אחד', { timeout: 8000 });
  await expect(page.locator('.find')).toHaveCount(1);
  await page.waitForTimeout(1500);
  await shot(page, ti, 'result');
  await noHScroll(page);
  await noHelpOffer(page);   // nothing to press, no form, no "we will call back": only "check another topic"
});

test('wizard: insufficient and none outcomes', async ({ page }) => {
  await closeGate(page);
  await page.goto('/kaspchem/check/household');
  await pick(page, 'אף פעם');
  await pick(page, 'דלג על השאלה');
  await pick(page, 'השווינו להצעות אחרות');
  await pick(page, 'לא');
  await expect(page.locator('#result h1')).toBeVisible({ timeout: 8000 });
  // first answer 'never' already yields a finding, so this path must be 'found'
  await expect(page.locator('#result h1')).toContainText('זיהינו');
  await noHelpOffer(page);

  await page.goto('/kaspchem/check/lost-funds');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await pick(page, 'מקום אחד');
  await pick(page, 'הכול ידוע לנו');
  await pick(page, 'אין כזה דבר');
  await pick(page, 'סגרנו הכול');
  await expect(page.locator('#result h1')).toContainText('לא זיהינו', { timeout: 8000 });
  await noHelpOffer(page);

  await page.goto('/kaspchem/check/lost-funds');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await pick(page, 'דלג על השאלה');
  await pick(page, 'הכול ידוע לנו');
  await pick(page, 'אין כזה דבר');
  await pick(page, 'סגרנו הכול');
  await expect(page.locator('#result h1')).toContainText('חסר לנו מידע', { timeout: 8000 });
  await noHelpOffer(page);
});

test('wizard: keyboard only', async ({ page }) => {
  await page.goto('/kaspchem/check/banking-loans');
  await expect(page.locator('.opt').first()).toBeVisible();
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => document.activeElement.classList.contains('opt'))) break; }
  expect(await page.evaluate(() => document.activeElement.className)).toContain('opt');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pmeta')).toContainText('שאלה 2');
});

test('unknown topic shows a clear message', async ({ page }) => {
  await page.goto('/kaspchem/check/does-not-exist');
  await expect(page.locator('#app h1')).toContainText('לא נמצא');
});

test('branding: Kaspchem is a charity organization with Matzpen Kalkali as the professional partner; free first check, paid follow-up possible', async ({ page }) => {
  for (const url of ['/kaspchem', '/kaspchem/privacy.html', '/kaspchem/terms.html']) {
    await page.goto(url);
    const text = await page.locator('body').innerText();
    expect(text, url).not.toContain('מיזם מסחרי');
    expect(text, url).toContain('ארגון חסד');
    expect(text, url).toContain('מצפן כלכלי');
  }
  await page.goto('/kaspchem');
  await expect(page.locator('#free .pay-free')).toContainText('הבדיקה והשאלונים');
  await expect(page.locator('#free .pay-free')).toContainText('ההסברים וההדרכה המקצועית: בחינם');
  await expect(page.locator('#free .pay-paid')).toContainText('אנשי מקצוע הראשונים בתחום'); await expect(page.locator('#free .pay-paid')).toContainText('בתשלום');
  await expect(page.locator('#org-details')).toBeHidden(); // nothing about legal form is asserted until an admin fills it
});

test('result: never a big zero; gold moment only when something was identified; no scattering effects', async ({ page }) => {
  const pick = async (label) => { const prev = await page.locator('.q h1').first().textContent(); await page.getByRole('radio', { name: label, exact: true }).first().click(); await page.waitForFunction((x) => { const h = document.querySelector('.q h1'); return !h || h.textContent !== x; }, prev); };
  await page.goto('/kaspchem/check/lost-funds');
  await pick('מקום אחד'); await pick('הכול ידוע לנו'); await pick('אין כזה דבר'); await pick('סגרנו הכול');
  await expect(page.locator('#result h1')).toContainText('לא זיהינו', { timeout: 8000 });
  await expect(page.locator('#num')).toHaveCount(0);
  await expect(page.locator('#result.found')).toHaveCount(0);
  await expect(page.locator('#result')).not.toContainText(/(^|s)0(s|$)/);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/kaspchem/check/mortgage');
  await pick('יש לנו'); await pick('לפני יותר מחמש שנים'); await pick('עוד לא בדקנו'); await pick('אנחנו יודעים מה יש לנו');
  await expect(page.locator('#result.found')).toHaveCount(1, { timeout: 8000 });
  await expect(page.locator('#result .goldline')).toHaveCount(1);
  await expect(page.locator('#result .burst, #result .coin')).toHaveCount(0);
  await expect(page.locator('#result')).toContainText('תוצאות ראשוניות בלבד');
});

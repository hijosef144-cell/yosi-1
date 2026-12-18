const { test, expect } = require('@playwright/test');
const fs = require('fs');
// 1.1 item 6: the guides in a real browser: no row on the home page for now, a guide page at this width, and the link under a finding.
const shot = async (page, ti, n) => { fs.mkdirSync('tests/shots', { recursive: true }); await page.screenshot({ path: `tests/shots/${ti.project.name}-guides-${n}.png`, fullPage: true }); };
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('the home page shows no guides until the content is approved, and each guide still opens at its clean address with no error', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/kaspchem');
  await expect(page.locator('a[href^="/kaspchem/guides/"]')).toHaveCount(0);
  for (const slug of ['lost-money', 'tax-refund', 'national-insurance', 'arnona-discount', 'insurance-pension']) {
    await page.goto('/kaspchem/guides/' + slug);
    await expect(page.locator('main.guide h1')).toBeVisible();
    if (['lost-money', 'arnona-discount'].includes(slug)) await expect(page.locator('.gd-check, a[href^="/kaspchem/check/"]')).toHaveCount(0);   // their areas are hidden from the public (owner, 15.12)
    else await expect(page.locator('.gd-check .btn')).toBeVisible();
    await noHScroll(page);
  }
  await shot(page, ti, 'page');
  await page.locator('.gd-check .btn').click();
  await expect(page.locator('.q h1, #qt').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a finding that a guide explains offers the full guide in a new tab', async ({ page }) => {
  await page.goto('/kaspchem/check/tax-refunds');
  const pick = async (label) => { const prev = await page.locator('.q h1').first().textContent(); await page.getByRole('radio', { name: label, exact: true }).first().click(); await page.waitForFunction((p) => { const h = document.querySelector('.q h1'); return !h || h.textContent !== p; }, prev); };
  await pick('שכיר/ה חלק מהשנה (גם בשילוב עם לימוד)'); await pick('יותר ממעסיק אחד באותה שנה'); await pick(/^(לא הוגש ולא קיבלנו|לא - תעזרו לי לבדוק)$/); await pick('ילד, חתונה, גירושין או שינוי אחר');
  await page.getByRole('radio', { name: 'הפקדנו או תרמנו בשנה האחרונה', exact: true }).first().click();
  await expect(page.locator('#rt')).toContainText('מסים והחזרים', { timeout: 10000 });
  const guide = page.locator('#result .rs-guide a').first();
  await expect(guide).toHaveAttribute('href', '/kaspchem/guides/tax-refund');
  await expect(guide).toHaveAttribute('target', '_blank');
  await expect(guide).toBeVisible();
});

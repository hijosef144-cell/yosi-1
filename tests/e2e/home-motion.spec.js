const { test, expect } = require('@playwright/test');

// Owner, 4.12 (and concept A, 10.12): the motion of the home page, at 360 / 390 / 768 / 1440. Local test server only; the figures are given by the test, nothing is sent anywhere.
const FIGURES = { ok: true, enabled: true, families: 6, amount: 201653, as_of: new Date().toISOString() };
const figures = (page) => page.route('**/api/kaspchem/impact', (r) => r.fulfill({ json: FIGURES }));
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'horizontal overflow').toBeLessThanOrEqual(0);
test('the figures: the new heading, and a button that shows the counting again over the same figures, without fetching anything', async ({ page }, ti) => {
  let asked = 0; await page.route('**/api/kaspchem/impact', (r) => { asked++; return r.fulfill({ json: FIGURES }); });
  await page.goto('/kaspchem');
  await expect(page.locator('#imp-h')).toHaveText('כמה עזרנו בס״ד עד היום לכלל ישראל?...');
  await page.locator('#impact').scrollIntoViewIfNeeded();
  const btn = page.getByRole('button', { name: 'לחץ לריענון הנתונים' });
  await btn.scrollIntoViewIfNeeded(); await expect(btn).toBeVisible();
  await page.locator('#imp-money').scrollIntoViewIfNeeded();
  await expect(page.locator('#imp-money')).toHaveClass(/imp-done/, { timeout: 6000 });
  const before = await page.evaluate(() => [document.getElementById('imp-fam').innerText, document.getElementById('imp-money').innerText, document.querySelector('#imp-money .imp-fin').textContent, document.documentElement.scrollHeight]);
  await btn.scrollIntoViewIfNeeded(); const y = await page.evaluate(() => window.scrollY);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#imp-money')).not.toHaveClass(/imp-done/);
  await expect(page.locator('#imp-money')).toHaveClass(/imp-done/, { timeout: 6000 });
  await expect(btn).not.toHaveAttribute('aria-busy', 'true', { timeout: 6000 });
  const after = await page.evaluate(() => [document.getElementById('imp-fam').innerText, document.getElementById('imp-money').innerText, document.querySelector('#imp-money .imp-fin').textContent, document.documentElement.scrollHeight]);
  expect(after).toEqual(before); expect(after[2]).toBe('201,653 ₪');
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  expect(asked).toBe(1);
  expect((await btn.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await noHScroll(page);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-motion-figures.png` });
});

test('less motion (the system, or stopped here) and without the page script: everything stands complete and still', async ({ browser }, ti) => {
  for (const o of [{ reducedMotion: 'reduce' }, { still: true }, { noScript: true }]) {
    const ctx = await browser.newContext({ baseURL: ti.project.use.baseURL, viewport: ti.project.use.viewport, locale: 'he-IL', reducedMotion: o.reducedMotion || 'no-preference' });
    const page = await ctx.newPage(); await figures(page);
    if (o.still) await page.addInitScript(() => localStorage.setItem('kasp:a11y', JSON.stringify({ still: true })));
    if (o.noScript) await page.route(/\/(home-lens|home-motion)\.js$/, (r) => r.abort());
    await page.goto('/kaspchem');
    await expect(page.locator('#what-h')).toBeVisible();
    await expect(page.locator('.lens-dim span').first()).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/mo-on/);
    if (!o.noScript) await expect(page.locator('#imp-again')).toBeHidden();
    await ctx.close();
  }
});

test('stopping the animations half way leaves nothing hidden', async ({ page }) => {
  await page.goto('/kaspchem');
  await page.getByRole('button', { name: 'כלי נגישות' }).click();
  await page.getByLabel('עצירת אנימציות').check();
  await expect(page.locator('#h')).toHaveClass(/tw-done/);
  await expect(page.locator('.lens-lit span').first()).toBeVisible();
  await expect(page.locator('a.qk-tile')).toBeVisible();
});

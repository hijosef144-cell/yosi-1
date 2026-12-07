const { test, expect } = require('@playwright/test');

// Owner, 4.12: the motion of the home page, at 360 / 390 / 768 / 1440. Local test server only; the figures are given by the test, nothing is sent anywhere.
const FIGURES = { ok: true, enabled: true, families: 6, amount: 201653, as_of: new Date().toISOString() };
const figures = (page) => page.route('**/api/kaspchem/impact', (r) => r.fulfill({ json: FIGURES }));
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'horizontal overflow').toBeLessThanOrEqual(0);
const intro = (page) => page.waitForFunction(() => document.documentElement.classList.contains('mo-ready') && !document.querySelector('.qk-ghost'), null, { timeout: 14000 });
test('the first moment: the coin comes in large and rolling, stops, and only then the sentence is written; the quick button can be pressed all along', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__t = { widest: 0, landed: 0, letter: 0, turned: 0, wide: 0 };
    const look = () => {
      const t = window.__t, c = document.querySelector('.qk-coin'), root = document.documentElement;
      if (c && document.querySelector('.qk-go')) { t.widest = Math.max(t.widest, c.getBoundingClientRect().height); if (getComputedStyle(c.querySelector('.coin-face')).transform !== 'none') t.turned++; }
      if (!t.landed && root.classList.contains('mo-landed')) t.landed = performance.now();
      if (!t.letter && document.querySelector('.qk-ghost .qk-ch.on')) t.letter = performance.now();
      if (root) t.wide = Math.max(t.wide, root.scrollWidth - root.clientWidth);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto('/kaspchem');
  await page.waitForSelector('.qk-go');
  // during the flight: whatever is at the middle of the quick button is the quick button
  expect(await page.evaluate(() => { const b = document.querySelector('a.qk-tile').getBoundingClientRect(); return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2).closest('a.qk-tile'); })).toBe(true);
  await intro(page);
  const t = await page.evaluate(() => ({ ...window.__t, end: document.querySelector('.qk-coin').getBoundingClientRect().height }));
  expect(t.widest).toBeGreaterThan(t.end * 1.7);
  expect(t.turned).toBeGreaterThan(20);
  expect(t.letter - t.landed).toBeGreaterThan(120);                          // a short pause after it has stopped
  expect(t.wide).toBeLessThanOrEqual(0);
  expect(await page.locator('.qk-coin').evaluate((e) => e.getAnimations().length)).toBe(0);
  await expect(page.locator('.qk-frame')).toHaveCSS('opacity', /^0\.[5-9]|^1$/);
  expect(errors).toEqual([]);
});

test('the figures: the new heading, and a button that shows the counting again over the same figures, without fetching anything', async ({ page }, ti) => {
  let asked = 0; await page.route('**/api/kaspchem/impact', (r) => { asked++; return r.fulfill({ json: FIGURES }); });
  await page.goto('/kaspchem');
  await expect(page.locator('#imp-h')).toHaveText('כמה עזרנו בס״ד עד היום לכלל ישראל?...');
  await page.locator('#impact').scrollIntoViewIfNeeded();
  const btn = page.getByRole('button', { name: 'לראות שוב את המספרים' });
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
    if (o.noScript) await page.route(/\/(coin-lead|home-motion)\.js$/, (r) => r.abort());
    await page.goto('/kaspchem');
    await expect(page.locator('.qk-lead')).toHaveCSS('opacity', '1');
    for (const li of await page.locator('.what-steps li').all()) await expect(li).toBeVisible();
    expect(await page.locator('.qk-tile .sg-a').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
    await expect(page.locator('.qk-frame')).toBeHidden();
    if (!o.noScript) await expect(page.locator('#imp-again')).toBeHidden();
    await ctx.close();
  }
});

test('stopping the animations half way leaves nothing hidden', async ({ page }) => {
  await page.goto('/kaspchem');
  await page.getByRole('button', { name: 'כלי נגישות' }).click();
  await page.getByLabel('עצירת אנימציות').check();
  await expect(page.locator('.qk-ghost')).toHaveCount(0);
  await expect(page.locator('#qk-row .qk-coin')).toBeVisible();
  await expect(page.locator('.qk-lead')).toHaveCSS('opacity', '1');
  await expect(page.locator('.qk-frame')).toBeHidden();
});

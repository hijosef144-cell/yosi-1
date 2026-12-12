const { test, expect } = require('@playwright/test');

// Owner, 11.12: "before you trust us" is a tour: the area stands still and the glass passes from section to section while one scrolls. Local test server only.
const ORDER = ['about', 'providers', 'free', 'faq-h'];
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shownStop = (page) => page.evaluate(() => { const s = document.querySelector('.hm-qa > section.is-current'); return s ? s.id || s.getAttribute('aria-labelledby') : null; });
const at = (page, i) => page.evaluate((n) => { const t = document.querySelector('.hm-tour'); window.scrollTo({ top: Math.ceil(t.getBoundingClientRect().top + window.scrollY - Number(t.dataset.top) + n * Number(t.dataset.step)), behavior: 'instant' }); }, i);

test('the tour: scrolling passes the glass over the four in order, each fits inside it, the names jump to one, and the page goes on below', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/kaspchem');
  await expect(page.locator('.hm-trust')).toHaveClass(/tour/);
  await expect(page.locator('.hm-stops button')).toHaveText(['מי אנחנו', 'נותני השירות', 'כמה זה עולה', 'יש לך שאלה']);
  for (let i = 0; i < ORDER.length; i++) {
    await at(page, i);
    await expect.poll(() => shownStop(page)).toBe(ORDER[i]);
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => { const b = (q) => document.querySelector(q).getBoundingClientRect(); const s = b('.hm-qa > section.is-current'), g = b('.hm-glass'), h = b('.top');
      return { inGlass: s.top >= g.top && s.bottom <= g.bottom && s.left >= g.left - 1 && s.right <= g.right + 1, underHeader: s.top >= h.bottom, above: s.bottom <= window.innerHeight }; });
    expect(r, ORDER[i]).toEqual({ inGlass: true, underHeader: true, above: true });
    await expect(page.locator('.hm-stops button[aria-current="step"]')).toHaveCount(1);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `tests/shots/${ti.project.name}-home-tour-${i + 1}.png` });
  }
  await page.locator('.hm-stops button').nth(1).click();
  await expect.poll(() => shownStop(page)).toBe('providers');
  await page.locator('.hm-faq details').first().scrollIntoViewIfNeeded();
  await expect(page.locator('.pay-note')).toBeAttached();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.locator('.top nav a[href="#contact"]').click();
  await expect.poll(() => shownStop(page)).toBe('faq-h');
  await expect(page.locator('#contact-mail')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('the tour: the keyboard reaches a link of a section that is not shown, and the glass follows', async ({ page }) => {
  await page.goto('/kaspchem');
  await page.locator('.contact-write').focus();
  await expect.poll(() => shownStop(page)).toBe('faq-h');
});

test('no tour with reduced motion or with animations stopped here: the four simply stand', async ({ browser }, ti) => {
  for (const o of [{ reducedMotion: 'reduce' }, { still: true }]) {
    const ctx = await browser.newContext({ baseURL: ti.project.use.baseURL, viewport: ti.project.use.viewport, locale: 'he-IL', reducedMotion: o.reducedMotion || 'no-preference' });
    const page = await ctx.newPage();
    if (o.still) await page.addInitScript(() => localStorage.setItem('kasp:a11y', JSON.stringify({ still: true })));
    await page.goto('/kaspchem');
    await expect(page.locator('.hm-trust')).not.toHaveClass(/tour/);
    for (const id of ['#about', '#providers', '#free', '#contact']) await expect(page.locator(id)).toBeVisible();
    await expect(page.locator('.hm-glass')).toBeHidden();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await ctx.close();
  }
});

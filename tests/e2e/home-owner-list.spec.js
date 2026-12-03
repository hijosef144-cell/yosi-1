const { test, expect } = require('@playwright/test');

// Owner list of 3.12 (issue #19) in the browser, at 360 / 390 / 768 / 1440. Local test server only; nothing is sent anywhere.
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'horizontal overflow').toBeLessThanOrEqual(0);
const openQuestions = async (page) => page.evaluate(() => [].forEach.call(document.querySelectorAll('.faq details'), (d) => { d.open = true; }));
const fakeConfig = (page, settings, prices) => page.route('**/api/kaspchem/config', async (route) => {
  const answer = await route.fetch(); const body = await answer.json();
  await route.fulfill({ response: answer, json: { ...body, settings, prices } });
});
const configArrived = (page) => page.waitForResponse('**/api/kaspchem/config').then(() => page.waitForTimeout(200));

test('requests closed: the page promises nothing; the truthful sentences are shown', async ({ page }) => {
  // the last three: approved, with a price that no question screen would offer (a general price, one of the quick check, one of a check that is not served)
  for (const [settings, prices] of [[{}, []], [{ legal_approved: true }, []], [{ legal_approved: false }, [{ topic: 'tax-refunds', id: 1 }]],
    [{ legal_approved: true }, [{ topic: null, id: 1 }]], [{ legal_approved: true }, [{ topic: 'quick', id: 1 }]], [{ legal_approved: true }, [{ topic: 'no-such-check', id: 1 }]]]) {
    await page.unrouteAll(); await fakeConfig(page, settings, prices);
    const got = configArrived(page); await page.goto('/kaspchem'); await got;
    await openQuestions(page);
    await expect(page.locator('.faq .when-closed')).toHaveCount(2);
    for (const n of [0, 1]) await expect(page.locator('.faq .when-closed').nth(n)).toBeVisible();
    for (const n of [0, 1, 2]) await expect(page.locator('.when-open').nth(n)).toBeHidden();
    const seen = await page.locator('body').innerText();
    expect(seen).not.toContain('נחזור אליכם'); expect(seen).not.toContain('להשאיר פרטים'); expect(seen).not.toContain('ונוכל לחבר');
  }
});

test('requests open (legal approval and a price with an active provider): the gated sentences replace the closed ones', async ({ page }) => {
  await fakeConfig(page, { legal_approved: true }, [{ topic: 'tax-refunds', id: 1 }]);
  const got = configArrived(page); await page.goto('/kaspchem'); await got;
  await openQuestions(page);
  for (const n of [0, 1, 2]) await expect(page.locator('.when-open').nth(n)).toBeVisible();
  for (const n of [0, 1]) await expect(page.locator('.when-closed').nth(n)).toBeHidden();
  await expect(page.locator('.qk-lead')).toContainText('ונוכל לחבר אתכם לנותני שירות רלוונטיים — לבחירתכם ובכפוף להסכמתכם.');
  await noHScroll(page);
});

test('Matzpen Kalkali opens in a new tab; the quick questionnaire is reachable from the steps', async ({ page }) => {
  await page.goto('/kaspchem');
  const out = page.locator('a[href^="https://matzpenkalkali.com"]');
  await expect(out).toHaveCount(3);
  for (let i = 0; i < 3; i++) { await expect(out.nth(i)).toHaveAttribute('target', '_blank'); await expect(out.nth(i)).toHaveAttribute('rel', 'noopener noreferrer'); }
  await page.locator('#how a[href="/kaspchem/check/quick"]').click();
  await expect(page).toHaveURL(/\/kaspchem\/check\/quick$/);
  await expect(page.locator('.opt').first()).toBeVisible();
});

test('the header stays on top and never covers the target of an anchor', async ({ page }) => {
  await page.goto('/kaspchem');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; location.hash = '#about'; });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => { const h = document.querySelector('.top').getBoundingClientRect(), t = document.getElementById('about-h').getBoundingClientRect(); return { top: h.top, bottom: h.bottom, target: t.top, y: window.scrollY }; });
  expect(r.y).toBeGreaterThan(200); expect(Math.round(r.top)).toBe(0); expect(r.target).toBeGreaterThanOrEqual(r.bottom - 1);
  await noHScroll(page);
});

test('back to the top: hidden at first, appears after scrolling, works from the keyboard and covers no footer link', async ({ page }) => {
  await page.goto('/kaspchem');
  const up = page.getByRole('button', { name: 'חזרה לראש העמוד' });
  await expect(page.locator('#to-top')).toBeHidden();
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, document.documentElement.scrollHeight); });
  await expect(up).toBeVisible();
  const covered = await page.evaluate(() => { const b = document.getElementById('to-top').getBoundingClientRect(); return [].filter.call(document.querySelectorAll('.foot a, .foot button, .foot p'), (e) => { const r = e.getBoundingClientRect(); return r.width && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom; }).map((e) => e.textContent.trim().slice(0, 30)); });
  expect(covered).toEqual([]);
  await up.focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.scrollY === 0);
  expect(await page.evaluate(() => document.activeElement.id)).toBe('main');
  await expect(page.locator('#to-top')).toBeHidden();
});

test('accessibility tools: beside the statement link, usable from the keyboard, remembered, and no overflow with large text', async ({ page }) => {
  await page.goto('/kaspchem');
  const btn = page.getByRole('button', { name: 'כלי נגישות' });
  expect(await page.evaluate(() => document.getElementById('a11y-btn').previousElementSibling.getAttribute('href'))).toBe('/accessibility.html');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.focus(); await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#a11y-large')).toBeFocused();
  const before = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize))).toBeGreaterThan(before * 1.15);
  await page.getByLabel('קו תחתון לכל הקישורים').check();
  await page.getByLabel('עצירת אנימציות').check();
  await expect(page.locator('#h')).toHaveClass(/tw-done/);
  await page.waitForTimeout(1500);
  await expect(page.locator('.tile.lit')).toHaveCount(0);
  await noHScroll(page);
  await page.keyboard.press('Escape');
  await expect(btn).toBeFocused(); await expect(page.locator('#a11y-panel')).toBeHidden();
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/a11y-large/); await expect(page.locator('html')).toHaveClass(/a11y-still/);
  await expect(page.locator('#h')).toHaveClass(/tw-static/);
  await noHScroll(page);
  for (const path of ['/kaspchem/privacy.html', '/kaspchem/terms.html']) { await page.goto(path); await expect(page.locator('html')).toHaveClass(/a11y-large/); await noHScroll(page); }
  await page.goto('/kaspchem'); await btn.click(); await page.getByRole('button', { name: 'איפוס' }).click();
  await expect(page.locator('html')).not.toHaveClass(/a11y-/);
});

test('accessibility tools also appear where the host serves the footer link without ".html" (Netlify rewrites it)', async ({ page }) => {
  await page.route(/\/kaspchem$/, async (route) => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()).replace('href="/accessibility.html"', "href='/accessibility'") }); });
  await page.goto('/kaspchem');
  await expect(page.locator('.foot a[href="/accessibility"] + #a11y-btn')).toBeVisible();
});

test('reduced motion: nothing glides back to the top, nothing is typed', async ({ browser }, ti) => {
  const ctx = await browser.newContext({ baseURL: ti.project.use.baseURL, viewport: ti.project.use.viewport, reducedMotion: 'reduce', locale: 'he-IL' });
  const page = await ctx.newPage(); await page.goto('/kaspchem');
  await expect(page.locator('#h')).toHaveClass(/tw-static/);
  await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'instant' }));
  await page.locator('#to-top').click();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await noHScroll(page);
  await ctx.close();
});

test('the page as a whole, for the eye', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/kaspchem'); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(600);
  await page.keyboard.press('Shift'); await openQuestions(page);
  await noHScroll(page);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-owner-list.png`, fullPage: true });
  await page.goto('/kaspchem/check/quick'); await expect(page.locator('.opt').first()).toBeVisible();
  await expect(page.locator('#to-top')).toHaveCount(0);
  expect(errors).toEqual([]);
});

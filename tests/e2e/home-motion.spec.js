const { test, expect } = require('@playwright/test');

// Owner, 4.12: the motion of the home page, at 360 / 390 / 768 / 1440. Local test server only; the figures are given by the test, nothing is sent anywhere.
const FIGURES = { ok: true, enabled: true, families: 6, amount: 201653, as_of: new Date().toISOString() };
const figures = (page) => page.route('**/api/kaspchem/impact', (r) => r.fulfill({ json: FIGURES }));
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'horizontal overflow').toBeLessThanOrEqual(0);
const intro = (page) => page.waitForFunction(() => document.documentElement.classList.contains('mo-ready') && !document.querySelector('.qk-ghost'), null, { timeout: 14000 });
// scroll as a reader does, in small steps, until `until` of the element stands at that share of the window's height
const scrollDown = (page, px) => page.evaluate(async (to) => { while (window.scrollY < to) { window.scrollTo({ top: Math.min(window.scrollY + 40, to), behavior: 'instant' }); await new Promise((r) => setTimeout(r, 40)); } }, px);
const readDownTo = (page, selector, share) => page.evaluate(async ([sel, at]) => {
  const el = document.querySelector(sel), goal = () => el.getBoundingClientRect().top + window.scrollY - window.innerHeight * at;
  while (window.scrollY < goal() - 1) { const y = window.scrollY; window.scrollTo({ top: Math.min(y + 60, goal()), behavior: 'instant' }); await new Promise((r) => setTimeout(r, 40)); if (window.scrollY === y) break; }
}, [selector, share]);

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

test('the sentence beside the coin is one link to the quick questionnaire: mouse or finger, and keyboard', async ({ page }) => {
  await page.goto('/kaspchem'); await intro(page);
  const say = page.locator('a.qk-say');
  await expect(say).toHaveAttribute('href', '/kaspchem/check/quick');
  expect(await say.locator('a').count()).toBe(0);
  await say.click({ position: { x: 30, y: 8 } });
  await expect(page).toHaveURL(/\/kaspchem\/check\/quick$/);
  await page.goto('/kaspchem'); await intro(page);
  await say.focus(); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/kaspchem\/check\/quick$/);
});

test('reading down: the coin rolls from the top to the heading, behind the content; the heading is then written; the steps settle; back up and the coin is at the top again', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await figures(page);
  await page.goto('/kaspchem'); await intro(page);
  await expect(page.locator('#how .how-title')).toHaveClass(/how-wait/);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await scrollDown(page, 160);
  await page.waitForTimeout(250);
  const mid = await page.evaluate(() => { const r = document.querySelector('.coin-rider'), b = r.getBoundingClientRect(); const hit = document.elementFromPoint(Math.min(b.x + b.width / 2, innerWidth - 2), b.y + b.height / 2);
    return { hidden: r.hidden, top: document.querySelector('#qk-row .qk-coin').style.visibility, right: b.right, vw: document.documentElement.clientWidth, events: getComputedStyle(r).pointerEvents, over: !!(hit && hit.closest('.coin-rider')) }; });
  expect(mid.hidden).toBe(false); expect(mid.top).toBe('hidden'); expect(mid.right).toBeLessThanOrEqual(mid.vw + 1); expect(mid.events).toBe('none');
  await page.screenshot({ path: `tests/shots/${ti.project.name}-motion-way.png` });
  await readDownTo(page, '#how-h', .5);
  await expect(page.locator('#how .how-coin')).toHaveClass(/is-here/, { timeout: 4000 });
  await expect(page.locator('.coin-rider')).toBeHidden();
  await expect(page.locator('.how-ghost')).toHaveCount(0, { timeout: 6000 });
  await expect(page.locator('#how-h')).toHaveCSS('opacity', '1');
  await expect(page.locator('#how-h')).toHaveText('מה כספכם עושה? זה מסובך? ממש לא!');
  await readDownTo(page, '#how .steps', .3);
  for (const li of await page.locator('#how .steps li').all()) { await li.scrollIntoViewIfNeeded(); await expect(li).toHaveClass(/st-in/, { timeout: 5000 }); await expect(li).toHaveCSS('opacity', '1'); await expect(li).toHaveCSS('transform', 'none'); }
  await page.screenshot({ path: `tests/shots/${ti.project.name}-motion-steps.png` });
  await noHScroll(page);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(height + 2 + await page.evaluate(() => document.getElementById('impact').getBoundingClientRect().height * 0));
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => document.querySelector('#qk-row .qk-coin').style.visibility + '|' + document.querySelector('.coin-rider').hidden), { timeout: 5000 }).toBe('|true');
  await expect(page.locator('#how-h')).toHaveCSS('opacity', '1');                 // once written it stays
  expect(errors).toEqual([]);
});

test('a screen that already shows the heading at load: it waits for the top to finish, and comes by itself when nobody scrolls', async ({ page }) => {
  await page.goto('/kaspchem'); await intro(page);
  const first = await page.evaluate(() => document.querySelector('#how-h').getBoundingClientRect().top < window.innerHeight);
  test.skip(!first, 'the heading is below the first screen at this size');
  await expect(page.locator('#how .how-title')).not.toHaveClass(/how-wait/, { timeout: 7000 });
  await expect(page.locator('.how-ghost')).toHaveCount(0, { timeout: 6000 });
  await expect(page.locator('#how-h')).toHaveCSS('opacity', '1');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('jumping straight there, or loading the page further down: the heading and all three steps are simply there', async ({ page }) => {
  await page.goto('/kaspchem'); await intro(page);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await page.waitForTimeout(150);
  await page.evaluate(() => document.getElementById('how').scrollIntoView({ behavior: 'instant' }));
  await expect(page.locator('#how-h')).toHaveCSS('opacity', '1');
  for (const li of await page.locator('#how .steps li').all()) await expect(li).toHaveCSS('opacity', '1', { timeout: 5000 });
  await page.goto('/kaspchem#how'); await page.reload();
  await expect(page.locator('#how-h')).toHaveCSS('opacity', '1', { timeout: 6000 });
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
    await expect(page.locator('#how-h')).toHaveCSS('opacity', '1');
    await expect(page.locator('#how .how-coin')).toHaveCSS('opacity', '1');
    await expect(page.locator('.coin-rider')).toHaveCount(0);
    for (const li of await page.locator('#how .steps li').all()) { await expect(li).toHaveCSS('opacity', '1'); await expect(li).toHaveCSS('transform', 'none'); }
    expect(await page.locator('.qk-tile .sg-a').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
    await expect(page.locator('.qk-frame')).toBeHidden();
    if (!o.noScript) await expect(page.locator('#imp-again')).toBeHidden();
    await ctx.close();
  }
});

test('stopping the animations half way leaves nothing hidden', async ({ page }) => {
  await page.goto('/kaspchem'); await intro(page);
  await scrollDown(page, 160); await page.waitForTimeout(250);
  await expect(page.locator('.coin-rider')).toBeVisible();
  await page.getByRole('button', { name: 'כלי נגישות' }).click();
  await page.getByLabel('עצירת אנימציות').check();
  await expect(page.locator('.coin-rider')).toHaveCount(0);
  await expect(page.locator('#qk-row .qk-coin')).toBeVisible();
  await expect(page.locator('#how-h')).toHaveCSS('opacity', '1');
  for (const li of await page.locator('#how .steps li').all()) await expect(li).toHaveCSS('opacity', '1');
});

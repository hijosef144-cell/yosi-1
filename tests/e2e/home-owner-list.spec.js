const { test, expect } = require('@playwright/test');

// Owner list of 3.12 (issue #19) in the browser, at 360 / 390 / 768 / 1440. Local test server only; nothing is sent anywhere.
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'horizontal overflow').toBeLessThanOrEqual(0);
const openQuestions = async (page) => page.evaluate(() => [].forEach.call(document.querySelectorAll('.faq details'), (d) => { d.open = true; }));
const fakeConfig = (page, settings, prices) => page.route('**/api/kaspchem/config', async (route) => {
  const answer = await route.fetch({ maxRetries: 3 });   // the local test server closes an idle connection after 5 s; a reload at that very moment is asked again
  const body = await answer.json();
  await route.fulfill({ response: answer, json: { ...body, settings, prices } });
});
const configArrived = (page) => page.waitForResponse('**/api/kaspchem/config').then(() => page.waitForTimeout(200));

test('requests closed: the page promises nothing; the truthful sentences are shown', async ({ page }) => {
  test.slow();   // six page loads, and each waits until the sentence beside the coin has been typed (about five seconds)
  // the last three: approved, with a price that no question screen would offer (a general price, one of the quick check, one of a check that is not served)
  for (const [settings, prices] of [[{}, []], [{ legal_approved: true }, []], [{ legal_approved: false }, [{ topic: 'tax-refunds', id: 1 }]],
    [{ legal_approved: true }, [{ topic: null, id: 1 }]], [{ legal_approved: true }, [{ topic: 'quick', id: 1 }]], [{ legal_approved: true }, [{ topic: 'no-such-check', id: 1 }]]]) {
    await page.unrouteAll(); await fakeConfig(page, settings, prices);
    const got = configArrived(page); await page.goto('/kaspchem'); await got;
    await openQuestions(page);
    await expect(page.locator('.qk-ghost')).toHaveCount(0, { timeout: 12000 });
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
  await expect(page.locator('.qk-ghost')).toHaveCount(0, { timeout: 12000 });   // the typed copy is gone once the sentence has been typed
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

test('the two floating buttons: accessibility is a small round button at the lower left, the arrow stands at the lower right, and neither covers the end of the page', async ({ page }, ti) => {
  await page.goto('/kaspchem');
  const vw = await page.evaluate(() => document.documentElement.clientWidth), vh = page.viewportSize().height;
  const a = await page.locator('#a11y-btn').boundingBox();
  expect(a.x).toBeLessThan(24); expect(a.y + a.height).toBeGreaterThan(vh - 24);
  expect(a.width).toBeGreaterThanOrEqual(34); expect(a.width).toBeLessThanOrEqual(46); expect(Math.round(a.width)).toBe(Math.round(a.height));
  if (vw < 1260) expect(a.x + a.width).toBeLessThanOrEqual(40);   // on the very edge: clear of the text inside the cards (which starts at about 32px)
  expect(await page.locator('#a11y-btn').evaluate((e) => getComputedStyle(e).borderRadius)).toBe('50%');
  await expect(page.locator('.foot #a11y-btn')).toHaveCount(0);
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, document.documentElement.scrollHeight); });
  await expect(page.locator('#to-top')).toBeVisible();
  const t = await page.locator('#to-top').boundingBox();
  expect(vw - (t.x + t.width)).toBeLessThan(24); expect(t.x).toBeGreaterThan(vw / 2);
  const covered = await page.evaluate(() => ['a11y-btn', 'to-top'].flatMap((id) => { const b = document.getElementById(id).getBoundingClientRect(); return [].filter.call(document.querySelectorAll('.foot a, .foot p'), (e) => [].some.call(e.getClientRects(), (r) => r.width && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom)).map((e) => id + ': ' + e.textContent.trim().slice(0, 30)); }));
  expect(covered).toEqual([]);
  await page.locator('#a11y-btn').click();
  const p = await page.locator('#a11y-panel').boundingBox();
  expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x + p.width).toBeLessThanOrEqual(vw); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y + p.height).toBeLessThanOrEqual(a.y + 1);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-floating.png` });
  await page.locator('#faq-h').click({ position: { x: 5, y: 5 }, force: true }).catch(() => {});
  await page.mouse.click(vw / 2, 100);
  await expect(page.locator('#a11y-panel')).toBeHidden();
});

test('the four areas: two columns on a phone, one row on a wide screen, every button opens its questionnaire', async ({ page }) => {
  await page.goto('/kaspchem');
  await expect(page.locator('#tiles > li')).toHaveCount(4);
  await expect(page.locator('#tiles h3')).toHaveText(['דיור ורכישת דירה', 'מיסים והחזרים', 'מענקים ומלגות', 'ביטוחים ופנסיה']);
  await expect(page.locator('#tiles p').first()).toBeVisible();
  const boxes = await page.evaluate(() => [].map.call(document.querySelectorAll('#tiles .tile'), (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y) }; }));
  expect(new Set(boxes.map((b) => b.y)).size).toBe(page.viewportSize().width >= 900 ? 1 : 2);
  expect(boxes[0].x).toBeGreaterThan(boxes[1].x);   // right to left
  for (const b of await page.locator('.tile-go').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await noHScroll(page);
  for (const id of ['housing', 'mortgage', 'tax-refunds', 'education-work', 'insurance-pension']) {
    await page.goto('/kaspchem');
    await page.locator(`#tiles a[href="/kaspchem/check/${id}"]`).click();
    await expect(page).toHaveURL(new RegExp('/kaspchem/check/' + id + '$'));
    await expect(page.locator('.opt').first()).toBeVisible();
  }
});

test('the coin: it comes from the right, the sentence is typed beside it, and soon only the real sentence is left; never a sideways scroll', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__coin = []; window.__wide = 0; window.__landed = 0; window.__first = 0; window.__caret = []; window.__rows = [];
    const look = () => {
      const c = document.querySelector('.qk-coin'); if (c && document.querySelector('.qk-go')) window.__coin.push(c.getBoundingClientRect().height);
      if (!window.__landed && document.documentElement && document.documentElement.classList.contains('mo-landed')) window.__landed = performance.now();
      window.__wide = Math.max(window.__wide, window.scrollX ? Math.abs(window.scrollX) : 0, document.documentElement ? document.documentElement.scrollWidth - document.documentElement.clientWidth : 0);
      if (!window.__first && document.querySelector('.qk-ghost .qk-ch.on')) window.__first = performance.now();
      const k = document.querySelector('.qk-caret.on:not(.out)'); if (k) { const r = k.getBoundingClientRect(), o = k.parentNode.getBoundingClientRect(); window.__caret.push([r.x - o.x, r.y - o.y]); }
      const row = document.getElementById('qk-row'), tile = document.querySelector('.qk-tile');
      if (row && tile && (window.__first || document.querySelector('.qk-ghost'))) { const a = row.getBoundingClientRect(); window.__rows.push([a.height, tile.getBoundingClientRect().top - a.top]); }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto('/kaspchem');
  await expect(page.locator('.qk-ghost')).toHaveCount(1);
  await expect(page.locator('.qk-ghost')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.qk-caret')).toHaveAttribute('aria-hidden', 'true');
  await page.waitForFunction(() => document.querySelectorAll('.qk-ghost .qk-ch.on').length > 20);
  await expect(page.locator('.qk-caret')).toHaveCSS('opacity', /^(?!0$)/);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-coin-typing.png` });
  await expect(page.locator('.qk-ghost')).toHaveCount(0, { timeout: 14000 });
  await expect(page.locator('.qk-caret')).toHaveCount(0);
  await expect(page.locator('.qk-lead')).toHaveCSS('opacity', '1');
  await expect(page.locator('.qk-lead .qk-hl')).toHaveText(['שאלון חכם ודיסקרטי', 'זכויות וכספים']);
  await expect(page.locator('.qk-lead .qk-hl').first()).toHaveCSS('color', 'rgb(244, 210, 127)');
  await expect(page.locator('.qk-tile')).toBeVisible();
  await page.waitForTimeout(150);
  const typing = await page.evaluate(() => ({ landed: window.__landed, first: window.__first, caret: window.__caret, rows: window.__rows }));
  expect(typing.landed).toBeGreaterThan(0); expect(typing.first).toBeGreaterThanOrEqual(typing.landed);   // writing starts only when the coin is in its place
  expect(typing.caret.length).toBeGreaterThan(40);                                                        // the caret glides: a position in many frames, not a few jumps
  const lines = [];
  typing.caret.forEach(([x, y], i) => {
    const prev = typing.caret[i - 1];
    if (prev && Math.abs(y - prev[1]) < 8) expect(x, 'the caret only moves leftwards along a line').toBeLessThanOrEqual(prev[0] + 1);
    else { if (prev) expect(y, 'and then only to a lower line').toBeGreaterThan(prev[1]); lines.push(y); }
  });
  if (page.viewportSize().width < 500) expect(lines.length).toBeGreaterThanOrEqual(2);
  for (const n of [0, 1]) { const v = typing.rows.map((r) => r[n]); expect(Math.max(...v) - Math.min(...v), 'nothing below moves while the sentence is typed').toBeLessThanOrEqual(1); }
  const seen = await page.evaluate(() => ({ max: Math.max(...window.__coin), end: document.querySelector('.qk-coin').getBoundingClientRect().height, wide: window.__wide }));
  expect(seen.max).toBeGreaterThan(seen.end * 1.5);       // it started big
  expect(seen.wide).toBeLessThanOrEqual(0);
  const r = await page.evaluate(() => ({ c: document.querySelector('.qk-coin').getBoundingClientRect().left, t: document.querySelector('.qk-lead').getBoundingClientRect().right }));
  expect(r.c).toBeGreaterThanOrEqual(r.t);                // the coin rests to the right of the sentence
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-coin-rest.png` });
  expect(errors).toEqual([]);
});

test('the coin: no motion with the system setting or with animations stopped here, and without the script the sentence is simply there', async ({ browser }, ti) => {
  for (const o of [{ reducedMotion: 'reduce' }, { still: true }, { noScript: true }]) {
    const ctx = await browser.newContext({ baseURL: ti.project.use.baseURL, viewport: ti.project.use.viewport, locale: 'he-IL', reducedMotion: o.reducedMotion || 'no-preference' });
    const page = await ctx.newPage();
    if (o.still) await page.addInitScript(() => localStorage.setItem('kasp:a11y', JSON.stringify({ still: true })));
    if (o.noScript) await page.route('**/coin-lead.js', (r) => r.abort());
    await page.goto('/kaspchem');
    await expect(page.locator('.qk-lead')).toHaveCSS('opacity', '1');
    await expect(page.locator('.qk-ghost')).toHaveCount(0);
    await expect(page.locator('.qk-caret')).toHaveCount(0);
    await expect(page.locator('.qk-lead .qk-hl').first()).toHaveCSS('color', 'rgb(244, 210, 127)');
    await expect(page.locator('.qk-coin')).toBeVisible();
    expect(await page.locator('.qk-coin').evaluate((e) => e.getAnimations().length)).toBe(0);
    await ctx.close();
  }
});

test('accessibility tools: a floating button, usable from the keyboard, remembered, and no overflow with large text', async ({ page }) => {
  await page.goto('/kaspchem');
  const btn = page.getByRole('button', { name: 'כלי נגישות' });
  expect(await page.evaluate(() => document.getElementById('a11y-btn').previousElementSibling.className)).toBe('skip');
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
  await expect(page.locator('.qk-ghost')).toHaveCount(0);
  await expect(page.locator('.qk-caret')).toHaveCount(0);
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
  await expect(page.locator('.foot a[href="/accessibility"]')).toHaveCount(1);
  await expect(page.locator('.skip + #a11y-btn')).toBeVisible();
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

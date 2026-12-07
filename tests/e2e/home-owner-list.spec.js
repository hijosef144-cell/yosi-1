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
// scroll through the whole page so every tile has arrived, then back to the top
const arriveAll = async (page) => { await page.evaluate(async () => { for (let y = 0; y <= document.documentElement.scrollHeight; y += 300) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo({ top: 0, behavior: 'instant' }); }); await page.waitForTimeout(1100); };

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
    for (const n of [0, 1, 2, 3]) await expect(page.locator('.when-open').nth(n)).toBeHidden();
    await expect(page.locator('#prov-none')).toBeVisible(); await expect(page.locator('#prov-list')).toBeHidden();
    const seen = await page.locator('body').innerText();
    expect(seen).not.toContain('נחזור אליכם'); expect(seen).not.toContain('להשאיר פרטים'); expect(seen).not.toContain('ונוכל לחבר'); expect(seen).not.toContain('מקבלים הכוונה וטיפול');
  }
});

test('requests open (legal approval and a price with an active provider): the gated sentences replace the closed ones, and the provider is named with the price', async ({ page }) => {
  await fakeConfig(page, { legal_approved: true }, [{ topic: 'tax-refunds', id: 1, label: 'שירות לדוגמה', provider: 'ספק לדוגמה', price: 250.5 }, { topic: 'quick', id: 2, label: 'לא מוצג', provider: 'ספק אחר', price: 1 }]);
  const got = configArrived(page); await page.goto('/kaspchem'); await got;
  await openQuestions(page);
  for (const n of [0, 1, 2, 3]) await expect(page.locator('.when-open').nth(n)).toBeVisible();
  for (const n of [0, 1, 2, 3]) await expect(page.locator('.when-closed').nth(n)).toBeHidden();
  await expect(page.locator('#prov-list li')).toHaveCount(1);                    // only a price of a regular check
  await expect(page.locator('#prov-list li')).toContainText('ספק לדוגמה');
  await expect(page.locator('#prov-list li')).toContainText('250.5 ₪');
  await expect(page.locator('#prov-list li')).toContainText('נותן שירות עצמאי שמשתף איתנו פעולה');
  await noHScroll(page);
});

test('the address: shown large, copied with one press, and the mail link opens a message to it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/kaspchem');
  await expect(page.locator('#contact-mail')).toHaveText('fxpfofxpfo@gmail.com');
  await expect(page.locator('.contact-write')).toHaveAttribute('href', 'mailto:fxpfofxpfo@gmail.com');
  const copy = page.locator('#contact-copy');
  await copy.click();
  await expect(copy).toHaveText('הכתובת הועתקה'); await expect(page.locator('#contact-said')).toHaveText('הכתובת הועתקה');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('fxpfofxpfo@gmail.com');
  await expect(copy).toHaveText('העתקת הכתובת', { timeout: 7000 });
  for (const b of await page.locator('.contact-actions > *').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

test('Matzpen Kalkali opens in a new tab; the quick questionnaire opens from the top card', async ({ page }) => {
  await page.goto('/kaspchem');
  const out = page.locator('a[href^="https://matzpenkalkali.com"]');
  await expect(out).toHaveCount(3);
  for (let i = 0; i < 3; i++) { await expect(out.nth(i)).toHaveAttribute('target', '_blank'); await expect(out.nth(i)).toHaveAttribute('rel', 'noopener noreferrer'); }
  await page.locator('#what a.qk-tile').click();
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

test('the ten cubes: one column on a phone, two on a tablet, five and five on a wide screen; the two strips under them; nothing sticks out', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/kaspchem');
  await expect(page.locator('#tiles > li')).toHaveCount(10);
  await expect(page.locator('#pick')).toHaveText('תחומי הבדיקה');
  await expect(page.locator('.tile-name')).toHaveText(['כספים אבודים', 'מסים והחזרים', 'ביטוח לאומי', 'ביטוחים ופנסיה', 'משכנתא', 'דיור וארנונה', 'בנק והלוואות', 'תלוש וזכויות עובדים', 'הוצאות הבית', 'לימודים ותעסוקה']);
  await expect(page.locator('.strip-go > span')).toHaveText(['בוא נבדוק איך לסדר את זה', 'בוא נראה מאיפה מתחילים בעסק שלך']);
  await expect(page.locator('.strip[data-strip="business"] .strip-note')).toHaveText('בינתיים: הכוונה לעשייה עצמאית בלבד.');
  await arriveAll(page);
  const boxes = await page.evaluate(() => [].map.call(document.querySelectorAll('#tiles .tile'), (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y + window.scrollY), w: Math.round(r.width) }; }));
  const vw = page.viewportSize().width, perRow = vw >= 1000 ? 5 : vw >= 640 ? 2 : 1;
  expect(new Set(boxes.map((b) => b.y)).size).toBe(10 / perRow);
  expect(Math.max(...boxes.map((b) => b.w)) - Math.min(...boxes.map((b) => b.w))).toBeLessThanOrEqual(1);
  if (perRow > 1) expect(boxes[0].x).toBeGreaterThan(boxes[1].x);   // right to left
  for (const b of await page.locator('.tile, .strip-go').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await noHScroll(page);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-tiles.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('a cube goes straight to its questionnaire, from a tap anywhere on it', async ({ page }) => {
  for (const id of ['mortgage', 'tax-refunds', 'housing', 'education-work']) {
    await page.goto('/kaspchem'); await arriveAll(page);
    await page.locator(`.tile[data-tile="${id}"]`).scrollIntoViewIfNeeded();
    await page.locator(`.tile[data-tile="${id}"]`).click({ position: { x: 40, y: 40 } });
    await expect(page).toHaveURL(new RegExp('/kaspchem/check/' + id + '$'));
    await expect(page.locator('.opt').first()).toBeVisible();
  }
});

test('a strip opens a short choice: only what exists, closed by the button, the backdrop or Escape, and focus comes back', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/kaspchem'); await arriveAll(page);
  const want = { bureaucracy: ['https://www.gov.il/he/service/tax-coordination-online', '/kaspchem/check/national-insurance', '/kaspchem/check/tax-refunds'],
    business: ['https://www.gov.il/he/service/reporting-and-payment-2025-annual-tax-report-for-individuals', 'https://www.gov.il/he/service/itc-2216a', '/kaspchem/check/quick'] };
  for (const [id, hrefs] of Object.entries(want)) {
    const go = page.locator(`.strip[data-strip="${id}"] .strip-go`), dialog = page.locator('#choose-' + id);
    await go.scrollIntoViewIfNeeded(); await go.click();
    await expect(dialog).toBeVisible();
    expect(await dialog.locator('a.ch-item').evaluateAll((a) => a.map((x) => x.getAttribute('href')))).toEqual(hrefs);
    await expect(dialog.locator('.ch-lead')).toContainText('בעצמך'); await expect(dialog.locator('.ch-off')).toContainText('שירות כזה עדיין לא פעיל דרך כספכם');
    for (const b of await dialog.locator('a.ch-item, .ch-x').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43.5);
    await page.waitForTimeout(400);
    const box = await dialog.locator('.ch-box').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height + 1);
    await noHScroll(page);
    await page.screenshot({ path: `tests/shots/${ti.project.name}-home-choose-${id}.png` });
    await dialog.getByRole('button', { name: 'סגירה' }).click(); await expect(dialog).toBeHidden(); await expect(go).toBeFocused();
    await go.press('Enter'); await expect(dialog).toBeVisible(); await page.keyboard.press('Escape'); await expect(dialog).toBeHidden(); await expect(go).toBeFocused();
    await go.click(); await expect(dialog).toBeVisible(); await page.mouse.click(4, 4); await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/kaspchem$/);
  }
  await page.locator('.strip[data-strip="bureaucracy"] .strip-go').click();
  await page.locator('#choose-bureaucracy a[href="/kaspchem/check/national-insurance"]').click();
  await expect(page).toHaveURL(/\/kaspchem\/check\/national-insurance$/);
  await page.goBack(); await expect(page.locator('#choose-bureaucracy')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the cubes arrive while scrolling; not for a visitor who asked for less motion; without the script they are simply there and every strip is a link', async ({ browser }, ti) => {
  for (const o of [{ motion: true }, { reducedMotion: 'reduce' }, { still: true }, { noScript: true }]) {
    const ctx = await browser.newContext({ baseURL: ti.project.use.baseURL, viewport: ti.project.use.viewport, locale: 'he-IL', reducedMotion: o.reducedMotion || 'no-preference' });
    const page = await ctx.newPage();
    if (o.still) await page.addInitScript(() => localStorage.setItem('kasp:a11y', JSON.stringify({ still: true })));
    if (o.noScript) await page.route('**/landing.js', (r) => r.abort());
    await page.goto('/kaspchem');
    const last = page.locator('#tiles > li').last();
    if (o.motion) { await expect(page.locator('#tiles')).toHaveClass(/reveal/); await expect(last).toHaveCSS('opacity', '0'); await last.scrollIntoViewIfNeeded(); await expect(last).toHaveCSS('opacity', '1'); }
    else { await expect(page.locator('#tiles')).not.toHaveClass(/reveal/); await expect(last).toHaveCSS('opacity', '1'); await expect(last).toHaveCSS('transform', 'none'); }
    if (o.noScript) {
      await page.locator('.strip[data-strip="business"] .strip-go').click();
      await expect(page).toHaveURL(/\/kaspchem\/check\/quick$/);
    }
    await ctx.close();
  }
});

test('the coin: it comes from the right, "what is Kaspchem" is typed beside it, and soon only the real words are left; never a sideways scroll', async ({ page }, ti) => {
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
  await page.waitForFunction(() => document.querySelectorAll('.qk-ghost .qk-ch.on').length > 3);
  await expect(page.locator('.qk-caret')).toHaveCSS('opacity', /^(?!0$)/);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-coin-typing.png` });
  await expect(page.locator('.qk-ghost')).toHaveCount(0, { timeout: 14000 });
  await expect(page.locator('.qk-caret')).toHaveCount(0);
  await expect(page.locator('.qk-lead')).toHaveCSS('opacity', '1');
  await expect(page.locator('.qk-lead')).toHaveText('מה זה כספכם?');
  await expect(page.locator('.qk-tile')).toBeVisible();
  await page.waitForTimeout(150);
  const typing = await page.evaluate(() => ({ landed: window.__landed, first: window.__first, caret: window.__caret, rows: window.__rows }));
  expect(typing.landed).toBeGreaterThan(0); expect(typing.first).toBeGreaterThanOrEqual(typing.landed);   // writing starts only when the coin is in its place
  expect(typing.caret.length).toBeGreaterThan(12);                                                        // the caret glides: a position in many frames, not a few jumps
  const lines = [];
  typing.caret.forEach(([x, y], i) => {
    const prev = typing.caret[i - 1];
    if (prev && Math.abs(y - prev[1]) < 8) expect(x, 'the caret only moves leftwards along a line').toBeLessThanOrEqual(prev[0] + 1);
    else { if (prev) expect(y, 'and then only to a lower line').toBeGreaterThan(prev[1]); lines.push(y); }
  });
  expect(lines.length).toBe(1);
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
    await expect(page.locator('.qk-lead')).toHaveText('מה זה כספכם?');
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
  await expect(page.locator('#tiles > li').last()).toHaveCSS('opacity', '1');   // animations stopped: nothing waits off screen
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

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
  test.slow();   // four page loads
  // without the legal approval nothing is open, with or without a price (a text "true" is not an approval)
  for (const [settings, prices] of [[{}, []], [{ legal_approved: false }, []], [{ legal_approved: false }, [{ topic: 'tax-refunds', id: 1 }]], [{ legal_approved: 'true' }, [{ topic: 'tax-refunds', id: 1 }]]]) {
    await page.unrouteAll(); await fakeConfig(page, settings, prices);
    const got = configArrived(page); await page.goto('/kaspchem'); await got;
    await openQuestions(page);
    await expect(page.locator('.faq .when-closed')).toHaveCount(2);
    for (const n of [0, 1]) await expect(page.locator('.faq .when-closed').nth(n)).toBeVisible();
    for (const n of [0, 1]) await expect(page.locator('.when-open').nth(n)).toBeHidden();
    await expect(page.locator('#prov-list')).toBeHidden();
    const seen = await page.locator('body').innerText();
    expect(seen).not.toContain('נחזור אליכם'); expect(seen).not.toContain('להשאיר פרטים'); expect(seen).not.toContain('ונוכל לחבר'); expect(seen).not.toContain('מקבלים הכוונה וטיפול');
  }
});

test('requests open (legal approval and a price with an active provider): the gated sentences replace the closed ones, and the provider is named with the price', async ({ page }) => {
  await fakeConfig(page, { legal_approved: true }, [{ topic: 'tax-refunds', id: 1, label: 'שירות לדוגמה', provider: 'ספק לדוגמה', price: 250.5 }, { topic: 'quick', id: 2, label: 'לא מוצג', provider: 'ספק אחר', price: 1 }]);
  const got = configArrived(page); await page.goto('/kaspchem'); await got;
  await openQuestions(page);
  for (const n of [0, 1]) await expect(page.locator('.when-open').nth(n)).toBeVisible();
  for (const n of [0, 1]) await expect(page.locator('.when-closed').nth(n)).toBeHidden();
  await expect(page.locator('#prov-list li')).toHaveCount(1);                    // only a price of a regular check
  await expect(page.locator('#prov-list li')).toContainText('ספק לדוגמה');
  await expect(page.locator('#prov-list li')).toContainText('250.5 ₪');
  await expect(page.locator('#prov-list li')).toContainText('נותן שירות עצמאי שמשתף איתנו פעולה');
  await noHScroll(page);
});

test('requests open and no provider offered yet: a request can be left, so the open sentences are shown, and no provider is named', async ({ page }) => {
  test.slow();   // four page loads
  // nothing offered at all, or only prices that no question screen would offer (a general price, one of the quick check, one of a check that is not served)
  for (const prices of [[], [{ topic: null, id: 1, provider: 'ס' }], [{ topic: 'quick', id: 1, provider: 'ס' }], [{ topic: 'no-such-check', id: 1, provider: 'ס' }]]) {
    await page.unrouteAll(); await fakeConfig(page, { legal_approved: true }, prices);
    const got = configArrived(page); await page.goto('/kaspchem'); await got;
    await openQuestions(page);
    for (const n of [0, 1]) await expect(page.locator('.when-open').nth(n)).toBeVisible();
    for (const n of [0, 1]) await expect(page.locator('.faq .when-closed').nth(n)).toBeHidden();
    await expect(page.locator('#prov-list')).toBeHidden();
  }
});

test('a letter to a person: the banner stands on the home page and on the page of the areas, and opens a message to the official address', async ({ page }) => {
  for (const url of ['/kaspchem', '/kaspchem/topics']) {
    await page.goto(url); const b = page.locator('#ask-us'); await expect(b).toContainText('זקוקים לעזרה בתחום מסוים?'); await expect(b).toContainText('בסייעתא דשמיא'); await expect(b.locator('.btn')).toHaveAttribute('href', 'mailto:A2682426824@gmail.com'); await expect(b.locator('.hm-ask-mail')).toHaveText('A2682426824@gmail.com'); await noHScroll(page);
  }
});

test('the address: shown large, copied with one press, and the mail link opens a message to it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/kaspchem#contact');
  await expect(page.locator('#contact-mail')).toHaveText('A2682426824@gmail.com');
  await expect(page.locator('.contact-write')).toHaveAttribute('href', 'mailto:A2682426824@gmail.com');
  const copy = page.locator('#contact-copy');
  await copy.click();
  await expect(copy).toHaveText('הכתובת הועתקה'); await expect(page.locator('#contact-said')).toHaveText('הכתובת הועתקה');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('A2682426824@gmail.com');
  await expect(copy).toHaveText('העתקת האימייל', { timeout: 7000 });
  for (const b of await page.locator('.contact-actions > *').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
});

test('Matzpen Kalkali opens in a new tab from its own logo; the full check opens from the entrance', async ({ page }) => {
  await page.goto('/kaspchem');
  const out = page.locator('a[href^="https://matzpenkalkali.com"]');
  await expect(out).toHaveCount(2);
  for (let i = 0; i < 2; i++) { await expect(out.nth(i)).toHaveAttribute('target', '_blank'); await expect(out.nth(i)).toHaveAttribute('rel', 'noopener noreferrer'); }
  await expect(page.locator('.top a[href*="matzpen"]')).toHaveCount(0); const logo = page.locator('.foot .foot-pro img'); await logo.scrollIntoViewIfNeeded(); await expect(logo).toBeVisible(); await expect(logo).toHaveAttribute('alt', 'מצפן כלכלי'); const b = await logo.boundingBox(); if (page.viewportSize().width > 900) { expect(b.x + b.width / 2).toBeLessThan(page.viewportSize().width / 2); expect((await page.locator('.foot-own .foot-logo').boundingBox()).x).toBeGreaterThan(b.x + b.width); }   // at the left, opposite Kaspchem's own
  const [opened] = await Promise.all([page.context().waitForEvent('page'), page.locator('.foot-pro').click()]); await opened.close(); await expect(page).toHaveURL(/\/kaspchem$/);   // a new tab; this page stays
  await page.locator('.hm-hero a.qk-tile').click();
  await expect(page).toHaveURL(/\/kaspchem\/family$/);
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

// SEO L3 (owner approved 16.12.2026): the page of the areas shows the eight areas, each card leading to the area page
const AREAS = require('../../kaspchem/content/area-pages.json').areas;
test('the page of the areas: the eight area cards, then the two self-help lines; right to left, easy to press, nothing sticks out', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/kaspchem'); await expect(page.locator('#tiles')).toHaveCount(0); await page.locator('.hm-else').click(); await expect(page).toHaveURL(/\/kaspchem\/topics$/);
  await expect(page.locator('#pick')).toHaveText('בחר את התחום שאתה רוצה להתחיל'); await expect(page.locator('.hm-allin a')).toHaveAttribute('href', '/kaspchem/full-check');
  await expect(page.locator('#tiles > li')).toHaveCount(8);
  await expect(page.locator('#tiles h3')).toHaveText(AREAS.map((a) => a.name));
  await expect(page.locator('a.tile')).toHaveText(AREAS.map((a) => 'לפרטים ולבדיקה בתחום ' + a.name));   // the area name is read by screen readers only (the heading shows it)
  await expect(page.locator('.strip-go > span')).toHaveText(['בוא נבדוק איך לסדר את זה', 'בוא נראה מאיפה מתחילים בעסק שלך']);
  await expect(page.locator('.strip[data-strip="business"] .strip-note')).toHaveText('בינתיים: הכוונה לעשייה עצמאית בלבד.');
  for (const b of await page.locator('a.tile, .strip-go').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(43.5);
  const first = await page.evaluate(() => { const li = document.querySelector('#tiles > li'); const x = (e) => e.getBoundingClientRect(); return { name: x(li.querySelector('h3')), go: x(li.querySelector('.hm-do')) }; });
  if (page.viewportSize().width > 900) expect(first.name.left).toBeGreaterThan(first.go.right - 1);   // right to left: the name, then at the end the links
  else expect(first.go.top).toBeGreaterThan(first.name.bottom - 1);                                      // on a phone one under the other
  await noHScroll(page);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-topics.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('a card of the list goes to its area page, which leads on to the focused entry of that area (SEO L3)', async ({ page }) => {
  for (const a of AREAS) {
    await page.goto('/kaspchem/topics');
    await page.locator(`a.tile[href="/kaspchem/topics/${a.slug}"]`).click();
    await expect(page).toHaveURL(new RegExp('/kaspchem/topics/' + a.slug + '$'));
    await expect(page.locator('h1')).toHaveText(a.name);
    await expect(page.locator('a.btn').first()).toHaveAttribute('href', '/kaspchem/family?entry=focus&area=' + a.slug);
  }
});

test('a strip opens a short choice: only what exists, closed by the button, the backdrop or Escape, and focus comes back', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/kaspchem/topics'); await arriveAll(page);
  const want = { bureaucracy: ['https://www.gov.il/he/service/tax-coordination-online', '/kaspchem/check/national-insurance', '/kaspchem/check/tax-refunds'],
    business: ['https://www.gov.il/he/service/reporting-and-payment-2025-annual-tax-report-for-individuals', 'https://www.gov.il/he/service/itc-2216a', '/kaspchem/family'] };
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
    await expect(page).toHaveURL(/\/kaspchem\/topics$/);
  }
  await page.locator('.strip[data-strip="bureaucracy"] .strip-go').click();
  await page.locator('#choose-bureaucracy a[href="/kaspchem/check/national-insurance"]').click();
  await expect(page).toHaveURL(/\/kaspchem\/check\/national-insurance$/);
  await page.goBack(); await expect(page.locator('#choose-bureaucracy')).toBeHidden();
  expect(errors).toEqual([]);
});

// the glass over the words of the entrance: where it stands, as drawn in the picture
const glassAt = (page) => page.evaluate(() => document.querySelector('.lens-glass').getAttribute('transform'));

test('the glass: it passes from word to word, rests at the first press, and never causes a sideways scroll', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/kaspchem');
  await expect(page.locator('.lens-words[aria-hidden="true"]')).toHaveCount(2);
  await expect(page.locator('.lens-lit span').first()).toBeVisible();
  const a = await glassAt(page);
  await expect.poll(() => glassAt(page), { timeout: 8000 }).not.toBe(a);
  await page.waitForTimeout(1100);
  await page.keyboard.press('Shift');
  const b = await glassAt(page);
  await page.waitForTimeout(3200);
  expect(await glassAt(page)).toBe(b);
  await noHScroll(page);
  await page.screenshot({ path: `tests/shots/${ti.project.name}-home-entrance.png` });
  expect(errors).toEqual([]);
});

test('no motion with the system setting or with animations stopped here, and without the scripts of the page everything stands and every line is a link', async ({ browser }, ti) => {
  for (const o of [{ reducedMotion: 'reduce' }, { still: true }, { noScript: true }]) {
    const ctx = await browser.newContext({ baseURL: ti.project.use.baseURL, viewport: ti.project.use.viewport, locale: 'he-IL', reducedMotion: o.reducedMotion || 'no-preference' });
    const page = await ctx.newPage();
    if (o.still) await page.addInitScript(() => localStorage.setItem('kasp:a11y', JSON.stringify({ still: true })));
    if (o.noScript) await page.route(/\/(landing|home-lens|home-motion)\.js$/, (r) => r.abort());
    await page.goto('/kaspchem');
    await expect(page.locator('.lens-dim span').first()).toBeVisible();
    await expect(page.locator('a.qk-tile')).toBeVisible();
    const a = await glassAt(page);
    await page.waitForTimeout(3200);
    expect(await glassAt(page)).toBe(a);
    if (o.noScript) {
      await page.goto('/kaspchem/topics'); await page.locator('.strip[data-strip="business"] .strip-go').click();
      await expect(page).toHaveURL(/\/kaspchem\/family$/);
    }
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
  const glass = await page.locator('.lens-glass').getAttribute('transform');
  await page.waitForTimeout(3200);
  await expect(page.locator('.lens-glass')).toHaveAttribute('transform', glass);   // animations stopped: the glass rests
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

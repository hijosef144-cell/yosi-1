const { test, expect } = require('@playwright/test');

// 6.12 (owner, basic SEO): what a browser sees on the home page after the SEO fixes (icon files, Hebrew fonts, structured data) and the Hebrew 404 page.
// Local test server only. The kaspchem.com host rules cannot be exercised here (the host is localhost); tests/seo-basics.test.js checks what is written.

test('home page: the icon files and the Hebrew fonts load, the structured data is valid JSON, no console error or blocked request, no sideways scroll', async ({ page }) => {
  const errors = [], failed = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('requestfailed', (r) => { if (!/fonts\.(googleapis|gstatic)/.test(r.url())) failed.push(r.url()); });
  const seen = new Map();
  page.on('response', (r) => seen.set(new URL(r.url()).pathname, r.status()));
  await page.goto('/kaspchem', { waitUntil: 'load' });
  await page.waitForTimeout(800);

  // the icon files the page names answer with an image
  for (const sel of ['link[rel=icon][type="image/svg+xml"]', 'link[rel=icon][sizes="48x48"]', 'link[rel=apple-touch-icon]']) {
    const href = await page.locator(sel).getAttribute('href');
    const res = await page.request.get(href);
    expect(res.status(), href).toBe(200);
    expect(res.headers()['content-type'], href).toMatch(/^image\//);
  }
  expect((await page.request.get('/kaspchem/favicon.ico')).status()).toBe(200);

  // both Hebrew font files are requested once each and used by the page (they are not preloaded, see the next test)
  for (const f of ['heebo-hebrew.woff2', 'frank-ruhl-libre-hebrew.woff2']) expect(seen.get('/kaspchem/assets/fonts/' + f), f).toBe(200);
  const entries = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /-hebrew\.woff2/.test(n)));
  expect(entries.length, 'each Hebrew font file is fetched once: ' + entries.join(' ')).toBe(2);
  expect(await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded' && /Heebo|Frank/.test(f.family)).length; })).toBeGreaterThan(0);

  // structured data: the browser did not block it (no CSP violation), and it parses
  const ld = await page.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent));
  expect(ld['@graph'].map((x) => x['@type'])).toEqual(['WebSite', 'Organization']);
  expect(errors, 'console and page errors').toEqual([]);
  expect(failed, 'failed requests').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.title()).toBe('כספכם – מאתרים את הכסף האבוד שלכם');   // the wording is untouched
});

test('a second visit: nothing jumps once the page is drawn (with preloaded fonts the headline moved about 80 px)', async ({ page }) => {
  await page.addInitScript(() => { window.__cls = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__cls += e.value; })).observe({ type: 'layout-shift', buffered: true }); });
  await page.goto('/kaspchem', { waitUntil: 'load' });
  await page.waitForTimeout(600);
  for (let visit = 2; visit <= 3; visit++) {
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(1200);
    expect(await page.evaluate(() => window.__cls), 'layout shift on visit ' + visit).toBeLessThan(0.02);
  }
});

test('the Hebrew 404 page: Hebrew and right to left, the way back works, no sideways scroll, readable at large text', async ({ page }) => {
  const external = [];
  page.on('request', (r) => { if (!/^http:\/\/localhost/.test(r.url()) && !r.url().startsWith('data:')) external.push(r.url()); });
  await page.goto('/404.html', { waitUntil: 'load' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'he');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('h1')).toHaveText('העמוד הזה לא נמצא');
  const link = page.locator('a.home');
  await expect(link).toHaveText('לדף הראשי');
  const box = await link.boundingBox();
  expect(box.height, 'touch target').toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.addStyleTag({ content: 'html{font-size:200% !important}' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'large text').toBeLessThanOrEqual(0);
  await link.focus();
  expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle), 'focus ring').not.toBe('none');
  expect(external, 'nothing is loaded from another host').toEqual([]);
  await page.screenshot({ path: test.info().outputPath('404-' + test.info().project.name + '.png') });
  await expect(link).toHaveAttribute('href', '/');   // the main page of whichever host shows it (the real hosts are not reachable from the test server)
});

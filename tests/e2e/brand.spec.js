const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

// The new brand (brand book 1.0): what a browser shows, at 360 / 390 / 768 / 1440. Local test server only (in-memory database). Set BRAND_SHOTS=<folder> to also save pictures.
//   header logo on every public page: loaded, not stretched, named, keyboard focus visible, no layout shift, nothing sticks out sideways
//   home page: the full logo with the slogan in the footer, the icons and the share picture answer, the page weight of the brand files
//   result screens: the slogan sign-off is readable (contrast) on the result card; the stand start page carries the logo
//   extended check (V6 draft, private folder): the same sign-off at the foot of its result
const ROOT = process.cwd();
const SHOTS = process.env.BRAND_SHOTS || '';
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const HAS_V6 = fs.existsSync(V6F);
const E = require(path.join(ROOT, 'kaspchem', 'assets', 'engine.js'));
const ADM = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1', 'content-type': 'application/json' };
const PORT0 = { 'mobile-360': 4610, 'mobile-390': 4620, 'tablet-768': 4630, 'desktop-1440': 4640 };

const shot = async (page, ti, name, opts) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot(Object.assign({ path: path.join(SHOTS, ti.project.name + '-' + name + '.png') }, opts || {})); };
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);

// the header mark: loaded, in proportion, named, and the right file
async function headerLogo(page, { link }) {
  const img = page.locator('header .brand-logo').first();
  await expect(img).toBeVisible();
  const m = await img.evaluate((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, nw: e.naturalWidth, nh: e.naturalHeight, src: e.getAttribute('src'), complete: e.complete }; });
  expect(m.complete && m.nw > 0, 'the logo file loaded').toBe(true);
  expect([m.nw, m.nh]).toEqual([352, 76]);                                                // 1.1 item 6: the small copy of the approved file (twice the largest size on screen)
  expect(Math.abs(m.w / m.h - 879 / 190), 'never stretched').toBeLessThan(0.06);
  expect(m.h).toBeGreaterThan(28); expect(m.h).toBeLessThan(48);
  expect(m.src).toBe('/kaspchem/assets/logo-header.webp');
  const bg = await page.locator('header').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(ratio([255, 255, 255], rgb(bg)), 'the white wordmark stands on a dark surface').toBeGreaterThan(7);
  if (link) await expect(page.getByRole('link', { name: 'כספכם – דף הבית' }).first()).toBeVisible();
  return m;
}

test.describe('the brand on the public pages', () => {
  test('home page: header logo, footer logo with the slogan, icons and share picture, no layout shift, no console error, nothing sticks out', async ({ page, request }, ti) => {
    const errors = [], failed = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('requestfailed', (r) => { if (!/fonts\.(googleapis|gstatic)/.test(r.url())) failed.push(r.url()); });
    await page.addInitScript(() => { window.__cls = 0; window.__big = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (e.hadRecentInput) return; window.__cls += e.value; if (e.value > 0.005) window.__big.push([Number(e.value.toFixed(3)), Math.round(e.startTime), (e.sources || []).map((x) => (x.node ? x.node.nodeName + '.' + String(x.node.className) : '?')).join(',')]); })).observe({ type: 'layout-shift', buffered: true }); });
    await page.goto('/kaspchem', { waitUntil: 'load' });
    await headerLogo(page, { link: true });
    await shot(page, ti, 'home-top');
    // the header logo, by keyboard: the link takes focus and shows it
    for (let i = 0; i < 8 && !(await page.evaluate(() => /(^| )brand( |$)/.test(document.activeElement.className))); i++) await page.keyboard.press('Tab');   // the skip link and the accessibility button come first
    const focused = await page.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { cls: a.className, outline: cs.outlineStyle, w: parseFloat(cs.outlineWidth) }; });
    expect(focused.cls).toContain('brand'); expect(focused.outline).not.toBe('none'); expect(focused.w).toBeGreaterThan(0);
    // the footer: the full logo with the slogan, loaded when it comes near, 320 px wide on a dark surface
    const foot = page.locator('.foot-logo');
    await foot.scrollIntoViewIfNeeded();
    await expect.poll(() => foot.evaluate((e) => e.complete && e.naturalWidth)).toBe(915);
    const f = await foot.evaluate((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, alt: e.alt }; });
    expect(f.alt).toBe('כספכם – אל תוותרו על שלכם.');
    expect(f.w).toBeGreaterThanOrEqual(Math.min(320, ti.project.use.viewport.width - 40) - 1);   // 320 px, or the whole width of a very narrow screen
    expect(Math.abs(f.w / f.h - 915 / 300)).toBeLessThan(0.05);
    const footBg = await page.locator('footer.foot').evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(ratio([255, 255, 255], rgb(footBg))).toBeGreaterThan(7);
    await shot(page, ti, 'home-footer');
    // icons and the share picture answer with images of the right kind
    for (const sel of ['link[rel=icon][sizes="48x48"]', 'link[rel=apple-touch-icon]']) { const href = await page.locator(sel).getAttribute('href'); const r = await request.get(href); expect(r.status(), href).toBe(200); expect(r.headers()['content-type']).toMatch(/^image\/png/); }
    expect((await request.get('/kaspchem/favicon.ico')).status()).toBe(200);
    const og = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(og).toBe('https://kaspchem.com/kaspchem/og-image.png');
    const ogr = await request.get('/kaspchem/og-image.png'); expect(ogr.status()).toBe(200); expect((await ogr.body()).length).toBeLessThan(400 * 1024);
    // no layout shift caused by the logos (the width and height are in the markup), and nothing sticks out sideways
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.__cls), 'shifts: ' + JSON.stringify(await page.evaluate(() => window.__big))).toBeLessThan(0.02);
    await noHScroll(page);
    expect(errors, 'console errors').toEqual([]); expect(failed, 'failed requests').toEqual([]);
    expect(await page.title()).toBe('כספכם – בדיקת זכויות, החזרים וחיסכון למשפחה');        // search wording of the approved 1.1 plan (item 6)
    // the brand files' weight on the wire: header logo plus (when seen) the footer logo
    const sizes = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\/assets\/(brand\/|logo-header)/.test(e.name)).map((e) => [e.name.split('/').pop(), e.transferSize || e.encodedBodySize]));
    expect(sizes.length).toBeGreaterThanOrEqual(1);
    expect(sizes.reduce((a, [, n]) => a + n, 0), JSON.stringify(sizes)).toBeLessThan(260 * 1024);
  });

  test('the other public pages carry the same logo: the check page, the stand start page, the privacy policy and the terms', async ({ page }, ti) => {
    for (const [url, name, link] of [['/kaspchem/check/quick', 'check', true], ['/kaspchem/station', 'station', false], ['/kaspchem/privacy.html', 'privacy', true], ['/kaspchem/terms.html', 'terms', true]]) {
      await page.goto(url, { waitUntil: 'load' });
      await headerLogo(page, { link });
      await noHScroll(page);
      await shot(page, ti, name + '-header', { clip: { x: 0, y: 0, width: ti.project.use.viewport.width, height: 140 } });
    }
  });

  test('a result screen ends with the slogan as plain text, readable on the dark result card; the logo is not repeated there', async ({ page }, ti) => {
    await page.goto('/kaspchem/check/tax-refunds');
    const pick = async (label) => { const prev = await page.locator('.q h1').first().textContent(); await page.getByRole('radio', { name: label, exact: true }).first().click(); await page.waitForFunction((p) => { const h = document.querySelector('.q h1'); return !h || h.textContent !== p; }, prev); };
    await pick('שכיר/ה חלק מהשנה (גם בשילוב עם לימוד)'); await pick('יותר ממעסיק אחד באותה שנה'); await pick(/^(לא הוגש ולא קיבלנו|לא - תעזרו לי לבדוק)$/); await pick('ילד, חתונה, גירושין או שינוי אחר');
    await page.getByRole('radio', { name: 'הפקדנו או תרמנו בשנה האחרונה', exact: true }).first().click();
    await expect(page.locator('#rt')).toContainText('מסים והחזרים', { timeout: 10000 });
    const sign = page.locator('#result .brand-sign');
    await expect(sign).toHaveText('כספכם · אל תוותרו על שלכם.');
    const c = await sign.evaluate((e) => ({ fg: getComputedStyle(e).color, bg: getComputedStyle(e.closest('#result')).backgroundColor }));
    expect(ratio(rgb(c.fg), rgb(c.bg)), 'contrast of the sign-off on the result card').toBeGreaterThanOrEqual(7);
    await expect(page.locator('#result .brand-logo, #result .foot-logo')).toHaveCount(0);
    await noHScroll(page);
    await sign.scrollIntoViewIfNeeded(); await page.waitForTimeout(2500);
    await shot(page, ti, 'result-quick');
  });
});

test.describe('the brand on the extended check (V6 draft)', () => {
  test.describe.configure({ timeout: 240000 });
  let srv = null, base = '', content = null, origSeed = null, REAL_READY = null;
  test.beforeAll(async ({}, ti) => {
    if (!HAS_V6) return;
    process.env.TOPICS_FILE = V6F;
    content = require(path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'content'));
    const rt = content.routes.topics.find((t) => t.kind === 'deep'); REAL_READY = { unverified: rt.unverified, approved: rt.approved }; origSeed = content.seed;
    rt.unverified = []; rt.approved = true;   // TEST FIXTURE: the real route is not approved yet
    const { start } = require(path.join(ROOT, 'tests', 'dev-server'));
    srv = await start(PORT0[ti.project.name], { degradeDeep: false }); base = 'http://localhost:' + srv.server.address().port; delete process.env.TOPICS_FILE;
    const r = await fetch(base + '/api/kaspchem/admin/settings', { method: 'PUT', headers: ADM, body: JSON.stringify({ key: 'public.deep_enabled', value: true }) }); expect(r.ok).toBe(true);
  });
  test.afterAll(() => { if (content && REAL_READY) { const rt = content.routes.topics.find((t) => t.kind === 'deep'); rt.unverified = REAL_READY.unverified; rt.approved = REAL_READY.approved; } if (srv) srv.server.close(); if (content && origSeed) content.setSeed(origSeed); delete process.env.TOPICS_FILE; });
  test.beforeEach(({}, ti) => { test.skip(!HAS_V6, 'V6 draft not available in this checkout'); test.skip(!/desktop-1440|mobile-390/.test(ti.project.name), 'one desktop and one phone width'); });

  test('the result of the extended check ends with the slogan sign-off, and the header carries the logo', async ({ page }, ti) => {
    const j = await (await fetch(base + '/api/kaspchem/config')).json(), cfg = E.buildDeep(j.topics.find((t) => t.kind === 'deep'), j.topics);
    await page.goto(base + '/kaspchem/check/deep'); await page.evaluate(() => sessionStorage.clear()); await page.reload();
    await page.locator('.opt').first().waitFor();
    await headerLogo(page, { link: true });
    const plain = (q) => q.options.filter((o) => !o.unknown);
    const answers = {};
    for (let i = 0; i < 120; i++) {
      const q = E.deepNext(cfg, answers); if (!q) break;
      await expect(page.locator('.q h1')).toHaveText(q.text);
      const ex = q.options.filter((o) => o.exclusive && !o.unknown)[0], val = q.multi ? [(ex || plain(q)[0]).id] : plain(q)[0].id;
      answers[q.id] = val;
      for (const id of [].concat(val)) await page.getByRole(q.multi ? 'checkbox' : 'radio', { name: q.options.find((o) => o.id === id).label, exact: true }).click();
      if (q.multi) await page.locator('#mgo').click();
    }
    await page.locator('#result .head, #result h1').first().waitFor({ timeout: 10000 });
    const sign = page.locator('#result .brand-sign');
    await expect(sign).toHaveText('כספכם · אל תוותרו על שלכם.');
    const c = await sign.evaluate((e) => ({ fg: getComputedStyle(e).color, bg: getComputedStyle(e.closest('#result')).backgroundColor }));
    expect(ratio(rgb(c.fg), rgb(c.bg))).toBeGreaterThanOrEqual(7);
    await noHScroll(page);
    await sign.scrollIntoViewIfNeeded(); await page.waitForTimeout(2600);
    await shot(page, ti, 'result-deep');
  });
});

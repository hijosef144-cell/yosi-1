const { test, expect } = require('@playwright/test');

// Owner, 4.12 (a standing rule): every screen size, from a small phone to 4K and ultrawide, admin included. The four fixed projects cover 360 / 390 / 768 / 1440;
// here the window itself is resized, once, in the desktop project. Local test server only.
test.beforeEach(({}, ti) => test.skip(ti.project.name !== 'desktop-1440', 'sizes the window itself; one run is enough'));
test.use({ reducedMotion: 'reduce' });

const FIGURES = { ok: true, enabled: true, families: 6, amount: 201653, as_of: new Date().toISOString() };
const SIZES = [[320, 640], [360, 740], [768, 1024], [1024, 768], [1280, 650], [1366, 650], [1440, 900], [1536, 730], [1920, 945], [2560, 1300], [3440, 1300], [3840, 2000]];
const AS_ADMIN = '/admin/kaspchem/?test=' + encodeURIComponent('yosi@example.test|admin');
const figures = (page) => page.route('**/api/kaspchem/impact', (r) => r.fulfill({ json: FIGURES }));
const size = (page, w, h) => page.setViewportSize({ width: w, height: h });
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const measure = (page, selector) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { width: b.width, left: b.left, right: b.right, top: b.top, bottom: b.bottom, share: b.width / document.documentElement.clientWidth, rem: b.width / parseFloat(getComputedStyle(document.documentElement).fontSize) }; }, selector);
const rows = (page) => page.evaluate(() => { const tops = [].map.call(document.querySelectorAll('.tiles > li'), (li) => Math.round(li.offsetTop)); return tops.filter((t, i) => tops.indexOf(t) === i).length; });

test('home page: the content follows the window, nothing sticks out, the tiles take as many columns as there is room for', async ({ page }) => {
  await figures(page);
  for (const [w, h] of SIZES) {
    const at = `${w}x${h}`;
    await size(page, w, h); await page.goto('/kaspchem');
    expect(await sideways(page), at).toBeLessThanOrEqual(0);
    const wrap = await measure(page, '.hero > .wrap');
    expect(wrap.share, at).toBeGreaterThan(w >= 2560 ? .64 : w >= 1920 ? .78 : .88);          // no small page in the middle of a big screen
    expect(await rows(page), at).toBe(w >= 1800 ? 1 : w >= 1000 ? 2 : w >= 680 ? 3 : 5);
    if (w >= 1800) {   // owner, 5.12: five in a row only while they stay comfortable
      const tiles = await page.evaluate(() => { const root = parseFloat(getComputedStyle(document.documentElement).fontSize); return [].map.call(document.querySelectorAll('.tiles .tile'), (t) => { const b = t.querySelector('.tile-go > span'); return { rem: t.getBoundingClientRect().width / root, button: Math.round(b.getBoundingClientRect().height / parseFloat(getComputedStyle(b).lineHeight)) }; }); });
      for (const t of tiles) { expect(t.rem, at).toBeGreaterThanOrEqual(18); expect(t.button, at + ': no button text is squeezed into a third line').toBeLessThanOrEqual(2); }
    }
    const head = await measure(page, '.hero h1'), quick = await measure(page, 'a.qk-tile');
    if (w >= 1500) expect(quick.right, at + ': the quick button stands beside the headline').toBeLessThan(head.left + 1);
    else expect(quick.top, at + ': the quick button stands under the headline').toBeGreaterThan(head.bottom - 1);
    if (w >= 1280) expect(quick.bottom, at + ': the quick button is in the first screen').toBeLessThanOrEqual(h);
    // no card, button or heading is cut: what it holds fits inside it
    expect(await page.evaluate(() => [].filter.call(document.querySelectorAll('.tile, .tile-go, .qk-tile, .steps li, .disclosure, .imp-fam, h1, h2, h3'), (e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === 'visible').map((e) => e.className || e.tagName)), at).toEqual([]);
  }
});

test('text grows gently with the window, and paragraphs never run too long a line', async ({ page }) => {
  const font = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  const seen = [];
  for (const [w, h] of [[360, 740], [1440, 900], [1920, 945], [2560, 1300], [3840, 2000]]) {
    await size(page, w, h); await page.goto('/kaspchem/terms.html');
    seen.push(await font());
    expect(await sideways(page), `${w}`).toBeLessThanOrEqual(0);
    expect((await measure(page, '.legal')).rem, `${w}: the document stays a readable column`).toBeLessThanOrEqual(52.5);
  }
  expect(seen[0]).toBe(16); expect(seen[1]).toBe(16);
  expect(seen[2]).toBeGreaterThan(17.5); expect(seen[3]).toBeGreaterThan(20); expect(seen[4]).toBeLessThanOrEqual(29);
  await size(page, 2560, 700); await page.goto('/kaspchem/terms.html');
  expect(await font(), 'a wide but low window does not get oversized text').toBeLessThan(18);
  await size(page, 2560, 1300); await page.goto('/kaspchem/privacy.html');
  expect((await measure(page, '.legal')).rem).toBeLessThanOrEqual(52.5);
});

test('browser zoom and large text: still no sideways scroll, and the floating buttons stay clear of the content', async ({ page }) => {
  await figures(page);
  // zoom 200% and 400% of a laptop are, for the page, windows of these sizes
  for (const [w, h] of [[720, 450], [360, 225], [1280, 650]]) {
    await size(page, w, h); await page.goto('/kaspchem'); expect(await sideways(page), `zoom ${w}`).toBeLessThanOrEqual(0);
    await page.goto('/kaspchem/check/quick'); await page.locator('.opt').first().waitFor(); expect(await sideways(page), `zoom ${w}`).toBeLessThanOrEqual(0);
  }
  await page.addInitScript(() => { try { localStorage.setItem('kasp:a11y', JSON.stringify({ large: true })); } catch (e) {} });
  for (const [w, h] of [[360, 740], [1440, 900], [1600, 900], [1920, 945], [2560, 1300]]) {
    await size(page, w, h); await page.goto('/kaspchem');
    await page.evaluate(() => document.documentElement.classList.add('a11y-large'));
    expect(await sideways(page), `large ${w}`).toBeLessThanOrEqual(0);
    const plain = Math.min(29, 16 + Math.max(0, Math.min((w - 1440) * .0045, (h - 640) * .02)));
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)), `large ${w}`).toBeCloseTo(plain * 1.1875, 0);
    if (w >= 1440) {
      const wrap = await measure(page, '.hero > .wrap'), btn = await measure(page, '#a11y-btn');
      expect(btn.right, `large ${w}`).toBeLessThanOrEqual(wrap.left + 1);
    }
  }
});

test('questionnaire and result: the card grows with the window; on a small laptop a question fits with its answers', async ({ page }) => {
  for (const [w, h] of [[1280, 650], [1366, 650]]) {
    await size(page, w, h); await page.goto('/kaspchem/check/quick'); await page.locator('.opt').first().waitFor(); await page.waitForTimeout(400);
    expect((await measure(page, '.opts > :last-child')).bottom, `${w}x${h}`).toBeLessThanOrEqual(h);
  }
  const widths = [];
  for (const [w, h] of [[1440, 900], [1920, 945], [2560, 1300], [3440, 1300]]) {
    await size(page, w, h); await page.goto('/kaspchem/check/quick'); await page.locator('.opt').first().waitFor();
    widths.push((await measure(page, '#app')).width);
    expect(await sideways(page), `${w}`).toBeLessThanOrEqual(0);
    expect((await measure(page, '.wz-stage')).share, `${w}`).toBeGreaterThan(w >= 2560 ? .64 : .78);
  }
  expect(widths).toEqual([...widths].sort((a, b) => a - b));
  expect(widths[3]).toBeGreaterThan(widths[0] * 1.5);
});

test('admin: on a wide screen the tables and the menu use the width, the menu in one row; the impact preview stands beside the forms', async ({ page }) => {
  for (const [w, h] of [[1280, 650], [1920, 945], [2560, 1300]]) {
    await size(page, w, h); await page.goto(AS_ADMIN); await page.locator('h1').first().waitFor();
    expect(await sideways(page), `${w}`).toBeLessThanOrEqual(0);
    expect((await measure(page, '#view')).share, `${w}`).toBeGreaterThan(w >= 2560 ? .64 : .78);
    if (w >= 1920) expect(await page.evaluate(() => { const t = [].map.call(document.querySelectorAll('#tabs button'), (b) => b.offsetTop); return t.every((v) => v === t[0]); }), `${w}: menu in one row`).toBe(true);
    await page.locator('#tabs').getByRole('button', { name: 'השפעה' }).click(); await page.locator('#ia-form').waitFor();
    const form = await measure(page, '#ia-form'), preview = await measure(page, '#ia-form + div + div');
    expect(preview.right, `${w}`).toBeLessThan(form.left + 1);
    expect(Math.abs(preview.top - form.top), `${w}`).toBeLessThan(2);
    expect(await sideways(page), `${w} impact`).toBeLessThanOrEqual(0);
  }
});

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('on a large screen the coin still leads: it rests at the top, the sentence is written, and it rolls down to the heading', async ({ page }) => {
    test.setTimeout(90000);
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await figures(page);
    for (const [w, h] of [[1920, 945], [2560, 1300]]) {
      await size(page, w, h); await page.goto('/kaspchem');
      await page.waitForFunction(() => document.documentElement.classList.contains('mo-ready') && !document.querySelector('.qk-ghost'), null, { timeout: 16000 });
      expect(await sideways(page), `${w}`).toBeLessThanOrEqual(0);
      await page.evaluate(async () => {
        const goal = () => document.querySelector('#how').getBoundingClientRect().top + window.scrollY - window.innerHeight * .1;
        while (window.scrollY < goal() - 1) { const y = window.scrollY; window.scrollTo({ top: Math.min(y + 60, goal()), behavior: 'instant' }); await new Promise((r) => setTimeout(r, 40)); if (window.scrollY === y) break; }
      });
      await expect(page.locator('#how .how-coin')).toHaveClass(/is-here/, { timeout: 8000 });
      await expect(page.locator('#how .how-title')).not.toHaveClass(/how-wait/);
      await expect(page.locator('.coin-rider')).toBeHidden();
      expect(await sideways(page), `${w}`).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });
});

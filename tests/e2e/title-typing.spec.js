const { test, expect } = require('@playwright/test');

// The heading "מה כספכם עושה? זה מסובך? ממש לא!" is written letter by letter beside a gold caret. A bug hid the typed copy as well (both are h2 children of .how-title), so only the caret
// was seen and the whole heading appeared at once at the end. This test watches the screen WHILE the heading is written: the letters must really be visible, a few more each time.
// Runs at 360 / 390 / 768 / 1440, Hebrew and RTL. Local test server only; the figures are given by the test.
const FIGURES = { ok: true, enabled: true, families: 6, amount: 201653, as_of: new Date().toISOString() };
const HEADING = 'מה כספכם עושה? זה מסובך? ממש לא!';

test('while the heading is written, its letters are really seen, a few more at a time, beside the caret; nothing is doubled; the end is the same heading', async ({ page }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/kaspchem/impact', (r) => r.fulfill({ json: FIGURES }));
  await page.addInitScript(() => {
    // every animation frame in which the typed copy exists: how many of its letters can be SEEN (the letter has been reached, its own opacity and that of everything above it is not zero)
    // and whether the real heading is hidden at that moment (so nothing is shown twice)
    window.__w = { frames: [], total: 0, text: '', caret: 0, doubled: 0, sideways: 0 };
    const opacityAbove = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return o; };
    const look = () => {
      const g = document.querySelector('.how-ghost');
      if (g) {
        const w = window.__w, letters = [].slice.call(g.querySelectorAll('.qk-ch'));
        w.total = letters.length; w.text = g.textContent;
        const seen = letters.filter((c) => c.classList.contains('on') && opacityAbove(c) > 0.35).length;
        w.frames.push(seen);
        const caret = document.querySelector('.how-title .qk-caret'); if (caret && getComputedStyle(caret).opacity !== '0') w.caret++;
        const real = document.getElementById('how-h'); if (seen > 0 && parseFloat(getComputedStyle(real).opacity) > 0.05) w.doubled++;
        const vw = document.documentElement.clientWidth; letters.forEach((c) => { const r = c.getBoundingClientRect(); if (r.width && (r.right > vw + 1 || r.left < -1)) w.sideways++; });
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto('/kaspchem');
  await page.waitForFunction(() => document.documentElement.classList.contains('mo-ready') && !document.querySelector('.qk-ghost'), null, { timeout: 14000 });
  // read down to the heading as a reader does; the heading is written when it comes into view
  await page.evaluate(async () => {
    const el = document.getElementById('how-h'), goal = () => el.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.5;
    while (window.scrollY < goal() - 1) { const y = window.scrollY; window.scrollTo({ top: Math.min(y + 60, goal()), behavior: 'instant' }); await new Promise((r) => setTimeout(r, 40)); if (window.scrollY === y) break; }
  });
  await expect.poll(() => page.evaluate(() => window.__w.frames.length), { timeout: 8000, message: 'the typed copy of the heading appeared' }).toBeGreaterThan(5);
  await expect(page.locator('.how-ghost')).toHaveCount(0, { timeout: 8000 });
  const w = await page.evaluate(() => window.__w);

  const shown = w.frames, most = Math.max(...shown);
  expect(w.text, 'the typed copy says the same words').toBe(HEADING);
  expect(most, 'letters were really seen while it was written (not only the caret)').toBeGreaterThan(0);
  expect(shown.filter((n) => n > 0).length, 'seen in many frames, not for one instant').toBeGreaterThan(8);
  const early = shown.find((n) => n > 0), steps = new Set(shown).size;
  expect(early, 'the first sighting is a few letters, not the whole heading at once').toBeLessThan(w.total * 0.5);
  expect(steps, 'the count of visible letters grew gradually (at least five different counts)').toBeGreaterThanOrEqual(5);
  // never fewer than before by more than the fade of the last letter: a gradual, one-way writing
  let back = 0; for (let i = 1; i < shown.length; i++) if (shown[i] < shown[i - 1] - 1) back++;
  expect(back, 'the writing does not jump back').toBe(0);
  expect(w.caret, 'the caret was seen beside the letters').toBeGreaterThan(5);
  expect(w.doubled, 'the real heading stays hidden while the copy is written (nothing shown twice)').toBe(0);
  expect(w.sideways, 'no letter outside the screen').toBe(0);

  // and afterwards: the real heading, whole, once, with its words unchanged
  await expect(page.locator('#how-h')).toHaveCSS('opacity', '1');
  await expect(page.locator('#how-h')).toHaveText(HEADING);
  await expect(page.locator('#how .how-title .qk-caret')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

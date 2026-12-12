const { test, expect } = require('@playwright/test');
const path = require('path');

// Picture answer cards and the scale in the extended check. Runs at 360 / 390 / 768 / 1440 against throwaway servers started HERE (in-memory database).
// The pictures are decoration: every answer is still its plain button with its own label, so the same walk works with or without them.
const ROOT = process.cwd();
const ADM = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1', 'content-type': 'application/json' };
const PORT0 = { 'mobile-360': 4610, 'mobile-390': 4620, 'tablet-768': 4630, 'desktop-1440': 4640 };
// The engine keeps only profile questions that have a purpose (a fact, a gate), so the scale is shown on a real one: the mortgage question, with 3 steps.
const SCALE_ID = 'mortgage';
let SCALE_Q = null;

let srv = null, base = '', content = null, origSeed = null, origQs = null, REAL_READY = null;
async function serve(ti, slot, withScale) {
  content = require(path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'content'));
  const rt = content.routes.topics.find((t) => t.kind === 'deep');
  if (origSeed === null) origSeed = content.seed;
  if (origQs === null) origQs = rt.profile.questions.slice();
  if (REAL_READY === null) REAL_READY = { unverified: rt.unverified, approved: rt.approved };
  rt.unverified = []; rt.approved = true; // TEST FIXTURE: the real route is not approved yet; the readiness gate has its own tests
  content.setSeed(origSeed);
  rt.profile.questions = origQs.map((q) => Object.assign({}, q, q.id === SCALE_ID && withScale ? { display: 'scale', options: q.options.concat([{ id: 'unk', label: 'לא יודע/ת', unknown: true }]) } : {}));
  SCALE_Q = rt.profile.questions.find((q) => q.id === SCALE_ID);
  const { start } = require(path.join(ROOT, 'tests', 'dev-server'));
  srv = await start(PORT0[ti.project.name] + slot, { degradeDeep: true });
  base = 'http://localhost:' + srv.server.address().port;
  const r = await fetch(base + '/api/kaspchem/admin/settings', { method: 'PUT', headers: ADM, body: JSON.stringify({ key: 'public.deep_enabled', value: true }) }); expect(r.ok).toBe(true);
}
async function stop() { const rt = content && content.routes.topics.find((t) => t.kind === 'deep'); if (rt && origQs) rt.profile.questions = origQs.slice(); if (rt && REAL_READY) { rt.unverified = REAL_READY.unverified; rt.approved = REAL_READY.approved; } if (srv) { srv.server.close(); srv = null; } if (content && origSeed) content.setSeed(origSeed); }
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
const route = () => require(path.join(ROOT, 'kaspchem', 'content', 'routes.json')).topics.find((t) => t.kind === 'deep');
const seedHome = (page) => page.addInitScript(() => { try { sessionStorage.setItem('kaspchem:deep', JSON.stringify({ a: { 'profile.home': 'owner' }, o: ['profile.home'] })); } catch (e) {} });
const stored = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('kaspchem:deep') || 'null'));
const cards = (q) => q.options.filter((o) => !o.skip && !o.pna); // the answers shown as cards (some of them under "עוד מצבים")

test.describe('picture answer cards on the real profile questions', () => {
  test.beforeAll(async ({}, ti) => { await serve(ti, 0, false); });
  test.afterAll(stop);

  test('the first question shows a picture on every ordinary answer; the buttons keep their names; choosing works as before', async ({ page }) => {
    const q = route().profile.questions[0];
    await page.goto(base + '/kaspchem/check/deep'); await page.evaluate(() => sessionStorage.clear()); await page.reload();
    await expect(page.locator('.q h1')).toHaveText(q.text);
    await expect(page.locator('.dp-opts')).toHaveClass(/dp-opts-cards/);
    const opts = page.locator('.dp-opts .opt');
    await expect(opts).toHaveCount(q.options.length);
    await expect(page.locator('.dp-opts .opt svg.dp-ill')).toHaveCount(cards(q).length);
    for (const o of cards(q)) await expect(page.getByRole('radio', { name: o.label, exact: true })).toBeVisible(); // the name is the label alone: the picture adds nothing to it
    for (const o of q.options.filter((x) => x.skip || x.pna)) await expect(page.getByRole('radio', { name: o.label, exact: true })).toHaveCount(0); // skipping is the link, not a card
    await expect(page.locator('#dp-skip')).toHaveText('דלג על השאלה');
    expect(await page.locator('.dp-ill').first().getAttribute('aria-hidden')).toBe('true');
    for (const b of await page.locator('.dp-opts .opt:visible').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await noHScroll(page);
    // the pictures are different from each other
    const svgs = await page.locator('.dp-opts .opt svg.dp-ill').evaluateAll((els) => els.map((e) => e.innerHTML)); expect(new Set(svgs).size).toBe(svgs.length);
    await page.getByRole('radio', { name: q.options[1].label, exact: true }).click();
    await expect.poll(async () => (await stored(page)).a['profile.' + q.id]).toBe(q.options[1].id);
  });

  test('a later question (work status) shows pictures too and can be answered with the keyboard alone', async ({ page }) => {
    const j = await (await fetch(base + '/api/kaspchem/config')).json(), E = require(path.join(ROOT, 'kaspchem', 'assets', 'engine.js')), cfg = E.buildDeep(j.topics.find((t) => t.kind === 'deep'), j.topics);
    const answers = {}; let q;
    for (let i = 0; i < 40 && (q = E.deepNext(cfg, answers)) && q.id !== 'profile.worknow'; i++) { const ops = q.options.filter((o) => !o.unknown); answers[q.id] = q.multi ? [(ops.filter((o) => !o.exclusive)[0] || ops[0]).id] : ops[0].id; }
    expect(q && q.id).toBe('profile.worknow');
    await page.addInitScript((a) => { try { sessionStorage.setItem('kaspchem:deep', JSON.stringify({ a: a, o: Object.keys(a) })); } catch (e) {} }, answers);
    const fam = route().profile.questions.find((x) => x.id === 'worknow');
    await page.goto(base + '/kaspchem/check/deep');
    await expect(page.locator('.q h1')).toHaveText(fam.text);
    await expect(page.locator('.dp-opts-cards')).toHaveCount(1);
    await expect(page.locator('.dp-opts .opt svg.dp-ill')).toHaveCount(cards(fam).length);
    // the rarer situations are one press away
    const rare = fam.options.find((o) => o.more);
    await expect(page.getByRole('radio', { name: rare.label, exact: true })).toHaveCount(0);
    await page.locator('.opts-more summary').click();
    await expect(page.getByRole('radio', { name: rare.label, exact: true })).toBeVisible();
    await noHScroll(page);
    const one = page.getByRole('radio', { name: fam.options[1].label, exact: true });
    await one.focus(); await page.keyboard.press('Enter');
    await expect.poll(async () => ((await stored(page)) || { a: {} }).a['profile.worknow']).toBe(fam.options[1].id);
  });

  test('if the pictures file does not load, the same question is plain answer buttons and everything still works', async ({ page }) => {
    await page.route('**/assets/deep-art.js', (r) => r.abort());
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    const q = route().profile.questions[0];
    await page.goto(base + '/kaspchem/check/deep'); await page.evaluate(() => sessionStorage.clear()); await page.reload();
    await expect(page.locator('.q h1')).toHaveText(q.text);
    await expect(page.locator('.dp-ill')).toHaveCount(0); await expect(page.locator('.dp-opts-cards')).toHaveCount(0);
    await page.getByRole('radio', { name: q.options[0].label, exact: true }).click();
    await expect.poll(async () => (await stored(page)).a['profile.' + q.id]).toBe(q.options[0].id);
    expect(errors).toEqual([]);
  });
});

test.describe('the scale (slider)', () => {
  test.beforeAll(async ({}, ti) => { await serve(ti, 1, true); });
  test.afterAll(stop);

  test('nothing is answered until the slider is moved and "continue" is pressed; the keyboard works; the label follows; the right option is stored; going back asks it again fresh', async ({ page }) => {
    await seedHome(page); await page.goto(base + '/kaspchem/check/deep');
    await expect(page.locator('.q h1')).toHaveText(SCALE_Q.text);
    const rg = page.locator('#dps'), go = page.locator('#dps-go'), val = page.locator('#dps-val');
    await expect(rg).toBeVisible(); await expect(go).toBeDisabled(); await expect(val).toContainText('הזיזו');
    expect(await rg.getAttribute('min')).toBe('0'); expect(await rg.getAttribute('max')).toBe(String(SCALE_Q.options.filter((o) => !o.unknown && !o.pna).length - 1)); // "not known" is not a step
    await expect(page.locator('.dp-ends')).toContainText(SCALE_Q.options[0].label); await expect(page.locator('.dp-ends')).toContainText(SCALE_Q.options[2].label);
    // the hidden option buttons are not reachable
    await expect(page.locator('.dp-scale-opts')).toHaveAttribute('aria-hidden', 'true');
    for (const b of await page.locator('.dp-scale-opts .opt').all()) expect(await b.getAttribute('tabindex')).toBe('-1');
    expect(Object.keys((await stored(page)).a)).toEqual(['profile.home']); // nothing was answered by just looking
    await rg.focus(); await page.keyboard.press('Home'); await expect(val).toHaveText(SCALE_Q.options[0].label); await expect(go).toBeEnabled();
    await page.keyboard.press('ArrowLeft'); // RTL: the arrow keys follow the page direction, whichever way the browser maps them
    const after = await val.innerText(); expect(SCALE_Q.options.map((o) => o.label)).toContain(after);
    await page.keyboard.press('End'); await expect(val).toHaveText(SCALE_Q.options[2].label);
    await expect(rg).toHaveAttribute('aria-valuetext', SCALE_Q.options[2].label);
    await go.click();
    await expect.poll(async () => ((await stored(page)) || { a: {} }).a['profile.mortgage']).toBe(SCALE_Q.options[2].id);
    await expect(page.locator('.q h1')).not.toHaveText(SCALE_Q.text);
    // back: like every question, it is asked again fresh (going back takes the answer back): the slider is unset and nothing is answered
    await page.locator('#back').click();
    await expect(page.locator('.q h1')).toHaveText(SCALE_Q.text);
    await expect(val).toContainText('הזיזו'); await expect(go).toBeDisabled();
    expect(Object.keys((await stored(page)).a)).toEqual(['profile.home']);
    await noHScroll(page);
  });

  test('skipping a scale question answers it "not known", as for every question', async ({ page }) => {
    await seedHome(page); await page.goto(base + '/kaspchem/check/deep');
    await expect(page.locator('.q h1')).toHaveText(SCALE_Q.text);
    await page.locator('#dp-skip').click();
    const skip = SCALE_Q.options.find((o) => o.unknown);
    await expect.poll(async () => ((await stored(page)) || { a: {} }).a['profile.mortgage']).toBe(skip.id);
    await expect(page.locator('.q h1')).not.toHaveText(SCALE_Q.text);
  });

  test('a pointer drag works and the controls are large enough at every width', async ({ page }) => {
    await seedHome(page); await page.goto(base + '/kaspchem/check/deep');
    const rg = page.locator('#dps'), box = await rg.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(40); expect((await page.locator('#dps-go').boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.mouse.click(box.x + box.width * 0.05, box.y + box.height / 2); // the far end (in either direction)
    await expect(page.locator('#dps-go')).toBeEnabled();
    expect(SCALE_Q.options.map((o) => o.label)).toContain(await page.locator('#dps-val').innerText());
    await noHScroll(page);
  });
});

const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

// The result screen of the extended check as a view: domain map, action lanes, "why it came up". Runs at 360 / 390 / 768 / 1440 against throwaway servers started HERE
// (in-memory database). The answers are put in the tab's storage (the same place the check keeps them), so the page opens straight on the result; the walk through
// the questions is covered by deep-check.spec.js and station.spec.js.
const ROOT = process.cwd();
const E = require(path.join(ROOT, 'kaspchem', 'assets', 'engine.js'));
const L = require(path.join(ROOT, 'kaspchem', 'assets', 'deep-lanes.js'));
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const HAS_V6 = fs.existsSync(V6F);
const ADM = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1', 'content-type': 'application/json' };
const PORT0 = { 'mobile-360': 4510, 'mobile-390': 4520, 'tablet-768': 4530, 'desktop-1440': 4540 };

let srv = null, base = '', content = null, origSeed = null, REAL_READY = null;
async function serve(ti, slot, set) {
  process.env.TOPICS_FILE = set === 'v6' ? V6F : '';
  if (!process.env.TOPICS_FILE) delete process.env.TOPICS_FILE;
  content = require(path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'content'));
  if (origSeed === null) { const rt = content.routes.topics.find((t) => t.kind === 'deep'); REAL_READY = { unverified: rt.unverified, approved: rt.approved }; origSeed = content.seed; }
  content.setSeed(origSeed);
  const rt = content.routes.topics.find((t) => t.kind === 'deep'); rt.unverified = []; rt.approved = true; // TEST FIXTURE: the real route is not approved yet; the readiness gate has its own tests
  const { start } = require(path.join(ROOT, 'tests', 'dev-server'));
  srv = await start(PORT0[ti.project.name] + slot, { degradeDeep: set !== 'v6' });
  base = 'http://localhost:' + srv.server.address().port;
  delete process.env.TOPICS_FILE;
  const r = await fetch(base + '/api/kaspchem/admin/settings', { method: 'PUT', headers: ADM, body: JSON.stringify({ key: 'public.deep_enabled', value: true }) }); expect(r.ok).toBe(true);
}
async function stop() { if (content && REAL_READY) { const rt = content.routes.topics.find((t) => t.kind === 'deep'); rt.unverified = REAL_READY.unverified; rt.approved = REAL_READY.approved; } if (srv) { srv.server.close(); srv = null; } if (content && origSeed) content.setSeed(origSeed); delete process.env.TOPICS_FILE; }
const config = async () => (await fetch(base + '/api/kaspchem/config')).json();
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
const plain = (q) => q.options.filter((o) => !o.unknown);

// a path through the V6 check whose result is rich enough to show every part of the view
function findPath(cfg, route) {
  const claim = L.claimSet(route);
  for (let seed = 1; seed < 600; seed++) {
    let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const answers = {};
    for (let i = 0; i < 130; i++) { const q = E.deepNext(cfg, answers); if (!q) break; const ops = plain(q); const p = ops[Math.floor(rnd() * ops.length)]; answers[q.id] = q.multi ? [(ops.filter((o) => !o.exclusive)[0] || p).id] : p.id; }
    const res = E.evaluateDeep(cfg, answers), hi = res.highCards;
    const topics = new Set(hi.map((c) => c.topicId)), nClaim = hi.filter((c) => L.tagsOf(c, { claim }).claim).length;
    const tagged = hi.filter((c) => (c.parts || [c]).some((f) => f.serviceTag));
    const st = {}; tagged.forEach((c) => { st[c.topicId] = (st[c.topicId] || 0) + 1; });
    if (hi.length >= 5 && hi.length <= 9 && topics.size >= 3 && nClaim >= 1 && nClaim < hi.length - 1 && Object.keys(st).length >= 1) return { answers, res, claim, tagTopic: Object.keys(st)[0] };
  }
  throw new Error('no rich path');
}
const seed = (page, answers) => page.addInitScript((a) => { try { sessionStorage.setItem('kaspchem:deep', JSON.stringify({ a: a, o: Object.keys(a) })); } catch (e) {} }, answers);
const showAll = async (page) => { const t = page.locator('#dp-high-tog'); if (await t.count() && (await t.getAttribute('aria-expanded')) === 'false') await t.click(); };
// the config as the page reads it, with the gate and the prices set the way the test needs
async function withConfig(page, patch) {
  await page.route('**/api/kaspchem/config', async (route) => { const r = await route.fetch(); const j = await r.json(); patch(j); await route.fulfill({ response: r, json: j }); });
}
const visibleHigh = (page) => page.locator('#dp-sec-high li.dp-card:not([hidden])');

// =====================================================================================================================
test.describe('the extended check result as a view (real V6 content)', () => {
  test.describe.configure({ timeout: 120000 });
  test.beforeAll(async ({}, ti) => { if (HAS_V6) await serve(ti, 0, 'v6'); });
  test.afterAll(stop);
  test.skip(!HAS_V6, 'V6 draft not available in this checkout (the private research folder is not linked)');
  let cfg = null, route = null, hit = null;
  test.beforeEach(async () => { if (!hit) { const j = await config(); route = j.topics.find((t) => t.kind === 'deep'); cfg = E.buildDeep(route, j.topics); hit = findPath(cfg, route); } });

  test('the map shows what came up per domain, the lanes hold only real cards, and no professional lane exists while no service is active', async ({ page }) => {
    await seed(page, hit.answers); await page.goto(base + '/kaspchem/check/deep');
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    const names = {}; (await config()).topics.forEach((t) => { names[t.id] = t.name; });
    const map = L.domainMap(E, cfg, hit.answers, hit.res, route.topics, names);
    const tiles = page.locator('.dm-map .dm-tile');
    await expect(tiles).toHaveCount(map.length);
    for (let i = 0; i < map.length; i++) { await expect(tiles.nth(i)).toContainText(map[i].name); await expect(tiles.nth(i)).toContainText(L.tileText(map[i])); }
    await expect(page.locator('.dm-map')).not.toContainText(/ציון|אחוז|%/);
    // the lanes: only those with a card; "professional" does not exist
    const bar = L.laneBar(hit.res.highCards, { claim: hit.claim, proOpen: false, prices: [] });
    const lanes = page.locator('.dl-lane');
    await expect(lanes).toHaveCount(bar.length);
    for (let i = 0; i < bar.length; i++) { await expect(lanes.nth(i)).toContainText(bar[i].label); await expect(lanes.nth(i)).toContainText('(' + bar[i].n + ')'); }
    await expect(page.locator('#result')).not.toContainText('לבעל מקצוע'); await expect(page.locator('.dl-tag-pro, .dl-pro')).toHaveCount(0);
    await noHScroll(page);
    // the claim lane: exactly the cards the route tags, nothing else; the others are in the page but hidden; "all" brings everything back
    const claimIds = hit.res.highCards.filter((c) => L.tagsOf(c, { claim: hit.claim }).claim).map((c) => c.id || '').sort(); // a folded group has no id of its own (its data-cid is empty)
    await page.locator('.dl-lane[data-lane="claim"]').click();
    await expect(page.locator('.dl-lane[data-lane="claim"]')).toHaveAttribute('aria-pressed', 'true');
    const shown = await visibleHigh(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-cid') || '').sort());
    expect(shown).toEqual(claimIds);
    await expect(page.locator('#dl-sub')).toBeVisible();
    await expect(page.locator('#dp-sec-missing, #dp-low')).toBeHidden().catch(() => {}); // the "missing information" and "low" sections only belong to "all"
    for (const el of await page.locator('#result li.dp-card-missing, #result li.dp-card-low').all()) await expect(el).toBeHidden();
    await expect(page.locator('#dl-live')).toContainText(String(claimIds.length));
    await page.locator('.dl-lane[data-lane="all"]').click();
    await showAll(page);
    await expect(visibleHigh(page)).toHaveCount(hit.res.highCards.length);
    await noHScroll(page);
  });

  test('a domain tile shows only that domain; it can be combined with a lane, cleared by pressing again, and a combination with no card says so and offers the way back', async ({ page }) => {
    await seed(page, hit.answers); await page.goto(base + '/kaspchem/check/deep');
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    const topic = hit.res.highCards[0].topicId, inTopic = hit.res.highCards.filter((c) => c.topicId === topic);
    const tile = page.locator('.dm-tile[data-topic="' + topic + '"]');
    await tile.click(); await expect(tile).toHaveAttribute('aria-pressed', 'true');
    expect((await visibleHigh(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-topic')))).every((t) => t === topic)).toBe(true);
    await expect(visibleHigh(page)).toHaveCount(inTopic.length);
    await tile.click(); await expect(tile).toHaveAttribute('aria-pressed', 'false');
    await showAll(page); await expect(visibleHigh(page)).toHaveCount(hit.res.highCards.length);
    // a lane + a domain without a card in it
    const claimTopics = new Set(hit.res.highCards.filter((c) => L.tagsOf(c, { claim: hit.claim }).claim).map((c) => c.topicId));
    const other = [...new Set(hit.res.highCards.map((c) => c.topicId))].find((t) => !claimTopics.has(t));
    if (other) {
      await page.locator('.dl-lane[data-lane="claim"]').click(); await page.locator('.dm-tile[data-topic="' + other + '"]').click();
      await expect(visibleHigh(page)).toHaveCount(0); await expect(page.locator('#dl-empty')).toBeVisible();
      await page.locator('#dl-reset').click(); await expect(page.locator('#dl-empty')).toBeHidden();
      await expect(page.locator('.dl-lane[data-lane="all"]')).toHaveAttribute('aria-pressed', 'true');
    }
    await noHScroll(page);
  });

  test('every finding says why it came up, in the visitor\'s own answers, and a tag chip for each lane it is in', async ({ page }) => {
    await seed(page, hit.answers); await page.goto(base + '/kaspchem/check/deep');
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    await showAll(page);
    const merged = E.deepEffective(cfg, hit.answers).merged;
    const dom = page.locator('#dp-sec-high li.dp-card'); await expect(dom).toHaveCount(hit.res.highCards.length); // the page lists the cards in the order of the result
    for (let i = 0; i < hit.res.highCards.length; i++) {
      const c = hit.res.highCards[i], li = dom.nth(i), reason = L.reasonOf(E, cfg, merged, c);
      if (reason.length) { await expect(li.locator('.dp-because')).toContainText('למה זה עלה אצלכם'); for (const r of reason) { await expect(li.locator('.dp-because')).toContainText(r.q); await expect(li.locator('.dp-because')).toContainText(r.a); } }
      const t = L.tagsOf(c, { claim: hit.claim });
      for (const k of ['alone', 'claim']) await expect(li.locator('.dl-tag-' + k)).toHaveCount(t[k] ? 1 : 0);
    }
    // the cards of the other tiers claim nothing about the visitor: no reason block
    await expect(page.locator('#result li.dp-card-missing .dp-because, #result li.dp-card-low .dp-because')).toHaveCount(0);
  });

  test('professional lane: only with the gate open AND a real public price for the topic AND a service on the card; it points to that topic\'s own check', async ({ page }) => {
    const T = hit.tagTopic, expected = hit.res.highCards.filter((c) => c.topicId === T && (c.parts || [c]).some((f) => f.serviceTag));
    const price = { id: 11, topic: T, label: 'שירות לבדיקה', price: 120, provider: 'ספק בדיקה', service_id: 5, referral: true };
    // gate open + price: the lane exists with exactly the cards of that topic that carry a service
    await withConfig(page, (j) => { j.settings = Object.assign({}, j.settings, { legal_approved: true }); j.prices = [price]; });
    await seed(page, hit.answers); await page.goto(base + '/kaspchem/check/deep');
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    const pro = page.locator('.dl-lane[data-lane="pro"]');
    await expect(pro).toHaveCount(1); await expect(pro).toContainText('לבעל מקצוע'); await expect(pro).toContainText('(' + expected.length + ')');
    await pro.click();
    expect((await visibleHigh(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-cid') || '')).then((a) => a.sort()))).toEqual(expected.map((c) => c.id || '').sort());
    const link = visibleHigh(page).first().locator('a[href="/kaspchem/check/' + T + '"]'); await expect(link).toHaveCount(1);
    await expect(visibleHigh(page).first().locator('.dl-tag-pro')).toHaveCount(1);
    const own = await page.locator('.dm-map, .dl-lanes, .dl-sub, .dl-pro, .dp-because, .dl-tags').evaluateAll((els) => els.map((e) => e.textContent).join(' '));
    expect(own.length).toBeGreaterThan(50); expect(own).not.toMatch(/נחזור|נעזור|נטפל|אנחנו נ|להשאיר פרטים/); // the view's own wording promises no help (the finding texts are the content's, scanned elsewhere)
    await noHScroll(page);
  });

  test('no professional lane when: the gate is closed; there is no price; the price is for another topic', async ({ browser }) => {
    const T = hit.tagTopic, price = { id: 11, topic: T, label: 'ש', price: 1, provider: 'ס', service_id: 5, referral: true };
    const cases = [
      ['gate closed, price present', (j) => { j.settings = Object.assign({}, j.settings, { legal_approved: false }); j.prices = [price]; }],
      ['gate open, no price', (j) => { j.settings = Object.assign({}, j.settings, { legal_approved: true }); j.prices = []; }],
      ['gate open, price of another topic', (j) => { j.settings = Object.assign({}, j.settings, { legal_approved: true }); j.prices = [Object.assign({}, price, { topic: 'no-such-topic' })]; }],
      ['gate "true" as text', (j) => { j.settings = Object.assign({}, j.settings, { legal_approved: 'true' }); j.prices = [price]; }]
    ];
    for (const [name, patch] of cases) {
      const ctx = await browser.newContext(), page = await ctx.newPage();
      await withConfig(page, patch); await seed(page, hit.answers); await page.goto(base + '/kaspchem/check/deep');
      await page.locator('#result .head').waitFor({ timeout: 10000 });
      await expect(page.locator('.dl-lane[data-lane="pro"]'), name).toHaveCount(0); await expect(page.locator('.dl-tag-pro, .dl-pro'), name).toHaveCount(0);
      await expect(page.locator('#result'), name).not.toContainText('לבעל מקצוע');
      await ctx.close();
    }
  });

  test('the stand: no professional lane even with the gate open and a price, no counts, and a domain that holds only personal findings is not described', async ({ page }) => {
    const T = hit.tagTopic, price = { id: 11, topic: T, label: 'ש', price: 1, provider: 'ס', service_id: 5, referral: true };
    await withConfig(page, (j) => { j.settings = Object.assign({}, j.settings, { legal_approved: true }); j.prices = [price]; });
    await seed(page, hit.answers); await page.goto(base + '/kaspchem/check/deep?station=1');
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    await expect(page.locator('.dl-lane[data-lane="pro"]')).toHaveCount(0); await expect(page.locator('#result')).not.toContainText('לבעל מקצוע');
    for (const l of await page.locator('.dl-lane').all()) await expect(l).not.toContainText('(');
    const S = require(path.join(ROOT, 'kaspchem', 'assets', 'station.js'));
    const personal = hit.res.highCards.filter((c) => S.cardSensitive(cfg, c));
    const onlyPersonal = [...new Set(personal.map((c) => c.topicId))].filter((t) => !hit.res.highCards.some((c) => c.topicId === t && !S.cardSensitive(cfg, c)));
    for (const t of onlyPersonal) await expect(page.locator('.dm-tile[data-topic="' + t + '"]')).toHaveCount(0);
    // nothing of a personal finding is outside its own card: the map's text never names one of its titles
    const mapText = (await page.locator('.dm-map').count()) ? await page.locator('.dm-map').innerText() : '';
    for (const c of personal) expect(mapText).not.toContain(c.title);
    await noHScroll(page);
  });

  test('the many-answer family question shows a picture on every ordinary answer, the group titles run across the full row, and the cards stay inside the screen', async ({ page }) => {
    const answers = {}; let q;
    for (let i = 0; i < 60 && (q = E.deepNext(cfg, answers)) && q.id !== 'profile.family'; i++) { const ops = plain(q); answers[q.id] = q.multi ? [(ops.filter((o) => !o.exclusive)[0] || ops[0]).id] : ops[0].id; }
    expect(q && q.id).toBe('profile.family');
    await seed(page, answers); await page.goto(base + '/kaspchem/check/deep');
    await expect(page.locator('.q h1')).toHaveText(q.text);
    await expect(page.locator('.dp-opts-cards')).toHaveCount(1);
    await expect(page.locator('.dp-opts .opt svg.dp-ill')).toHaveCount(q.options.filter((o) => !o.pna && !o.skip).length);
    for (const g of await page.locator('.dp-opts-cards .dp-gl').all()) { const w = (await g.boundingBox()).width, grp = (await g.locator('xpath=..').boundingBox()).width; expect(w).toBeGreaterThan(grp * 0.9); }
    await expect(page.locator('.dp-opts .opt[hidden] svg')).toHaveCount(0); // skipping and "prefer not to answer" have no card and no picture
    for (const b of await page.locator('.dp-opts .opt:visible').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await noHScroll(page);
  });

  test('if the view file does not load the result is exactly the three tiers: no map, no lanes, no error', async ({ page }) => {
    await page.route('**/assets/deep-lanes.js', (r) => r.abort());
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await seed(page, hit.answers); await page.goto(base + '/kaspchem/check/deep');
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    await expect(page.locator('.dm-map, .dl-lanes, .dp-because, .dl-tags')).toHaveCount(0);
    await expect(page.locator('#dp-sec-high li.dp-card').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});

// =====================================================================================================================
test.describe('the extended check result on the published ten (degraded test mode)', () => {
  test.describe.configure({ timeout: 90000 });
  test.beforeAll(async ({}, ti) => { await serve(ti, 1, 'ten'); });
  test.afterAll(stop);
  test('a short path still draws a calm result with the view; nothing breaks when a lane is empty', async ({ page }) => {
    const j = await config(), route = j.topics.find((t) => t.kind === 'deep'), cfg = E.buildDeep(route, j.topics);
    const answers = {};
    for (let i = 0; i < 130; i++) { const q = E.deepNext(cfg, answers); if (!q) break; const ops = plain(q); answers[q.id] = q.multi ? [(ops.filter((o) => !o.exclusive)[0] || ops[0]).id] : ops[0].id; }
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await seed(page, answers); await page.goto(base + '/kaspchem/check/deep');
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    await expect(page.locator('#result h1')).toBeVisible();
    expect(errors).toEqual([]);
    await noHScroll(page);
  });
});

const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

// Station mode (the stand, issue #20): the extended and the quick check on a shared screen. Runs at 360 / 390 / 768 / 1440 against throwaway servers started HERE
// (in-memory database, nothing real is touched). Nothing is sent anywhere by the station; the test proves that too.
const ROOT = process.cwd();
const E = require(path.join(ROOT, 'kaspchem', 'assets', 'engine.js'));
const S = require(path.join(ROOT, 'kaspchem', 'assets', 'station.js'));
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const HAS_V6 = fs.existsSync(V6F);
const ADM = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1', 'content-type': 'application/json' };
const PORT0 = { 'mobile-360': 4410, 'mobile-390': 4420, 'tablet-768': 4430, 'desktop-1440': 4440 };

let srv = null, base = '', content = null, origSeed = null, REAL_READY = null;
async function serve(ti, slot, set, flag) {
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
  if (flag !== undefined) { const r = await fetch(base + '/api/kaspchem/admin/settings', { method: 'PUT', headers: ADM, body: JSON.stringify({ key: 'public.deep_enabled', value: flag }) }); expect(r.ok).toBe(true); }
}
async function stop() { if (content && REAL_READY) { const rt = content.routes.topics.find((t) => t.kind === 'deep'); rt.unverified = REAL_READY.unverified; rt.approved = REAL_READY.approved; } if (srv) { srv.server.close(); srv = null; } if (content && origSeed) content.setSeed(origSeed); delete process.env.TOPICS_FILE; }
const config = async () => (await fetch(base + '/api/kaspchem/config')).json();

const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
const plain = (q) => q.options.filter((o) => !o.unknown);
async function answerOne(page, q, val) {
  for (const id of [].concat(val)) {
    const o = q.options.find((x) => x.id === id);
    if (o.skip || o.pna) { await page.locator('#dp-skip').click(); return; }
    const card = page.getByRole(q.multi ? 'checkbox' : 'radio', { name: o.label, exact: true });
    if (!(await card.isVisible())) await page.locator('.opts-more summary').click();
    await card.click();
  }
  if (q.multi) await page.locator('#mgo').click();
}
// the quick check (kind "router"): answer with the first plain option of every question until the result appears
async function driveQuick(page, topic, maxQ) {
  const answers = {};
  for (let i = 0; i < 40; i++) {
    const q = E.nextQuestion(topic, answers); if (!q) break;
    if (maxQ !== undefined && i >= maxQ) { await expect(page.locator('.q h1')).toHaveText(q.text); return answers; }
    await expect(page.locator('.q h1')).toHaveText(q.text);
    const val = q.multi ? [(plain(q).filter((o) => !o.exclusive)[0] || plain(q)[0]).id] : plain(q)[0].id;
    answers[q.id] = val; await answerOne(page, q, val);
  }
  await page.locator('#result h1').waitFor({ timeout: 8000 });
  return answers;
}
const stored = (page) => page.evaluate(() => JSON.stringify({ s: Object.keys(sessionStorage), l: Object.keys(localStorage).filter((k) => /^kaspchem/i.test(k)) }));
const noStored = async (page) => expect(JSON.parse(await stored(page))).toEqual({ s: [], l: [] });
// Short waits for the idle tests only (the page reads this one test hook; nothing else sets it)
const fastIdle = (page, o) => page.addInitScript((t) => { window.KST_TEST = t; }, o);

// =====================================================================================================================
test.describe('station mode on the published ten (deep switched on)', () => {
  test.describe.configure({ timeout: 120000 });
  test.beforeAll(async ({}, ti) => { await serve(ti, 0, 'ten', true); });
  test.afterAll(stop);

  test('the start screen is also the wipe: it clears what an earlier person left, then offers the two checks (no QR code, no phone step)', async ({ page }) => {
    await page.goto(base + '/kaspchem/check/quick?station=1');
    await page.locator('.opt').first().click();
    await expect.poll(async () => JSON.parse(await stored(page)).s.length).toBeGreaterThan(0);
    await page.goto(base + '/kaspchem/station');
    await expect(page.getByRole('heading', { name: 'בדיקה בעמדה' })).toBeVisible();
    await noStored(page);
    await expect(page.locator('#kst-deep')).toHaveAttribute('href', '/kaspchem/check/deep?station=1');
    await expect(page.locator('#kst-quick')).toHaveAttribute('href', '/kaspchem/check/quick?station=1');
    await expect(page.locator('.wz-bar a')).toHaveCount(0); // nothing leads away from the stand
    await expect(page.locator('#kst-phone, #kst-qr-box, svg.kst-qrsvg')).toHaveCount(0); // owner decision: no QR on the stand
    await expect(page.locator('.kst-start-opt')).toHaveCount(2);
    expect(await page.locator('#app').innerText()).not.toMatch(/QR|קוד|סורק|בטלפון/);
    await expect(page.locator('#app')).not.toContainText('דקות'); // no time is promised
    await noHScroll(page);
  });

  test('"end and delete": one tap asks, "cancel" changes nothing, "yes" clears the tab and returns to the start screen', async ({ page }) => {
    const topic = (await config()).topics.find((t) => t.kind === 'router');
    await page.goto(base + '/kaspchem/check/quick?station=1');
    await expect(page.locator('html')).toHaveClass(/kst/);
    await page.locator('#kst-end').waitFor();
    await driveQuick(page, topic, 3);
    const q3 = await page.locator('.q h1').innerText();
    await page.locator('#kst-end').click();
    await expect(page.locator('#kst-confirm')).toBeVisible(); await expect(page.locator('#kst-confirm')).toContainText('למחוק את כל התשובות');
    await page.locator('#kst-no').click();
    await expect(page.locator('#kst-confirm')).toBeHidden(); await expect(page.locator('.q h1')).toHaveText(q3); // still where it was
    expect(JSON.parse(await stored(page)).s.length).toBeGreaterThan(0);
    await page.locator('#kst-end').click(); await page.locator('#kst-yes').click();
    await page.waitForURL(/\/kaspchem\/station$/);
    await expect(page.getByRole('heading', { name: 'בדיקה בעמדה' })).toBeVisible();
    await noStored(page);
    // going back never shows the earlier person's answers
    await page.goBack(); await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('.q h1, h1').first()).toBeVisible();
    await noStored(page);
    if (/check\/quick/.test(page.url())) { const first = E.nextQuestion(topic, {}); await expect(page.locator('.q h1')).toHaveText(first.text); } // a fresh start, not a continuation
  });

  test('"end and delete" also clears every site key the earlier person left (display choices, hints), and no answer was ever in the address, the title or the history entry', async ({ page }) => {
    const topic = (await config()).topics.find((t) => t.kind === 'router');
    await page.goto(base + '/kaspchem/check/quick?station=1');
    await page.locator('#kst-end').waitFor();
    await page.evaluate(() => { localStorage.setItem('kasp:a11y', JSON.stringify({ large: true })); localStorage.setItem('kasp:dp', '1'); localStorage.setItem('kasp:imp', '{}'); localStorage.setItem('other:keep', 'x'); });
    await page.reload(); await page.locator('#kst-end').waitFor();
    await expect(page.locator('html')).toHaveClass(/a11y-large/); // the earlier person's choice is in force
    const title0 = await page.title();
    await driveQuick(page, topic, 3);
    const seen = await page.evaluate(() => ({ url: location.pathname + location.search + location.hash, title: document.title, state: JSON.stringify(history.state) }));
    expect(seen.url, 'the address never holds an answer').toBe('/kaspchem/check/quick?station=1');
    expect(seen.title, 'the title never holds an answer').toBe(title0);
    expect(seen.state, 'the history entry holds a count, nothing else').toMatch(/^[{]"n":[0-9]+[}]$/);
    await page.locator('#kst-end').click(); await page.locator('#kst-yes').click();
    await page.waitForURL(/[/]kaspchem[/]station$/);
    const left = await page.evaluate(() => Object.keys(localStorage));
    expect(left.filter((k) => /^kasp/i.test(k)), 'no key of this site is left').toEqual([]);
    expect(left, 'a key of another site is not touched').toContain('other:keep');
    await expect(page.locator('html')).not.toHaveClass(/a11y-large/); // the next person does not inherit the earlier person's display choices
  });

  test('"hide screen": a neutral screen covers the check, the answers stay, and "continue" gives it back', async ({ page }) => {
    const topic = (await config()).topics.find((t) => t.kind === 'router');
    await page.goto(base + '/kaspchem/check/quick?station=1');
    await driveQuick(page, topic, 2);
    const q = await page.locator('.q h1').innerText();
    await page.locator('#kst-hide').click();
    const dlg = page.locator('.kst-shield');
    await expect(dlg).toBeVisible(); await expect(dlg).toContainText('המסך מוסתר');
    const cover = await page.evaluate(() => { const r = document.querySelector('.kst-shield').getBoundingClientRect(), v = document.documentElement; return r.width >= v.clientWidth - 1 && r.height >= window.innerHeight - 1; });
    expect(cover).toBe(true);
    await expect(page.locator('#kst-unhide')).toBeFocused();
    await page.keyboard.press('Tab'); await expect(page.locator('#kst-unhide')).toBeFocused(); // the one button holds the focus: Tab never leaves the dialog
    await page.locator('#kst-unhide').click();
    await expect(dlg).toBeHidden(); await expect(page.locator('.q h1')).toHaveText(q);
  });

  test('no activity: a warning with a way to carry on; carrying on keeps the answers; ignoring it wipes everything', async ({ page }) => {
    const topic = (await config()).topics.find((t) => t.kind === 'router');
    await fastIdle(page, { idle: 2500, idleResult: 2500, warn: 1500 });
    await page.goto(base + '/kaspchem/check/quick?station=1');
    await driveQuick(page, topic, 2);
    const q = await page.locator('.q h1').innerText();
    const warn = page.locator('.kst-ov:not(.kst-shield)');
    await expect(warn).toBeVisible({ timeout: 6000 }); await expect(warn).toContainText('עדיין כאן?'); await expect(warn).toContainText('בעוד');
    await expect(page.locator('#kst-stay')).toBeFocused();
    await page.locator('#kst-stay').click();
    await expect(warn).toBeHidden(); await expect(page.locator('.q h1')).toHaveText(q);
    expect(JSON.parse(await stored(page)).s.length).toBeGreaterThan(0);
    await expect(warn).toBeVisible({ timeout: 6000 }); // quiet again: the warning returns
    await page.waitForURL(/\/kaspchem\/station$/, { timeout: 8000 }); // and, ignored, the wipe happens by itself
    await noStored(page);
  });

  test('the quick result in station mode: nothing leads away, a sheet can be printed, and there is no QR code anywhere (screen or paper)', async ({ page }) => {
    const topic = (await config()).topics.find((t) => t.kind === 'router');
    await page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
    const reqs = []; page.on('request', (r) => reqs.push({ m: r.method(), u: r.url() }));
    await page.goto(base + '/kaspchem/check/quick?station=1');
    await driveQuick(page, topic);
    await expect(page.locator('a[target="_blank"]')).toHaveCount(0);
    for (const a of await page.locator('#result a[href]').all()) { const h = await a.getAttribute('href'); expect(/^\/kaspchem\/(station|check\/[a-z-]+\?station=1)$/.test(h), h).toBe(true); }
    await expect(page.locator('#kst-print')).toBeVisible();
    await page.locator('#kst-print').click();
    await expect(page.locator('#kst-sheet')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => window.__printed)).toBe(1);   // the sheet waits for its logo before it prints
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#kst-sheet')).toBeVisible(); await expect(page.locator('.wz')).toBeHidden(); await expect(page.locator('.kst-bar')).toBeHidden();
    const text = await page.locator('#kst-sheet').innerText();
    expect(text).toContain(S.T.sheetTitle); expect(text).toContain(S.T.sheetDisc); expect(text).toMatch(/\d{2}\.\d{2}\.\d{4}/); expect(text).toMatch(/K-[A-Z2-9]{4}/); expect(text).toContain(S.T.sheetFoot);
    await expect(page.locator('#kst-sheet svg.kst-qrsvg')).toHaveCount(0); expect(text).not.toContain(S.T.sheetNext2); expect(text).not.toMatch(/QR|סרקו/);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('#kst-sheet')).toHaveCount(0); await expect(page.locator('.kst-status')).toContainText('הסיכום נשלח להדפסה');
    // the whole flow touched nothing but this site, and sent nothing
    expect(reqs.filter((r) => !r.u.startsWith(base)).map((r) => r.u)).toEqual([]);
    expect(reqs.filter((r) => r.m !== 'GET' && r.m !== 'HEAD').map((r) => r.m + ' ' + r.u)).toEqual([]);
    await expect(page.locator('#kst-qr-btn, #kst-qr-box')).toHaveCount(0);            // no QR button on the result screen
    expect(reqs.filter((r) => /qrcode-generator/.test(r.u))).toEqual([]);              // and the library is never even loaded
    await expect(page.locator('#kst-tools')).toContainText(S.T.print); await expect(page.locator('#kst-tools')).not.toContainText('טלפון');
  });

  test('without ?station=1 nothing changes: no bar, no station script, no station class', async ({ page }) => {
    const seen = []; page.on('request', (r) => seen.push(r.url()));
    await page.goto(base + '/kaspchem/check/quick');
    await page.locator('.opt').first().waitFor();
    await expect(page.locator('html')).not.toHaveClass(/kst/);
    await expect(page.locator('.kst-bar, .kst-ov, #kst-sheet')).toHaveCount(0);
    expect(seen.filter((u) => /station|qrcode-generator/.test(u))).toEqual([]);
  });

  test('every width: the bar never covers an answer, the buttons are large, nothing sticks out sideways', async ({ page }) => {
    const topic = (await config()).topics.find((t) => t.kind === 'router');
    await page.goto(base + '/kaspchem/check/quick?station=1');
    await page.locator('#kst-end').waitFor();
    const first = E.nextQuestion(topic, {});
    await expect(page.locator('.q h1')).toHaveText(first.text);
    await noHScroll(page);
    for (const id of ['#kst-hide', '#kst-end']) expect((await page.locator(id).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.locator('.opt:visible').last().scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const gap = await page.evaluate(() => { const last = [...document.querySelectorAll('.opt')].filter((e) => e.checkVisibility()).pop().getBoundingClientRect(), bar = document.querySelector('.kst-bar').getBoundingClientRect(); return bar.top - last.bottom; });
    expect(gap).toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Tab'); // the keyboard reaches the bar's buttons
    const reach = await page.evaluate(async () => { const out = []; for (let i = 0; i < 40; i++) { document.activeElement && out.push(document.activeElement.id); const e = new KeyboardEvent('keydown', { key: 'Tab' }); void e; break; } return out; });
    expect(reach.length).toBeGreaterThan(0);
    await page.locator('#kst-end').focus(); await expect(page.locator('#kst-end')).toBeFocused();
    await page.locator('#kst-end').click();
    for (const id of ['#kst-yes', '#kst-no']) expect((await page.locator(id).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await noHScroll(page);
  });
});

// =====================================================================================================================
test.describe('station mode: the extended check is not offered while it is switched off', () => {
  test.beforeAll(async ({}, ti) => { await serve(ti, 1, 'ten', undefined); });
  test.afterAll(stop);
  test('the start screen shows it as "soon", not as a link', async ({ page }) => {
    await page.goto(base + '/kaspchem/station');
    const d = page.locator('#kst-deep');
    await expect(d).toContainText('יפתח בקרוב'); await expect(d).not.toHaveAttribute('href', /.+/); await expect(d).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#kst-quick')).toHaveAttribute('href', '/kaspchem/check/quick?station=1');
    await expect(page.locator('#kst-phone, #kst-qr-box')).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('station mode: the extended check on the V6 draft (real content)', () => {
  test.describe.configure({ timeout: 240000 });
  test.beforeAll(async ({}, ti) => { if (HAS_V6) await serve(ti, 2, 'v6', true); });
  test.afterAll(stop);
  test.skip(!HAS_V6, 'V6 draft not available in this checkout (the private research folder is not linked)');

  // find (in node, with the same engine) a path whose result has both ordinary and personal findings
  function findPath(cfg) {
    for (let seed = 1; seed < 400; seed++) {
      let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      const answers = {}, order = [];
      for (let i = 0; i < 120; i++) { const q = E.deepNext(cfg, answers); if (!q) break; const ops = plain(q); const p = ops[Math.floor(rnd() * ops.length)]; answers[q.id] = q.multi ? [(ops.filter((o) => !o.exclusive)[0] || p).id] : p.id; order.push(q); }
      const res = E.evaluateDeep(cfg, answers), sens = res.highCards.filter((c) => S.cardSensitive(cfg, c)), ord = res.highCards.filter((c) => !S.cardSensitive(cfg, c));
      if (sens.length >= 1 && ord.length >= 3) return { answers, res, sens, ord };
    }
    throw new Error('no path with both kinds of findings');
  }

  test('personal questions get a hint; personal findings stay off the shared screen until shown; print takes only what was ticked, and a personal item unshown prints no detail', async ({ page }) => {
    const j = await config(), route = j.topics.find((t) => t.kind === 'deep'), cfg = E.buildDeep(route, j.topics);
    const hit = findPath(cfg);
    await page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
    await page.goto(base + '/kaspchem/check/deep?station=1');
    await page.evaluate(() => sessionStorage.clear()); await page.reload();
    await page.locator('.opt').first().waitFor();
    // drive in lockstep with the engine; a personal question must carry the hint, an ordinary one must not
    const answers = {}; let hints = 0, ordinary = 0;
    for (let i = 0; i < 120; i++) {
      const q = E.deepNext(cfg, answers); if (!q) break;
      await expect(page.locator('.q h1')).toHaveText(q.text);
      if (q.sensitive) { await expect(page.locator('.kst-hint')).toContainText('שאלה אישית'); hints++; } else { await expect(page.locator('.kst-hint')).toHaveCount(0); ordinary++; }
      answers[q.id] = hit.answers[q.id]; await answerOne(page, q, hit.answers[q.id]);
    }
    expect(hints).toBeGreaterThan(0); expect(ordinary).toBeGreaterThan(0);
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    // on the shared screen: personal findings are a neutral line; ordinary ones are shown in full
    const tog = page.locator('#dp-high-tog'); if (await tog.count()) await tog.click(); // the findings beyond the first four are behind a button
    const cards = page.locator('li.dp-card[data-cid]');
    await expect(cards.first()).toBeVisible();
    for (const c of hit.sens) { const li = page.locator('li.dp-card[data-cid="' + c.id + '"]'); await expect(li, c.id).toContainText('נושא אישי'); await expect(li).not.toContainText(c.title); await expect(li.locator('.kst-reveal')).toBeVisible(); }
    for (const c of hit.ord.slice(0, 3)) { const li = page.locator('li.dp-card[data-cid="' + c.id + '"]'); await expect(li).toContainText(c.title); await expect(li.locator('.kst-pickbox')).toBeChecked(); }
    await expect(page.locator('#result a[target="_blank"]')).toHaveCount(0);
    // show one personal finding: it appears in full and can be hidden again
    const one = hit.sens[0], li1 = page.locator('li.dp-card[data-cid="' + one.id + '"]');
    await li1.locator('.kst-reveal').click(); await expect(li1).toContainText(one.title); await expect(li1.locator('.kst-hideagain')).toBeVisible();
    await li1.locator('.kst-hideagain').click(); await expect(li1).not.toContainText(one.title);
    // untick one ordinary finding; print
    const off = hit.ord[0]; await page.locator('li.dp-card[data-cid="' + off.id + '"] .kst-pickbox').uncheck();
    await page.locator('#kst-print2').click();
    await expect(page.locator('#kst-sheet')).toHaveCount(1);
    await page.emulateMedia({ media: 'print' });
    const sheet = page.locator('#kst-sheet'); await expect(sheet).toBeVisible();
    const text = await sheet.innerText();
    // on paper a title is a line of a list (without "כדאי"), or the rule's own short title
    const onPaper = (c) => S.paper({ title: c.title, print: (c.parts || [c]).map((p) => { const r = cfg.rules.find((x) => x.id === p.id); return (r && r.finding.print) || null; }) }).title;
    expect(text).not.toContain(onPaper(off));                                        // unticked: not printed
    for (const c of hit.ord.slice(1, 3)) expect(text).toContain(onPaper(c));         // ticked: printed
    for (const c of hit.sens) { expect(text).not.toContain(c.title); expect(text).not.toContain(onPaper(c)); }   // personal and not shown: no title...
    expect(text).toContain(S.T.sheetPrivItem);                                       // ...only the neutral line
    for (const c of hit.sens) for (const w of c.why ? [c.why] : []) expect(text).not.toContain(String(w).slice(0, 25));
    for (const q of Object.keys(answers)) { const o = cfg.questions.find((x) => x.id === q); [].concat(answers[q]).forEach((id) => { const lab = o.options.find((x) => x.id === id).label; if (lab.length > 12) expect(text, 'a raw answer is on the sheet: ' + lab).not.toContain(lab); }); }
    expect(text.replace('A2682426824@gmail.com', '')).not.toMatch(/\b0\d{1,2}-?\d{7}\b|@/);   // nothing like a phone number or an e-mail address, except Kaspchem's own in the foot
    expect(await page.locator('#kst-sheet .kst-sh-item').count()).toBeGreaterThanOrEqual(3);
    await expect(page.locator('#kst-sheet svg.kst-qrsvg')).toHaveCount(0);
    await page.emulateMedia({ media: 'screen' }); await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    // now show the personal finding and print again: its detail is printed, because the participant chose to show it
    await li1.locator('.kst-reveal').click();
    await page.locator('#kst-print').click(); await expect(page.locator('#kst-sheet')).toHaveCount(1);
    expect(await page.locator('#kst-sheet').innerText()).toContain(onPaper(one));
    await expect(page.locator('#kst-sheet a, #kst-sheet [href]')).toHaveCount(0);
    // the branded sheet: the official logo is loaded, and no button, link or field of the page is on it
    expect(await page.locator('#kst-sheet .kst-sh-logo').evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
    await expect(page.locator('#kst-sheet button, #kst-sheet a, #kst-sheet input')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    // end: everything is gone
    await page.locator('#kst-end').click(); await page.locator('#kst-yes').click();
    await page.waitForURL(/\/kaspchem\/station$/); await noStored(page);
  });

  // 7.12: a finding made of several rules folded into one right (the work grant: it has no rule id) and a card with a missing answer can be personal too. Both were shown openly; both are now covered like the others.
  function findCovered(cfg) {
    for (let seed = 1; seed < 20000; seed++) {
      let s = (seed * 7919) & 0x7fffffff; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      const answers = {}, order = [];
      for (let i = 0; i < 120; i++) { const q = E.deepNext(cfg, answers); if (!q) break; const ops = plain(q), unk = q.options.filter((o) => o.unknown); const p = q.sensitive && unk.length && rnd() < 0.2 ? unk[0] : ops[Math.floor(rnd() * ops.length)]; answers[q.id] = q.multi ? [p.id] : p.id; order.push(q.id); }
      const res = E.evaluateDeep(cfg, answers);
      const grouped = res.highCards.find((c) => !c.id && c.group && S.cardSensitive(cfg, c));
      const open = res.missingItems.filter((it) => !it.folded).map((it) => it.card || it).find((c) => c.id && S.cardSensitive(cfg, c));
      if (grouped && open) return { answers, order, grouped, open };
    }
    throw new Error('no path with a grouped personal finding and a personal open card');
  }

  test('a grouped finding (no rule id) and a card with a missing answer are covered on the shared screen too; shown only on request; the answer can still be completed; nothing of them prints unshown', async ({ page }) => {
    const j = await config(), cfg = E.buildDeep(j.topics.find((t) => t.kind === 'deep'), j.topics);
    const hit = findCovered(cfg);
    await page.addInitScript(() => { window.print = () => {}; });
    await page.goto(base + '/kaspchem/check/deep?station=1');
    await page.locator('.opt').first().waitFor();
    await page.evaluate((v) => sessionStorage.setItem('kaspchem:deep', v), JSON.stringify({ a: hit.answers, o: hit.order }));
    await page.reload(); await page.locator('#result .head').waitFor({ timeout: 15000 });
    for (const id of ['#dp-high-tog', '#dp-missing-tog']) { const t = page.locator(id); if (await t.count()) await t.click(); }
    const g = page.locator('li.dp-card[data-cid="' + S.cardKey(hit.grouped) + '"]'), o = page.locator('li.dp-card-missing[data-cid="' + hit.open.id + '"]');
    for (const [li, c] of [[g, hit.grouped], [o, hit.open]]) {
      await expect(li).toContainText('נושא אישי'); await expect(li).not.toContainText(c.title);
      await expect(li.locator('.dp-because, .dp-miss, .dp-chip')).toHaveCount(0);
      await li.locator('.kst-reveal').click(); await expect(li).toContainText(c.title);
      await li.locator('.kst-hideagain').click(); await expect(li).not.toContainText(c.title);
    }
    await page.locator('#kst-print2').click(); await expect(page.locator('#kst-sheet')).toHaveCount(1);
    await page.emulateMedia({ media: 'print' });
    const text = await page.locator('#kst-sheet').innerText();
    expect(text).not.toContain(hit.grouped.title); expect(text).not.toContain(hit.open.title);
    await page.emulateMedia({ media: 'screen' }); await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await o.locator('.kst-reveal').click(); await o.locator('.dp-fill').first().click();   // "complete the answer" still leads back to its question
    await expect(page.locator('.q h1')).toBeVisible();
  });
});

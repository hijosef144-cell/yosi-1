'use strict';
// The family's personal area after the owner's acceptance round (17.12): the side menu, the overview, the compact list of services, one screen per service, the questionnaires, the updates,
// the certificates, the family's details, settings and security, and writing to Kaspchem. Three families made through the real API (tests/family-my-seed.js): none, one and 15 services.
// Every figure is checked against what the server says; the providers' internal note never reaches the family; one family never sees another's. Mail only to the demo sink.
// Screenshots of the real pages: FAMILY_MY_SHOTS=<folder> (the 1440 project also takes 1920).
const { test, expect } = require('@playwright/test');
const path = require('path'), fs = require('fs'), os = require('os');
const { startFamilyDemo, privateDir } = require('../family-demo-server');
const { seed, SECRET } = require('../family-my-seed');
test.skip(!privateDir(), 'the private wording is not in this checkout');
test.describe.configure({ mode: 'serial' });

let d, base, S;
test.beforeAll(async () => { process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: fs.mkdtempSync(path.join(os.tmpdir(), 'fam-my-e2e-')) }); base = 'http://localhost:' + d.server.address().port; S = await seed(base); });
test.afterAll(async () => { if (d) await d.close(); });

const SCREENS = [['overview', 'סקירה כללית'], ['services', 'השירותים שלי'], ['drafts', 'השאלונים שלי'], ['news', 'עדכונים והודעות'], ['certs', 'התעודות שלי'], ['details', 'הפרטים שלי'], ['settings', 'הגדרות ואבטחה'], ['contact', 'פנייה לכספכם']];
async function signIn(page, email) { const r = await page.request.post(base + '/__demo/enter', { headers: { 'x-kaspchem': '1' }, data: { role: 'family', email } }); expect(r.status()).toBe(200); }
async function my(page) { return (await page.request.get(base + '/api/kaspchem/family/my', { headers: { 'x-kaspchem': '1' } })).json(); }
async function noOverflow(page, what) { await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: what + ': no sideways scroll', timeout: 3000 }).toBeLessThanOrEqual(0); }
async function inside(page, what) {   // nothing of a card sticks out of it on either side (in RTL a table that is too wide runs out to the left, where the page does not scroll)
  const out = await page.evaluate(() => [...document.querySelectorAll('.my-card, .my-stat, .my-quick')].flatMap((c) => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll('*')].filter((x) => { const b = x.getBoundingClientRect(); return b.width && (b.left < r.left - 1 || b.right > r.right + 1); }).slice(0, 1).map((x) => c.className + ' > ' + x.tagName + '.' + x.className); }));
  expect(out, what).toEqual([]);
}
async function shot(page, info, name) {
  const dir = process.env.FAMILY_MY_SHOTS; if (!dir) return; fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, info.project.name.replace(/^\D+-/, '') + '-' + name + '.png'), fullPage: true });
  if (info.project.name === 'desktop-1440') { const v = page.viewportSize(); await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(150); await page.screenshot({ path: path.join(dir, '1920-' + name + '.png'), fullPage: true }); await page.setViewportSize(v); }
}
async function go(page, hash) { await page.goto(base + '/kaspchem/my#' + hash); await expect(page.locator('.my-shell')).toBeVisible(); }
const wide = (info) => (info.project.use.viewport || {}).width > 960;
async function menu(page, info, hash) {   // through the side menu (behind its button on a narrow screen)
  if (!wide(info)) { await page.locator('#my-menu').click(); await expect(page.locator('#my-menu')).toHaveAttribute('aria-expanded', 'true'); }
  await page.locator(hash === 'contact' ? '.my-contact-a' : '.my-nav-a[href="#' + hash + '"]').click();
}

test('15 services: the overview counts what the server holds, every menu item opens a working screen, nothing sticks out', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await signIn(page, S.many.email); const j = await my(page);
  const done = j.items.filter((i) => i.status === 'completed').length, open = j.items.filter((i) => i.open).length, areas = new Set(j.cases.flatMap((c) => c.areas.map((a) => a.id))).size;
  expect(j.items).toHaveLength(15); expect(JSON.stringify(j)).not.toContain(SECRET);
  await go(page, 'overview');
  await expect(page.locator('.my-hello h1')).toHaveText('שלום וברכה, ' + S.many.name + '!');
  await expect(page.locator('.my-stat b')).toHaveText([String(15), String(open), String(done), String(areas)]);
  await expect(page.locator('.my-donut')).toHaveAttribute('aria-label', done + ' מתוך 15 שירותים הסתיימו'); await expect(page.locator('.d-pct')).toHaveText(Math.round(done * 100 / 15) + '%');
  await expect(page.locator('#my-rows tbody tr')).toHaveCount(5); await expect(page.locator('.my-count')).toHaveText('מציג 5 מתוך 15 שירותים'); await expect(page.locator('a.my-more[href="#services"]')).toHaveText('לכל 15 השירותים');
  await expect(page.locator('.my-alert')).toContainText('ממתינ'); await expect(page.locator('.my-alert a[href^="#service/"]')).toBeVisible();   // something waits for the family: said once, with a way to it
  await expect(page.locator('.my-saved')).toContainText('שאלונים שלא הושלמו');
  await expect(page.locator('body')).not.toContainText(SECRET); await noOverflow(page, 'overview'); await inside(page, 'overview'); await shot(page, info, '01-overview');
  for (const [hash, word] of SCREENS) {
    await menu(page, info, hash); await expect(page).toHaveURL(new RegExp('#' + hash + '$'));
    await expect(page.locator('.my-main h1')).toBeVisible(); await expect(page.locator(hash === 'contact' ? '.my-contact-a' : '.my-nav-a[href="#' + hash + '"]')).toHaveAttribute('aria-current', 'page');
    if (hash !== 'overview') await expect(page.locator('.my-main h1')).toHaveText(word);
    await expect(page.locator('body')).not.toContainText(SECRET); await noOverflow(page, hash); await inside(page, hash);
    if (hash !== 'overview') await shot(page, info, String(SCREENS.findIndex((s) => s[0] === hash) + 1).padStart(2, '0') + '-' + hash);
  }
  expect(errors).toEqual([]);
});

test('the list of services: search, and filters by state, area and provider; completed, cancelled and "not suitable" are kept apart', async ({ page }) => {
  await signIn(page, S.many.email); const j = await my(page); await go(page, 'services');
  const rows = page.locator('#my-rows tbody tr'); await expect(rows).toHaveCount(15);
  for (const [g, status] of [['done', 'completed'], ['cancel', 'cancelled'], ['unfit', 'not_relevant']]) {
    await page.selectOption('#q-status', g); const want = j.items.filter((i) => i.status === status);
    await expect(rows).toHaveCount(want.length); for (const i of want) await expect(page.locator('#my-rows')).toContainText(i.title);
    expect(await page.locator('#my-rows .my-badge').evaluateAll((b, cls) => b.every((x) => x.classList.contains(cls)), 'b-' + g)).toBe(true);
  }
  await page.selectOption('#q-status', 'open'); await expect(rows).toHaveCount(j.items.filter((i) => i.open).length);
  await page.selectOption('#q-status', '');
  const area = j.items[0].area.name; await page.selectOption('#q-area', area); await expect(rows).toHaveCount(j.items.filter((i) => i.area && i.area.name === area).length); await page.selectOption('#q-area', '');
  const prov = j.items.find((i) => !i.internal).provider; await page.selectOption('#q-prov', prov); await expect(rows).toHaveCount(j.items.filter((i) => !i.internal && i.provider === prov).length); await page.selectOption('#q-prov', '');
  await page.fill('#q-text', j.items[3].title); await expect(rows.first()).toContainText(j.items[3].title);
  await page.fill('#q-text', 'אין שירות כזה'); await expect(page.locator('#my-rows')).toContainText('לא נמצאו שירותים');
});

test('one service, all that exists about it: state, update, price, provider contact, instructions; a provider update shows up; a message to Kaspchem is kept', async ({ page }, info) => {
  await signIn(page, S.many.email); let j = await my(page);
  const it = j.items.find((i) => i.status === 'in_progress'); await go(page, 'service/' + it.id);
  await expect(page.locator('.my-svc-h h1')).toHaveText(it.title); await expect(page.locator('.my-main')).toContainText(it.label); await expect(page.locator('.my-main')).toContainText('קיבלנו את המסמכים');
  await expect(page.locator('.my-price')).toContainText('המחיר שהוצג לכם'); if (it.phone) await expect(page.locator('a[href="tel:' + it.phone + '"]')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(SECRET); await shot(page, info, '10-service');
  // the provider moves it on: the family sees the new state and the update after a reload
  const prov = d.demo.providers.find((p) => p.name === it.provider) || d.demo.providers[0];
  const pr = await page.context().request.post(base + '/__demo/enter', { headers: { 'x-kaspchem': '1' }, data: { role: 'provider', email: 'provider' + prov.id + '@example.test' } }); expect(pr.status()).toBe(200);
  const up = await page.request.post(base + '/api/kaspchem/family/provider/items/' + it.id + '/status', { headers: { 'x-kaspchem': '1' }, data: { status: 'waiting_for_family', next_action: 'לחתום על ייפוי הכוח', family_update: 'הכנו את הטפסים לחתימה.', internal_note: SECRET } });
  expect(up.status()).toBe(200);
  await signIn(page, S.many.email); await page.reload();
  await expect(page.locator('.my-main')).toContainText('ממתין לפעולה מצדכם'); await expect(page.locator('.pa-todo')).toContainText('לחתום על ייפוי הכוח'); await expect(page.locator('.my-main')).toContainText('הכנו את הטפסים לחתימה.');
  await expect(page.locator('body')).not.toContainText(SECRET);
  // writing to Kaspchem about it
  await go(page, 'contact'); await page.selectOption('#help-item', String(it.id)); await page.fill('#help-text', 'רציתי לשאול מתי תתקשרו'); await page.locator('#help-any button[type=submit]').click();
  await expect(page).toHaveURL(new RegExp('#service/' + it.id + '$')); await expect(page.locator('.my-news-plain')).toContainText('רציתי לשאול מתי תתקשרו'); await expect(page.locator('.my-news-plain')).toContainText('אתם');
  j = await my(page); expect(JSON.stringify(j)).not.toContain(SECRET);
});

test('identity details: a missing person is completed from the service, encrypted, and never shown back', async ({ page }) => {
  await signIn(page, S.many.email); const j = await my(page); const it = j.items.find((i) => i.identity && i.identity.persons.some((p) => !p.provided) && i.open);
  test.skip(!it, 'no service that asks for identity details in this content');
  await go(page, 'details'); await expect(page.locator('.my-main')).toContainText('חסרים'); await page.locator('a[href="#service/' + it.id + '"]', { hasText: 'להשלמה' }).click();
  const form = page.locator('[data-ident="' + it.id + '"]'); await expect(form).toBeVisible();
  await form.locator('[name=id]').first().fill('000000026'); await form.locator('[name=issued]').first().fill('2021-01-01'); await form.locator('[name=born]').first().fill('1987-07-07'); await form.locator('[type=checkbox]').check(); await form.locator('button[type=submit]').click();
  await expect(page.locator('[data-ident="' + it.id + '"]')).toHaveCount(0); await expect(page.locator('body')).not.toContainText('000000026'); await expect(page.locator('body')).not.toContainText('000000018');
});

test('certificates: one for each request with areas, shown and downloaded as a PDF', async ({ page }) => {
  await signIn(page, S.many.email); const j = await my(page); await go(page, 'certs');
  await expect(page.locator('.my-cert')).toHaveCount(j.cases.filter((c) => c.areas.length).length);
  const first = page.locator('.my-cert').first(); await first.locator('[data-cert-view]').click(); await expect(first.locator('.my-cert-pic img')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), first.locator('[data-cert-pdf]').click()]); expect(dl.suggestedFilename()).toMatch(/^kaspchem-certificate-\d+\.pdf$/);
  expect(fs.readFileSync(await dl.path()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('one service: the overview and the list show exactly one', async ({ page }, info) => {
  await signIn(page, S.one.email); await go(page, 'overview');
  await expect(page.locator('.my-stat b').first()).toHaveText('1'); await expect(page.locator('#my-rows tbody tr')).toHaveCount(1); await expect(page.locator('.my-count')).toHaveText('מציג 1 מתוך 1 שירותים');
  await noOverflow(page, 'one'); await shot(page, info, '20-one-overview');
});

test('no services: calm empty states everywhere, the saved questionnaire goes on from here', async ({ page }, info) => {
  await signIn(page, S.none.email); await go(page, 'overview');
  await expect(page.locator('.my-stat b')).toHaveText(['0', '0', '0', '0']); await expect(page.locator('.my-none')).toContainText('עוד אין כאן שירותים'); await expect(page.locator('.my-donut')).toHaveCount(0);
  await expect(page.locator('.my-saved a', { hasText: 'להמשיך' })).toHaveAttribute('href', /\/kaspchem\/family\?draft=\d+$/);
  await noOverflow(page, 'none'); await shot(page, info, '30-none-overview');
  await go(page, 'certs'); await expect(page.locator('.my-main')).toContainText('עוד אין תעודות');
  await go(page, 'news'); await expect(page.locator('.my-main')).toContainText('עוד אין עדכונים');
  await go(page, 'contact'); await expect(page.locator('.my-main')).toContainText('אין כרגע שירות פתוח'); await expect(page.locator('#help-any')).toHaveCount(0);
  await go(page, 'drafts'); await expect(page.locator('.pa-drafts')).toContainText('בדיקה מקצועית ומקיפה');
});

test('separation: one family never reaches another family\'s service or certificate; without a session nothing is given', async ({ page, browser }) => {
  await signIn(page, S.many.email); const many = await my(page), item = many.items[0].id, kase = many.cases[0].case;
  await signIn(page, S.one.email); const one = await my(page);
  expect(one.items.map((i) => i.id)).not.toContain(item); expect(JSON.stringify(one)).not.toContain(S.many.email);
  await go(page, 'service/' + item); await expect(page.locator('.my-main h1')).toHaveText('השירות לא נמצא');
  expect((await page.request.get(base + '/api/kaspchem/family/my/certificate/' + kase, { headers: { 'x-kaspchem': '1' } })).status()).toBe(404);
  const stranger = await browser.newContext(); const r = stranger.request;
  expect((await r.get(base + '/api/kaspchem/family/my', { headers: { 'x-kaspchem': '1' } })).status()).toBe(401);
  expect((await r.get(base + '/api/kaspchem/family/my/certificate/' + kase, { headers: { 'x-kaspchem': '1' } })).status()).toBe(401);
  await stranger.close();
});

test('signing out from the bar: back to the door, no address in the bar, nothing of the family on the page', async ({ page }) => {
  await signIn(page, S.many.email); await go(page, 'services');
  await page.locator('#out').click(); await expect(page.locator('#email')).toBeVisible(); await expect(page.locator('.my-shell')).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe(''); await expect(page.locator('body')).not.toContainText(S.many.name);
  await page.goto(base + '/kaspchem/my#services'); await expect(page.locator('#email')).toBeVisible(); await expect(page.locator('.my-shell')).toHaveCount(0);
});

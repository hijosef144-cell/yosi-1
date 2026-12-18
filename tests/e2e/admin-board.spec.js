'use strict';
// Phase A of the administration (the owner, 17.12.2026): four entries only, the control centre's tasks, one search, the families grouped for the eye only, and one family's file that keeps
// every action of a case. The families come from tests/family-my-seed.js (none, one, 15 services). Nothing is merged; the same phone with another e-mail is "may be related", never grouped.
// Screenshots of the real screens: ADMIN_SHOTS=<folder> (the 1440 project also takes 1920).
const { test, expect } = require('@playwright/test');
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('../family-demo-server');
const { seed } = require('../family-my-seed');
test.skip(!privateDir(), 'the private wording is not in this checkout');
test.describe.configure({ mode: 'serial' });

let d, base, S;
const ADMIN = '/admin/kaspchem/?test=yosi@example.test|admin';
test.beforeAll(async () => { process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: fs.mkdtempSync(path.join(os.tmpdir(), 'adm-board-e2e-')) }); base = 'http://localhost:' + d.server.address().port; S = await seed(base); });
test.afterAll(async () => { if (d) await d.close(); });

async function noOverflow(page, what) { await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: what + ': no sideways scroll', timeout: 3000 }).toBeLessThanOrEqual(0); }
async function shot(page, info, name) {
  const dir = process.env.ADMIN_SHOTS; if (!dir) return; fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, info.project.name.replace(/^\D+-/, '') + '-' + name + '.png'), fullPage: true });
  if (info.project.name === 'desktop-1440') { const v = page.viewportSize(); await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(150); await page.screenshot({ path: path.join(dir, '1920-' + name + '.png'), fullPage: true }); await page.setViewportSize(v); }
}
async function admin(page) { await page.goto(base + ADMIN); await expect(page.locator('#view h1')).toHaveText('מרכז השליטה'); }
async function send(phone, email, name, offerPick) {   // one more request through the real form API
  const content = (await (await fetch(base + '/api/kaspchem/family/content')).json()).content, F = require('../../kaspchem/assets/family-engine.js'), demo = (await (await fetch(base + '/__demo/content')).json()).demo;
  const available = Object.fromEntries(content.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])), a = F.prune(content, JSON.parse(JSON.stringify(demo.families.find((f) => f.id === 'owner').answers)), { available });
  const key = offerPick(F.evaluate(content, a, { available }).offers.map((o) => o.key)), intake = Object.fromEntries(F.intake(content, a, [{ key }]).map((x) => [x.kind, content.intake.find((q) => q.id === x.kind).options[1].id]));
  const r = await fetch(base + '/api/kaspchem/family/submit', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.8.' + crypto.randomInt(250) + '.1' }, body: JSON.stringify({ submission: crypto.randomUUID(), entry: 'family', consent: true, consentVersion: require('../../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION, intake, seen: Object.fromEntries(content.offers.map((o) => [o.key, o.seen])), answers: a, chosen: [key], name, phone, email }) });
  expect(r.status).toBe(200); return key;
}

test('four entries only; the control centre: the state in one line, four figures, what waits for someone; nothing sticks out', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await admin(page);
  await expect(page.locator('#tabs button')).toHaveText(['מרכז השליטה', 'משפחות', 'נותני שירות', 'ניהול המערכת', 'יציאה']);
  await expect(page.locator('.cc-state')).toContainText('השאלון המשפחתי'); await expect(page.locator('#s-fmode')).toContainText('תיבת בדיקות'); await expect(page.locator('.cc-figs .stat')).toHaveCount(4);   // the family route's own state, and where its mail really goes (18.12)
  await expect(page.locator('.tasks li').first()).toContainText('חסרים פרטי זיהוי'); await expect(page.locator('#s-public')).toHaveCount(0);   // no technical lists here
  await noOverflow(page, 'control'); await shot(page, info, '01-control'); expect(errors).toEqual([]);
});

test('one search: a phone number, Enter, and the family file is open with all 15 services of its requests', async ({ page }, info) => {
  await admin(page);
  await page.fill('#gq', '0527000015'); await expect(page.locator('#gres button[data-a="f"]').first()).toContainText(S.many.name);
  await shot(page, info, '02-search');
  await page.keyboard.press('Enter'); await expect(page.locator('#view h1')).toHaveText('תיק משפחה · ' + S.many.name);
  await expect(page.locator('.fam-svc tbody tr')).toHaveCount(15); await expect(page.locator('.fam-head')).toContainText('הטלפון וגם הדוא״ל שלהן זהים');
  await expect(page.locator('#tabs button[aria-current=page]')).toHaveAttribute('data-t', 'families');
  await noOverflow(page, 'file'); await shot(page, info, '03-family-file');
  await page.fill('#gq', d.demo.providers[0].name.split(' ').pop()); await expect(page.locator('#gres button[data-a="p"]').first()).toBeVisible();   // a provider's surname, from the private demo data (never written here)
  await page.fill('#gq', 'אין משפחה כזאת'); await expect(page.locator('#gres')).toContainText('לא נמצא דבר');
  await page.keyboard.press('Escape'); await expect(page.locator('#gres')).toBeHidden();
});

test('the families: one row per family, quick filters, and a service updated from its file in a few clicks', async ({ page }, info) => {
  await admin(page); await page.locator('#tabs [data-t="families"]').click(); await expect(page.locator('#view h1')).toHaveText('משפחות');
  await page.locator('[data-fq="all"]').click(); await expect(page.locator('.fam-list tr[data-file]', { hasText: S.many.name })).toHaveCount(1);
  await expect(page.locator('.fam-list tr[data-file]', { hasText: S.many.name })).toContainText('מתוך 15');
  await noOverflow(page, 'families'); await shot(page, info, '04-families');
  await page.locator('.fam-list tr[data-file]', { hasText: S.many.name }).click();
  const row = page.locator('.fam-svc tbody tr', { hasText: 'חדשה' }).first(); const title = (await row.locator('td').first().innerText()).split('\n')[0];
  await row.locator('[data-show]').click();   // 1: to the service, its update form open
  const panel = page.locator('.fam-item', { hasText: title }).first(); await expect(panel.locator('form[data-st]')).toBeVisible();
  await panel.locator('select[name=status]').selectOption('received'); await panel.locator('form[data-st] button').click();   // 2 and 3: the new state, saved
  await expect(page.locator('.fam-svc tbody tr', { hasText: title }).first()).toContainText('התקבלה');
});

test('uncertain identity: the same phone with another e-mail is its own family, marked "may be related", never grouped', async ({ page }) => {
  await send('0527000015', 'someone-else@example.test', 'משפחת בודק', (keys) => keys.find((k) => k !== '23'));
  await admin(page); await page.locator('#tabs [data-t="families"]').click(); await page.locator('[data-fq="all"]').click();
  await expect(page.locator('.fam-list tr[data-file]', { hasText: 'משפחת בודק' })).toContainText('ייתכן שקשור');
  await expect(page.locator('.fam-list tr[data-file]', { hasText: S.many.name })).toContainText('מתוך 15');   // still 15: nothing joined it
  await page.locator('.fam-list tr[data-file]', { hasText: 'משפחת בודק' }).click();
  await expect(page.locator('.fam-head')).toContainText('אותו טלפון, דוא״ל אחר'); await expect(page.locator('.fam-head')).toContainText('לא קובץ');
});

test('a suspected duplicate surfaces in the control centre and is decided in two clicks from there', async ({ page }) => {
  const key = await send('0527000015', S.many.email, S.many.name, (keys) => keys.find((k) => k !== '23'));
  const [held] = (await d.pg.query("SELECT h.request_id FROM item_holds h JOIN case_items ci ON ci.request_id = h.request_id WHERE h.state = 'held' AND ci.offer_key = $1", [key])).rows;
  test.skip(!held, 'this service was not open earlier for the same persons');
  await admin(page); const task = page.locator('.tasks li', { hasText: 'חשד לכפילות' }).first(); await expect(task).toBeVisible();
  await task.locator('[data-task]').click();   // 1: straight to the service in the family file
  const b = page.locator('#it-' + held.request_id + ' [data-release]'); await expect(b).toBeVisible();
  await b.click(); await expect(b).toHaveText('לחיצה נוספת משחררת ושולחת לנותן השירות'); await b.click();   // 2: decided (the second click confirms, no browser dialog)
  await expect.poll(async () => (await d.pg.query('SELECT state FROM item_holds WHERE request_id = $1', [held.request_id])).rows[0].state).toBe('released');
});

test('every screen of before is still one or two clicks away; questionnaires in progress sit under families (defect 1); the activity shows family actions (defect 5)', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await admin(page);
  const want = { families: ['משפחות', 'שאלונים בתהליך', 'פניות אחרות', 'הפניות הישנות לספקים'], providers: ['ספקים ושירותים', 'מחירון', 'מה פעיל', 'מוכנות שירותים', 'כניסות וזמני תגובה'], admin: ['הגדרות', 'השפעה באתר', 'כסף והכנסות', 'פעילות אחרונה', 'צוות והרשאות'] };
  for (const area of Object.keys(want)) {
    await page.locator('#tabs [data-t="' + area + '"]').click(); await expect(page.locator('#subnav button')).toHaveText(want[area]);
    for (const b of await page.locator('#subnav button').all()) { await b.click(); await expect(page.locator('#view h1').first()).toBeVisible(); await expect(page.locator('#tabs button[aria-current=page]')).toHaveAttribute('data-t', area); }
  }
  await page.locator('#tabs [data-t="families"]').click(); await page.locator('#subnav [data-s="drafts"]').click();
  await expect(page.locator('#view h1')).toHaveText('שאלונים בתהליך'); await expect(page.locator('#subnav')).toBeVisible(); await expect(page.locator('#subnav [data-s="drafts"]')).toHaveAttribute('aria-current', 'page');
  await page.locator('#tabs [data-t="admin"]').click(); await page.locator('#subnav [data-s="activity"]').click(); await expect(page.locator('#act')).toContainText('עודכן מצב של שירות במשפחה');
  await page.locator('#subnav [data-s="settings"]').click(); await page.locator('#view button[data-go="advanced"]').click(); await expect(page.locator('#view button.tool')).toHaveCount(6);
  expect(errors).toEqual([]);
});

test('only administrators: the new routes refuse anyone else', async ({ page }) => {
  for (const p of ['/board', '/families', '/families/1', '/search?q=0527']) expect([401, 403]).toContain((await page.request.get(base + '/api/kaspchem/family/admin' + p)).status());
});

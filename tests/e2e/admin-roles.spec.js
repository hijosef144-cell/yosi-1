'use strict';
// The roles in the administration's own pages (the owner, 17.12.2026). The server is tested in tests/family-staff.test.js; here: what each role sees and can do in a real browser,
// the station worker's three actions, nothing of a family left on the station's screen, the public stand kept apart from the worker's station, and revoking a worker.
// Screenshots: ROLES_SHOTS=<folder> (the 1440 project also takes 1920).
const { test, expect } = require('@playwright/test');
const path = require('path'), fs = require('fs'), os = require('os');
const { startFamilyDemo, privateDir } = require('../family-demo-server');
const { seed } = require('../family-my-seed');
test.skip(!privateDir(), 'the private wording is not in this checkout');
test.describe.configure({ mode: 'serial' });

let d, base, S;
const AS = (who) => '/admin/kaspchem/?test=' + who;
test.beforeAll(async () => {
  process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0';
  d = await startFamilyDemo(0, { notesDir: fs.mkdtempSync(path.join(os.tmpdir(), 'adm-roles-e2e-')) }); base = 'http://localhost:' + d.server.address().port; S = await seed(base);
  for (const [e, r] of [['office@example.test', 'office'], ['station@example.test', 'station']]) await d.pg.query('INSERT INTO staff_members (email, role, added_by) VALUES ($1, $2, $3)', [e, r, 'yosi@example.test']);
});
test.afterAll(async () => { if (d) await d.close(); });
async function noOverflow(page, what) { await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: what + ': no sideways scroll', timeout: 3000 }).toBeLessThanOrEqual(0); }
async function shot(page, info, name) {
  const dir = process.env.ROLES_SHOTS; if (!dir) return; fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, info.project.name.replace(/^\D+-/, '') + '-' + name + '.png'), fullPage: true });
  if (info.project.name === 'desktop-1440') { const v = page.viewportSize(); await page.setViewportSize({ width: 1920, height: 1080 }); await page.waitForTimeout(150); await page.screenshot({ path: path.join(dir, '1920-' + name + '.png'), fullPage: true }); await page.setViewportSize(v); }
}

test('the station worker: only the station, three actions; locating needs both full details; the file has no answers or history; back at the station nothing of the family is left', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + AS('station@example.test|')); await expect(page.locator('#view h1')).toHaveText('עמדת חפ״ק');
  await expect(page.locator('#tabs button')).toHaveText(['יציאה']); await expect(page.locator('#gsearch')).toHaveCount(0);
  await expect(page.locator('.st-act')).toHaveCount(3); await expect(page.locator('#st-new')).toHaveAttribute('href', '/kaspchem/family?station=1&staff=1');
  await noOverflow(page, 'station'); await shot(page, info, '01-station');
  await page.locator('#st-find').click(); await page.fill('#st-ph', '0527000015'); await page.fill('#st-em', 'wrong@example.test'); await page.locator('#st-loc button').click();
  await expect(page.locator('#st-err')).toContainText('לא נמצא תיק');
  await page.fill('#st-em', S.many.email); await page.locator('#st-loc button').click();
  await expect(page.locator('#view h1')).toHaveText('משפחת ' + S.many.name); await expect(page.locator('.st-file .panel').first()).toContainText('המשפחה רואה');
  const text = await page.locator('#view').innerText(); for (const no of ['תשובות השאלון', 'הודעות', 'היסטוריה', S.many.email]) expect(text).not.toContain(no);
  await noOverflow(page, 'station file'); await shot(page, info, '02-station-file');
  await page.locator('#st-back').click(); await expect(page.locator('#view h1')).toHaveText('עמדת חפ״ק');
  await expect(page.locator('.st-file')).toHaveCount(0); await expect(page.locator('#st-body')).toContainText(S.many.name);   // "my activity today": the family located, by name only
  expect(await page.evaluate(() => JSON.stringify(sessionStorage) + JSON.stringify(localStorage))).not.toContain(S.many.name);
  await shot(page, info, '03-station-today'); expect(errors).toEqual([]);
});

test('intake at an identified station ends back at the station; the public stand ends at the public stand; neither leaves the family in the tab', async ({ page }) => {
  await page.goto(base + '/kaspchem/family?station=1&staff=1'); await page.locator('#wipe').click();
  await expect(page).toHaveURL(/\/admin\/kaspchem\/$/);
  await page.goto(base + '/kaspchem/family?station=1'); await page.locator('#wipe').click();
  await expect(page).toHaveURL(/\/kaspchem\/family\?station=1$/);
  await expect.poll(() => page.evaluate(() => sessionStorage.length).catch(() => -1)).toBe(0);   // the address matches while the page may still be loading (a race seen at 360, 18.12): read once it has settled
});

test('the office worker: no system management; asks for an erasure and cannot do it; the provider\'s states are not offered on a provider\'s service', async ({ page }, info) => {
  await page.goto(base + AS('office@example.test|')); await expect(page.locator('#view h1')).toHaveText('מרכז השליטה');
  await expect(page.locator('#tabs button')).toHaveText(['מרכז השליטה', 'משפחות', 'נותני שירות', 'יציאה']); await expect(page.locator('#who')).toContainText('עובד משרד');
  await shot(page, info, '04-office-control');
  await page.fill('#gq', '0527000015'); await expect(page.locator('#gres button[data-a="f"]').first()).toBeVisible(); await page.keyboard.press('Enter'); await expect(page.locator('#view h1')).toContainText('תיק משפחה');
  await page.locator('.fam-svc tr', { hasText: 'בדיקת ביטוחים ופנסיה' }).locator('[data-show]').click();   // the service with identity details, opened from the table
  const ask = page.locator('.fam-item', { hasText: 'בדיקת ביטוחים ופנסיה' }).locator('[data-erase-ask]');
  await ask.click(); await expect(ask).toHaveText('לחיצה נוספת שולחת את הבקשה למנהל ראשי'); await ask.click();
  await expect(page.locator('.fam-item', { hasText: 'התבקשה מחיקת פרטי הזיהוי' }).first()).toBeVisible();
  await expect(page.locator('[data-erase]')).toHaveCount(0);
  await page.locator('.fam-svc tr', { hasText: d.demo.providers.find((p) => p.id === 2).name }).first().locator('[data-show]').click();   // a provider's service: its update form opens
  const panel = page.locator('.fam-item:focus');
  const opts = await panel.locator('select[name=status] option').evaluateAll((o) => o.map((x) => x.value).slice(1)); expect(opts.every((v) => v === 'cancelled')).toBe(true);
  await expect(panel).toContainText('את מצב הטיפול קובע נותן השירות');
  await noOverflow(page, 'office file'); await shot(page, info, '05-office-file');
});

test('the main administrator: the staff screen adds and revokes; a revoked worker is refused at the next step', async ({ page, browser }, info) => {
  await page.goto(base + AS('yosi@example.test|admin')); await page.locator('#tabs [data-t="admin"]').click(); await page.locator('#subnav [data-s="staff"]').click();
  await expect(page.locator('#view h1')).toHaveText('צוות והרשאות'); await page.fill('#sf-em', 'temp-worker@example.test'); await page.selectOption('#sf-role', 'office'); await page.locator('#sf-add button').click();
  const row = page.locator('tr', { hasText: 'temp-worker@example.test' }); await expect(row).toContainText('פעיל');
  const other = await browser.newPage(); await other.goto(base + AS('temp-worker@example.test|')); await expect(other.locator('#view h1')).toHaveText('מרכז השליטה');
  await row.locator('[data-revoke]').click(); await row.locator('[data-revoke]').click(); await expect(page.locator('tr', { hasText: 'temp-worker@example.test' })).toContainText('נשלל');
  await noOverflow(page, 'staff'); await shot(page, info, '06-staff');
  await other.locator('#tabs [data-t="families"]').click(); await expect(other.locator('#gerr')).toContainText('אין לחשבון הזה הרשאת מנהל');   // the open page is refused at its next request
  await other.close();
  // the erasure the office asked for: a task for the main administrator
  await page.locator('#tabs [data-t="control"]').click(); await expect(page.locator('.tasks')).toContainText('בקשה למחוק פרטי זיהוי');
});

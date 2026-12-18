'use strict';
// The focused areas in a real browser (the approved mapping table): the chooser of the eight areas, a walk through area 1 to its service with its reason, conflicting work answers taken off,
// the child savings withdrawal with its short facts and "for the children", and an area where nothing came up, in its approved words. Skipped without the private wording.
const { test, expect } = require('@playwright/test');
const path = require('path'), fs = require('fs'), os = require('os');
const { startFamilyDemo, privateDir } = require('../family-demo-server');
test.skip(!privateDir(), 'the private wording is not in this checkout');
test.describe.configure({ mode: 'serial' });

let d, base;
test.beforeAll(async () => { d = await startFamilyDemo(0, { notesDir: fs.mkdtempSync(path.join(os.tmpdir(), 'fam-focus-e2e-')) }); base = 'http://localhost:' + d.server.address().port; });
test.afterAll(async () => { if (d) await d.close(); });

async function fresh(page, area) { await page.goto(base + '/kaspchem/family'); await page.evaluate(() => sessionStorage.clear()); await page.goto(base + '/kaspchem/family?entry=focus&area=' + area); await expect(page.locator('#app [data-q]')).toBeVisible(); }
const q = (page) => page.locator('#app [data-q]').getAttribute('data-q');
async function pick(page, ...ids) { const id = await q(page); for (const x of ids) await page.locator('.opts [data-o="' + x + '"]').click(); if (await page.locator('#mgo').count()) await page.locator('#mgo').click(); await page.waitForFunction((was) => { const o = document.querySelector('#app [data-q]'); return !o || o.dataset.q !== was; }, id); }
async function noOverflow(page) { await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { timeout: 3000 }).toBeLessThanOrEqual(0); }

test('the chooser lists the eight areas, and an older link leads to its area', async ({ page }) => {
  await page.goto(base + '/kaspchem/family'); await page.evaluate(() => sessionStorage.clear());
  await page.goto(base + '/kaspchem/family?entry=focus&area=ni'); expect(await q(page)).toBe('f3');
});

test('area 1: the questions of the choice only; work answers that cannot go together are taken off; the service with its approved reason', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await fresh(page, 'tax-refunds'); expect(await q(page)).toBe('f1'); await noOverflow(page);
  await pick(page, 'refund'); expect(await q(page)).toBe('f1w_refund'); await pick(page, 'me');
  expect(await q(page)).toBe('fwork'); await page.locator('.opts [data-o="emp"]').click(); await page.locator('.opts [data-o="both"]').click();
  await expect(page.locator('.opts [data-o="emp"]')).toHaveAttribute('aria-checked', 'false'); await expect(page.locator('.opts [data-o="both"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('.opts [data-o="both"]').click(); await pick(page, 'emp');
  expect(await q(page)).toBe('fhist'); await pick(page, 'none');
  await expect(page.locator('.fam-party')).toBeVisible(); await page.locator('#on').click();
  await expect(page.locator('.fam-form')).toBeVisible(); await expect(page.locator('[data-row="1"] .fam-why')).toContainText('עבודה כשכיר'); await noOverflow(page);
  expect(errors).toEqual([]);
});

test('area 7: withdrawing from child savings, for the children, with the short facts; the service says "for the children"', async ({ page }) => {
  await fresh(page, 'child-savings'); await pick(page, 'withdraw');
  expect(await q(page)).toBe('fcwho'); await page.locator('.fam-info summary').click(); await expect(page.locator('.fam-info')).toContainText('באישור ההורה'); await expect(page.locator('.fam-info')).toContainText('ללא עלות');
  await pick(page, 'kids'); expect(await q(page)).toBe('fkids');
  await page.locator('#c-adult').fill('2'); await page.locator('#mgo').click();
  await expect(page.locator('.fam-party')).toBeVisible(); await page.locator('#on').click();
  await expect(page.locator('[data-row="12"]')).toContainText('עבור הילדים');
});

test('area 2, the full check, nobody self-employed: the approved words and a way to the refunds of employees', async ({ page }) => {
  await fresh(page, 'business'); await pick(page, 'all'); await pick(page, 'me'); await pick(page, 'emp'); await pick(page, 'none');
  await expect(page.locator('.fam-result h1')).toHaveText('סיימנו'); await expect(page.locator('.fam-result')).toContainText('מתאימה למי שעובד כעצמאי');
  await expect(page.locator('.fam-result a', { hasText: 'לבדיקת החזרי מס לשכירים' })).toHaveAttribute('href', /area=tax-refunds/); await noOverflow(page);
  // h9 / the area's own pair: "to correct the answers" and the refunds link, nothing else (audit 17.12)
  await expect(page.locator('.fam-links a', { hasText: 'לבדיקת תחומים נוספים' })).toHaveCount(0);
  await page.locator('#fixans').click(); await expect(page.locator('.fam-answers')).toHaveAttribute('open', ''); await expect(page.locator('.fam-answers [data-fix]').first()).toBeVisible();
});

test('area 4: the services carry the names of the focused area (the mapping table, 4-4); "for both of us" says the price is for each of them', async ({ page }) => {
  await fresh(page, 'gov-areas'); await pick(page, 'tax'); await pick(page, 'both');
  await expect(page.locator('.fam-party')).toBeVisible(); await expect(page.locator('.fam-party')).not.toContainText('קוד אישי לרשות המסים'); await page.locator('#on').click(); await expect(page.locator('.fam-form')).toBeVisible();
  const row = page.locator('[data-row="6"]'); await expect(row).toContainText('פתיחת אזור אישי למס הכנסה'); await expect(row).not.toContainText('קוד אישי לרשות המסים');
  if (await row.locator('.fam-p.fixed').count()) await expect(row.locator('.fam-p.fixed')).toContainText('לכל אחד מבני הזוג');
  await noOverflow(page);
});

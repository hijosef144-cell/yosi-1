// 1.1: the administrators' combined preview. Only after sign-in; the content comes from files that stay in the tab or from drafts; nothing it shows can send or save anything.
// The private V6 content is used when it is present (it is never committed); the invented fixture below proves the same without it.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const ADMIN = '?test=' + encodeURIComponent('yosi@example.test|admin');
const url = (more) => '/admin/kaspchem/preview.html' + ADMIN + (more || '');
const V6 = path.join(process.cwd(), 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const QV6 = path.join(process.cwd(), 'docs', 'research', 'drafts-v6', 'quick-v6.draft.json');
const FIXTURE = { topics: [{ id: 'lost-funds', name: 'כספים אבודים', intro: 'פתיחה', messages: { found: 'נמצא {n}', none: 'לא עלה', noneBody: '', insufficient: 'חסר', insufficientBody: '' },
  questions: [{ id: 'pv', text: 'שאלה מקובץ התצוגה', options: [{ id: 'yes', label: 'כן מהקובץ' }, { id: 'no', label: 'לא מהקובץ' }] }],
  rules: [{ id: 'pv-r', when: { q: 'pv', in: ['yes'] }, finding: { title: 'ממצא מקובץ התצוגה', why: 'הסבר.', step: 'בודקים.' } },
    { id: 'pv-off', status: 'inactive', when: { q: 'pv', in: ['yes'] }, finding: { title: 'כלל כבוי', why: 'לא להציג.', step: 'לא.' } }] }] };

test.beforeEach(({}, ti) => { test.skip(!/desktop-1440|mobile-390/.test(ti.project.name), 'one desktop and one phone width'); });
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
// every request that is not a plain read, wherever it goes
const writes = (page) => { const list = []; page.on('request', (r) => { if (r.method() !== 'GET') list.push(r.method() + ' ' + r.url()); }); return list; };

test('without an administrator sign-in there is nothing to see', async ({ page }) => {
  await page.goto('/admin/kaspchem/preview.html');
  await expect(page.locator('#app h1')).toHaveText('תצוגת בדיקה למנהלים בלבד');
  await expect(page.locator('.pv-list')).toHaveCount(0);
});

test('the list, a file that stays in the tab, a check that runs from it, a switched-off rule that stays silent', async ({ page }) => {
  const sent = writes(page);
  await page.goto(url());
  await expect(page.locator('.pv-bar')).toContainText('שום דבר לא נשלח ולא נשמר');
  await expect(page.locator('.pv-list li')).toHaveCount(13);   // eleven topics, the quick check and the extended one
  await noHScroll(page);
  await page.locator('#pv-file').setInputFiles({ name: 'content.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(FIXTURE)) });
  await expect(page.locator('a[data-pv="lost-funds"] small')).toHaveText('קובץ שנטען');
  await page.locator('a[data-pv="lost-funds"]').click();
  await expect(page.locator('.q h1')).toHaveText('שאלה מקובץ התצוגה');
  await page.getByRole('radio', { name: 'כן מהקובץ' }).click();
  await expect(page.locator('#result')).toContainText('ממצא מקובץ התצוגה', { timeout: 10000 });
  await expect(page.locator('#result')).not.toContainText('כלל כבוי');
  await expect(page.locator('#lead, #svm')).toHaveCount(0);   // referrals are closed, as on the site
  expect(sent).toEqual([]);
});

test('the several-services demonstration uses invented providers, and sending is answered inside the page', async ({ page }) => {
  const sent = writes(page);
  await page.goto(url());
  await page.locator('#pv-demo').check();
  await expect(page).toHaveURL(/services=1/);
  await page.goto(url('&services=1&topic=tax-refunds'));
  await page.locator('.q h1').waitFor();
  for (let i = 0; i < 30 && (await page.locator('.q h1').count()); i++) {   // the summing-up screen and the result have no question title
    const before = await page.locator('.q h1').textContent();
    await page.locator('.opts .opt').first().click();
    if (await page.locator('#mgo').count()) await page.locator('#mgo').click();
    await page.waitForFunction((t) => { const h = document.querySelector('.q h1'); return !h || h.textContent !== t; }, before, { timeout: 15000 });
  }
  await expect(page.locator('#svm')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#svm')).toContainText('נותן שירות לדוגמה א׳');
  await page.locator('#svm input[type="checkbox"]').first().check();
  await page.locator('#svm button.btn').last().click();
  await page.locator('#lead input[name="name"]').fill('נבדק תצוגה');
  await page.locator('#lead input[name="phone"]').fill('0531230999');
  await page.locator('#lead input[name="email"]').fill('preview@example.test');
  await page.locator('#c-consent').check();
  await page.locator('#send').click();
  await expect(page.locator('#form-err')).toContainText('תצוגת בדיקה: לא נשלח ולא נשמר דבר.');
  expect(sent).toEqual([]);
});

test('with the private package: the ten and the quick check load from the files, and the extended check starts', async ({ page }) => {
  test.skip(!fs.existsSync(V6) || !fs.existsSync(QV6), 'V6 draft not available in this checkout (the private research folder is not linked)');
  const sent = writes(page);
  await page.goto(url());
  await page.locator('#pv-file').setInputFiles([V6, QV6]);
  await expect(page.locator('.pv-list small', { hasText: 'קובץ שנטען' })).toHaveCount(11);
  await page.locator('a[data-pv="deep"]').click();
  await expect(page.locator('.q h1')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#load-fail')).toHaveCount(0);
  await noHScroll(page);
  await page.goto(url('&topic=tax-refunds'));
  const kind = JSON.parse(fs.readFileSync(V6, 'utf8')).topics.find((t) => t.id === 'tax-refunds').questions[0];
  await expect(page.locator('.q h1')).toHaveText(kind.text);
  await expect(page.locator('.q details.explain summary')).toHaveText('מה הכוונה?');
  expect(sent).toEqual([]);
});

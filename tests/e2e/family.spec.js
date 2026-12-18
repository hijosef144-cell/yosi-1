'use strict';
// The family route in a real browser: a family from the first question to its personal area, the provider's side, the dashboard, the stand and the owner's review page. Skipped where the private wording is not here.
const { test, expect } = require('@playwright/test');
const path = require('path'), fs = require('fs'), os = require('os');
const { startFamilyDemo, privateDir } = require('../family-demo-server');
test.skip(!privateDir(), 'the private wording is not in this checkout');
test.describe.configure({ mode: 'serial' });

let d, base, notesDir, n = 0;
test.beforeAll(async () => { process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test,avi@example.test'; notesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fam-review-')); d = await startFamilyDemo(0, { notesDir }); base = 'http://localhost:' + d.server.address().port; });
test.afterAll(async () => { if (d) await d.close(); });
const ADMIN = '/admin/kaspchem/?test=yosi@example.test|admin';

async function shot(page, info, name) { if (process.env.FAMILY_SHOTS) await page.screenshot({ path: path.join(process.env.FAMILY_SHOTS, info.project.name + '-' + name + '.png'), fullPage: true }); }
async function noOverflow(page, what) { await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: what + ": no sideways scroll", timeout: 3000 }).toBeLessThanOrEqual(0); }   // polled: the short slide-in of a question is wider for a moment, as in every check
async function open(page, family, extra) {
  await page.goto(base + '/kaspchem/family'); const a = d.demo.families.find((f) => f.id === family).answers;
  await page.evaluate((s) => sessionStorage.setItem('kaspchem:family', JSON.stringify(s)), Object.assign({ a, entry: 'family', areas: null, stage: 'found', met: true, off: [], sent: [], intake: {}, step: 0 }, extra));
  await page.reload(); await expect(page.locator('.fam-party h1')).toBeVisible();
}
async function only(page, ...keys) { for (const k of await page.locator('[data-out]').evaluateAll((b) => b.map((x) => x.dataset.out))) if (!keys.includes(k)) await page.locator('[data-out="' + k + '"]').click(); }   // takes every other service out of the request, as a family can
async function answerAll(page, answers) {   // the real taps, question by question
  for (let i = 0; i < 40; i++) {
    const now = page.locator('#app [data-q]'); if (await page.locator('.fam-party, .fam-result').count()) return i;
    const q = await now.getAttribute('data-q');
    if (await page.locator('.fam-count').count()) { for (const v of answers[q].slice(1)) { const [f, k] = v.split(':'); await page.locator('#c-' + f).fill(k); } } else for (const v of [].concat(answers[q])) await page.locator('.opts [data-o="' + v + '"]').click();
    if (Array.isArray(answers[q])) await page.locator('#mgo').click();
    await page.waitForFunction((x) => { const o = document.querySelector('#app [data-q]'); return !o || o.dataset.q !== x; }, q);
  }
  throw new Error('the questions did not end');
}
async function fill(page) { n++; const p = { name: 'משפחת דוגמה', phone: '052' + String(Date.now()).slice(-7), email: 'e2e' + Date.now() + n + '@example.test' }; await page.fill('#f-name', p.name); await page.fill('#f-phone', p.phone); await page.fill('#f-email', p.email); return p; }
async function enter(page, role, email) { const r = await page.request.post(base + '/__demo/enter', { headers: { 'x-kaspchem': '1' }, data: { role, email } }); expect(r.ok()).toBe(true); }

test('a family: every question, the choice, the form, the mail and the personal area', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '/kaspchem/family'); await expect(page.locator('#qt')).toHaveText('מה מצבכם המשפחתי?');   // straight to the questions: nothing to choose between
  await expect(page.locator('.opt[aria-checked="true"]')).toHaveCount(0); await noOverflow(page, 'question'); await shot(page, info, '01-question');
  const asked = await answerAll(page, d.demo.families.find((f) => f.id === 'owner').answers); expect(asked).toBeGreaterThan(15);
  // "mazal tov": the areas, nothing to mark, and it goes on by itself
  await expect(page.locator('.fam-party h1')).toContainText('מזל טוב!'); await expect(page.locator('.fam-party h1')).toContainText('מצאנו עבורך 4 תחומים שאפשר לבדוק לך!'); await expect(page.locator('.fam-areas li')).toHaveCount(4); await expect(page.locator('.fam-party input, .fam-party [role=checkbox]')).toHaveCount(0);
  await noOverflow(page, 'mazal tov'); await shot(page, info, '02a-mazal-tov'); const t0 = Date.now();
  // nothing is chosen on the way: after ten seconds (or the button) straight to what is left to fill
  await expect(page.locator('#qt')).toContainText('חזרו לכם', { timeout: 14000 }); const took = Date.now() - t0; expect(took).toBeGreaterThan(6500); expect(took).toBeLessThan(12500); await expect(page.locator('.fam-offer, .fam-result')).toHaveCount(0);
  await page.goBack(); await expect(page.locator('.fam-party')).toBeVisible(); await page.waitForTimeout(1500); await expect(page.locator('.fam-next')).not.toHaveAttribute('style', /--auto/); await page.locator('#on').click();   // whoever came back is not hurried again
  await expect(page.locator('#qt')).toContainText('חזרו לכם'); await page.locator('.fam-info summary').click(); await expect(page.locator('.fam-info')).toContainText('רק ליועץ המשכנתאות'); await page.locator('[data-o="yes"]').click();
  await expect(page.locator('.fam-sum li')).toHaveCount(5); for (const p of d.demo.providers) await expect(page.locator('.fam-form')).not.toContainText(p.name); await expect(page.locator('.fam-sum')).toContainText(d.content.providerLabels[5]); await expect(page.locator('.consent-one')).toContainText(d.content.providerLabels[5]);
  // the price of every service, before anything is sent: two for a refinance, words where there is no number, and the line that the check itself is free
  for (const k of ['refi', 'financing', '23', '1', '10']) { const row = page.locator('.fam-sum li', { has: page.locator('[data-out="' + k + '"]') }); await expect(row.locator('.fam-p')).toHaveCount(k === 'refi' ? 2 : 1); await expect(row.locator('.fam-p b').first()).toBeVisible(); await expect(row.locator('.fam-p i').first()).toHaveText(/מחיר קבוע|באחוזים|לפי התיק|ללא תשלום/); }
  await expect(page.locator('.fam-free')).toContainText('הבדיקה וההדרכה של כספכם בחינם'); await expect(page.locator('.fam-form')).not.toContainText('עמל');
  await page.fill('#f-name', 'נשאר'); await page.fill('#i-wife', '123'); await only(page, 'refi', 'financing', '23'); await expect(page.locator('.fam-sum li:not(.off)')).toHaveCount(3); await expect(page.locator('.fam-sum li.off')).toHaveCount(2); await expect(page.locator('#f-name')).toHaveValue('נשאר'); await expect(page.locator('#i-wife')).toHaveValue('123'); await page.fill('#i-wife', '');   // what was typed stays   // taken out, but still shown
  await expect(page.locator('.fam-form')).not.toContainText(/CofaceBDI|Surense|להכין/); await expect(page.locator('.fam-idrow')).toHaveCount(2); await expect(page.locator('#ident')).toContainText('פרטי הבעל'); await expect(page.locator('#ident')).toContainText('פרטי האישה'); await expect(page.locator('.fam-form input[type=checkbox]')).toHaveCount(1);
  await expect(page.locator('.consent-one')).toContainText('פרטי הזיהוי שמסרתי כאן'); await expect(page.locator('.consent-one')).toContainText('אנחנו לא שולחים מיילים שיווקיים כלל!'); await noOverflow(page, 'form'); await shot(page, info, '04-form');
  await page.locator('#send').click(); await expect(page.locator('#e-f-email')).not.toBeEmpty(); await expect(page.locator('#e-consent')).not.toBeEmpty(); await expect(page.locator('#e-ident')).toContainText('של הבעל או של האישה');
  const who = await fill(page); await page.locator('#c-consent').check(); await page.fill('#i-husband', '000000018'); await page.locator('#send').click(); await expect(page.locator('#e-d-husband')).not.toBeEmpty(); await page.fill('#d-husband', '2020-05-04'); await page.locator('#send').click(); await expect(page.locator('#e-b-husband')).not.toBeEmpty(); await page.fill('#b-husband', '1985-03-02'); await page.locator('#send').click();
  await expect(page.locator('.fam-done h1')).toHaveText('הפנייה נשלחה בהצלחה!'); await expect(page.locator('.testmode')).toBeVisible(); await expect(page.locator('.fam-done .cert')).toBeVisible(); await expect(page.locator('.fam-done .cert-a li')).toHaveCount(4);
  for (const p of d.demo.providers) await expect(page.locator('.fam-done')).not.toContainText(p.name); await expect(page.locator('#full')).toHaveCount(0); await noOverflow(page, 'done'); await shot(page, info, '05-done');
  // printing: the certificate alone
  await page.evaluate(() => { window.print = () => { window.printed = true; }; }); await page.locator('#c-print').click(); expect(await page.evaluate(() => window.printed)).toBe(true); await page.emulateMedia({ media: 'print' });
  expect(await page.evaluate(() => [...document.body.children].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.id))).toEqual(['cert-sheet']); await shot(page, info, '05b-print'); await page.emulateMedia({ media: 'screen' }); await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.locator('#c-mail').click(); await expect(page.locator('#c-said')).toContainText(who.email); const certs = (await (await page.request.get(base + '/__demo/mail')).json()).mail.filter((m) => m.to === who.email && /התעודה/.test(m.subject)); expect(certs).toHaveLength(1);
  const file = certs[0].files.find((f) => !f.inline), pdf = await page.request.get(base + file.url); expect(file.name).toBe('תעודת כספכם.pdf'); expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  expect(await page.evaluate(() => JSON.stringify(sessionStorage) + JSON.stringify(localStorage))).not.toContain('000000018');
  await page.locator('a.btn', { hasText: 'לאזור האישי' }).click(); await expect(page.locator('.pa-ways')).toContainText('לא מתבצעת שיחה אמיתית'); await expect(page.locator('.pa-enter')).toContainText('כל מי שנכנס איתה יראה אותן'); await page.fill('#email', who.email); await page.locator('button[type=submit]').click(); await expect(page.locator('#code')).toBeVisible();
  const mail = (await (await page.request.get(base + '/__demo/mail')).json()).mail.find((m) => m.to === who.email && /קוד/.test(m.subject));
  await page.fill('#code', /\d{6}/.exec(mail.text)[0]); await page.locator('button[type=submit]').click();
  await expect(page.locator('[data-link]')).toHaveCount(0);   // the code by e-mail is enough (the owner, 15.12): no last four digits
  await expect(page.locator('.my-tbl')).toContainText('בדיקת ביטוחים ופנסיה'); await expect(page.locator('body')).not.toContainText('000000018'); await noOverflow(page, 'family area'); await shot(page, info, '06-family-area');
  await page.locator('.my-tbl tr', { hasText: 'בדיקת ביטוחים ופנסיה' }).locator('.my-go').click(); await expect(page.locator('body')).toContainText('מומלץ להשלים גם את פרטי האישה'); const form = page.locator('[data-ident]'); await form.locator('[name=id]').fill('000000026'); await form.locator('[name=issued]').fill('2021-01-01'); await form.locator('[name=born]').fill('1987-07-07'); await form.locator('[type=checkbox]').check(); await form.locator('button').click();
  await expect(page.locator('[data-ident]')).toHaveCount(0);

  await enter(page, 'provider', 'provider5@example.test'); await page.goto(base + '/kaspchem/provider'); await shot(page, info, '07-provider'); await page.locator('.pa-item').first().click();
  await expect(page.locator('.pa-box', { hasText: 'פרטי זיהוי והרשאות' })).toContainText('000000018'); await expect(page.locator('.pa-box', { hasText: 'פרטי זיהוי והרשאות' })).toContainText('תאריך לידה'); await expect(page.locator('#got, #see, [data-auth]')).toHaveCount(0);   // shown on opening; no separate buttons (the owner, 15.12)
  await expect(page.locator('#au')).toBeVisible(); await expect(page.locator('#auw')).toBeHidden(); await page.locator('#au').selectOption('link_sent'); await expect(page.locator('#auw')).toBeVisible(); await page.locator('[name=auw][value=husband]').check(); await page.locator('#st button').click();
  await expect(page.locator('.pa-box', { hasText: 'פרטי זיהוי והרשאות' })).toContainText('נשלח קישור, ממתין לחתימה');
  await page.locator('#s').selectOption('not_started'); await expect(page.locator('#r')).toBeVisible(); await page.locator('#st button').click(); await expect(page.locator('#st .err')).toContainText('סיבה');
  await page.fill('#r', 'ממתינים לחתימה'); await page.fill('#d', '2099-01-01'); await page.fill('#u', 'נתחיל אחרי החתימה'); await page.locator('#st button').click();
  await expect(page.locator('.pa-state').first()).toContainText('טרם התחיל'); await noOverflow(page, 'provider item'); await shot(page, info, '08-provider-item');
  await page.goto(base + '/kaspchem/my'); await expect(page.locator('body')).toContainText('נתחיל אחרי החתימה'); await expect(page.locator('body')).toContainText('ממתין לתחילת טיפול');
  expect(errors).toEqual([]);
});

test('going back and changing an answer: what depended on it is gone from the request', async ({ page }) => {
  const keys = async () => page.locator('[data-out]').evaluateAll((b) => b.map((x) => x.dataset.out));
  await page.goto(base + '/kaspchem/family'); const a = d.demo.families.find((f) => f.id === 'owner').answers; await answerAll(page, a); await page.locator('#on').click(); await page.locator('[data-o="no"]').click(); expect(await keys()).toContain('refi');
  await page.goBack(); await expect(page.locator('#qt')).toContainText('חזרו לכם'); await page.goBack(); await expect(page.locator('.fam-party')).toBeVisible(); await page.goBack(); await expect(page.locator('.opts[data-q]')).toHaveAttribute('data-q', 'withdraw');
  for (let i = 0; i < 30 && (await page.locator('#app [data-q]').getAttribute('data-q')) !== 'home'; i++) { const q = await page.locator('#app [data-q]').getAttribute('data-q'); await page.goBack(); await page.waitForFunction((x) => { const o = document.querySelector('#app [data-q]'); return o && o.dataset.q !== x; }, q); }
  await answerAll(page, Object.assign({}, a, { home: 'other' })); await page.locator('#on').click(); await expect(page.locator('#f')).toBeVisible(); const now = await keys(); expect(now).not.toContain('refi'); expect(now).not.toContain('financing'); expect(now).toContain('23');
});

test('one area from its own page, and from it to the full check without answering twice', async ({ page }, info) => {
  await page.goto(base + '/kaspchem'); await expect(page.locator('.qk-tile')).toHaveAttribute('href', '/kaspchem/family'); await expect(page.locator('#tiles')).toHaveCount(0); await page.locator('.hm-else').click();
  await expect(page.locator('h1')).toHaveText('בחר את התחום שאתה רוצה להתחיל'); const tile = page.locator('a.tile[href="/kaspchem/topics/mortgage"]'); await expect(tile).toHaveCount(1); await noOverflow(page, 'areas'); await shot(page, info, '00-areas'); await tile.click();   // the card leads to the page of the area (SEO L3), and its button to the focused questionnaire
  const go = page.locator('.area-go a.btn').first(); await expect(go).toHaveAttribute('href', '/kaspchem/family?entry=focus&area=mortgage'); await go.click();
  const a = d.demo.families.find((f) => f.id === 'owner').answers, some = await answerAll(page, { f5: ['refi', 'consolidate'], f5home: 'owned', f5mort: 'old' }); expect(some).toBeLessThanOrEqual(4); await expect(page.locator('.fam-party h1')).toContainText('תחום אחד'); await page.locator('#on').click();
  await page.locator('[data-o="no"]').click(); await only(page, 'refi'); await expect(page.locator('[data-out]')).toHaveCount(1); await expect(page.locator('[data-in]')).toHaveCount(1); await fill(page); await expect(page.locator('#ident')).toHaveCount(0); await expect(page.locator('.consent-one')).not.toContainText('פרטי הזיהוי'); await page.locator('#c-consent').check(); await page.locator('#send').click();   // the one left can be taken out too; the other waits, dimmed
  await expect(page.locator('.fam-more')).toContainText('שאר התחומים'); await shot(page, info, '00-area-done'); await page.locator('#full').click(); await expect(page.locator('#qt')).toHaveText('מה מצבכם המשפחתי?');
  const rest = await answerAll(page, a); expect(rest).toBeGreaterThan(8); await page.locator('#on').click(); await page.locator('[data-o="no"]').click(); await expect(page.locator('[data-out="refi"]')).toHaveCount(0); await expect(page.locator('[data-out="financing"]')).toHaveCount(1);   // what was sent is not offered again
  await page.goto(base + '/kaspchem/check/quick'); await expect(page).toHaveURL(/\/kaspchem\/family$/);   // the quick check is not used any more
  await page.goto(base + '/kaspchem/station'); await expect(page.locator('#kst-quick')).toHaveCount(0); await page.locator('#kst-full').click(); await expect(page.locator('[data-e="family"]')).toBeVisible();
});

test('nothing came up: no celebration, and a way to write to a person', async ({ page }, info) => {
  await page.goto(base + '/kaspchem/family'); await answerAll(page, d.demo.families.find((f) => f.id === 'none').answers); await expect(page.locator('.fam-result')).toBeVisible(); await expect(page.locator('.fam-party')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('מזל טוב'); await expect(page.locator('.fam-ask a')).toHaveAttribute('href', 'mailto:A2682426824@gmail.com'); await noOverflow(page, 'nothing'); await shot(page, info, '02b-nothing');
});

test('a service that changed while the form was open: the family is told and sees the new details', async ({ page }) => {
  await open(page, 'kollel'); await page.locator('#on').click(); await only(page, '10'); await fill(page); await page.locator('#c-consent').check();
  await d.pg.query("UPDATE offer_settings SET share_fields = '{kids}' WHERE offer_key = '10'"); await page.locator('#send').click();
  await expect(page.locator('.formerr')).toContainText('השתנו'); await expect(page.locator('.fam-party')).toBeVisible(); await page.locator('#on').click(); await expect(page.locator('.fam-sum')).toContainText('יועברו אליו גם התשובות על');
  await d.preset('all');
});

test('the stand is filled like at home, identity details included, and keeps nothing', async ({ page }, info) => {
  // someone left a personal area open in this browser: opening the stand signs it out
  const person = (await (await page.request.get(base + '/__demo/people')).json()).families[0]; await enter(page, 'family', person.email); await page.goto(base + '/kaspchem/my'); await expect(page.locator('#out')).toBeVisible();
  const left = page.waitForResponse((r) => r.url().endsWith('/family/leave')); await page.goto(base + '/kaspchem/family?station=1'); await left; await page.goto(base + '/kaspchem/my'); await expect(page.locator('#email')).toBeVisible();
  await open(page, 'single'); await page.goto(base + '/kaspchem/family?station=1'); await page.locator('[data-e="family"]').click();
  await expect(page.locator('#qt')).toHaveText('מה מצבכם המשפחתי?');   // nothing of the one before
  await answerAll(page, d.demo.families.find((f) => f.id === 'single').answers); await page.locator('#on').click();
  await expect(page.locator('.fam-later')).toHaveCount(0); await expect(page.locator('#i-me')).toBeVisible(); await expect(page.locator('#i-me')).toHaveAttribute('autocomplete', 'off'); await expect(page.locator('.consent-one')).toContainText('פרטי הזיהוי שמסרתי כאן'); await shot(page, info, '09-stand');
  await fill(page); await page.locator('#c-consent').check(); await page.locator('#send').click(); await expect(page.locator('#e-ident')).not.toBeEmpty();   // required at the stand too
  await page.fill('#i-me', '000000018'); await page.fill('#d-me', '2020-05-04'); await page.fill('#b-me', '1985-03-02'); await page.locator('#send').click(); await expect(page.locator('.fam-done .cert')).toBeVisible(); await expect(page.locator('#end')).toBeVisible(); await expect(page.locator('a[href="/kaspchem/my"].btn')).toHaveCount(0);
  await expect(page.locator('.wz-bar a[href]')).toHaveCount(0);   // no door out of the stand, and none into a personal area
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0); expect(await page.content()).not.toContain('000000018'); await page.locator('#end').click(); await expect(page.locator('[data-e="family"]')).toBeVisible(); await expect(page.locator('#reset')).toHaveCount(0);
  // the next family at the stand: nothing of the one before, not in the page, not in the tab, not in the fields
  await page.locator('[data-e="family"]').click(); await expect(page.locator('#qt')).toHaveText('מה מצבכם המשפחתי?'); expect(await page.content()).not.toContain('000000018'); expect(await page.evaluate(() => JSON.stringify(sessionStorage) + JSON.stringify(localStorage))).not.toMatch(/000000018|e2e\d/);
  await page.goBack(); await expect(page.locator('#i-me, #f-name')).toHaveCount(0);
});

test('a service taken out stays, dimmed, and comes back with what it needs; nothing is sent when none is left', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); const sends = []; page.on('request', (r) => { if (r.url().endsWith('/family/submit')) sends.push(r); });
  await open(page, 'owner'); await page.locator('#on').click(); await page.locator('[data-o="no"]').click();
  const all = await page.locator('[data-out]').evaluateAll((b) => b.map((x) => x.dataset.out)); expect(all.length).toBeGreaterThan(1); expect(all).toContain('23');
  await page.fill('#f-name', 'נשאר'); await page.fill('#i-husband', '000000018'); await page.fill('#d-husband', '2020-05-04'); await page.fill('#b-husband', '1985-03-02'); await page.locator('#c-consent').check();
  // out: the row stays, dimmed, says so, and has a clear way back; the identity details and their line in the box go with it; the keyboard is on the way back
  await page.locator('[data-out="23"]').click(); const row = page.locator('li[data-row="23"]');
  await expect(row).toHaveClass(/off/); await expect(row).toContainText('הוסר מהפנייה'); await expect(row.locator('[data-in="23"]')).toBeVisible(); await expect(row.locator('[data-in="23"]')).toBeFocused();
  await expect(page.locator('#ident')).toHaveCount(0); await expect(page.locator('.consent-one')).not.toContainText('פרטי הזיהוי'); await expect(page.locator('#c-consent')).not.toBeChecked(); await expect(page.locator('#fam-said')).toContainText('הוסר');
  await expect(page.locator('#f-name')).toHaveValue('נשאר'); await noOverflow(page, 'a service out'); await shot(page, info, '04b-out');
  // back: the details typed before are there again, and the box asks again (its words changed)
  await page.locator('[data-in="23"]').click(); await expect(row).not.toHaveClass(/off/); await expect(page.locator('[data-out="23"]')).toBeFocused(); await expect(page.locator('#i-husband')).toHaveValue('000000018'); await expect(page.locator('#d-husband')).toHaveValue('2020-05-04'); await expect(page.locator('#b-husband')).toHaveValue('1985-03-02'); await expect(page.locator('#fam-said')).toContainText('הוחזר');
  // every one out: no way to send, and the page says why; one back and it can be sent again
  for (const k of all) await page.locator('[data-out="' + k + '"]').click();
  await expect(page.locator('.fam-sum li.off')).toHaveCount(all.length); await expect(page.locator('#send')).toBeDisabled(); await expect(page.locator('.fam-empty')).toBeVisible(); await expect(page.locator('#ident')).toHaveCount(0); await expect(page.locator('.fam-free')).toHaveCount(0);
  await page.locator('#f').evaluate((f) => f.dispatchEvent(new Event('submit', { cancelable: true }))); await page.waitForTimeout(300); expect(sends).toHaveLength(0);   // even a forced submit sends nothing
  await noOverflow(page, 'all out'); await shot(page, info, '04c-all-out');
  const back = all.filter((k) => k !== '23'); await page.locator('[data-in="' + back[0] + '"]').click(); await expect(page.locator('#send')).toBeEnabled(); await expect(page.locator('.fam-empty')).toHaveCount(0);
  // the server is told only what is still in
  for (const k of back.slice(1)) await page.locator('[data-in="' + k + '"]').click();
  const who = await fill(page); await page.locator('#c-consent').check(); const req = page.waitForRequest((r) => r.url().endsWith('/family/submit')); await page.locator('#send').click(); const body = JSON.parse((await req).postData());
  expect(body.chosen).not.toContain('23'); expect(body.identity).toBeUndefined(); expect(body.chosen.length).toBe(all.length - 1); expect(body.consentVersion).not.toContain('identity');
  await expect(page.locator('.fam-done h1')).toHaveText('הפנייה נשלחה בהצלחה!'); expect(who.email).toContain('@'); expect(errors).toEqual([]);
});

test('the dashboard: the families, a family file with its cases, and the provider screens (the owner\'s four entries, 17.12)', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + ADMIN); await page.locator('#tabs [data-t="families"]').click(); await page.locator('#subnav [data-s="families"]').click(); await page.locator('[data-fq="all"]').click();
  await expect(page.locator('[data-file]').first()).toBeVisible(); await noOverflow(page, 'families'); await shot(page, info, '10-admin-cases');
  await page.locator('[data-file]').last().click(); await expect(page.locator('h3', { hasText: 'הודעות' }).first()).toBeVisible(); await expect(page.locator('body')).not.toContainText('000000018'); await noOverflow(page, 'one case'); await shot(page, info, '11-admin-case');
  await page.locator('#tabs [data-t="providers"]').click(); await page.locator('#subnav [data-s="offers"]').click(); await expect(page.locator('form[data-o]')).toHaveCount(d.content.offers.length); await noOverflow(page, 'offers'); await shot(page, info, '12-admin-offers');
  await page.locator('#subnav [data-s="portals"]').click(); await expect(page.locator('[data-inv]')).toHaveCount(5); await noOverflow(page, 'portals'); expect(errors).toEqual([]);
});

test('the price list: the owner changes a price without code, and the family sees it at once', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + ADMIN + '#prices'); await expect(page.locator('[data-price]')).toHaveCount(25); await expect(page.locator('#subnav')).not.toContainText('תמחור'); await noOverflow(page, 'prices'); await shot(page, info, '14-admin-prices');
  await page.locator('[data-price="s10-p2"]').click(); await expect(page.locator('#pdlg')).toBeVisible(); await noOverflow(page, 'one price'); await shot(page, info, '15-admin-price');
  await page.locator('#pform [name=price]').fill(''); await page.locator('#pform .btn').first().click(); await expect(page.locator('#perr')).toContainText('המחיר בשקלים');
  await page.locator('#pform [name=price]').fill('1234'); await expect(page.locator('#pshow')).toContainText('1,234 ₪'); await page.locator('#pform [name=terms_text]').fill('תנאי לדוגמה'); await page.locator('#pform .btn').first().click();
  await expect(page.locator('#pdlg')).toHaveCount(0); await expect(page.locator('tr', { has: page.locator('[data-price="s10-p2"]') })).toContainText('1,234 ₪');
  await page.goto(base + '/review#sample'); const row = page.locator('.fam-sum li', { has: page.locator('[data-out="10"]') }); await expect(row).toContainText('1,234 ₪'); await expect(row).toContainText('תנאי לדוגמה'); await noOverflow(page, 'sample form');
  await page.goto(base + '/review#prices'); await expect(page.locator('.rv-prices article')).toHaveCount(25); await noOverflow(page, 'price review'); expect(errors).toEqual([]);
});

test('the owners correct: wording, removal, a drawing, an added answer, a remark; it is saved, shown in the questionnaire and exported', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '/review#questions'); const card = (id) => page.locator('[data-card="q.' + id + '"]'), saved = () => expect(page.locator('#stat')).toContainText('הכול נשמר');
  await card('spouse').locator('h3 [data-edit]').click(); await page.locator('.rv-edit').fill('נוסח חדש לשאלה הראשונה'); await page.keyboard.press('Enter'); await expect(card('spouse').locator('.rv-was').first()).toContainText('היה: מה מצבכם המשפחתי?');
  await card('spouse').locator('li').first().locator('.rv-val').click(); await page.locator('.rv-edit').fill('נשואים ב״ה'); await card('spouse').locator('[data-ok]').click();   // another button keeps what was being written
  await expect(card('spouse').locator('li').first()).toContainText('נשואים ב״ה'); await expect(card('spouse').locator('[data-ok]')).toHaveAttribute('aria-pressed', 'true');
  await card('home').locator('li', { hasText: 'אין לנו דירה' }).locator('[data-remove]').click(); await card('home').locator('[data-icon]').first().click(); await page.locator('#pick [data-k="star"]').click();
  await card('home').locator('[data-add]').click(); await page.locator('#pick textarea').fill('אצל ההורים'); await page.locator('#pick button[value=ok]').click(); await expect(card('home').locator('li.added')).toContainText('אצל ההורים');
  await card('home').locator('.rv-note').fill('לדבר על זה עם אבא'); await card('kids').locator('[data-remove="q.kids"]').click(); await expect(card('kids').locator('.rv-lost')).toContainText('חיסכון לכל ילד'); await saved();
  await noOverflow(page, 'editing'); await shot(page, info, '14-editing');
  await page.reload(); await expect(card('spouse').locator('h3')).toContainText('נוסח חדש לשאלה הראשונה'); await expect(card('home').locator('.rv-note')).toHaveValue('לדבר על זה עם אבא');
  await page.goto(base + '/kaspchem/family?entry=family'); await expect(page.locator('#qt')).toHaveText('נוסח חדש לשאלה הראשונה'); await expect(page.locator('.opt').first()).toContainText('נשואים ב״ה');
  await open(page, 'owner'); await page.locator('#on').click(); await page.locator('[data-o="no"]').click(); await expect(page.locator('[data-out="10"]')).toHaveCount(0); await expect(page.locator('[data-out="refi"]')).toHaveCount(1);
  await page.goto(base + '/review#changes'); await expect(page.locator('#app')).toContainText('להסרה (2)'); await page.locator('[data-export]').click(); await expect(page.locator('#exported')).toContainText('הקובץ מוכן'); await noOverflow(page, 'changes'); await shot(page, info, '15-changes');
  const files = fs.readdirSync(notesDir), doc = fs.readFileSync(path.join(notesDir, files.find((f) => /^family-corrections-.*html$/.test(f))), 'utf8'), data = JSON.parse(fs.readFileSync(path.join(notesDir, files.find((f) => /^family-corrections-.*json$/.test(f))), 'utf8'));
  for (const t of ['נוסח חדש לשאלה הראשונה', 'מה מצבכם המשפחתי?', 'אצל ההורים', 'לדבר על זה עם אבא', 'אין לנו דירה']) expect(doc).toContain(t); expect(data.changes.filter((c) => c.kind === 'edit')).toHaveLength(2);
  await page.goto(page.url().split('#')[0]); const other = await page.request.post(base + '/__demo/notes', { headers: { 'x-kaspchem': '1' }, data: { notes: {}, rev: 0 } }); expect(other.status()).toBe(409);   // an older window cannot wipe it
  await page.goto(base + '/review#questions'); await card('spouse').locator('h3 [data-undo]').click(); await expect(card('spouse').locator('h3')).toContainText('מה מצבכם המשפחתי?'); await saved();
  const now = await (await page.request.get(base + '/__demo/notes')).json(); await page.request.post(base + '/__demo/notes', { headers: { 'x-kaspchem': '1' }, data: { notes: {}, rev: now.rev } }); expect(errors).toEqual([]);
});

test('the review page shows every question, answer and service', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '/review#questions'); const total = d.content.questions.length + d.content.intake.length;
  await expect(page.locator('article[id^="q-"]')).toHaveCount(total); const answers = [...d.content.questions, ...d.content.intake].reduce((s, q) => s + (q.type === 'count' ? 0 : q.options.length), 0);
  await expect(page.locator('.rv-opts li')).toHaveCount(answers); await expect(page.locator('.rv-opts li svg')).toHaveCount(answers); await expect(page.locator('.rv-pen')).toHaveCount(answers + total + d.content.questions.concat(d.content.intake).filter((q) => q.help).length); await noOverflow(page, 'review'); await shot(page, info, '13-review');
  for (const t of ['start', 'prices', 'walks', 'offers', 'cert', 'mail', 'areas', 'changes']) { await page.goto(base + '/review#' + t); await expect(page.locator('#app h1')).toBeVisible(); await noOverflow(page, t); }
  expect(errors).toEqual([]);
});

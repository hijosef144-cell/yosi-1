'use strict';
// Saving a questionnaire and the three ways on from the results, in a real browser (the owner's decisions s-1 to s-17): sign in from inside the questionnaire, save while filling, go on from the personal area,
// "finish and sign out", the approved red-and-gold window with its three ways, the results-only mail, and the dashboard's "questionnaires in progress". Mail only to the demo sink. Skipped without the private wording.
const { test, expect } = require('@playwright/test');
const path = require('path'), fs = require('fs'), os = require('os');
const { startFamilyDemo, privateDir } = require('../family-demo-server');
test.skip(!privateDir(), 'the private wording is not in this checkout');
test.describe.configure({ mode: 'serial' });

let d, base, n = 0;
test.beforeAll(async () => { process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: fs.mkdtempSync(path.join(os.tmpdir(), 'fam-save-e2e-')) }); base = 'http://localhost:' + d.server.address().port; });
test.afterAll(async () => { if (d) await d.close(); });
const ADMIN = '/admin/kaspchem/?test=yosi@example.test|admin';
const APPROVED = ['רגע לפני שאתם מוותרים על שלכם...', 'כבר עשיתם את הצעד הראשון וגיליתם מה אתם יכולים להרוויח (או להפסיד).', 'אם תבחרו לקבל את התוצאות במייל בלבד, תקבלו סיכום של הבדיקה שביצעתם, אך לא תישלח פנייה לנותני השירות ולא יישמר השאלון להמשך.', 'כשתרצו להתקדם ולקבל שירות, תצטרכו לבצע את הבדיקה מחדש.', 'אם אתם ממהרים, תוכלו לשמור את השאלון באזור האישי ולהמשיך בדיוק מהמקום שבו עצרתם.', 'אם לא עכשיו, אז אימתי?', 'אל תוותרו על מה שעשוי להגיע לכם.'];

async function noOverflow(page, what) { await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: what + ': no sideways scroll', timeout: 3000 }).toBeLessThanOrEqual(0); }
async function atForm(page, family) {   // a family that already answered, on the services screen (the form)
  await page.goto(base + '/kaspchem/family'); const a = d.demo.families.find((f) => f.id === family).answers;
  await page.evaluate((s) => { sessionStorage.clear(); sessionStorage.setItem('kaspchem:family', JSON.stringify(s)); }, { a, entry: 'family', areas: null, stage: 'form', met: true, off: [], sent: [], intake: { credit: 'no' }, step: 0 });
  await page.reload(); await expect(page.locator('.fam-form')).toBeVisible();
}
async function lastCode(page, email, subject) {
  await expect.poll(async () => (await (await page.request.get(base + '/__demo/mail')).json()).mail.filter((m) => m.to === email && subject.test(m.subject)).length).toBeGreaterThan(0);
  const m = (await (await page.request.get(base + '/__demo/mail')).json()).mail.filter((x) => x.to === email && subject.test(x.subject)).pop(); return /\d{6}/.exec(m.text)[0];
}
async function codeIn(page, email, subject) { await page.fill('#fs-email', email); await page.locator('#fs-send').click(); await expect(page.locator('#fs-code')).toBeVisible(); await page.fill('#fs-code', await lastCode(page, email, subject)); await page.locator('#fs-ok').click(); }

test('not signed in: the approved window word for word, three ways, kept focus, Esc; the link to sign in and save', async ({ page }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await atForm(page, 'owner');
  await expect(page.locator('#fs-in')).toHaveText('רוצים לעצור ולהמשיך אחר כך? שמרו את השאלון באזור האישי');
  await page.locator('#fs-only').click();
  const dlg = page.locator('.fs-paths'); await expect(dlg).toBeVisible(); await expect(dlg).toHaveAttribute('role', 'dialog'); await expect(dlg).toHaveAttribute('aria-modal', 'true');
  for (const line of APPROVED) await expect(dlg).toContainText(line);
  await expect(page.locator('#fs-go')).toHaveText('אני רוצה להתקדם ולקבל עזרה'); await expect(page.locator('#fs-keep')).toHaveText('אני ממהר... אני רוצה לשמור את השאלון באזור האישי שלי'); await expect(page.locator('#fs-mail')).toHaveText('שלחו לי את התוצאות בלבד ומחקו את השאלון');
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement.closest('.fs-dlg'))).toBe(true);   // the focus stays inside the window
  await noOverflow(page, 'the window'); await page.keyboard.press('Escape'); await expect(dlg).toHaveCount(0);
  await page.locator('#fs-only').click(); await page.locator('#fs-go').click(); await expect(page.locator('.fs-paths')).toHaveCount(0); await expect(page.locator('#f-name')).toBeFocused();
  expect(errors).toEqual([]);
});

test('the bar to save never takes a column of the stage: the question, mazal tov and the form stay in the middle, prices never cover the services (the owner, 17.12)', async ({ page }) => {
  const look = () => page.evaluate(() => { const app = document.getElementById('app').getBoundingClientRect(), bar = document.getElementById('fam-save');
    const cover = [...document.querySelectorAll('.fam-sum li')].some((li) => { const p = li.querySelector('.fam-price'); if (!p) return false; const pb = p.getBoundingClientRect();
      return [...li.children].some((c) => c !== p && !c.contains(p) && !p.contains(c) && (() => { const cb = c.getBoundingClientRect(); return cb.width > 0 && !(cb.right <= pb.left + 1 || cb.left >= pb.right - 1 || cb.bottom <= pb.top + 1 || cb.top >= pb.bottom - 1); })()); });
    return { inStage: !!(bar && bar.parentNode.classList.contains('wz-stage')), above: !!bar && bar.getBoundingClientRect().bottom <= app.top, off: Math.abs(app.left + app.width / 2 - innerWidth / 2), cover }; });
  const a = d.demo.families.find((f) => f.id === 'owner').answers;
  for (const s of [null, { a, entry: 'family', areas: null, stage: 'found', chosen: [], intake: {}, step: 0 }, { a, entry: 'family', areas: null, stage: 'form', met: true, off: [], sent: [], intake: { credit: 'no' }, step: 0 }]) {
    await page.goto(base + '/kaspchem/family'); await page.evaluate((x) => { sessionStorage.clear(); if (x) sessionStorage.setItem('kaspchem:family', JSON.stringify(x)); }, s); await page.reload();
    await expect(page.locator('#fs-in')).toBeVisible(); const g = await look();
    expect(g, JSON.stringify(s && s.stage)).toEqual({ inStage: false, above: true, off: expect.any(Number), cover: false }); expect(g.off).toBeLessThan(2);
  }
});

test('leaving is free: the window at most once a visit when the pointer leaves upwards (computers only), and before a link of ours; it never blocks', async ({ page }, info) => {
  await atForm(page, 'owner');
  const out = () => page.evaluate(() => document.dispatchEvent(new MouseEvent('mouseout', { clientY: -2, relatedTarget: null, bubbles: true })));
  await out();
  if (info.project.name.startsWith('mobile')) { await expect(page.locator('.fs-paths')).toHaveCount(0); return; }   // no faked exit intent on a phone
  await expect(page.locator('.fs-paths')).toBeVisible(); await page.keyboard.press('Escape'); await out(); await expect(page.locator('.fs-paths')).toHaveCount(0);   // once a visit
  await page.evaluate(() => sessionStorage.removeItem('kaspchem:exit-shown'));
  const link = page.locator('a[href="/kaspchem"]').first();
  if (await link.count()) { await link.click(); await expect(page.locator('.fs-paths')).toBeVisible(); await page.locator('.fs-x').click(); await expect(page).toHaveURL(/\/kaspchem$/); }   // closing goes on to where the link led
});

test('results only, not signed in: a code proves the address, the summary arrives, the tab is cleared, nothing is sent to anyone else', async ({ page }) => {
  await atForm(page, 'owner'); const email = 'save-e2e-res' + (++n) + '@example.test';
  await page.locator('#fs-only').click(); await page.locator('#fs-mail').click(); await expect(page.locator('.fs-res h2')).toHaveText('לאן לשלוח את הסיכום?');
  await codeIn(page, email, /קוד לאימות הכתובת/);
  await expect(page.locator('.fam-done h1')).toHaveText('הסיכום נשלח'); await expect(page.locator('.fam-done')).toContainText('השאלון נמחק מהמכשיר הזה');
  expect(await page.evaluate(() => sessionStorage.getItem('kaspchem:family'))).toBeNull();
  const mail = (await (await page.request.get(base + '/__demo/mail')).json()).mail.filter((m) => m.to === email && /סיכום הבדיקה/.test(m.subject)); expect(mail.length).toBe(1);
  expect(mail[0].text).toContain('לא נשלחה פנייה לאף נותן שירות'); for (const p of d.demo.providers) expect(mail[0].text).not.toContain(p.name);
});

test('signing in from the questionnaire saves it; it goes on from the personal area on another tab; "finish and sign out" ends it and keeps the draft; the dashboard reads it', async ({ page, context }) => {
  await atForm(page, 'single'); const email = 'save-e2e-in' + (++n) + '@example.test';
  await page.locator('#fs-in').click(); await expect(page.locator('.fs-in-dlg h2')).toHaveText('כניסה לאזור האישי');
  await codeIn(page, email, /קוד הכניסה/);
  await expect(page.locator('.fs-state')).toHaveText('נשמר באזור האישי ✓', { timeout: 8000 }); await expect(page.locator('#fs-consent')).not.toBeChecked(); await expect(page.locator('.fs-note[role="status"]')).toContainText('צוות כספכם המורשה יכול לעיין');
  // the signed-in window says the questionnaire stays (draft n-2)
  await page.locator('#fs-only').click(); await expect(page.locator('.fs-paths')).toContainText('השאלון שלכם שמור באזור האישי ויישאר שם'); await expect(page.locator('#fs-mail')).toHaveText('שלחו לי את התוצאות בלבד'); await page.keyboard.press('Escape');
  // the personal area, in another tab: the saved questionnaire, and going on from it
  const p2 = await context.newPage(); await p2.goto(base + '/kaspchem/my');
  await expect(p2.locator('.pa-drafts')).toContainText('שאלונים שלא הושלמו'); await p2.locator('.pa-drafts a', { hasText: 'להמשיך' }).click();
  await expect(p2.locator('.fam-form')).toBeVisible(); await expect(p2.locator('.fs-state')).toBeVisible();
  // the dashboard: the questionnaire in progress, as words, and the look is recorded
  const p3 = await context.newPage(); await p3.goto(base + ADMIN); await p3.locator('#tabs [data-t="families"]').click(); await p3.locator('#subnav [data-s="drafts"]').click();
  await expect(p3.locator('[data-d]').first()).toContainText(email); await p3.locator('[data-d]').first().click(); await expect(p3.locator('.qa').first()).toBeVisible();
  // finish and sign out: back to the start, this tab keeps nothing, the draft stays on the server
  await page.locator('#fs-out').click(); await expect(page).toHaveURL(/\/kaspchem\/family$/);
  await page.waitForLoadState('load'); await expect(page.locator('#app h1, #app [data-q]').first()).toBeVisible();
  const kept = await page.evaluate(() => ({ draft: sessionStorage.getItem('kaspchem:draft'), a: (JSON.parse(sessionStorage.getItem('kaspchem:family') || '{}').a) || {} }));
  expect(kept.draft).toBeNull(); expect(Object.keys(kept.a)).toEqual([]);   // a fresh start: no answer of the family that left stays in this tab
  const r = await page.request.get(base + '/api/kaspchem/family/my/drafts'); expect(r.status()).toBe(401);
  const left = (await d.pg.query("SELECT count(*)::int n FROM family_drafts f JOIN portal_accounts a ON a.id = f.account_id WHERE a.email = $1 AND f.status = 'open'", [email])).rows[0].n; expect(left).toBe(1);
});

test('a shared computer: after "sign out" on another page, the back button never shows the personal area with the family\'s details (the owner, 17.12)', async ({ page }) => {
  const email = 'shared-' + Date.now() + '@example.test';
  await page.goto(base + '/kaspchem/my'); await page.fill('#email', email); await page.locator('button[type=submit]').click(); await expect(page.locator('#code')).toBeVisible();
  await page.fill('#code', await lastCode(page, email, /קוד/)); await page.locator('button[type=submit]').click(); await expect(page.locator('.my-who')).toHaveText(email);   // the personal area after the acceptance round (17.12): the address in the bar above
  await page.goto(base + '/kaspchem'); await page.evaluate(() => fetch('/api/kaspchem/family/leave', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1' }, body: JSON.stringify({ role: 'family' }) }));
  await page.goBack(); await expect(page.locator('#email')).toBeVisible(); await expect(page.locator('body')).not.toContainText(email); await expect(page.locator('.my-shell, #all-out')).toHaveCount(0);
});

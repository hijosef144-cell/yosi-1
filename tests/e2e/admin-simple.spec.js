const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { openScreen } = require('./admin-nav');
// The simple administration (issues 22 and 23) in a real browser, at all four widths. Local test server only: in-memory database, invented data, no Google and no mail.

const ADMIN_H = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1' };
const AS_ADMIN = '/admin/kaspchem/?test=' + encodeURIComponent('yosi@example.test|admin');
const shot = async (page, ti, n) => { fs.mkdirSync('tests/shots', { recursive: true }); await page.screenshot({ path: `tests/shots/${ti.project.name}-simple-${n}.png`, fullPage: true }); };
// the page itself never scrolls sideways (the menu strip may scroll inside itself on a phone, by design), and nothing inside the open request sticks out
const fits = async (page, where) => expect(await page.evaluate(() => {
  const vw = document.documentElement.clientWidth, out = [];
  if (document.documentElement.scrollWidth > vw + 1) out.push('the page scrolls sideways');
  for (const e of document.querySelectorAll('.drawer *, #subnav *, .safety *, .todo *, .chips *')) { if (e.closest('.scroll')) continue; const r = e.getBoundingClientRect(); if (r.width && (r.right > vw + 2.5 || r.left < -2.5)) out.push(e.tagName + '.' + e.className); }
  return out;
}), where).toEqual([]);
let seq = 0;
async function lead(request, ti, name) {
  const phone = '0537' + String(['mobile-360', 'mobile-390', 'tablet-768', 'desktop-1440'].indexOf(ti.project.name)) + String(Date.now() % 10000).padStart(4, '0') + String(seq++ % 10);
  const r = await request.post('/api/kaspchem/lead', { data: { topic: 'household', answers: { bills: 'old', subs: 'no', homeins: 'yes', mobile: 'no' }, name, phone, email: 'family@example.test', consentContact: true } });
  expect(r.ok(), await r.text()).toBe(true);
}

test('sign-in is one Google button and nothing else: no e-mail field, no password field, no reset', async ({ page }, ti) => {
  await page.goto('/admin/kaspchem/');
  const g = page.locator('#glogin');
  await expect(g).toBeVisible(); await expect(g).toContainText('כניסה באמצעות Google'); await expect(g).toHaveAttribute('href', '/api/kaspchem/auth/google/start');
  await expect(page.locator('#view input, #view form, #view button')).toHaveCount(0);
  await expect(page.locator('#tabs')).toBeHidden(); await expect(page.locator('#subnav')).toBeHidden();
  await fits(page, 'sign-in'); await shot(page, ti, 'signin');
});

test('a refused Google account is told so in plain words, and the note leaves the address bar; an unknown note shows nothing of itself', async ({ page }) => {
  await page.goto('/admin/kaspchem/?login=forbidden');
  await expect(page.locator('#gerr')).toContainText('לחשבון Google הזה אין הרשאה'); await expect(page).toHaveURL(/\/admin\/kaspchem\/(index\.html)?$/);
  await page.goto('/admin/kaspchem/?login=' + encodeURIComponent('<img src=x onerror=alert(1)>'));
  await expect(page.locator('#gerr')).toHaveText(''); await expect(page.locator('#view img')).toHaveCount(0);
});

test('whatever of Google\'s way back reaches the page leaves the address bar, and a successful return says nothing', async ({ page }) => {
  await page.goto('/admin/kaspchem/?login=ok&code=4%2F0Aexample&state=abc&iss=https%3A%2F%2Faccounts.google.com&scope=openid+email&authuser=0&prompt=consent');
  await expect(page.locator('#glogin')).toBeVisible(); await expect(page.locator('#gerr')).toHaveText('');
  await expect(page).toHaveURL(/\/admin\/kaspchem\/(index\.html)?$/);
});

test('five areas, developer tools kept apart, and a request handled as one path, at this width', async ({ page, request }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const family = 'משפחת ניסוי ' + ti.project.name;
  await lead(request, ti, family);
  await page.goto(AS_ADMIN);
  await expect(page.locator('#view h1')).toHaveText('מרכז השליטה');
  await expect(page.locator('#tabs button')).toHaveText(['מרכז השליטה', 'משפחות', 'נותני שירות', 'ניהול המערכת', 'יציאה']);   // the owner's four entries (17.12)
  await expect(page.locator('#s-gate')).toContainText('קבלת פניות מהציבור'); await expect(page.locator('#s-send')).toContainText('שליחה אוטומטית לנותני שירות');
  await expect(page.locator('.todo li').first()).toBeVisible();
  await fits(page, 'overview'); await shot(page, ti, 'overview');

  await page.locator('button.stat[data-chip="new"]').click();
  await expect(page.locator('#view h1')).toHaveText('פניות'); await expect(page.locator('.chips [data-chip="new"]')).toHaveAttribute('aria-pressed', 'true');
  const row = page.locator('tr.click', { hasText: family }).first();
  await expect(row).toContainText('לחזור למשפחה');
  await page.locator('.chips [data-chip="closed"]').click(); await expect(page.locator('tr.click', { hasText: family })).toHaveCount(0);
  await page.locator('.chips [data-chip="all"]').click(); await expect(row).toBeVisible();
  await fits(page, 'requests'); await shot(page, ti, 'requests');

  await row.focus(); await page.keyboard.press('Enter');
  const dr = page.locator('.drawer');
  await expect(dr.locator('ol.tpath > li')).toHaveCount(5); await expect(dr.locator('li[aria-current="step"]')).toHaveCount(1); await expect(dr.locator('li[aria-current="step"]')).toContainText('קשר עם המשפחה');
  await expect(dr.locator('#dmore')).not.toHaveAttribute('open', ''); await expect(dr.locator('#aexp')).toBeHidden();
  await expect(dr.locator('#x')).toBeFocused();
  await fits(page, 'one request'); await shot(page, ti, 'request');
  await page.keyboard.press('Escape'); await expect(dr).toHaveCount(0);

  for (const [key, heading] of [['referrals', 'הפניות לספקים'], ['catalog', null], ['pricing', 'תמחור'], ['live', 'מה פעיל'], ['impact', 'השפעה'], ['money', 'כסף והכנסות'], ['activity', 'פעילות אחרונה'], ['settings', 'הגדרות'], ['advanced', 'כלים מתקדמים']]) {
    await openScreen(page, key);
    if (heading) await expect(page.locator('#view h1').first(), key).toHaveText(heading); else await expect(page.locator('#view h1').first()).toBeVisible();
    await page.waitForLoadState('networkidle'); await fits(page, key);
    if (['settings', 'advanced', 'referrals', 'activity'].includes(key)) await shot(page, ti, key);
  }
  await expect(page.locator('#view button.tool')).toHaveCount(6);
  await expect(page.locator('#subnav button')).toHaveText(['חזרה להגדרות']);
  await openScreen(page, 'forms'); await expect(page.locator('#subnav button')).toHaveText(['חזרה לכלים מתקדמים']);
  expect(errors).toEqual([]);
});

test('1.1 item 5: the overview says how things stand and what the public sees; the system screen, the stand and the bottom menu on a phone', async ({ page, request }, ti) => {
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await lead(request, ti, 'משפחת סקירה ' + ti.project.name);
  await page.goto(AS_ADMIN);
  await expect(page.locator('.safety > div')).toHaveCount(4);
  for (const id of ['#s-gate', '#s-send', '#s-deep', '#s-mail']) await expect(page.locator(id + ' .pill')).not.toHaveText('לא ידוע');
  await expect(page.locator('.grid .stat span')).toHaveText(['חדשות', 'בטיפול', 'אצל נותן שירות', 'הושלמו החודש']);
  await expect(page.locator('#s-public li')).toHaveCount(6);
  const phone = page.viewportSize().width <= 700;
  const box = await page.locator('#tabs').boundingBox();
  if (phone) { expect(Math.round(box.y + box.height)).toBe(page.viewportSize().height); expect(box.width).toBeGreaterThan(page.viewportSize().width - 2); }
  else expect(box.y).toBeLessThan(120);
  await fits(page, 'overview'); await shot(page, ti, 'overview');
  await page.locator('.grid [data-chip="done"]').click();
  await expect(page.locator('#fs')).toHaveValue('done');

  await openScreen(page, 'requests');
  await expect(page.locator('#fp option').nth(1)).toHaveText('בלי נותן שירות');
  await page.locator('#fs').selectOption(''); await page.locator('#fp').selectOption('none'); await page.locator('#fgo').click();
  await expect(page.locator('tr.click', { hasText: 'משפחת סקירה ' + ti.project.name }).first()).toContainText('מהיום');
  await page.locator('#fp').selectOption(''); await page.locator('#fgo').click();

  await openScreen(page, 'money'); await expect(page.locator('#weekly tbody tr')).toHaveCount(12); await fits(page, 'money'); await shot(page, ti, 'money');

  await openScreen(page, 'settings'); await page.locator('#view button[data-go="system"]').click();
  await expect(page.locator('#view h1')).toHaveText('מצב המערכת'); await expect(page.locator('#subnav button')).toHaveText(['חזרה להגדרות']);
  await expect(page.locator('[data-flag]')).toHaveCount(19);
  expect((await page.locator('[data-flag] .pill').allTextContents()).every((x) => ['כן', 'לא', 'לא ידוע'].includes(x))).toBe(true);
  await fits(page, 'system'); await shot(page, ti, 'system');

  await openScreen(page, 'settings'); await page.locator('#view button[data-go="station"]').click();
  await expect(page.locator('#st-open')).toHaveAttribute('href', '/kaspchem/station');
  await expect(page.locator('#st-guide')).toContainText('סיום ומחיקה'); await expect(page.locator('#st-guide')).toContainText('הסתר מסך');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#st-guide')).toBeVisible(); await expect(page.locator('header.top')).toBeHidden(); await expect(page.locator('#st-open')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await fits(page, 'station'); await shot(page, ti, 'station');
  expect(errors).toEqual([]);
});

test('opening the public gate still asks for an explicit confirmation, and "cancel" changes nothing', async ({ page, request }, ti) => {
  test.skip(ti.project.name !== 'desktop-1440', 'the behaviour does not depend on the width');
  const set = (value) => request.put('/api/kaspchem/admin/settings', { headers: ADMIN_H, data: { key: 'public.legal_approved', value } });
  expect((await set(false)).ok()).toBe(true);
  try {
    await page.goto(AS_ADMIN); await openScreen(page, 'settings');
    await expect(page.locator('#set-gate')).toHaveText('סגורה');
    await page.locator('#la').click();   // asked once more beside the switch, in words (defect 4: no browser dialog), and "cancel" leaves it closed
    await expect(page.locator('#la-ok')).toBeVisible(); await page.locator('#la-ok [data-no]').click();
    await expect(page.locator('#la')).not.toBeChecked(); await expect(page.locator('#set-gate')).toHaveText('סגורה');
    const cfg = await (await request.get('/api/kaspchem/config')).json(); expect(cfg.settings.legal_approved).not.toBe(true);
  } finally { expect((await set(true)).ok()).toBe(true); }   // the local test server's pilot state
});

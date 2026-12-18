// The home page's small handler for Netlify Identity links (invite, password reset, confirmation, e-mail change): it must send those links to the content
// administration (/admin/, the only part that still signs in with Netlify Identity) and must do NOTHING for any other visit. The home page is requested as /index.html (the dev server has no directory index).
const { test, expect } = require('@playwright/test');
const fs = require('fs');

const TYPES = ['invite', 'recovery', 'confirmation', 'email_change'];
// the content administration loads its widget and editor from outside: nothing leaves the machine here
test.beforeEach(async ({ page }) => { await page.route(/identity.netlify.com|unpkg.com/, (route) => route.abort()); });

for (const [where, name] of [['/index.html', 'the home page'], ['/kaspchem/index.html', 'the Kaspchem landing page (the home page of kaspchem.com)']]) {
  for (const type of TYPES) {
    test(`a ${type} link on ${name} goes to the content administration with the token kept`, async ({ page }) => {
      const hash = '#' + type + '_token=FAKEFAKEFAKE0123456789';
      await page.goto(where + hash, { waitUntil: 'domcontentloaded' });
      await page.waitForURL((u) => u.pathname === '/admin/', { timeout: 10000 });
      expect(new URL(page.url()).hash).toBe(hash);
      await expect(page).toHaveTitle(/ממשק ניהול תוכן/);
    });
  }
}

test('the Kaspchem landing page without a token stays where it is', async ({ page }) => {
  await page.goto('/kaspchem/index.html#main'); await page.waitForTimeout(800);
  expect(new URL(page.url()).pathname).toBe('/kaspchem/index.html');
});

test('an old invite or reset link opened on the Kaspchem dashboard shows only the Google button and breaks nothing', async ({ page }) => {
  const errors = []; page.on('pageerror', (x) => errors.push(x.message));
  for (const hash of ['#invite_token=FAKEFAKEFAKE0123456789', '#recovery_token=FAKEFAKEFAKE0123456789']) {
    await page.goto('/admin/kaspchem/' + hash);
    await expect(page.locator('#glogin')).toBeVisible();
    await expect(page.locator('input')).toHaveCount(0);
  }
  expect(errors, 'no uncaught error on the dashboard page').toEqual([]);
});

for (const hash of ['', '#', '#contact', '#faq', '#access_token=abc', '#recovery', '#recovery_token', '#xinvite_token=abc', '#error=access_denied', '#calculators']) {
  test(`no redirect for the ordinary hash "${hash || '(none)'}": the home page stays where it is`, async ({ page }) => {
    await page.goto('/index.html' + hash, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    expect(new URL(page.url()).pathname).toBe('/index.html');
    // the home page's own scripts may set a hash such as #home; the point is that it was not sent anywhere
    await expect(page).toHaveTitle(/מצפן כלכלי/);
  });
}

test('the home page file carries exactly one handler, no temporary redirect, and no entry card; its only links to Kaspchem are the two approved lines (owner, 15.12-16.12, SEO-2 / ה7)', async () => {
  const home = fs.readFileSync('index.html', 'utf8');
  expect((home.match(/kc-identity-shim/g) || []).length).toBe(1);
  expect(home).not.toContain('kc-invite-redirect');
  expect([...home.matchAll(/href="([^"]*kaspchem[^"]*)"/gi)].map((m) => m[1])).toEqual(['https://kaspchem.com/kaspchem/about', 'https://kaspchem.com/']);
  expect(home).not.toContain('kc-cta');
  // the handler is the first script of the page, so it runs before anything else can touch the address
  expect(home.indexOf('kc-identity-shim')).toBeLessThan(home.indexOf('<meta charset'));
});

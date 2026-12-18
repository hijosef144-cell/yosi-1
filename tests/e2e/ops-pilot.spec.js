const { test, expect } = require('@playwright/test');
const { openScreen } = require('./admin-nav');
// 2.12 (owner brief): in the browser, on the local test server (in-memory database, invented data):
//   the admin: "cancelled" / "not relevant" need a written reason; the reason shows with the request and the list shows the new status
const ADMIN_H = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1' };
const AS_ADMIN = '/admin/kaspchem/?test=' + encodeURIComponent('yosi@example.test|admin');

test.beforeEach(({}, ti) => { test.skip(!/desktop-1440|mobile-390/.test(ti.project.name), 'one desktop and one phone width'); });

test('admin: a request is cancelled or marked not relevant only with a written reason, and the reason stays with it', async ({ page, request }, ti) => {
  const phone = ti.project.name === 'mobile-390' ? '052-777 1001' : '052-777 1002';
  const lead = await request.post('/api/kaspchem/lead', { data: { topic: 'mortgage', answers: { has: 'yes', when: 'old', reviewed: 'no', know: 'yes' }, name: 'משפחת סגירה ' + ti.project.name, phone, email: 'close@example.test', consentContact: true } });
  expect(lead.ok(), await lead.text()).toBe(true);
  await page.goto(AS_ADMIN);
  await expect(page.getByRole('heading', { name: 'מרכז השליטה' })).toBeVisible();   // the application is up (a click before that can be lost)
  await openScreen(page, 'requests');
  await page.locator('tr.click', { hasText: 'משפחת סגירה ' + ti.project.name }).first().click();
  const dr = page.locator('.drawer');
  await expect(dr.locator('#dreasonw')).toBeHidden();
  await dr.locator('#ds').selectOption('cancelled');
  await expect(dr.locator('#dreasonw')).toBeVisible();
  await dr.locator('#dsave').click();   // no reason: refused on the screen, nothing is saved
  await expect(page.locator('#toast')).toHaveText('יש לכתוב סיבה');
  await dr.locator('#dreason').fill('לא ענו לטלפון');
  await dr.locator('#dsave').click();
  await expect(page.locator('.drawer .note-i', { hasText: 'סגירה (בוטל): לא ענו לטלפון' })).toBeVisible();
  await expect(page.locator('.drawer #ds')).toHaveValue('cancelled');
  await expect(page.locator('.drawer #dreason')).toHaveValue('לא ענו לטלפון');
  await page.locator('.drawer #x').click();
  await expect(page.locator('tr.click', { hasText: 'משפחת סגירה ' + ti.project.name }).first()).toContainText('בוטל');
});

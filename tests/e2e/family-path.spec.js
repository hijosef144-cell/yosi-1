const { test, expect } = require('@playwright/test');
const { openScreen } = require('./admin-nav');
// ONE FAMILY, END TO END (owner's brief of 1.12: "a family enters, checks, gets a useful explanation, chooses an action and asks for a professional; we receive the
// request, pass it to a provider and follow it"). Local test server only (in-memory database, invented data); the lead gate is open there as in a pilot.
//   setup (as an administrator, through the admin API): a service in "מסים והחזרים", one approved public price with a number and one approved "after assessment"
//   family: home page -> the tax check -> five answers -> findings with next steps and official links -> the professional option with both prices -> the request form
//   admin: the request is in the list with the family's answers and consent -> assigned to the service and a provider, status "נוצר קשר" -> saved
//   closed gate: with public.legal_approved off the result screen is the self-help screen only (no professional option, no form)
const ADMIN_H = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1' };
const AS_ADMIN = '/admin/kaspchem/?test=' + encodeURIComponent('yosi@example.test|admin');

test.beforeEach(({}, ti) => { test.skip(!/desktop-1440|mobile-390/.test(ti.project.name), 'one desktop and one phone width'); });

async function pick(page, label) {
  const prev = await page.locator('.q h1').first().textContent();
  await page.getByRole('radio', typeof label === 'string' ? { name: label, exact: true } : { name: label }).first().click();
  await page.waitForFunction((p) => { const h = document.querySelector('.q h1'); return !h || h.textContent !== p; }, prev);
}
async function runTaxCheck(page) {
  // after SEO L3 the page of the areas leads to the pages of the areas; the check itself still lives at its own address, and this test is about the check, so it goes there
  await page.goto('/kaspchem/check/tax-refunds');
  await expect(page).toHaveURL(/\/kaspchem\/check\/tax-refunds/);
  await pick(page, 'שכיר/ה חלק מהשנה (גם בשילוב עם לימוד)');
  await pick(page, 'יותר ממעסיק אחד באותה שנה');
  await pick(page, /^(לא הוגש ולא קיבלנו|לא - תעזרו לי לבדוק)$/); // with an active approved service the "no" answer offers help
  await pick(page, 'ילד, חתונה, גירושין או שינוי אחר');
  await page.getByRole('radio', { name: 'הפקדנו או תרמנו בשנה האחרונה', exact: true }).first().click();
  await expect(page.locator('#rt')).toContainText('מסים והחזרים', { timeout: 10000 });
}

test('one family: check -> findings -> professional option with approved prices -> request -> admin assigns it and follows it', async ({ page, request }, ti) => {
  const tag = ti.project.name;
  // setup, as an administrator
  const sv = await request.post('/api/kaspchem/admin/services', { headers: ADMIN_H, data: { name: 'החזר מס לשכירים ' + tag, topic: 'tax-refunds', description: 'בדיקה והגשה' } });
  expect(sv.ok(), await sv.text()).toBe(true); const sid = (await sv.json()).id;
  const pro = await request.post('/api/kaspchem/admin/professionals', { headers: ADMIN_H, data: { name: 'נותן שירות לבדיקה ' + tag } });
  expect(pro.ok(), await pro.text()).toBe(true);
  const fixed = await request.post('/api/kaspchem/admin/pricing', { headers: ADMIN_H, data: { label: 'תיאום מס ' + tag, service_id: sid, price: 250 } });
  const later = await request.post('/api/kaspchem/admin/pricing', { headers: ADMIN_H, data: { label: 'הצהרת הון ' + tag, service_id: sid, price: '' } });
  expect((await request.post('/api/kaspchem/admin/pricing/' + (await fixed.json()).id + '/approve', { headers: ADMIN_H, data: { public: true } })).ok()).toBe(true);
  expect((await request.post('/api/kaspchem/admin/pricing/' + (await later.json()).id + '/approve', { headers: ADMIN_H, data: { public: true } })).status(), 'an empty price needs the explicit flag').toBe(400);
  expect((await request.post('/api/kaspchem/admin/pricing/' + (await later.json()).id + '/approve', { headers: ADMIN_H, data: { public: true, after_assessment: true } })).ok()).toBe(true);

  // the family
  await runTaxCheck(page);
  await expect(page.locator('.finds .find').first()).toBeVisible();
  await expect(page.locator('.finds').first()).toContainText('מה עושים');
  await expect(page.locator('.finds a[href^="https://"]').first()).toBeVisible();                       // official links
  const paths = page.locator('.paths');
  await expect(paths).toContainText('לפעול בעצמכם');
  await expect(paths).toContainText('שירות מקצועי דרך כספכם');
  await expect(paths).not.toContainText('מחיר מיוחד');
  await expect(paths.locator('li', { hasText: 'תיאום מס ' + tag })).toContainText('250');
  await expect(paths.locator('li', { hasText: 'הצהרת הון ' + tag })).toContainText('המחיר נקבע לאחר בדיקה');
  await page.getByRole('button', { name: 'אני רוצה שיחזרו אליי' }).click();
  const form = page.locator('#lead');
  await expect(form).toBeVisible();
  await expect(form.locator('input[type=checkbox]')).toHaveCount(1);                                    // one consent (handling the request); no marketing box
  const family = 'משפחה לבדיקה ' + tag, phone = tag.includes('mobile') ? '050-7770390' : '050-7771440';
  await page.locator('#f-name').fill(family);
  await page.locator('#f-phone').fill(phone);
  await page.locator('#c-contact').check();
  await page.locator('#send').click();
  await expect(page.locator('#e-email')).toContainText('דוא״ל');                                         // e-mail is required (owner decision of 10.11)
  await page.locator('#f-email').fill('family-' + tag + '@example.test');
  await page.locator('#send').click();
  await expect(page.locator('#done')).toContainText('הפנייה התקבלה');

  // the administrators
  await page.goto(AS_ADMIN);
  await openScreen(page, 'requests');
  await page.locator('tr.click', { hasText: family }).first().click();
  const drawer = page.locator('.drawer');
  await expect(drawer).toContainText(family);
  await expect(drawer).toContainText('הסכמות');
  await expect(drawer).toContainText('שכיר/ה חלק מהשנה');                                                 // the family's answers are there
  await page.locator('#ds').selectOption('contacted');
  await page.locator('#da').fill('יוסף');
  await page.locator('#dv').selectOption({ label: 'החזר מס לשכירים ' + tag });
  await page.locator('#dp').selectOption({ label: 'נותן שירות לבדיקה ' + tag });
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'PATCH' && /requests\/\d+$/.test(r.url())), page.locator('#dsave').click()]);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.drawer #ds')).toHaveValue('contacted');
  await expect(page.locator('.drawer #dp option:checked')).toHaveText('נותן שירות לבדיקה ' + tag);
  await page.locator('#nb').fill('דיברתי עם המשפחה, הועבר לנותן השירות');
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && /notes$/.test(r.url())), page.locator('#nadd').click()]);
  await expect(page.locator('.drawer')).toContainText('דיברתי עם המשפחה');
});

// the gate is shared by every test of this server: whatever happens in the test below (even a timeout, which skips its finally), it is open again afterwards (17.12)
test.afterAll(async ({ request }) => { await request.put('/api/kaspchem/admin/settings', { headers: ADMIN_H, data: { key: 'public.legal_approved', value: true } }); });

test('closed gate: the result screen is the self-help screen only (no professional option, no form)', async ({ page, request }) => {
  const off = await request.put('/api/kaspchem/admin/settings', { headers: ADMIN_H, data: { key: 'public.legal_approved', value: false } });
  expect(off.ok(), await off.text()).toBe(true);
  try {
    await runTaxCheck(page);
    await expect(page.locator('.finds .find').first()).toBeVisible();
    await expect(page.locator('.paths')).toHaveCount(0);
    await expect(page.locator('#cta')).toHaveCount(0);
    await expect(page.locator('#lead-slot')).toHaveCount(0);
  } finally {
    const on = await request.put('/api/kaspchem/admin/settings', { headers: ADMIN_H, data: { key: 'public.legal_approved', value: true } });   // the local test server's pilot state
    expect(on.ok()).toBe(true);
  }
});

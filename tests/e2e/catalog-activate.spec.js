// The "activate engagement" button, in a real browser (the four projects of playwright.config.js).
// The server is the local demo (tests/catalog-demo-server.js): the real admin page and the real function code on an in-memory Postgres with invented "[דמו]" data. Nothing here touches Neon or any network:
// the only engagement ever activated is an invented one, in memory.
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { startDemo } = require('../catalog-demo-server');

const PORT = 4191, BASE = 'http://localhost:' + PORT, API = '**/api/kaspchem/admin/catalog/';
let demo;
test.beforeAll(async () => { demo = await startDemo(PORT); });
test.afterAll(async () => { await new Promise((r) => demo.server.close(r)); await demo.pg.close(); });
test.beforeEach(async () => { await demo.setMode('full'); });

const ready = (page) => page.waitForFunction(() => document.querySelector('#ct-root') && !document.querySelector('.ct-loading') && !document.querySelector('#ct-log .ct-loading'));
async function open(page) {
  const writes = [];
  page.on('request', (r) => { if (r.url().includes('/api/') && r.method() !== 'GET') { const u = new URL(r.url()); writes.push({ method: r.method(), path: u.pathname.replace('/api/kaspchem/admin', ''), body: r.postData() ? JSON.parse(r.postData()) : null, csrf: r.headers()['x-kaspchem'] }); } });
  await page.goto(BASE + '/admin/kaspchem/?test=yosi@example.test|admin');
  await page.getByRole('button', { name: /קטלוג ספקים|נותני שירות ושירותים/ }).first().click(); await ready(page);
  return writes;
}
const body = (page) => page.locator('#ct-body');
const dlg = (page) => page.locator('.ce-modal');
const q = async (sql, params) => (await demo.pg.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const submit = (page) => dlg(page).locator('[data-ce=submit]');
const button = (page) => page.locator('.ce-bar [data-ce=activate]');
const why = (page) => page.locator('#ce-act-why');
async function openEngagement(page, p, s) { await page.locator('.ct-nav button', { hasText: 'התקשרויות' }).click(); await ready(page); await body(page).locator('button[data-ct=open-eng][data-p="' + p + '"][data-s="' + s + '"]').click(); await ready(page); }
const state = (p, s) => one('SELECT activation, updated_by FROM provider_services WHERE professional_id = $1 AND service_id = $2', [p, s]);
const activations = () => q("SELECT actor, entity_id, detail, created_at FROM audit_log WHERE action = 'catalog.engagement.activate' ORDER BY id");
const conditions = () => q("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active' WHERE professional_id = 15 AND service_id = 1");
const openSwitch = () => q("INSERT INTO settings (key, value, updated_by) VALUES ('private.catalog_activation_enabled', 'true'::jsonb, 'demo')");
const closeSwitch = () => q("DELETE FROM settings WHERE key = 'private.catalog_activation_enabled'");
const publicPrices = () => q('SELECT id, price::float8 AS price, approved, public FROM pricing ORDER BY id');
const shot = async (page, ti, name) => { fs.mkdirSync('tests/shots', { recursive: true }); await page.screenshot({ path: 'tests/shots/' + ti.project.name + '-activate-' + name + '.png', fullPage: true }); };

test('while a condition is missing or the system-wide switch is closed the button is disabled and says why; nothing opens and nothing is sent; only a pending engagement has the button at all', async ({ page }, ti) => {
  const writes = await open(page);
  // the demo as it is: agreement not signed, no active collaboration, no switch
  await openEngagement(page, 15, 1); await expect(button(page)).toHaveText('הפעלת התקשרות'); await expect(button(page)).toBeDisabled();
  await expect(why(page)).toContainText('אי אפשר להפעיל עדיין'); await expect(why(page)).toContainText('חסרים 2 תנאים'); await expect(why(page)).toContainText('מתג ההפעלה של המערכת סגור');
  await expect(body(page)).toContainText('לא מוצגת למשפחות הצעה של אף התקשרות');
  await button(page).click({ force: true }); await expect(dlg(page)).toHaveCount(0);
  await shot(page, ti, 'blocked');
  // the switch alone is not enough
  await openSwitch(); await openEngagement(page, 15, 1); await expect(button(page)).toBeDisabled(); await expect(why(page)).toContainText('חסרים 2 תנאים'); await expect(why(page)).not.toContainText('מתג ההפעלה');
  // the conditions alone are not enough
  await closeSwitch(); await conditions(); await openEngagement(page, 15, 1); await expect(button(page)).toBeDisabled(); await expect(why(page)).toContainText('מתג ההפעלה של המערכת סגור'); await expect(why(page)).not.toContainText('חסר');
  await expect(body(page)).toContainText('כל התנאים של ההתקשרות להפעלה מתקיימים');
  // another pending engagement, whose price is not approved, stays closed even with the switch open
  await openSwitch(); await q("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active' WHERE professional_id = 11 AND service_id = 1"); await openEngagement(page, 11, 1); await expect(button(page)).toBeDisabled(); await expect(why(page)).toContainText('חסר תנאי אחד');
  // a draft, a paused and a retired engagement have no such button
  for (const [p, s] of [[11, 2], [12, 3], [13, 5]]) { await openEngagement(page, p, s); await expect(button(page)).toHaveCount(0); }
  expect(writes).toEqual([]); expect(await activations()).toEqual([]); expect(await q("SELECT 1 FROM provider_services WHERE activation = 'active'")).toEqual([]);
});

test('when everything is there: the dialog says what changes, asks for the typed word, sends ONE request; the engagement is active, the journal and the card say who, when and at which price; no price is published', async ({ page }, ti) => {
  await conditions(); await openSwitch(); const before = await publicPrices();
  const writes = await open(page);
  await openEngagement(page, 15, 1); await expect(button(page)).toBeEnabled(); await expect(why(page)).toHaveCount(0); await button(page).click();
  await expect(page.locator('#ce-title')).toHaveText('הפעלת התקשרות'); await expect(page.locator('#ce-confirm')).toBeFocused();
  const t = dlg(page);
  await expect(t).toContainText('מי שהפעיל, הזמן, התנאים שנבדקו והמחיר המאושר באותו רגע נרשמים ביומן'); await expect(t.locator('table.ce-conseq tbody tr')).toHaveCount(3); await expect(t.locator('table.ce-conseq')).toContainText('1,150');
  await expect(t).toContainText('המחיר המקושר אינו ציבורי'); await expect(t).toContainText('אינה שולחת דבר לנותן השירות או למשפחות');
  await t.locator('summary').click(); await expect(t.locator('.ct-checklist li.ok').first()).toBeVisible(); await expect(t.locator('.ct-checklist li.no')).toHaveCount(0);
  await shot(page, ti, 'dialog');
  // the dialog fits a phone: nothing sticks out sideways
  expect(await page.evaluate(() => { const f = document.querySelector('.ce-form'); return f.scrollWidth - f.clientWidth; })).toBeLessThanOrEqual(1);
  // without the exact word nothing leaves
  await submit(page).click(); await expect(t.locator('#ce-confirm-e')).toContainText('activate'); await page.locator('#ce-confirm').fill('Activate'); await submit(page).click(); await expect(t.locator('#ce-confirm-e')).toContainText('activate'); expect(writes).toEqual([]);
  // slow answer, impatient person: still one request
  await page.route(API + 'engagements/15/1/actions/activate', async (route) => { await new Promise((r) => setTimeout(r, 500)); await route.continue(); });
  await page.locator('#ce-confirm').fill('activate'); await submit(page).dblclick(); await page.keyboard.press('Enter');
  await expect(dlg(page)).toHaveCount(0); await ready(page);
  expect(writes.length).toBe(1); expect([writes[0].method, writes[0].path]).toEqual(['POST', '/catalog/engagements/15/1/actions/activate']); expect(Object.keys(writes[0].body).sort()).toEqual(['confirm', 'expected_activation', 'seen']); expect(writes[0].csrf).toBeTruthy();
  expect(await state(15, 1)).toEqual({ activation: 'active', updated_by: 'yosi@example.test' });
  const rows = await activations(); expect(rows.length).toBe(1); expect([rows[0].actor, rows[0].entity_id, rows[0].detail.pricing_id, rows[0].detail.price]).toEqual(['yosi@example.test', '15/1', 2, 1150]); expect(rows[0].created_at).toBeTruthy();
  expect(await publicPrices()).toEqual(before);
  await expect(button(page)).toHaveCount(0); await expect(page.locator('.ce-bar button')).toHaveText(['השהיה']);
  const life = page.locator('#ct-life'); await expect(life).toContainText('הופעלה (לאחרונה)'); await expect(life).toContainText('yosi@example.test'); await expect(life).toContainText('המחיר המאושר בעת ההפעלה: 1,150');
  await shot(page, ti, 'active');
});

test('the server decides, also after the dialog is open: a switch that was closed meanwhile, or a price that moved, activates nothing; the answer is said in words, with a refresh and no way to send the old view again', async ({ page }) => {
  await conditions(); await openSwitch();
  const writes = await open(page);
  await openEngagement(page, 15, 1); await button(page).click(); await closeSwitch();
  await page.locator('#ce-confirm').fill('activate'); await submit(page).click();
  const panel = dlg(page).locator('.ce-panel'); await expect(panel).toContainText('ההתקשרות לא הופעלה'); await expect(panel).toContainText('מתג ההפעלה של המערכת סגור'); await expect(panel.locator('button')).toHaveText(['רענון']);
  await panel.locator('[data-ce=refresh]').click(); await ready(page); await expect(button(page)).toBeDisabled();
  await openSwitch(); await openEngagement(page, 15, 1); await button(page).click(); await q('UPDATE pricing SET price = 1300 WHERE id = 2');
  await page.locator('#ce-confirm').fill('activate'); await submit(page).click();
  await expect(panel).toContainText('השתנה מאז שצפיתם בו'); await expect(panel).toContainText('הפעולה שבחרתם לא בוצעה'); await expect(panel.locator('button')).toHaveText(['רענון וצפייה במצב הנוכחי']);
  await panel.locator('[data-ce=refresh]').click(); await ready(page); await expect(body(page)).toContainText('1,300');
  expect(writes.length).toBe(2); expect((await state(15, 1)).activation).toBe('pending'); expect(await activations()).toEqual([]);
});

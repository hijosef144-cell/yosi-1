// Owner, 12.12: a family can ask to be called back also where no provider is active in the field. No service is chosen, nothing is passed on, and the consent is the contact one (never the transfer one).
// Local test server only. The page's configuration is answered here, and the sending is caught in the browser, so no spec that shares the server is disturbed and nothing is stored or mailed.
const { test, expect } = require('@playwright/test');
const E = require('../../kaspchem/assets/engine.js');
const GM = require('../../scripts/golden-master.js');
const tax = require('../../kaspchem/content/topics.json').topics.find((t) => t.id === 'tax-refunds');

// the first complete answer path of the topic that ends with the wanted outcome, in the order the wizard would have saved it
function path(outcome) {
  let hit = null;
  (function walk(answers, order) {
    if (hit) return;
    const q = E.nextQuestion(tax, answers);
    if (!q) { if (E.validateAnswers(tax, answers) && E.evaluate(tax, answers).outcome === outcome) hit = { a: answers, o: order }; return; }
    GM.choices(q).forEach((c) => walk(Object.assign({}, answers, { [q.id]: c }), order.concat(q.id)));
  })({}, []);
  return hit;
}
const found = path('found');

async function result(page, settings, prices, query) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/kaspchem/config', async (route) => { const res = await route.fetch({ maxRetries: 3 }); const j = await res.json(); await route.fulfill({ response: res, json: { ...j, settings, prices } }); });
  await page.goto('/kaspchem/check/tax-refunds' + (query || ''));
  await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), ['kaspchem:tax-refunds', JSON.stringify(found)]);
  await page.reload();
  await expect(page.locator('#result .head')).toBeVisible({ timeout: 10000 });   // with a provider the findings wait folded, so the head is what both screens share
}
const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'horizontal overflow').toBeLessThanOrEqual(2);

test('no provider in the field: the family asks to be called back, with the contact consent only, and nothing about a transfer is sent', async ({ page }) => {
  const sent = [];
  await page.route('**/api/kaspchem/lead', async (route) => { sent.push(route.request().postDataJSON()); await route.fulfill({ json: { ok: true, ref: 4321 } }); });
  await result(page, { legal_approved: true }, []);
  const way = page.locator('.ask-way');
  await expect(way).toContainText('רוצים שנחזור אליכם?');
  await expect(way).toContainText('כרגע אין באתר נותן שירות בתחום הזה.');
  await expect(way).toContainText('הפרטים לא יועברו לנותן שירות בלי אישורכם.');
  await expect(page.locator('#result .svc')).toHaveCount(0); await expect(page.locator('#cta')).toHaveCount(0); await expect(page.locator('#lead')).toHaveCount(0);
  await noHScroll(page);
  await page.locator('#ask').click();
  await expect(page.locator('#ask-slot #lead')).toBeVisible();
  await expect(page.locator('#c-consent')).toHaveCount(0); await expect(page.locator('#sel-sum')).toHaveCount(0);
  await expect(page.locator('label:has(#c-contact)')).toContainText('שכספכם יחזרו אליי בנושא הבדיקה');
  await expect(page.locator('label:has(#c-contact)')).toContainText('יועברו לנותן שירות רק אחרי שאאשר זאת');
  await page.locator('#send').click();                       // nothing filled: nothing is sent
  await expect(page.locator('#e-consent')).not.toBeEmpty(); expect(sent).toHaveLength(0);
  await page.fill('#f-name', 'משפחה לדוגמה'); await page.fill('#f-phone', '0500000000'); await page.fill('#f-email', 'family@example.com'); await page.check('#c-contact');
  await noHScroll(page);
  await page.locator('#send').click();
  await expect(page.locator('#ask-slot #done')).toContainText('4321');
  await expect(page.locator('#ask-slot #done')).toContainText('נחזור אליכם בנושא');
  await expect(page.locator('#ask')).toBeHidden();
  expect(sent).toHaveLength(1);
  expect(sent[0].topic).toBe('tax-refunds'); expect(sent[0].consentContact).toBe(true);
  for (const k of ['pricingId', 'consentTransfer', 'consentVersion', 'items']) expect(sent[0][k], k).toBeUndefined();
});

test('the plain request is offered only with the gate open and no price for this field, never on the stand, and it does not print', async ({ page }) => {
  test.slow();   // several page loads
  await result(page, { legal_approved: false }, []);
  await expect(page.locator('#ask')).toHaveCount(0); await expect(page.locator('.ask-way')).toHaveCount(0);
  await page.unrouteAll();
  await result(page, { legal_approved: true }, [{ id: 1, topic: 'tax-refunds', label: 'שירות לדוגמה', provider: 'ספק לדוגמה', price: 100, service_id: 1, referral: true }]);
  await expect(page.locator('#ask')).toHaveCount(0);
  await page.unrouteAll();
  await result(page, { legal_approved: true }, [{ id: 2, topic: 'mortgage', label: 'אחר', provider: 'ספק אחר', price: 1, service_id: 2, referral: true }]);
  await expect(page.locator('#ask')).toHaveCount(1);       // a provider in another field changes nothing here
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.ask-way')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.unrouteAll();
  await result(page, { legal_approved: true }, [], '?station=1');
  await expect(page.locator('#ask')).toHaveCount(0);
});

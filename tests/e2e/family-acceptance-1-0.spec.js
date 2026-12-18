'use strict';
// The acceptance round's last points in a real browser (the owner and the project manager, 18.12.2026): the ring and the bar show one number on every question of the family questionnaire,
// also where a conditional question adds or removes questions (4); no children: "אין, להמשיך" (2); "for both of us" first and never ticked by itself (3); the units of the prices (6-8);
// and the employment history speaks of six years (1). Every demo family is walked to its end with the real taps.
const { test, expect } = require('@playwright/test');
const path = require('path'), fs = require('fs'), os = require('os');
const { startFamilyDemo, privateDir } = require('../family-demo-server');
test.skip(!privateDir(), 'the private wording is not in this checkout');
test.describe.configure({ mode: 'serial' });

let d, base;
test.beforeAll(async () => { process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; d = await startFamilyDemo(0, { notesDir: fs.mkdtempSync(path.join(os.tmpdir(), 'fam-acc-e2e-')) }); base = 'http://localhost:' + d.server.address().port; });
test.afterAll(async () => { if (d) await d.close(); });

// the bar's number and the ring's, after the ring's two animation frames
async function numbers(page) {
  await page.waitForFunction(() => { const r = document.querySelector('.kp-ring[data-frac]'), b = document.querySelector('.pmeta .pct b'); return !!r && !!b && Math.round(Number(r.getAttribute('data-frac')) * 100) === parseInt(b.textContent, 10); }, null, { timeout: 3000 }).catch(() => {});
  return page.evaluate(() => ({ bar: parseInt(document.querySelector('.pmeta .pct b').textContent, 10), ring: Math.round(Number(document.querySelector('.kp-ring[data-frac]').getAttribute('data-frac')) * 100), q: document.querySelector('#app [data-q]').dataset.q }));
}

test('4: on every question of every demo family the ring shows the bar\'s number, also after a conditional question changes the count; 1, 2, 3 on the way', async ({ page }) => {
  for (const fam of d.demo.families) {
    await page.goto(base + '/kaspchem/family'); await page.evaluate(() => sessionStorage.clear()); await page.reload(); await expect(page.locator('#qt')).toHaveText('מה מצבכם המשפחתי?');
    const answers = fam.answers, seen = [];
    for (let i = 0; i < 60; i++) {
      if (await page.locator('.fam-party, .fam-result').count()) break;
      const n = await numbers(page); seen.push(n); expect(n.ring, fam.id + ' ' + n.q + ': ring ' + n.ring + ' bar ' + n.bar).toBe(n.bar);
      const q = n.q;
      if (q === 'histMe' || q === 'histSp') await expect(page.locator('#app .help, #app [class*="help"]').first()).toContainText('במהלך שש השנים האחרונות');   // 1
      if (q === 'refund' || q === 'grant') { const ids = await page.locator('.opts [data-o]').evaluateAll((b) => b.map((x) => x.dataset.o)); if (ids.includes('both')) expect(ids[0]).toBe('both'); await expect(page.locator('.opt[aria-checked="true"]')).toHaveCount(0); }   // 3
      if (await page.locator('.fam-count').count()) {
        if (q === 'kids') await expect(page.locator('#mgo')).toHaveText('אין, להמשיך');   // 2: before any child is counted
        for (const v of answers[q].slice(1)) { const [f, k] = v.split(':'); await page.locator('#c-' + f).fill(k); }
      } else for (const v of [].concat(answers[q])) await page.locator('.opts [data-o="' + v + '"]').click();   // the same taps as family.spec's answerAll
      if (Array.isArray(answers[q])) await page.locator('#mgo').click();
      await page.waitForFunction((x) => { const o = document.querySelector('#app [data-q]'); return !o || o.dataset.q !== x; }, q, { timeout: 5000 });
    }
    expect(seen.length, fam.id + ' answered questions').toBeGreaterThan(3);
  }
});

test('6-8: the form shows the unit beside the price of the report, the child savings move and the withdrawal check', async ({ page }) => {
  const T = require('../../kaspchem/assets/price-text.js');
  const rows = (await d.pg.query("SELECT item_key, price_model AS model, price, basis_text FROM price_list WHERE item_key IN ('s3-p1','s11-p2','s12-p2')")).rows;
  for (const r of rows) expect(T.line(T.say(Object.assign({}, r, { price: Number(r.price) })))).toMatch(/לכל (דוח ולכל שנת מס|ילד|קופה)$/);
  // in the page: a family that reaches the withdrawal check sees "150 ₪ לכל קופה" on its form
  const fam = d.demo.families.find((f) => f.id === 'single'); await page.goto(base + '/kaspchem/family');
  await page.evaluate((s) => { sessionStorage.clear(); sessionStorage.setItem('kaspchem:family', JSON.stringify(s)); }, { a: fam.answers, entry: 'family', areas: null, stage: 'form', met: true, off: [], sent: [], intake: {}, step: 0 });
  await page.reload(); await expect(page.locator('.fam-form')).toBeVisible();
  const text = await page.locator('.fam-sum').innerText(); if (/משיכת כספים/.test(text)) expect(text).toContain('150 ₪ לכל קופה');
});

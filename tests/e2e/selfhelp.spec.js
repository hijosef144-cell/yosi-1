// Version 1.0: a family that gets a finding must see what to do by itself. For every one of the 40 rules of the ten topics this opens the real result screen
// (answers seeded the way the wizard saves them) and checks that the card shows the next step and the official link(s) of THAT rule, and that the two rules
// without an official page still show a practical step. It also checks that the page offers no form or personal help.
const { test, expect } = require('@playwright/test');
const E = require('../../kaspchem/assets/engine.js');
const GM = require('../../scripts/golden-master.js');
const topics = require('../../kaspchem/content/topics.json').topics;

// Every complete answer path of a topic, then the fewest paths (greedy) that fire every rule of it at least once.
function coverPaths(t) {
  const paths = [];
  (function walk(ans, order) {
    const q = E.nextQuestion(t, ans);
    if (!q) { if (E.validateAnswers(t, ans)) paths.push({ answers: ans, order }); return; }
    GM.choices(q).forEach((c) => walk(Object.assign({}, ans, { [q.id]: c }), order.concat(q.id)));
  })({}, []);
  const fired = paths.map((p) => new Set(E.evaluate(t, p.answers).findings.map((f) => f.id)));
  const need = new Set(t.rules.map((r) => r.id)), picked = [];
  while (need.size) {
    let best = -1, gain = 0;
    fired.forEach((s, i) => { const g = [...need].filter((id) => s.has(id)).length; if (g > gain) { gain = g; best = i; } });
    if (best < 0) throw new Error(t.id + ': rules that no answer path fires: ' + [...need].join(','));
    picked.push(paths[best]); [...fired[best]].forEach((id) => need.delete(id));
  }
  return picked;
}

for (const t of topics) {
  test(t.id + ': every finding shows its next step and its official link, and nothing offers personal help', async ({ page }) => {
    test.setTimeout(120000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // this test is about the SELF-HELP screen: other specs on the same local server publish prices and open the request gate, so the page's own configuration request is answered here without prices and with the gate closed
    await page.route('**/api/kaspchem/config', async (route) => { const res = await route.fetch(); const j = await res.json(); j.prices = []; j.settings = Object.assign({}, j.settings, { legal_approved: false }); await route.fulfill({ response: res, json: j }); });
    const seen = new Set();
    for (const p of coverPaths(t)) {
      await page.goto('/kaspchem/check/' + t.id);
      await page.evaluate(([k, v]) => sessionStorage.setItem(k, v), ['kaspchem:' + t.id, JSON.stringify({ a: p.answers, o: p.order })]);
      await page.reload();
      await expect(page.locator('#result .find').first()).toBeVisible({ timeout: 10000 });
      const res = E.evaluate(t, p.answers);
      await expect(page.locator('#result .find')).toHaveCount(res.cards.length);
      if (await page.locator('#rs-tog').count()) await page.locator('#rs-tog').click();   // more than four findings: the rest wait behind one button
      // 1.1: the cards are closed and the long details folded; everything is opened here, so that what each one holds can be read
      await page.evaluate(() => document.querySelectorAll('#result details').forEach((d) => { d.open = true; }));
      for (const f of res.findings) {
        const rule = t.rules.find((r) => r.id === f.id), fin = rule.finding;
        // the card whose TITLE is exactly this finding's title (a title can appear inside another card's text, e.g. "דמי כרטיס")
        const card = page.locator('#result .find').filter({ has: page.getByText(fin.title, { exact: true }) });
        await expect(card).toBeVisible();
        await expect(card.locator('.rs-do')).toBeVisible();
        for (const para of fin.step.split('\n')) await expect(card).toContainText(para.slice(0, 40));
        if (fin.official) {
          await expect(card.locator('a.go-official')).toHaveAttribute('href', fin.official.url);   // one button to the official page ...
          await expect(card.getByRole('link', { name: fin.official.label })).toHaveAttribute('href', fin.official.url);   // ... and its full name in the list below
          await expect(card.getByRole('link', { name: fin.official.label })).toHaveAttribute('target', '_blank');
          await expect(card.locator('a.go-official')).toContainText('לבדיקה באתר');
        } else {
          await expect(card.locator('a[target=_blank]')).toHaveCount(0); // the two rules with no official page: the step alone is the help
        }
        for (const o of fin.officialMore || []) await expect(card.getByRole('link', { name: o.label })).toHaveAttribute('href', o.url);
        seen.add(f.id);
      }
      for (const sel of ['#cta', '#lead', '#send', '#f-name', '#f-phone', '#c-contact']) await expect(page.locator(sel)).toHaveCount(0);
      const text = await page.locator('#app').innerText();
      expect(text).not.toContain('נחזור'); expect(text).not.toContain('השארת פרטים'); expect(text).not.toContain('אני רוצה עזרה');
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, 'horizontal overflow').toBeLessThanOrEqual(2); // Edge phone emulation can show a 2px quirk
    }
    expect([...seen].sort()).toEqual(t.rules.map((r) => r.id).sort()); // all rules of the topic were checked
  });
}

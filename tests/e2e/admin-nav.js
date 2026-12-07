'use strict';
// The administration's menu after issue 23: five areas, a second row inside some of them, and the developer screens under settings → advanced tools.
// openScreen(page, key) clicks the same way a person does, from wherever the administration is now.
const AREA_OF = { dash: 'dash', requests: 'requests', referrals: 'requests', catalog: 'providers', pricing: 'providers', impact: 'results', money: 'results', activity: 'results', settings: 'settings', live: 'providers' };
const FIRST = { dash: 'dash', requests: 'requests', providers: 'catalog', results: 'impact', settings: 'settings' };
const TOOLS = ['forms', 'deep', 'audit', 'mailtest', 'services', 'pros'];

const tab = (page, area) => page.locator('#tabs button[data-t="' + area + '"]');

async function openScreen(page, key) {
  if (TOOLS.includes(key) || key === 'advanced') {
    await tab(page, 'settings').click();
    await page.locator('#view button[data-go="advanced"]').click();
    if (key !== 'advanced') await page.locator('#view button.tool[data-go="' + key + '"]').click();
    return;
  }
  const area = AREA_OF[key];
  if (!area) throw new Error('unknown admin screen: ' + key);
  await tab(page, area).click();
  if (FIRST[area] !== key) await page.locator('#subnav button[data-s="' + key + '"]').click();
}

module.exports = { openScreen, tab, AREA_OF, TOOLS };

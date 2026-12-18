'use strict';
// The administration's menu after the owner's new structure (17.12.2026): four entries (control centre, families, providers, system management), a second row inside the last three,
// and the developer screens under system management → settings → advanced tools. openScreen(page, key) clicks the same way a person does, from wherever the administration is now.
const AREA_OF = { dash: 'control', control: 'control', requests: 'families', referrals: 'families', families: 'families', drafts: 'families', catalog: 'providers', pricing: 'providers', prices: 'providers', offers: 'providers', portals: 'providers', live: 'providers', impact: 'admin', money: 'admin', activity: 'admin', settings: 'admin' };
const TOOLS = ['forms', 'deep', 'audit', 'mailtest', 'services', 'pros'];

const tab = (page, area) => page.locator('#tabs button[data-t="' + area + '"]');

async function openScreen(page, key) {
  if (TOOLS.includes(key) || key === 'advanced') {
    await tab(page, 'admin').click();
    await page.locator('#view button[data-go="advanced"]').click();
    if (key !== 'advanced') await page.locator('#view button.tool[data-go="' + key + '"]').click();
    return;
  }
  const area = AREA_OF[key];
  if (!area) throw new Error('unknown admin screen: ' + key);
  await tab(page, area).click();
  if (area === 'control') return;
  // the area opens with its first screen; another one is a click in the second row (the family route, when it is there, changes which screen comes first)
  const sub = page.locator('#subnav button[data-s="' + key + '"]');
  if (await sub.count() && (await sub.getAttribute('aria-current')) !== 'page') await sub.click();
}

module.exports = { openScreen, tab, AREA_OF, TOOLS };

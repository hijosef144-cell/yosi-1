'use strict';
// 2.12 (owner): the Kaspchem home page lives on kaspchem.com. One canonical address, its own robots.txt and sitemap.xml served ONLY on that host (the files of
// matzpenkalkali.com are not touched). (The draft "who we are" section is NOT in this branch: it waits for the owner's approval of its wording.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

function redirects() {
  const out = [];
  for (const block of read('netlify.toml').split('[[redirects]]').slice(1)) {
    const r = {};
    for (const line of block.split('\n')) { const m = /^\s*(\w+)\s*=\s*(?:"([^"]*)"|(\S+))\s*$/.exec(line); if (m) r[m[1]] = m[2] !== undefined ? m[2] : m[3]; if (/^\s*\[(?!\[redirects)/.test(line) || /^\[\[/.test(line.trim())) break; }
    if (r.from) out.push(r);
  }
  return out;
}

test('the home page names kaspchem.com as its one canonical address', () => {
  const html = read('kaspchem/index.html');
  assert.match(html, /<link rel="canonical" href="https:\/\/kaspchem\.com\/">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/kaspchem\.com\/">/);
  assert.match(html, /<meta property="og:description" content="[^"]{40,}">/);
  assert.ok(!/canonical" href="https:\/\/matzpenkalkali/.test(html), 'no canonical pointing at the parent site');
});

test('robots.txt and sitemap.xml of kaspchem.com list only kaspchem.com, and keep the admin and the API out of the index', () => {
  const robots = read('kaspchem/robots.txt');
  assert.match(robots, /^Sitemap: https:\/\/kaspchem\.com\/sitemap\.xml$/m);
  assert.match(robots, /^Disallow: \/admin$/m); assert.match(robots, /^Disallow: \/api\/$/m);
  assert.ok(!/matzpenkalkali/.test(robots));
  const locs = [...read('kaspchem/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs.filter((u) => !/^https:\/\/kaspchem\.com\/kaspchem\/guides\/[a-z-]+$/.test(u)), ['https://kaspchem.com/', 'https://kaspchem.com/kaspchem/about'].concat(['https://kaspchem.com/kaspchem/topics'].concat(require('../kaspchem/content/area-pages.json').areas.map((a) => 'https://kaspchem.com/kaspchem/topics/' + a.slug), ['https://kaspchem.com/kaspchem/full-check'])), 'besides the guides (1.1 item 6) the home page, the about page and the L3 pages (owner 16.12): the check screens and the legal pages are not indexed');
});

test('the robots.txt and sitemap.xml rules match ONLY the kaspchem.com host and their targets exist', () => {
  const rules = redirects();
  const mine = rules.filter((r) => /\/(robots\.txt|sitemap\.xml)$/.test(r.from));
  assert.deepEqual(mine.map((r) => r.from).sort(), ['https://kaspchem.com/robots.txt', 'https://kaspchem.com/sitemap.xml']);
  for (const r of mine) { assert.equal(r.status, '200'); assert.equal(r.force, 'true'); assert.ok(fs.existsSync(path.join(root, r.to.replace(/^\//, ''))), r.to + ' exists'); }
  // every rule of the host block names a kaspchem.com URL; nothing in the file rewrites the parent site's own robots.txt or sitemap
  assert.ok(rules.every((r) => !/(robots\.txt|sitemap\.xml)/.test(r.from) || /^https:\/\/kaspchem\.com\//.test(r.from)));
  assert.ok(fs.existsSync(path.join(root, 'robots.txt')) && fs.existsSync(path.join(root, 'sitemap.xml')), 'the parent site files are still there');
  assert.match(read('robots.txt'), /Sitemap: https:\/\/matzpenkalkali\.com\/sitemap\.xml/);
});

test('the home page still has its published sections (the "who we are" draft is not part of this change)', () => {
  const html = read('kaspchem/index.html');
  assert.ok(html.includes('<h1 class="what-h" id="what-h">כספכם הוא ארגון חסד') && !html.includes('id="how"'), 'concept A (10.12): one sentence at the entrance says what Kaspchem is');
  assert.ok(!html.includes('id="who"'), 'no unapproved "who we are" wording');
  assert.ok(html.includes('<h3 id="about-h">מי אנחנו?</h3>'), 'the disclosure heading of concept A');
});

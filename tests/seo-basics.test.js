'use strict';
// 6.12 (owner, basic SEO, separate from the header): pages of matzpenkalkali.com no longer answer on kaspchem.com under the name of Kaspchem, a Hebrew 404 page, a real favicon, structured data of the home
// page, noindex for the administration screens. Nothing here changes a gate, a price, a provider, the API or the questionnaire. (The host rules cannot run on a Deploy Preview, whose host is
// not kaspchem.com: this file checks what is written, and the live addresses are read once, read only, after the owner publishes.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const bin = (p) => fs.readFileSync(path.join(root, p));

function rulesOf(file) {
  const out = [];
  for (const block of read(file).split('[[redirects]]').slice(1)) {
    const r = {};
    for (const line of block.split('\n')) {
      if (/^\s*\[\[/.test(line)) break;
      const m = /^\s*(\w+)\s*=\s*(?:"([^"]*)"|(\S+))\s*$/.exec(line);
      if (m) r[m[1]] = m[2] !== undefined ? m[2] : m[3];
    }
    if (r.from) out.push(r);
  }
  return out;
}
const rules = rulesOf('netlify.toml');
const byFrom = (from) => rules.filter((r) => r.from === from);
const home = read('kaspchem/index.html');

test('Matzpen pages on the kaspchem.com host: the privacy policy and the terms go to the Kaspchem ones, the accessibility statement to its own site', () => {
  const want = {
    'https://kaspchem.com/privacy': 'https://kaspchem.com/kaspchem/privacy',
    'https://kaspchem.com/privacy.html': 'https://kaspchem.com/kaspchem/privacy',
    'https://kaspchem.com/terms': 'https://kaspchem.com/kaspchem/terms',
    'https://kaspchem.com/terms.html': 'https://kaspchem.com/kaspchem/terms',
    'https://kaspchem.com/accessibility': 'https://matzpenkalkali.com/accessibility',
    'https://kaspchem.com/accessibility.html': 'https://matzpenkalkali.com/accessibility',
  };
  for (const [from, to] of Object.entries(want)) {
    const r = byFrom(from);
    assert.equal(r.length, 1, from + ' has exactly one rule');
    assert.equal(r[0].to, to); assert.equal(r[0].status, '301'); assert.equal(r[0].force, 'true', 'forced: the root files of the parent site would otherwise win');
  }
  // the targets exist: the Kaspchem pages the footers link to, and the parent page the statement lives on
  assert.ok(fs.existsSync(path.join(root, 'kaspchem/privacy.html')) && fs.existsSync(path.join(root, 'kaspchem/terms.html')) && fs.existsSync(path.join(root, 'accessibility.html')));
});

test('the internal instruction file is a 404 on kaspchem.com only, through the 404 page', () => {
  const r = byFrom('https://kaspchem.com/GSC-VERIFY-README.txt');
  assert.equal(r.length, 1); assert.equal(r[0].to, '/404.html'); assert.equal(r[0].status, '404'); assert.equal(r[0].force, 'true');
  assert.ok(fs.existsSync(path.join(root, 'GSC-VERIFY-README.txt')), 'the file stays in the repository (the parent site keeps its copy)');
});

test('every rule added for the SEO fixes matches only the kaspchem.com host, and nothing of the gate, the admin, the API or the identity service is among them', () => {
  const added = ['privacy', 'privacy.html', 'terms', 'terms.html', 'accessibility', 'accessibility.html', 'GSC-VERIFY-README.txt', 'favicon.ico'].map((p) => 'https://kaspchem.com/' + p);
  for (const from of added) assert.equal(byFrom(from).length, 1, from);
  for (const from of added) assert.ok(!/\/(api|admin|kaspchem|\.netlify)(\/|$)/.test(from.replace('https://kaspchem.com', '')), from + ' is not a gate, admin, API or identity address');
  // the routing that existed before is still written exactly as it was
  for (const [from, to, status] of [['/api/kaspchem/config', '/.netlify/functions/kaspchem-config', '200'], ['/api/kaspchem/lead', '/.netlify/functions/kaspchem-lead', '200'], ['/api/kaspchem/impact', '/.netlify/functions/kaspchem-impact', '200'],
    ['/kaspchem/check/*', '/kaspchem/check.html', '200'], ['/admin', '/admin/index.html', '200'], ['https://kaspchem.com/', '/kaspchem/index.html', '200'], ['https://www.kaspchem.com/*', 'https://kaspchem.com/:splat', '301']]) {
    const r = byFrom(from); assert.equal(r.length, 1, from); assert.equal(r[0].to, to); assert.equal(r[0].status, status);
  }
  // no wildcard rule on the host was added (a catch-all there would reach the API and the identity paths)
  assert.deepEqual(rules.filter((r) => /^https:\/\/kaspchem\.com\/.*\*/.test(r.from)).map((r) => r.from).sort(), ['https://kaspchem.com/knowledge/*']);
});

test('the Hebrew 404 page: Hebrew, right to left, not indexed, a way back, nothing loaded from anywhere else', () => {
  const html = read('404.html');
  assert.match(html, /<html lang="he" dir="rtl">/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /<title>[^<]*לא נמצא[^<]*<\/title>/);
  assert.equal((html.match(/<h1>/g) || []).length, 1);
  assert.match(html, /<a class="home" href="\/">[^<]+<\/a>/, 'a link to the main page of whichever host it is shown on');
  assert.ok(!/<script/i.test(html), 'no script');
  assert.ok(!/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(html.replace(/<style>[\s\S]*?<\/style>/, '')), 'no address of another site');
  assert.ok(!/@import|url\(/i.test(html), 'no file or font from anywhere (the page is shared by both domains and must stay neutral)');
  assert.ok(!/כספכם|מצפן/.test(html), 'neutral: the same file is shown on kaspchem.com and on matzpenkalkali.com');
  assert.match(html, /:focus-visible/); assert.match(html, /forced-colors/);
});

// 7.12 (brand, branch brand-kaspchem): the icon is now the approved logo's magnifier (tests/brand.test.js), no longer the drawn coin; the sizes stay, and there is no svg icon any more (an svg would have to be a redrawing of the logo)
test('the real favicon: png (48), apple touch icon (180) and an ico that holds 16, 32 and 48 pixels', () => {
  assert.ok(!fs.existsSync(path.join(root, 'kaspchem/favicon.svg')), 'no redrawn svg of the logo');
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dims = (b) => { assert.ok(b.subarray(0, 8).equals(sig), 'png signature'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepEqual(dims(bin('kaspchem/favicon-48.png')), [48, 48]);
  assert.deepEqual(dims(bin('kaspchem/apple-touch-icon.png')), [180, 180]);
  const ico = bin('kaspchem/favicon.ico');
  assert.equal(ico.readUInt16LE(0), 0); assert.equal(ico.readUInt16LE(2), 1); assert.equal(ico.readUInt16LE(4), 3);
  const sizes = [0, 1, 2].map((i) => { const o = 6 + 16 * i, len = ico.readUInt32LE(o + 8), off = ico.readUInt32LE(o + 12); assert.ok(ico.subarray(off, off + 8).equals(sig), 'png inside the ico'); assert.equal(off + len <= ico.length, true); return [ico[o], ico[o + 1]]; });
  assert.deepEqual(sizes, [[16, 16], [32, 32], [48, 48]]);
});

test('the home page links the real icon files (no embedded data icon any more) and the host serves /favicon.ico from the Kaspchem folder', () => {
  assert.ok(!/favicon\.svg/.test(home));
  assert.match(home, /<link rel="icon" href="\/kaspchem\/favicon-48\.png" type="image\/png" sizes="48x48">/);
  assert.match(home, /<link rel="apple-touch-icon" href="\/kaspchem\/apple-touch-icon\.png">/);
  assert.ok(!/<link rel="icon" href="data:/.test(home));
  const r = byFrom('https://kaspchem.com/favicon.ico')[0];
  assert.equal(r.to, '/kaspchem/favicon.ico'); assert.equal(r.status, '200'); assert.equal(r.force, 'true'); assert.ok(fs.existsSync(path.join(root, 'kaspchem/favicon.ico')));
  // an icon file is image content: the policy of /kaspchem/* (img-src 'self' data:) already allows it
  assert.match(read('netlify.toml'), /img-src 'self' data:/);
});

test('structured data: a WebSite and an Organization, in the cautious wording, nothing else', () => {
  const m = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(m.length, 1, 'one block');
  const data = JSON.parse(m[0][1]);
  assert.equal(data['@context'], 'https://schema.org');
  assert.deepEqual(data['@graph'].map((x) => x['@type']), ['WebSite', 'Organization']);
  const [site, org] = data['@graph'];
  assert.equal(site.url, 'https://kaspchem.com/'); assert.equal(org.url, 'https://kaspchem.com/'); assert.equal(site.name, 'כספכם'); assert.equal(org.name, 'כספכם'); assert.equal(site.inLanguage, 'he');
  assert.equal(org.description, 'כספכם הוא ארגון חסד הפועל בשיתוף מצפן כלכלי ומסייע למשפחות לזהות כספים, זכויות והוצאות שכדאי לבדוק.'); // the owner's wording, 06.12
  assert.doesNotMatch(org.description, /מבטיח|מובטח|בטוח|בוודאי|חינם|חינמ|תוך |דקות|אחוז|ציון|ייעוץ מקצועי|הצלחה/, 'a plain description, no promise, no time, no score');
  const text = m[0][1];
  assert.equal(org.email, 'A2682426824@gmail.com', 'the one public contact address (1.1 plan, item 6)');
  assert.ok(!/FAQPage|Question|telephone|sameAs|address|offers|price|aggregateRating|review|parentOrganization|memberOf/i.test(text.replace(/"email"\s*:/, '')), 'no rich-result types, no other contact details, no services or prices, no claimed tie to another body');
  // owner, 15.12 (SEO decision ה10): the English name, the official slogan and a square 512 logo of the approved design; nothing about Matzpen in the data
  assert.deepEqual(site.alternateName, ['Kaspchem']); assert.equal(org.alternateName, 'Kaspchem'); assert.equal(org.slogan, 'אל תוותרו על שלכם');
  assert.deepEqual(org.logo, { '@type': 'ImageObject', url: 'https://kaspchem.com/kaspchem/logo-512.png', width: 512, height: 512 });
  assert.deepEqual(site.publisher, { '@id': org['@id'] });
  assert.ok(!/matzpenkalkali/.test(text), 'nothing of the parent site');
  assert.ok(m[0][1].length < 700, 'small');
});

// 7.12: the two font preload lines of 6.12 were taken out again. With them the first paint sometimes used the fallback font, the headline wrapped to two lines and the page jumped about 80 px
// a moment later (measured at desktop and tablet widths, locally and on the Deploy Preview; the live site, without them, did not jump).
test('no font is preloaded on the home page (the preload made the headline jump), and the Hebrew files fonts.css names are there', () => {
  assert.equal([...home.matchAll(/<link rel="preload"[^>]*>/g)].length, 0);
  const css = read('kaspchem/assets/fonts.css');
  for (const f of ['heebo-hebrew.woff2', 'frank-ruhl-libre-hebrew.woff2']) {
    assert.ok(fs.existsSync(path.join(root, 'kaspchem', 'assets', 'fonts', f)), f + ' exists');
    assert.ok(css.includes('url(/kaspchem/assets/fonts/' + f + ')'), f + ' is used by fonts.css');
  }
});

test('administration screens are never indexed: the Kaspchem ones as before, and now every /admin/ address', () => {
  const toml = read('netlify.toml');
  const blocks = toml.split('[[headers]]').slice(1).map((b) => ({ for: (/for = "([^"]*)"/.exec(b) || [])[1], robots: (/X-Robots-Tag = "([^"]*)"/.exec(b.split('[[')[0]) || [])[1] }));
  assert.equal(blocks.find((b) => b.for === '/admin/kaspchem/*').robots, 'noindex, nofollow');
  assert.equal(blocks.find((b) => b.for === '/admin/*').robots, 'noindex, nofollow');
  // the fonts keep their one-year cache (an earlier edit of this block must not move its lines)
  assert.match(toml, /for = "\/kaspchem\/assets\/fonts\/\*"\n  \[headers\.values\]\n    Cache-Control = "public, max-age=31536000, immutable"/);
  assert.ok(!/X-Robots-Tag/.test(read('kaspchem/robots.txt')));
});

test('the sitemap names the home page and the five guides, and the date of the home page is a real date that is not older than the last change of the home page', () => {
  const xml = read('kaspchem/sitemap.xml');
  assert.deepEqual([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => !/\/kaspchem\/guides\/[a-z-]+$/.test(u)), ['https://kaspchem.com/', 'https://kaspchem.com/kaspchem/about'].concat(['https://kaspchem.com/kaspchem/topics'].concat(require('../kaspchem/content/area-pages.json').areas.map((a) => 'https://kaspchem.com/kaspchem/topics/' + a.slug), ['https://kaspchem.com/kaspchem/full-check'])));   // SEO L3 (owner 16.12): the page of the areas, the eight area pages and the page about the full check   // 1.1 item 6: and the guides (tests/guides.test.js); owner 16.12 (SEO L2): the about page
  const d = /<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/.exec(xml);
  assert.ok(d && !Number.isNaN(Date.parse(d[1])));
  assert.ok(d[1] >= '2026-12-06', 'the head of the home page changed on 6.12');
});

test('the 404 page does not break the rules that already answer 404 through it, and the Hebrew home page keeps its one canonical address', () => {
  const to404 = rules.filter((r) => r.to === '/404.html');
  assert.ok(to404.length >= 15); for (const r of to404) assert.equal(r.status, '404');
  assert.match(home, /<link rel="canonical" href="https:\/\/kaspchem\.com\/">/);
  assert.ok(!/noindex/.test(home), 'the home page stays indexable');
});

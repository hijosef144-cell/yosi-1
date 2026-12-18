'use strict';
// 1.1 item 6: the five guides. Each is generated from the approved findings of the questionnaires, so it never says what the check does not: the committed pages are exactly what the generator writes now.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pages } = require('../scripts/render-guides');
const RV = require('../kaspchem/assets/results-view');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\r\n').join('\n');
const SLUGS = ['lost-money', 'tax-refund', 'national-insurance', 'arnona-discount', 'insurance-pension'];
const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(gov\.il|btl\.gov\.il|cma\.gov\.il|boi\.org\.il|org\.il)(\/|$)/;

test('the five guides are on the site, each exactly as the generator writes it from the approved findings', () => {
  assert.deepEqual(pages().map((p) => p.slug), SLUGS);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'kaspchem/guides')).sort(), SLUGS.map((s) => s + '.html').sort());
  for (const p of pages()) assert.equal(read('kaspchem/guides/' + p.slug + '.html'), p.html, p.slug + ' is out of date: run node scripts/render-guides.js');
});

test('each guide has one address, a search description, the six parts, the day its links were checked, two related guides and the way to the check', () => {
  const titles = new Set(), descriptions = new Set();
  for (const s of SLUGS) {
    const h = read('kaspchem/guides/' + s + '.html');
    assert.ok(h.includes('<link rel="canonical" href="https://kaspchem.com/kaspchem/guides/' + s + '">'), s);
    assert.ok(!/noindex/.test(h), s + ' is indexable');
    titles.add(/<title>([^<]+)<\/title>/.exec(h)[1]); descriptions.add(/<meta name="description" content="([^"]{40,})">/.exec(h)[1]);
    assert.deepEqual([...h.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1]), ['למי זה מתאים', 'מה להכין', 'הצעדים, באתר הרשמי', 'מתי כדאי איש מקצוע', 'מה כספכם לא עושה', 'מדריכים קשורים'], s);
    assert.match(h, /נבדקו בתאריך <span dir="ltr">\d{2}\.\d{2}\.\d{4}<\/span>\. זה מידע כללי, לא ייעוץ ולא קביעת זכאות\./, s);
    const shown = h.replace(/<!--[\s\S]*?-->/g, '');
    if (['lost-money', 'arnona-discount'].includes(s)) assert.ok(!/\/kaspchem\/check\//.test(shown) && /<a class="btn" href="\/kaspchem\/check\/[a-z-]+">/.test(h), s + ': the way to a hidden area is kept as a comment only (owner, 15.12)');
    else assert.match(shown, /<a class="btn" href="\/kaspchem\/check\/[a-z-]+">/, s);
    const related = [...h.split('מדריכים קשורים')[1].matchAll(/href="\/kaspchem\/guides\/([a-z-]+)"/g)].map((m) => m[1]);
    assert.equal(related.length, 2, s); assert.ok(related.every((r) => r !== s && SLUGS.includes(r)), s);
    assert.ok(!/<script(?![^>]*src="\/kaspchem\/assets\/site-tools\.js")/.test(h), s + ': no other script');
  }
  assert.equal(titles.size, 5); assert.equal(descriptions.size, 5);
});

test('no amount is stated and every outside link is an official body (or the parent company in the footer)', () => {
  for (const s of SLUGS) {
    const main = read('kaspchem/guides/' + s + '.html').split('<main')[1].split('</main>')[0];
    assert.ok(!/₪|ש״ח|שקלים|\d+\s*%/.test(main), s + ' states a sum or a percentage');
    const out = [...main.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(out.length >= 1, s);
    for (const u of out) assert.match(u, OFFICIAL, s + ': ' + u);
  }
});

test('the sitemap and the results know the same five guides; the home page shows none until the content is approved', () => {
  const locs = [...read('kaspchem/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, ['https://kaspchem.com/', 'https://kaspchem.com/kaspchem/about'].concat(['https://kaspchem.com/kaspchem/topics'].concat(require('../kaspchem/content/area-pages.json').areas.map((a) => 'https://kaspchem.com/kaspchem/topics/' + a.slug), ['https://kaspchem.com/kaspchem/full-check']), SLUGS.map((s) => 'https://kaspchem.com/kaspchem/guides/' + s)));   // SEO L3 (owner 16.12): the area pages before the guides   // owner 16.12 (SEO L2): the about page after the home page
  assert.deepEqual([...read('kaspchem/index.html').matchAll(/href="\/kaspchem\/guides\/([a-z-]+)"/g)].map((m) => m[1]), [], 'owner, 10.12: the guides row is hidden on the home page');
  assert.deepEqual(RV.GUIDE_OF, Object.fromEntries(pages().map((p) => [p.slug, p.rules])), 'results-view.js offers a guide for exactly the findings the guide explains');
  assert.equal(RV.guideOf([{ id: 'tx-multi' }]), 'tax-refund'); assert.equal(RV.guideOf([{ id: 'nothing' }]), '');
  assert.match(read('kaspchem/assets/station.css'), /\.kst \.rs-guide \{ display: none; \}/);
});

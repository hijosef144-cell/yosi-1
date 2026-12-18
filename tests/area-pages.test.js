'use strict';
// SEO L3 (owner approved 16.12.2026): the eight area pages and the page about the full check, generated from kaspchem/content/area-pages.json.
// They name no price and no provider, show the approved choices of each area word for word, link only to official pages, and lead to the
// focused entry of the family route with the dev manager's area ids (16.12). Published on the public launch day only (decision ה5).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pages, content } = require('../scripts/render-area-pages');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').split('\r\n').join('\n');
const IDS = ['tax-refunds', 'business', 'national-insurance', 'gov-areas', 'mortgage', 'insurance-pension', 'child-savings', 'withdrawals'];   // the dev manager's area ids, 16.12
const OFFICIAL = /^https:\/\/(www\.gov\.il|www\.btl\.gov\.il|harb\.cma\.gov\.il|nihul\.cma\.gov\.il|itur\.mof\.gov\.il)\//;
// the providers' names are never written in this public repository: they are read from the private content when it is here (the first word of each label)
const PRIVATE = [process.env.FAMILY_DIR, path.join(ROOT, 'docs', 'research', 'handoff-v10'), path.join(ROOT, '..', 'yosi-1', 'docs', 'research', 'handoff-v10')].filter(Boolean).map((d) => path.join(d, 'family-content.json')).find((f) => fs.existsSync(f));
const NAMES = PRIVATE ? Object.values(JSON.parse(fs.readFileSync(PRIVATE, 'utf8')).providerLabels || {}).map((n) => String(n).split(' ')[0]).filter((w) => w.length > 2 && w !== 'משרד') : [];
const PROVIDERS = NAMES.length ? new RegExp(NAMES.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')) : /(?!)/;
const HIDDEN = /ארנונה|כספים אבודים|כסף אבוד|תלוש|הוצאות הבית|שכר דירה|בנקאות|לימודים ותעסוקה/;
const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<span class="sr">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the committed pages are exactly what the generator writes, one per area and one for the full check', () => {
  assert.deepEqual(content.areas.map((a) => a.slug), IDS);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'kaspchem/topics')).sort(), IDS.map((s) => s + '.html').sort());
  for (const p of pages()) assert.equal(read(p.file), p.html, p.file + ' is out of date: run node scripts/render-area-pages.js');
});

test('each area page: its own address, an indexable page with a search description, one heading, and the approved choices word for word', () => {
  const titles = new Set();
  for (const a of content.areas) {
    const h = read('kaspchem/topics/' + a.slug + '.html');
    assert.ok(h.includes('<link rel="canonical" href="https://kaspchem.com/kaspchem/topics/' + a.slug + '">'), a.slug);
    assert.ok(h.includes('<title>' + a.name + ' – כספכם</title>'), a.slug);
    assert.ok(!/noindex/.test(h), a.slug);
    assert.ok(a.description.length >= 90 && a.description.length <= 155, a.slug + ': description length ' + a.description.length);
    assert.equal((h.match(/<h1>/g) || []).length, 1, a.slug);
    assert.ok(h.includes('<meta property="og:site_name" content="כספכם">'), a.slug);
    const list = h.split('<h2>מה אפשר לבדוק כאן</h2>')[1].split('</ul>')[0];
    assert.deepEqual([...list.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1].replace(/&quot;/g, '"')), a.options, a.slug);
    titles.add(a.name);
  }
  assert.equal(titles.size, 8);
});

test('the button of an area leads to its focused entry and the second one to the full check; nothing personal in an address (ה12)', () => {
  for (const a of content.areas) {
    const h = read('kaspchem/topics/' + a.slug + '.html');
    const go = [...h.matchAll(/<a class="btn" href="([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(go, Array(2).fill('/kaspchem/family?entry=focus&amp;area=' + a.slug), a.slug + ': top and bottom');
    assert.equal((h.match(/<a class="btn link" href="\/kaspchem\/full-check">/g) || []).length, 2, a.slug);
  }
  const f = read('kaspchem/full-check.html');
  assert.deepEqual([...f.matchAll(/<a class="btn" href="([^"]+)">/g)].map((m) => m[1]), ['/kaspchem/family', '/kaspchem/family']);
});

test('no price, no provider, no hidden area, no promise; the common explanation says some professional services are free and some paid', () => {
  for (const p of pages()) {
    const t = textOf(read(p.file));
    assert.doesNotMatch(t, /₪|ש״ח|\d+\s*%/, p.file + ': a price');
    assert.doesNotMatch(t, PROVIDERS, p.file + ': a provider name');
    assert.doesNotMatch(t, HIDDEN, p.file + ': a hidden area');
    assert.doesNotMatch(t, /מובטח|מבטיחים|בוודאות|בטוח שמגיע/, p.file + ': a promise');
    assert.ok(t.includes('חלק מהשירותים המקצועיים ניתנים ללא עלות, וחלקם בתשלום.'), p.file + ': the owner\'s third correction');
    assert.ok(t.includes('כספכם אינו גוף ממשלתי.'), p.file);
  }
});

test('the owner\'s corrections of 16.12: national insurance says not every second income needs coordination; Har HaKesef as on its official page', () => {
  assert.ok(textOf(read('kaspchem/topics/national-insurance.html')).includes('לא כל מצב של כמה מקורות הכנסה מחייב תיאום דמי ביטוח לאומי.'));
  const ins = textOf(read('kaspchem/topics/insurance-pension.html'));
  assert.ok(ins.includes('מאתר קופות גמל, קרנות פנסיה, קרנות השתלמות, ביטוחי חיים עם חיסכון, ופוליסות למקרה מוות בלי חיסכון'));
  const kids = textOf(read('kaspchem/topics/child-savings.html'));
  assert.ok(kids.includes('אפשר גם להגיש את הבקשה בעצמכם, ישירות לקופה או לבנק, ללא עלות.'), 'א-1ב');
});

test('every outside link is an official page, opens in a new tab without a referrer; the mortgage page has none until one is checked', () => {
  for (const p of pages()) {
    const h = read(p.file);
    for (const m of h.matchAll(/<a href="(https?:\/\/[^"]+)"([^>]*)>/g)) {
      assert.match(m[1], OFFICIAL, p.file + ': ' + m[1]);
      assert.match(m[2], /target="_blank" rel="noopener noreferrer"/, p.file + ': ' + m[1]);
    }
  }
  assert.ok(!/<h2>מקורות רשמיים<\/h2>/.test(read('kaspchem/topics/mortgage.html')));
});

test('structured data: a WebPage of the one organisation and a breadcrumb; no service, offer or FAQ; no inline script', () => {
  for (const p of pages()) {
    const h = read(p.file);
    const m = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(m.length, 1, p.file);
    const g = JSON.parse(m[0][1])['@graph'];
    assert.deepEqual(g.map((x) => x['@type']), ['WebPage', 'BreadcrumbList'], p.file);
    assert.deepEqual(g[0].about, { '@id': 'https://kaspchem.com/#org' });
    assert.doesNotMatch(m[0][1], /Service|Offer|FAQPage|author|price/);
    assert.equal((h.match(/<script(?![^>]*(src=|application\/ld\+json))[^>]*>/g) || []).length, 0, p.file);
    assert.equal(h.split('<script src="/kaspchem/assets/site-tools.js"').length - 1, 1, p.file);
  }
});

test('the page of the areas links every area page and the page about the full check; the sitemap lists all ten pages', () => {
  const t = read('kaspchem/topics.html');
  assert.deepEqual([...t.matchAll(/<a class="tile" href="\/kaspchem\/topics\/([a-z-]+)">/g)].map((m) => m[1]), IDS);
  assert.ok(t.includes('<a class="qk-tile" href="/kaspchem/full-check">'));
  assert.ok(t.includes('<meta name="description" content="' + content.hub.description + '">'));
  const locs = [...read('kaspchem/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  for (const u of ['https://kaspchem.com/kaspchem/topics', 'https://kaspchem.com/kaspchem/full-check'].concat(IDS.map((s) => 'https://kaspchem.com/kaspchem/topics/' + s))) assert.ok(locs.includes(u), u);
});

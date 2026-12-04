'use strict';
// The privacy policy of Kaspchem (the lawyer, 4.12) says that the site uses no analytics, no tracking pixels and no external fonts. kaspchem.com is served by the same Netlify site as matzpenkalkali.com,
// whose pages do load analytics, so every such page must be moved away from the kaspchem.com host (netlify.toml), and nothing of Kaspchem itself may load any of it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['node_modules', 'tests', 'scripts', 'docs', 'db', 'netlify', '.git', '.netlify', 'test-results', 'playwright-report']);   // never served (404 rules) or not part of the site
const TRACKING = /googletagmanager\.com|google-analytics\.com|\bgtag\s*\(|fonts\.googleapis\.com|fonts\.gstatic\.com|connect\.facebook\.net|hotjar|clarity\.ms/i;
function files(dir, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) { if (!SKIP.has(e.name)) files(path.join(dir, e.name), out); } else if (/\.(html|js)$/.test(e.name)) out.push(path.relative(ROOT, path.join(dir, e.name)).split(path.sep).join('/')); } return out; }
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const toml = read('netlify.toml').replace(/\r\n/g, '\n');
const written = toml.split('[[redirects]]').slice(1).map((b) => ({ from: (/from = "([^"]*)"/.exec(b) || [])[1], to: (/to = "([^"]*)"/.exec(b) || [])[1], force: /force = true/.test(b.split('[[')[0]) }));
const rules = written.map((r) => ({ ...r, from: r.from && decodeURI(r.from), to: r.to && decodeURI(r.to) }));   // a Hebrew address is written percent-encoded
const moved = (urlPath) => rules.some((r) => r.force && r.to && r.to.startsWith('https://matzpenkalkali.com/') && (r.from === 'https://kaspchem.com' + urlPath || (r.from.endsWith('/*') && ('https://kaspchem.com' + urlPath).startsWith(r.from.slice(0, -1)))));

test('every address in a redirect rule is plain ASCII: Netlify drops a rule that holds other characters (it did so for the Hebrew addresses, 4.12)', () => {
  for (const r of written) for (const v of [r.from, r.to]) assert.ok(!v || /^[\x20-\x7e]+$/.test(v), v);
});

test('nothing of Kaspchem, and no page linked from it, loads analytics, tracking or external fonts', () => {
  const own = files(path.join(ROOT, 'kaspchem'), []).concat(files(path.join(ROOT, 'admin', 'kaspchem'), []), ['accessibility.html']);
  for (const f of own) assert.ok(!TRACKING.test(read(f)), f);
  // the accessibility statement is shared with Matzpen and carries its launch banner (an e-mail sign-up with external fonts): the banner does nothing on the kaspchem.com host, before it loads anything
  const banner = read('static/launch-banner.js'), guard = banner.indexOf(String.raw`if (/(^|\.)kaspchem\.com$/i.test(loc.hostname)) return;`);
  assert.ok(guard > 0 && guard < banner.indexOf('var KEY') && guard < banner.indexOf('fonts.googleapis.com') && guard < banner.indexOf('fetch('), 'the guard comes before anything is stored, loaded or sent');
});

test('every other page of the site that loads analytics or external fonts is moved from kaspchem.com to matzpenkalkali.com, in both spellings of its address', () => {
  const pages = files(ROOT, []).filter((f) => f.endsWith('.html') && !f.startsWith('kaspchem/') && !f.startsWith('admin/') && TRACKING.test(read(f)));
  assert.ok(pages.length > 5, 'the pages of Matzpen are found');
  for (const f of pages) {
    if (f === 'index.html') continue;   // kaspchem.com/ and kaspchem.com/index.html already show the Kaspchem home page (tests/seo-domain.test.js)
    for (const p of ['/' + f, '/' + f.replace(/(\/index)?\.html$/, '')]) assert.ok(moved(p), 'no rule moves kaspchem.com' + p);
  }
  assert.ok(rules.some((r) => r.from === 'https://kaspchem.com/' && r.to === '/kaspchem/index.html' && r.force));
  assert.ok(rules.some((r) => r.from === 'https://kaspchem.com/index.html' && r.force));
});

test('the rules of this kind name only the kaspchem.com host: matzpenkalkali.com is served as it was', () => {
  for (const r of rules.filter((x) => x.to && x.to.startsWith('https://matzpenkalkali.com/'))) assert.ok(r.from.startsWith('https://kaspchem.com/'), r.from);
});

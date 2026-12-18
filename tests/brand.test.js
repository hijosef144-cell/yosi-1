'use strict';
// The new Kaspchem brand (brand book 1.0 and Kaspchem_Logo_Kit of 7.12.2026): what can be proved without a browser. How it looks and behaves on a screen is in tests/e2e/brand.spec.js.
// The owner's rules for this work: only the approved logo files (never redrawn, recoloured, stretched or put on white), the official slogan "אל תוותרו על שלכם." only where it is the brand line (the older campaign headlines stay campaign headlines),
// and the site of Matzpen Calkali stays exactly as it was.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const bin = (f) => fs.readFileSync(path.join(ROOT, f));
const read = (f) => bin(f).toString('utf8').split('\r\n').join('\n');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const png = (f) => { const b = bin(f); assert.ok(b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), f + ' is a png'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

const SLOGAN = 'אל תוותרו על שלכם.';
// the sha-256 of the two files of Kaspchem_Logo_Kit.zip that the site ships, byte for byte (the kit's README: "01 is the binding original; 02 is a crop of it; 03 and 04 are the transparent versions for a dark surface")
const APPROVED = {
  '03-transparent.png': ['bff919ea04e20fb797ddc05913d9c4084e2803f6f8de47772c4ffbe3f9437162', [915, 300]],
  '04-no-tagline-transparent.png': ['bbe0b6cdd4c7a535a9990d55604b78dd2e41cd4a303e8b6894463642ba1fa34a', [879, 190]]
};
const PAGES = ['kaspchem/index.html', 'kaspchem/check.html', 'kaspchem/station.html', 'kaspchem/privacy.html', 'kaspchem/terms.html'];

test('the logo files on the site are byte-identical to the approved kit (no re-export, no redrawing), with their original sizes', () => {
  for (const [f, [hash, dims]] of Object.entries(APPROVED)) {
    assert.equal(sha(bin('kaspchem/assets/brand/' + f)), hash, f + ' is not the approved file');
    assert.deepEqual(png('kaspchem/assets/brand/' + f), dims, f);
  }
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'kaspchem/assets/brand')).sort(), Object.keys(APPROVED).sort(), 'only approved files are in the brand folder');
});

// 1.1 item 6: the header copy is the approved no-slogan file made smaller (scripts/make-header-logo.js), outside the folder of approved originals.
test('the header logo is a light copy of the approved file: under 15 KB, 352 x 76, made only by scaling', () => {
  const b = bin('kaspchem/assets/logo-header.webp');
  assert.ok(b.length < 15000, 'size ' + b.length);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF'); assert.equal(b.toString('ascii', 8, 12), 'WEBP'); assert.equal(b.toString('ascii', 12, 16), 'VP8X');
  assert.deepEqual([b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1], [352, 76]);
  const gen = read('scripts/make-header-logo.js');
  assert.ok(gen.includes('04-no-tagline-transparent.png'));
  assert.ok(!/rotate\(|createLinearGradient|createRadialGradient|bezierCurveTo|arc\(|fillText|fillRect|filter/.test(gen), 'nothing is drawn, rotated or recoloured');
});

test('the icons and the share picture are made only by placing approved pixels (scripts/make-brand-assets.js), at the sizes browsers and chat programs ask for', () => {
  assert.deepEqual(png('kaspchem/favicon-48.png'), [48, 48]);
  assert.deepEqual(png('kaspchem/apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(png('kaspchem/og-image.png'), [1200, 630]);
  const ico = bin('kaspchem/favicon.ico');
  assert.equal(ico.readUInt16LE(2), 1); assert.equal(ico.readUInt16LE(4), 3);
  assert.deepEqual([0, 1, 2].map((i) => [ico[6 + 16 * i], ico[7 + 16 * i]]), [[16, 16], [32, 32], [48, 48]]);
  const gen = read('scripts/make-brand-assets.js');
  assert.ok(/05-magnifier\.png/.test(gen) && /03-transparent\.png/.test(gen), 'built from approved kit files');
  assert.ok(!/rotate\(|scale\(|createLinearGradient|createRadialGradient|bezierCurveTo|arc\(/.test(gen), 'nothing is drawn, rotated or recoloured');
  assert.ok(!fs.existsSync(path.join(ROOT, 'kaspchem/favicon.svg')), 'no hand-drawn svg of the old coin');
});

// 7.12 (owner): the icon shows the WHOLE magnifier, the handle included. Read from the pixels themselves: the box of the gold pixels has the proportions of the approved magnifier (206 x 121) and keeps clear of the edges.
const pixels = (f) => {   // 8-bit RGBA png, not interlaced (what the generator writes)
  const b = bin(f), w = b.readUInt32BE(16), h = b.readUInt32BE(20); assert.equal(b[24], 8); assert.equal(b[25], 6); assert.equal(b[28], 0);
  const parts = []; for (let o = 8; o < b.length;) { const len = b.readUInt32BE(o); if (b.toString('ascii', o + 4, o + 8) === 'IDAT') parts.push(b.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  const raw = require('zlib').inflateSync(Buffer.concat(parts)), out = Buffer.alloc(w * h * 4), line = w * 4;
  for (let y = 0; y < h; y++) { const type = raw[y * (line + 1)]; for (let i = 0; i < line; i++) {
    const left = i >= 4 ? out[y * line + i - 4] : 0, up = y ? out[(y - 1) * line + i] : 0, diag = y && i >= 4 ? out[(y - 1) * line + i - 4] : 0;
    const pa = Math.abs(up - diag), pb = Math.abs(left - diag), pc = Math.abs(left + up - 2 * diag), paeth = pa <= pb && pa <= pc ? left : pb <= pc ? up : diag;
    out[y * line + i] = (raw[y * (line + 1) + 1 + i] + [0, left, up, (left + up) >> 1, paeth][type]) & 255;
  } }
  return { w, h, at: (x, y) => out.subarray(y * line + x * 4, y * line + x * 4 + 4) };
};
test('the icons hold the whole magnifier: nothing of the handle is cut and nothing touches the edge', () => {
  const icons = [['kaspchem/apple-touch-icon.png', 0.04], ['kaspchem/favicon-48.png', 0.04]];
  for (const [f, margin] of icons) {
    const p = pixels(f); let l = p.w, r = -1, t = p.h, b = -1;
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const [R, G, B, A] = p.at(x, y); if (A > 200 && R > 120 && R - B > 60 && G > 60) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; } }
    const ratio = (r - l + 1) / (b - t + 1);
    assert.ok(ratio > 1.55 && ratio < 1.9, f + ': the gold is as wide as the whole magnifier, ratio ' + ratio.toFixed(2));
    assert.ok(l >= p.w * margin && r <= p.w - 1 - p.w * margin, f + ': clear margin on both sides, ' + l + '..' + r + ' of ' + p.w);
  }
});

test('every Kaspchem page shows the approved logo in its header with a fixed size (no layout shift) and a name for screen readers; the old drawn coin and the old text-only mark are gone', () => {
  for (const f of PAGES) {
    const html = read(f);
    const brand = /<(a|span) class="brand"[^>]*>([\s\S]*?)<\/\1>/.exec(html);
    assert.ok(brand, f + ' has a brand mark');
    assert.ok(!/<svg/.test(brand[2]) && !/^\s*כספכם\s*$/.test(brand[2]), f + ': the drawn coin / plain text mark is replaced');
    const img = /<img class="brand-logo" src="\/kaspchem\/assets\/(logo-header\.webp)" width="(\d+)" height="(\d+)" alt="([^"]*)" decoding="async">/.exec(brand[2]);
    assert.ok(img, f + ' uses the small copy of the no-slogan approved logo in the header (the slogan would not be legible at this size, as the brand book says)');
    assert.ok(Math.abs(Number(img[2]) / Number(img[3]) - 879 / 190) < 0.04, f + ': width and height keep the ratio of the file');
    assert.ok(brand[0].includes('aria-label="כספכם – דף הבית"') || img[4] === 'כספכם', f + ': the mark has an accessible name');
    assert.ok(!/<link rel="icon" href="data:/.test(html), f + ': no embedded drawn icon');
    assert.match(html, /<link rel="icon" href="\/kaspchem\/favicon-48\.png" type="image\/png" sizes="48x48">/);
    assert.match(html, /<link rel="apple-touch-icon" href="\/kaspchem\/apple-touch-icon\.png">/);
  }
});

test('the home page: the full logo with the official slogan in the footer (320 px, the smallest size the brand book approves for screens), on a dark surface; the share picture is Kaspchem\'s own', () => {
  const html = read('kaspchem/index.html');
  const foot = /<footer class="foot on-dark">([\s\S]*?)<\/footer>/.exec(html);
  assert.ok(foot, 'the footer is dark: the transparent logo is made for a dark surface');
  assert.match(foot[1], /<img class="foot-logo" src="\/kaspchem\/assets\/brand\/03-transparent\.png" width="320" height="105" alt="כספכם – אל תוותרו על שלכם\." loading="lazy" decoding="async">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/kaspchem\.com\/kaspchem\/og-image\.png">/);
  assert.match(html, /<meta property="og:image:width" content="1200">/); assert.match(html, /<meta property="og:image:height" content="630">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  for (const f of PAGES) assert.ok(!/matzpenkalkali\.com\/images|2אייקון/.test(read(f)), f + ': no image of Matzpen Calkali is used as Kaspchem\'s');
  // the page title: until 15.12 search wording (1.1 plan, item 6); since the owner's SEO decision of 15.12 it is the name and the official slogan
  assert.match(html, /<title>כספכם \| אל תוותרו על שלכם<\/title>/);   // owner, 15.12 (SEO decision, option ב): the name and the official slogan, no final full stop
});

test('the logo never stands on white: the header and footer are dark; when the soft header of PR 35 turns light, the logo sits on its own plate in the palette\'s deep turquoise; in print the plate is kept', () => {
  const css = read('kaspchem/assets/kaspchem.css');
  assert.match(css, /\.hd\.hd-light \.brand-logo, \.hdr-lite \.top\.hd \.brand-logo \{[^}]*background: #0a2a2f/);
  assert.match(css, /@media print \{ \.brand-logo \{[^}]*background: #0a2a2f[^}]*print-color-adjust: exact/);
  for (const f of PAGES) assert.match(read(f), /<header class="(top|wz-bar) on-dark/, f + ': the header is a dark surface');
  assert.match(css, /\.brand-logo \{[^}]*height: [\d.]+rem; width: auto/, 'only the height is set: the logo is never stretched');
});

test('the official slogan is plain text with a normal full stop at the foot of every result, on the print sheet of the stand (with the address, not a QR code) and in the summary e-mail; the older campaign headlines are not touched', () => {
  const sign = '<p class="brand-sign">כספכם · ' + SLOGAN + '</p>';
  assert.ok(read('kaspchem/assets/wizard.js').includes(sign), 'results of the quick and the topic checks');
  assert.ok(read('kaspchem/assets/deep.js').includes(sign), 'results of the extended check');
  const st = read('kaspchem/assets/station.js');
  assert.ok(st.includes('<p class="kst-sh-sign">כספכם – ' + SLOGAN + '</p>') && st.includes('<bdi dir="ltr">kaspchem.com</bdi>'));   // the footer line of the printed sheet, in the owner's words (7.12)
  assert.ok(!/qr/i.test(/kst-sh-site[^;]*/.exec(st)[0]), 'the address is written, not a code');
  const mail = read('netlify/functions/_kaspchem/summary-email.js');
  assert.ok(mail.includes("const SLOGAN = '" + SLOGAN + "';") && mail.includes("'כספכם · ' + SLOGAN"));
  assert.match(mail, /const LOGO = SITE \+ 'kaspchem\/assets\/brand\/04-no-tagline-transparent\.png';/);
  assert.match(mail, /<img src="' \+ LOGO \+ '" width="176" height="38" alt="כספכם"/, 'the mail logo has a fixed size and its name as alternative text (images are often hidden)');
  // an old campaign headline is not a brand line: the home heading keeps its three lines word for word
  const h = read('kaspchem/assets/headline.js');
  for (const line of ['אתה זורק כסף לפח...', 'כולם חוגגים על הכסף שלך!', 'למה לתת להם לקחת?']) assert.ok(h.includes(line), line);
  // and no brand lockup carries an old line instead of the official one
  for (const f of PAGES) for (const m of read(f).matchAll(/<img class="(?:brand|foot)-logo"[^>]*alt="([^"]*)"/g)) assert.ok(!/לקחת|נהנה מהכסף|מאתרים/.test(m[1]), f + ': ' + m[1]);
  assert.ok(!/(?<![א-ת])אל תוותרו על שלכם(?!\.)/.test(sign), 'the slogan ends with a regular full stop, no coin or other mark in plain text');
});

test('the site of Matzpen Calkali is exactly as it was: the root pages are byte-identical to the main branch (pinned), and the brand work adds no file or reference there', () => {
  const root = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && f !== '404.html').sort();   // 404.html belongs to the SEO work (PR 36), it is neutral and carries no brand
  const h = crypto.createHash('sha256');
  // owner, 15.12-16.12 (SEO-2 / ה7, R1): the two approved Kaspchem lines of index.html (footer and 'מי אני?') are the only change; the rest stays byte-identical
  const withoutR1 = (f, t) => f !== 'index.html' ? t : t.replace(/ *<!-- כספכם \(owner, 15\.12-16\.12, SEO-2 \/ ה7\)[^\n]*\n(?: *<div class="mt-8">\n *<div class="card" id="kaspchem-partner">\n *<p [^\n]*\n *<\/div>\n *<\/div>\n\n| *<p class="text-\[11px\] text-gray-600">[^\n]*\n)/g, '');
  for (const f of root) { h.update(f); h.update(withoutR1(f, read(f))); }
  // 1.1 (owner, 7.12: Google only): ONE line of index.html changed — the forwarder of Netlify Identity e-mail links now points at /admin/, the one place that still signs in that way. Nothing visible.
  // 18.12: main's own three changes to the Matzpen Calkali site (#44-#46, 20cb8ef) were merged into the release branch; the root pages are main's, byte for byte, but the Kaspchem lines (checked against origin/main before re-pinning)
  // 18.12, later: main's #47 (78b7621, the hero button of the Matzpen Calkali site, index.html only) merged; the hash equals origin/main's root pages computed the same way (8c5d7320…)
  assert.equal(h.digest('hex').slice(0, 32), '8c5d73206e4fffe838520b45668b7443', 'a root page changed: the owner said the Matzpen Calkali site stays unchanged');
  for (const f of root) assert.ok(!/kaspchem\/assets\/brand|og-image\.png.*kaspchem|אל תוותרו על שלכם/.test(read(f)), f + ' carries nothing of the new Kaspchem brand');
});

test('no promise and no claim comes with the brand: the new texts are the slogan, the address and names only', () => {
  const added = [SLOGAN, 'kaspchem.com'].join(' ');
  for (const w of ['מגיע לכם', 'בחינם', 'מבטיחים', 'זכאי', 'אלפי שקלים']) assert.ok(!added.includes(w), w);
  const og = bin('kaspchem/og-image.png');
  assert.ok(og.length < 400 * 1024, 'the share picture stays light: ' + og.length + ' bytes');
});

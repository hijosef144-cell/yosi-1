'use strict';
// Run by hand after the letters or the sizes of the results summary changed:   node scripts/build-results-font.js
// The summary PDF of "results only" (s-9a) is put together on the server, where there is no browser and no font engine. So the site's own fonts (Heebo, Frank Ruhl Libre, kaspchem/assets/fonts) are drawn
// here once, letter by letter, in the installed browser, at the few sizes the summary uses; family/results-pdf.js sets any text from them (Hebrew needs no joining of letters). Local tool: no network.
const fs = require('fs'), path = require('path'), http = require('http'), zlib = require('zlib');
const { chromium } = require('@playwright/test');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'family', 'results-font.js');
// the letters: Hebrew, digits, the Latin of an address, and the marks the words use
const CHARS = [...'אבגדהוזחטיכךלמםנןסעפףצץקרשת', ...'0123456789', ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', ...' .,:;!?()"\'״׳-–—/·%₪+&@׀'];
// the sizes of the pages of details, in the letters of the certificate (its display font at 900, as certificate.css asks for it, and Heebo)
const STYLES = { dt: ["'Frank Ruhl Libre'", 900, 74], dp: ["'Frank Ruhl Libre'", 900, 40], st: ['Heebo', 700, 29], b: ['Heebo', 400, 26], s: ['Heebo', 400, 23], n: ['Heebo', 400, 20] };
const TYPES = { '.css': 'text/css', '.woff2': 'font/woff2' };
const PAGE = '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><link rel="stylesheet" href="/kaspchem/assets/fonts.css"><body><canvas id="c"></canvas><div style="font-family:Heebo;font-weight:400">א a</div><div style="font-family:Heebo;font-weight:700">א a</div><div style="font-family:\'Frank Ruhl Libre\';font-weight:700">א a</div><div style="font-family:\'Frank Ruhl Libre\';font-weight:900">א a</div>';

(async () => {
  const server = http.createServer((q, r) => { const u = new URL(q.url, 'http://x').pathname; if (u === '/') { r.setHeader('Content-Type', 'text/html; charset=utf-8'); return r.end(PAGE); } const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' }), page = await browser.newPage();
  await page.goto('http://localhost:' + server.address().port + '/');
  const out = {};
  for (const [name, [family, weight, size]] of Object.entries(STYLES)) {
    const got = await page.evaluate(async ([family, weight, size, chars]) => {
      const font = weight + ' ' + size + 'px ' + family; await document.fonts.load(font, 'אבגabc'); await document.fonts.ready;
      const c = document.getElementById('c'), x = c.getContext('2d', { willReadFrequently: true }); x.font = font;
      const m = x.measureText('אבגדהלקפשבb|lg'), asc = Math.ceil(m.actualBoundingBoxAscent) + 2, desc = Math.ceil(m.actualBoundingBoxDescent) + 2, H = asc + desc, pad = Math.ceil(size / 3), glyphs = {};
      for (const ch of chars) {
        const adv = x.measureText(ch).width, W = Math.ceil(adv) + 2 * pad; c.width = W; c.height = H; x.font = font; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.fillStyle = '#000'; x.direction = 'ltr'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillText(ch, pad, asc);
        const d = x.getImageData(0, 0, W, H).data, cov = new Array(W * H); for (let i = 0; i < W * H; i++) cov[i] = 255 - d[i * 4];
        glyphs[ch] = { a: Math.round(adv * 100) / 100, w: W, x: pad, cov };
      }
      return { H, asc, glyphs };
    }, [family, weight, size, CHARS]);
    const parts = []; let off = 0; const glyphs = {};
    for (const [ch, g] of Object.entries(got.glyphs)) { parts.push(Buffer.from(g.cov)); glyphs[ch] = [g.a, g.w, g.x, off]; off += g.cov.length; }
    out[name] = { size, H: got.H, asc: got.asc, glyphs, bits: zlib.deflateSync(Buffer.concat(parts), { level: 9 }).toString('base64') };
  }
  await browser.close(); server.close();
  fs.writeFileSync(OUT, "'use strict';\n// Made by scripts/build-results-font.js from the site's own fonts (SIL Open Font License 1.1, kaspchem/assets/fonts). Do not edit by hand.\nmodule.exports = " + JSON.stringify(out) + ';\n');
  console.log('written', OUT, Math.round(fs.statSync(OUT).size / 1024) + ' KB');
})().catch((e) => { console.error(e); process.exit(1); });

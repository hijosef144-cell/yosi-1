'use strict';
// Run by hand after the design of the certificate (kaspchem/assets/certificate.js / certificate.css) or a drawing of an area changed:   node scripts/build-certificate-art.js
// An e-mail program cannot show that design, so the certificate that is mailed is a picture of the very same page. This script photographs the real certificate in the installed browser: one empty sheet for every number
// of areas, and every area in every place it can stand in. family/certificate.js puts them together for each family. Local tool: no network, nothing of any family, not part of the site.
const fs = require('fs'), path = require('path'), http = require('http'), zlib = require('zlib');
const { chromium } = require('@playwright/test');
const P = require('../netlify/functions/_kaspchem/family/png');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'family', 'certificate-art.js'), WIDTH = 1240;   // A4 at 150 dots an inch
const AREAS = [['mort', 'משכנתאות ומימון', 'mortgage-yes'], ['ins', 'ביטוחים ופנסיה', 'shield'], ['tax', 'מיסוי ועסקים', 'payslip'], ['bureau', 'בירוקרטיה ממשלתית', 'doc-ok'], ['ni', 'ביטוח לאומי', 'birth'], ['save', 'חיסכון והשקעות', 'savings'], ['housing', 'סיוע בשכר דירה', 'home-rent']].map(([id, name, icon]) => ({ id, name, icon }));
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };
const PAGE = '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><link rel="stylesheet" href="/kaspchem/assets/fonts.css"><link rel="stylesheet" href="/kaspchem/assets/kaspchem.css"><link rel="stylesheet" href="/kaspchem/assets/certificate.css"><style>html{font-size:16px!important}body{margin:0;background:#fff}.cert{width:' + WIDTH + 'px!important;max-width:none!important;height:1754px;aspect-ratio:auto;box-shadow:none!important}</style><body><div id="a"></div><script src="/kaspchem/assets/deep-art.js"></script><script src="/kaspchem/assets/certificate.js"></script>';

(async () => {
  const server = http.createServer((q, r) => { const u = new URL(q.url, 'http://x').pathname; if (u === '/') { r.setHeader('Content-Type', 'text/html; charset=utf-8'); return r.end(PAGE); } const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' }), page = await browser.newPage({ viewport: { width: WIDTH, height: 1754 } });
  await page.goto('http://localhost:' + server.address().port + '/');
  const draw = async (list, hide) => { await page.evaluate(async ([l, h]) => { document.getElementById('a').innerHTML = window.KaspCertificate.html(l, window.KaspArt.icon); document.querySelector('.cert-a').style.visibility = h ? 'hidden' : ''; await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())); }, [list, hide]); };
  const whole = async () => P.decode(await page.screenshot({ clip: { x: 0, y: 0, width: WIDTH, height: 1754 } }));
  const boxes = () => page.evaluate(() => [...document.querySelectorAll('.cert-a li')].map((e) => { const b = e.getBoundingClientRect(); return [Math.floor(b.left), Math.floor(b.top), Math.ceil(b.right), Math.ceil(b.bottom)]; }));
  const cut = (img, [x0, y0, x1, y1]) => { const w = x1 - x0, h = y1 - y0, data = Buffer.alloc(w * h * 3); for (let r = 0; r < h; r++) img.data.copy(data, r * w * 3, ((y0 + r) * img.w + x0) * 3, ((y0 + r) * img.w + x1) * 3); return { w, h, data }; };
  const pack = (img) => P.png(img, zlib.constants && P.body(img, 9)).toString('base64'), sheets = {}, N = AREAS.length; let link = null, first = null;
  // the empty sheets are the same but for the number and the words about it: the first is kept whole, of the others only the part that differs
  const differs = (a, b) => { let x0 = a.w, y0 = a.h, x1 = 0, y1 = 0; for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const i = (y * a.w + x) * 3; if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) { if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; } } return [x0, y0, x1, y1]; };
  for (let n = 1; n <= N; n++) {
    await draw(AREAS.slice(0, n), true); const base = await whole(), at = await boxes(), tiles = {};
    if (!link) link = await page.evaluate((w) => { const b = document.querySelector('.cert-u').getBoundingClientRect(); return [b.left / w, b.top / 1754, b.right / w, b.bottom / 1754].map((v) => Math.round(v * 1000) / 1000); }, WIDTH);
    for (let k = 0; k <= N - n; k++) {   // the areas keep their order, so place s holds only the areas s … s + (N - n)
      await draw(Array.from({ length: n }, (_, s) => AREAS[s + k]), false); const now = await boxes(), shot = await whole();
      if (JSON.stringify(now) !== JSON.stringify(at)) throw new Error('the places moved with the words: ' + n + ' / ' + k);
      for (let s = 0; s < n; s++) tiles[s + ':' + AREAS[s + k].id] = pack(cut(shot, at[s]));
    }
    const d = first && differs(first, base); if (!first) first = base;
    sheets[n] = { base: d ? pack(cut(base, d)) : pack(base), from: d ? [d[0], d[1]] : [0, 0], at: at.map((b) => [b[0], b[1]]), tiles };
  }
  await browser.close(); server.close();
  fs.writeFileSync(OUT, "'use strict';\n// Made by scripts/build-certificate-art.js from the real certificate. Do not edit by hand.\nmodule.exports = " + JSON.stringify({ areas: Object.fromEntries(AREAS.map((a) => [a.id, a.name])), link, sheets }) + ';\n');
  console.log('ok', (fs.statSync(OUT).size / 1048576).toFixed(2) + ' MB');
})().catch((e) => { console.error(e); process.exit(1); });

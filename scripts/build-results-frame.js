'use strict';
// Run by hand after the design of the certificate changed:   node scripts/build-results-frame.js
// The "results only" summary (s-9a) opens with the certificate itself (certificate-art.js, untouched) and goes on with pages of details in the same design (the owner, 17.12).
// This script photographs, from the very same certificate page in the installed browser: the empty frame (the band with the logo, the gold frame, the corners and the address), and for every area a
// wide card in the style of the certificate's cards (the same icon, border and letters). family/results-pdf.js puts the pages together and sets the words. Local tool: no network, nothing of any family.
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('@playwright/test');
const P = require('../netlify/functions/_kaspchem/family/png');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'family', 'results-frame.js'), WIDTH = 1240, HEIGHT = 1754;   // A4 at 150 dots an inch
const AREAS = [['mort', 'משכנתאות ומימון', 'mortgage-yes'], ['ins', 'ביטוחים ופנסיה', 'shield'], ['tax', 'מיסוי ועסקים', 'payslip'], ['bureau', 'בירוקרטיה ממשלתית', 'doc-ok'], ['ni', 'ביטוח לאומי', 'birth'], ['save', 'חיסכון והשקעות', 'savings'], ['housing', 'סיוע בשכר דירה', 'home-rent']].map(([id, name, icon]) => ({ id, name, icon }));
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };
// the certificate page exactly as build-certificate-art.js photographs it, and a style that hides the inside of the sheet (it keeps its place, so the frame does not move) and draws one wide card
const PAGE = '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><link rel="stylesheet" href="/kaspchem/assets/fonts.css"><link rel="stylesheet" href="/kaspchem/assets/kaspchem.css"><link rel="stylesheet" href="/kaspchem/assets/certificate.css"><style>html{font-size:16px!important}body{margin:0;background:#fff}.cert{width:' + WIDTH + 'px!important;max-width:none!important;height:' + HEIGHT + 'px;aspect-ratio:auto;box-shadow:none!important}' +
  '.blank .cert-seal,.blank .cert-h,.blank .cert-p,.blank .cert-b,.blank .cert-a,.blank .cert-t,.blank .cert-i{visibility:hidden}.cert .cert-a.wide{grid-template-columns:1fr!important;width:80cqw!important;margin:0!important}.cert .cert-a.wide li{min-height:7.6cqw}</style><body><div id="a"></div><script src="/kaspchem/assets/deep-art.js"></script><script src="/kaspchem/assets/certificate.js"></script>';

(async () => {
  const server = http.createServer((q, r) => { const u = new URL(q.url, 'http://x').pathname; if (u === '/') { r.setHeader('Content-Type', 'text/html; charset=utf-8'); return r.end(PAGE); } const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(r); });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' }), page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  await page.goto('http://localhost:' + server.address().port + '/');
  const shot = async () => P.decode(await page.screenshot({ clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }));
  const cut = (img, [x0, y0, x1, y1]) => { const w = x1 - x0, h = y1 - y0, data = Buffer.alloc(w * h * 3); for (let r = 0; r < h; r++) img.data.copy(data, r * w * 3, ((y0 + r) * img.w + x0) * 3, ((y0 + r) * img.w + x1) * 3); return { w, h, data }; };
  const pack = (img) => P.png(img, P.body(img, 9)).toString('base64');
  // 1. the empty frame, and where things are on it
  await page.evaluate(async (a) => { document.getElementById('a').innerHTML = window.KaspCertificate.html(a, window.KaspArt.icon); document.querySelector('.cert').classList.add('blank'); await document.fonts.ready; }, AREAS.slice(0, 1));
  await page.waitForTimeout(300);
  const frame = await shot();
  const box = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.floor(b.left), Math.floor(b.top), Math.ceil(b.right), Math.ceil(b.bottom)]; }, sel);
  const geo = { top: (await box('.cert-top'))[3], pill: await box('.cert-u'), inner: await box('.cert-in') };
  // 2. one wide card for every area, in the style of the certificate's cards
  const cards = {};
  for (const a of AREAS) {
    await page.evaluate(async (x) => { const ul = document.querySelector('.cert-a'); ul.className = 'cert-a wide'; ul.style.cssText = 'grid-template-columns:1fr;width:80cqw;margin:0;visibility:visible'; ul.innerHTML = '<li style="width:100%;max-width:none;justify-self:stretch;box-sizing:border-box">' + window.KaspArt.icon(x.icon) + '<span>' + x.name + '</span></li>'; ul.style.visibility = 'visible'; await document.fonts.ready; }, a);
    await page.waitForTimeout(150);
    const b = await box('.cert-a li'), img = await shot();
    cards[a.id] = { name: a.name, png: pack(cut(img, [b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2])) };
  }
  await browser.close(); server.close();
  fs.writeFileSync(OUT, "'use strict';\n// Made by scripts/build-results-frame.js from the real certificate. Do not edit by hand.\nmodule.exports = " + JSON.stringify({ width: WIDTH, height: HEIGHT, geo, frame: pack(frame), cards }) + ';\n');
  console.log('ok', Math.round(fs.statSync(OUT).size / 1024) + ' KB', JSON.stringify(geo));
})().catch((e) => { console.error(e); process.exit(1); });

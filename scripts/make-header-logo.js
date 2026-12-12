'use strict';
// 1.1 item 6: the header of every page loads the logo, and the approved file is 95 KB at 879 px wide while it is shown at most 176 px wide. This makes a SMALLER COPY of that approved file and nothing else:
// the same pixels scaled down in halves, nothing redrawn, recoloured, cropped or re-typeset, at twice the largest size on screen (so it stays sharp on dense screens).
//   kaspchem/assets/logo-header.webp  <-  kaspchem/assets/brand/04-no-tagline-transparent.png (that file stays, byte for byte)
// Usage: node scripts/make-header-logo.js   (needs the same Edge/Chrome that the browser tests use, PW_CHANNEL, default msedge). The output is committed.
const fs = require('fs'), path = require('path');
const { chromium } = require('@playwright/test');

const SRC = path.join(__dirname, '..', 'kaspchem/assets/brand/04-no-tagline-transparent.png');
const OUT = path.join(__dirname, '..', 'kaspchem/assets/logo-header.webp');
const WIDTH = 352;   // 2 x 176 px

(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
  const page = await browser.newPage();
  const b64 = await page.evaluate(async ([src, width]) => {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const height = Math.round(width * img.height / img.width);
    const step = (from, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, w, h); return c; };
    let cur = img, w = img.width, h = img.height;
    while (w / 2 >= width) { w = Math.round(w / 2); h = Math.round(h / 2); cur = step(cur, w, h); }
    return step(cur, width, height).toDataURL('image/webp', 0.92).split(',')[1];
  }, ['data:image/png;base64,' + fs.readFileSync(SRC).toString('base64'), WIDTH]);
  const out = Buffer.from(b64, 'base64'); fs.writeFileSync(OUT, out);
  await browser.close();
  console.log('written', OUT, out.length, 'bytes');
})().catch((e) => { console.error(e); process.exit(1); });

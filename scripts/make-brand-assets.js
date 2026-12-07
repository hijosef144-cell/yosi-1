'use strict';
// Builds the four small files the logo kit does not contain, ONLY by placing pixels of the approved kit files (nothing is redrawn, recoloured, rotated or re-typeset):
//   kaspchem/favicon-48.png, kaspchem/favicon.ico (16 + 32 + 48 px, PNG inside), kaspchem/apple-touch-icon.png (180 px)  <- the WHOLE 05-magnifier.png (lens and full handle) on a deep-turquoise square
//   kaspchem/og-image.png (1200x630, the share picture)                                                              <- 03-transparent.png at its own size on a deep-turquoise field, and the address as text
// Usage: node scripts/make-brand-assets.js <folder of the unzipped Kaspchem_Logo_Kit> [output folder, default kaspchem]
// It needs the same Edge/Chrome that the browser tests use (PW_CHANNEL, default msedge). The output is committed; the test tests/brand.test.js pins the approved sources and the sizes.
const fs = require('fs'), path = require('path');
const { chromium } = require('@playwright/test');

const KIT = process.argv[2], OUT = process.argv[3] || path.join(__dirname, '..', 'kaspchem');
if (!KIT) { console.error('usage: node scripts/make-brand-assets.js <logo kit folder> [output folder]'); process.exit(2); }
const uri = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(KIT, f)).toString('base64');
const PLATE = '#0A2A2F';   // "deep turquoise" of the brand book palette (the site's --deep)

(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
  const page = await browser.newPage();
  await page.setContent('<canvas id="c"></canvas>');
  const draw = (spec) => page.evaluate(async (s) => {
    const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const c = document.getElementById('c'); c.width = s.w; c.height = s.h; const x = c.getContext('2d');
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    if (s.kind === 'icon') {
      const img = await load(s.src), r = s.w * 0.22;
      x.fillStyle = s.plate; x.beginPath(); x.roundRect(0, 0, s.w, s.h, r); x.fill();
      // the whole magnifier, nothing cut: it is wider than tall (206 x 121), so the width decides; the same clear margin at every size, so the end of the handle never touches the edge
      const dw = Math.round(s.w * 0.88), dh = Math.round(dw * img.height / img.width);
      // shrink in halves: one large step down loses the thin lines of the sign inside the lens
      let src = img, sw = img.width, sh = img.height;
      while (sw / 2 >= dw) { const t = document.createElement('canvas'); t.width = Math.round(sw / 2); t.height = Math.round(sh / 2); const tx = t.getContext('2d'); tx.imageSmoothingEnabled = true; tx.imageSmoothingQuality = 'high'; tx.drawImage(src, 0, 0, t.width, t.height); src = t; sw = t.width; sh = t.height; }
      x.drawImage(src, 0, 0, sw, sh, Math.floor((s.w - dw) / 2), Math.round((s.h - dh) / 2), dw, dh);
    } else {
      const img = await load(s.src);
      x.fillStyle = s.plate; x.fillRect(0, 0, s.w, s.h);
      const lw = img.width, lh = img.height, lx = (s.w - lw) / 2, ly = (s.h - lh) / 2 - 36;   // the logo at its own pixel size: nothing is scaled
      x.drawImage(img, lx, ly);
      x.fillStyle = '#F4D27F'; x.font = '600 38px Arial, Helvetica, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      x.fillText('kaspchem.com', s.w / 2, ly + lh + 92);
    }
    return c.toDataURL('image/png').split(',')[1];
  }, spec);
  const png = async (f, spec) => { const b = Buffer.from(await draw(spec), 'base64'); fs.writeFileSync(path.join(OUT, f), b); return b; };

  const mag = uri('05-magnifier.png');
  await png('favicon-48.png', { kind: 'icon', w: 48, h: 48, src: mag, plate: PLATE });
  const p32 = await draw({ kind: 'icon', w: 32, h: 32, src: mag, plate: PLATE });
  const p16 = await draw({ kind: 'icon', w: 16, h: 16, src: mag, plate: PLATE });
  await png('apple-touch-icon.png', { kind: 'icon', w: 180, h: 180, src: mag, plate: PLATE });
  await png('og-image.png', { kind: 'og', w: 1200, h: 630, src: uri('03-transparent.png'), plate: PLATE });
  // favicon.ico: three PNG images (16, 32 and 48), the container is written by hand
  const images = [[16, Buffer.from(p16, 'base64')], [32, Buffer.from(p32, 'base64')], [48, fs.readFileSync(path.join(OUT, 'favicon-48.png'))]];
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let off = 6 + 16 * images.length;
  const entries = images.map(([size, buf]) => { const e = Buffer.alloc(16); e[0] = size; e[1] = size; e[2] = 0; e[3] = 0; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(buf.length, 8); e.writeUInt32LE(off, 12); off += buf.length; return e; });
  fs.writeFileSync(path.join(OUT, 'favicon.ico'), Buffer.concat([head, ...entries, ...images.map((i) => i[1])]));
  await browser.close();
  console.log('written to', OUT);
})().catch((e) => { console.error(e); process.exit(1); });

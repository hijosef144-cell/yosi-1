'use strict';
// The least of PNG and PDF that the certificate needs, with nothing but node's zlib: read an 8-bit RGB(A) picture, put small pictures on a large one, write it as PNG, and wrap that same data as one A4 page of PDF.
const zlib = require('zlib');

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
const paeth = (a, b, c) => { const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c); return x <= y && x <= z ? a : y <= z ? b : c; };

// -> { w, h, data } with 3 bytes a pixel (an alpha channel is dropped: the pictures are opaque)
function decode(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a png');
  let p = 8, w = 0, h = 0, ch = 3; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); p += 12 + len;
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || (d[9] !== 2 && d[9] !== 6) || d[12]) throw new Error('unsupported png'); ch = d[9] === 6 ? 4 : 3; }
    else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = w * ch, cur = Buffer.alloc(row * h);
  for (let y = 0, i = 0; y < h; y++) {
    const f = raw[i++], o = y * row;
    for (let x = 0; x < row; x++, i++) {
      const a = x >= ch ? cur[o + x - ch] : 0, b = y ? cur[o + x - row] : 0, c = x >= ch && y ? cur[o + x - row - ch] : 0;
      cur[o + x] = raw[i] + (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c));
    }
  }
  if (ch === 3) return { w, h, data: cur };
  const rgb = Buffer.alloc(w * h * 3); for (let i = 0, j = 0; i < cur.length; i += 4, j += 3) { rgb[j] = cur[i]; rgb[j + 1] = cur[i + 1]; rgb[j + 2] = cur[i + 2]; }
  return { w, h, data: rgb };
}
function paste(big, small, x, y) { for (let r = 0; r < small.h; r++) small.data.copy(big.data, ((y + r) * big.w + x) * 3, r * small.w * 3, (r + 1) * small.w * 3); }
// the compressed body that PNG and PDF share: every row predicted from its neighbours
function body(img, level) {
  const row = img.w * 3, out = Buffer.alloc((row + 1) * img.h), d = img.data;
  for (let y = 0, i = 0; y < img.h; y++) { out[i++] = 4; const o = y * row; for (let x = 0; x < row; x++) out[i++] = d[o + x] - paeth(x >= 3 ? d[o + x - 3] : 0, y ? d[o + x - row] : 0, x >= 3 && y ? d[o + x - row - 3] : 0); }
  return zlib.deflateSync(out, { level: level || 6 });
}
function png(img, idat) {
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(img.w, 0); head.writeUInt32BE(img.h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([SIG, chunk('IHDR', head), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}
// one A4 page, the picture from edge to edge, and over the address at its foot a link (fractions of the page: [left, top, right, bottom])
function pdf(img, idat, o) {
  const W = 595.28, H = 841.89, parts = [Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1')], at = []; let size = parts[0].length;
  const add = (b) => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(b); size += b.length; };
  const obj = (n, dict, stream) => { at[n] = size; add(n + ' 0 obj\n' + dict + '\n'); if (stream) { add('stream\n'); add(stream); add('\nendstream\n'); } add('endobj\n'); };
  const utf16 = (s) => '<FEFF' + Buffer.from(s, 'utf16le').swap16().toString('hex').toUpperCase() + '>', draw = Buffer.from('q ' + W + ' 0 0 ' + H + ' 0 0 cm /I Do Q', 'latin1'), l = o.link;
  obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true /Direction /R2L >> /Lang (he) >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>');
  obj(4, '<< /Type /XObject /Subtype /Image /Width ' + img.w + ' /Height ' + img.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ' + img.w + ' >> /Length ' + idat.length + ' >>', idat);
  obj(5, '<< /Length ' + draw.length + ' >>', draw);
  obj(6, '<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [' + [l[0] * W, (1 - l[3]) * H, l[2] * W, (1 - l[1]) * H].map((v) => v.toFixed(1)).join(' ') + '] /A << /S /URI /URI (' + o.url + ') >> >>');
  obj(7, '<< /Title ' + utf16(o.title) + ' /Author ' + utf16(o.author) + ' >>');
  const start = size; add('xref\n0 8\n0000000000 65535 f \n' + at.slice(1).map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
  return Buffer.concat(parts);
}

// several A4 pages, each one picture from edge to edge, with links over parts of it. pages: [{ img, idat, links: [{ rect: [left, top, right, bottom] as fractions of the page, url }] }]
function pdfPages(pages, o) {
  const W = 595.28, H = 841.89, parts = [Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1')], at = []; let size = parts[0].length, next = 3;
  const add = (b) => { b = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); parts.push(b); size += b.length; };
  const obj = (n, dict, stream) => { at[n] = size; add(n + ' 0 obj\n' + dict + '\n'); if (stream) { add('stream\n'); add(stream); add('\nendstream\n'); } add('endobj\n'); };
  const utf16 = (s) => '<FEFF' + Buffer.from(s, 'utf16le').swap16().toString('hex').toUpperCase() + '>', safe = (u) => String(u).replace(/[^\x21-\x7e]/g, '').replace(/[()\\]/g, '');
  // an optional hidden text layer (pg.words: lines in pixels of the picture, letters left to right): text render mode 3 draws nothing, and a font that is only named, with codes that ARE the
  // Unicode code points (Identity-H and a ToUnicode map of 1:1), lets a reader select, copy and search it. Nothing is embedded and nothing is drawn by it.
  const anyWords = pages.some((pg) => pg.words && pg.words.length), font = anyWords ? { type0: next++, cid: next++, desc: next++, cmap: next++ } : null;
  const plan = pages.map((pg) => { const n = { page: next++, image: next++, draw: next++, links: pg.links.map(() => next++) }; return n; }), info = next++;
  const hex = (s) => [...s].map((ch) => { const c = ch.codePointAt(0); return c > 0xffff ? '' : c.toString(16).padStart(4, '0'); }).join('').toUpperCase();
  function layer(pg) {
    if (!font || !pg.words || !pg.words.length) return '';
    const k = W / pg.img.w; let out = ' BT 3 Tr';
    for (const w of pg.words) {
      const n = [...w.text].length; if (!n) continue;
      const fs = w.size * k, natural = n * 0.5 * fs, tz = Math.max(1, Math.min(1000, 100 * (w.width * k) / natural));
      // the letters stand left to right; ActualText gives readers the line as it is read (right to left, with Latin and digits inside), for copying and searching
      out += (w.logical ? ' /Span << /ActualText ' + utf16(w.logical) + ' >> BDC' : '') + ' /T1 ' + fs.toFixed(2) + ' Tf ' + tz.toFixed(2) + ' Tz 1 0 0 1 ' + (w.left * k).toFixed(2) + ' ' + (H - w.base * k).toFixed(2) + ' Tm <' + hex(w.text) + '> Tj' + (w.logical ? ' EMC' : '');
    }
    return out + ' ET';
  }
  if (font) {
    const cmap = Buffer.from('/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n' +
      '4 beginbfrange <0000> <00FF> <0000> <0500> <05FF> <0500> <2000> <20FF> <2000> <FB00> <FBFF> <FB00> endbfrange\nendcmap CMapName currentdict /CMap defineresource pop end end', 'latin1');
    obj(font.type0, '<< /Type /Font /Subtype /Type0 /BaseFont /KaspchemText /Encoding /Identity-H /DescendantFonts [' + font.cid + ' 0 R] /ToUnicode ' + font.cmap + ' 0 R >>');
    obj(font.cid, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /KaspchemText /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ' + font.desc + ' 0 R /DW 500 /CIDToGIDMap /Identity >>');
    obj(font.desc, '<< /Type /FontDescriptor /FontName /KaspchemText /Flags 32 /FontBBox [0 -250 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -250 /CapHeight 700 /StemV 80 >>');
    obj(font.cmap, '<< /Length ' + cmap.length + ' >>', cmap);
  }
  obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true /Direction /R2L >> /Lang (he) >>');
  obj(2, '<< /Type /Pages /Kids [' + plan.map((n) => n.page + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>');
  pages.forEach((pg, i) => {
    const n = plan[i], draw = Buffer.from('q ' + W + ' 0 0 ' + H + ' 0 0 cm /I Do Q' + layer(pg), 'latin1');
    obj(n.page, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /I ' + n.image + ' 0 R >>' + (font ? ' /Font << /T1 ' + font.type0 + ' 0 R >>' : '') + ' >> /Contents ' + n.draw + ' 0 R' + (n.links.length ? ' /Annots [' + n.links.map((k) => k + ' 0 R').join(' ') + ']' : '') + ' >>');
    obj(n.image, '<< /Type /XObject /Subtype /Image /Width ' + pg.img.w + ' /Height ' + pg.img.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ' + pg.img.w + ' >> /Length ' + pg.idat.length + ' >>', pg.idat);
    obj(n.draw, '<< /Length ' + draw.length + ' >>', draw);
    pg.links.forEach((l, j) => obj(n.links[j], '<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [' + [l.rect[0] * W, (1 - l.rect[3]) * H, l.rect[2] * W, (1 - l.rect[1]) * H].map((v) => v.toFixed(1)).join(' ') + '] /A << /S /URI /URI (' + safe(l.url) + ') >> >>'));
  });
  obj(info, '<< /Title ' + utf16(o.title) + ' /Author ' + utf16(o.author) + ' >>');
  const start = size; add('xref\n0 ' + (info + 1) + '\n0000000000 65535 f \n' + at.slice(1).map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (info + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
  return Buffer.concat(parts);
}

module.exports = { decode, paste, body, png, pdf, pdfPages };

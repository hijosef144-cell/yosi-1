'use strict';
// The summary PDF of "results only" (the owner's s-9a, 15.12.2026): a branded summary of the areas and the services found, a short line about each service, that it is a preliminary check and not
// an entitlement, and a link to check again. NEVER a price, a provider, an answer or an identity detail: it is made only from the areas and the services the server itself computed.
// The design is the certificate's (the owner, 17.12): the first page IS the certificate (certificate.js, untouched), and the details follow on pages of the same frame, photographed from the real
// certificate (results-frame.js, scripts/build-results-frame.js): the band with the logo, the gold frame, the cards of the areas in its style, its letters (results-font.js). As many pages as needed.
// Built on the server with the PDF writer of the certificate (png.js); the pages of details carry a hidden text layer, to select, copy and search. Hebrew needs no joining of letters.
// The words are n-14 (the frame) and n-15 (the line about each service), approved by the owner 17.12 with his notes; a service without a line shows its name alone.
const zlib = require('zlib');
const P = require('./png');
const { logError } = require('../http');

const WORDS = {   // n-14, approved 17.12
  title: 'סיכום הבדיקה שלכם',
  more: 'סיכום הבדיקה שלכם (המשך)',
  sub: 'התחומים והשירותים שנמצאו רלוונטיים עבורכם',
  note: 'חשוב לדעת: זו בדיקה ראשונית לפי התשובות שמסרתם, ולא קביעה או אישור של זכאות. ההחלטה הסופית נעשית רק אחרי בדיקה מקצועית של המסמכים.',
  close: 'רוצים להתקדם? בצעו את הבדיקה מחדש באתר והשאירו פנייה: kaspchem.com',
  // a family whose questionnaire is saved in its personal area is never sent to start over (the owner, 17.12)
  closeSaved: 'רוצים להתקדם? השאלון שלכם שמור באזור האישי, ואפשר להמשיך ממנו ולהשאיר פנייה: kaspchem.com',
  sign: 'כספכם · אל תוותרו על שלכם.',
};
const LINES = {   // n-15, approved 17.12: what the service is, never a condition of entitlement
  1: 'בדיקה אם נוכה מכם מס עודף בשנים האחרונות, והגשת בקשה להחזר',
  2: 'ליווי בפתיחת תיק עצמאי ברשויות',
  3: 'הכנה והגשה של הדוח השנתי למס הכנסה',
  5: 'ליווי בהכנת הצהרת הון וייעוץ מקצועי',
  6: 'פתיחת אזור אישי באתר רשות המסים, לצפייה ולניהול המידע שלכם',
  7: 'פתיחת אזור אישי באתר הביטוח הלאומי, לצפייה ולניהול המידע שלכם',
  24: 'פתיחת חשבון במערכת ההזדהות הלאומית, לכניסה לשירותים ממשלתיים',
  8: 'בדיקה שהמס מנוכה נכון כשיש יותר ממקור הכנסה אחד',
  9: 'בדיקה שדמי הביטוח הלאומי מחושבים נכון לפי מצבכם',
  13: 'בדיקה אם אפשר להגיש בקשה למענק עבודה על השנים האחרונות',
  15: 'בדיקה והגשה של תביעה לדמי לידה',
  16: 'בדיקה והגשה של תביעה לדמי אבטלה',
  10: 'הוספת ההפקדה הנוספת לחיסכון לכל ילד',
  11: 'בחירה או החלפה של המסלול שבו מנוהל החיסכון, ובמקרים שבהם הדבר אפשרי גם של הגוף המנהל',   // the owner, 17.12
  12: 'ליווי במשיכת כספים מקרן השתלמות, מחיסכון לכל ילד או מגמל להשקעה',
  17: 'ליווי בהשגת משכנתא לרכישת דירה',
  18: 'ליווי במימון לשיפוץ או להרחבת דירה',
  refi: 'בדיקה אם מיחזור יכול להוזיל את ההחזר החודשי או את העלות הכוללת',
  financing: 'בדיקת אפשרויות לאיחוד הלוואות ולמימון נוסף',
  23: 'בדיקה ראשונית של הביטוחים והחיסכון הפנסיוני שלכם',
};
const line = (key) => LINES[key] || null;

// colours of the certificate (certificate.css)
const C = { ink: [10, 42, 47], deep: [14, 59, 65], goldTop: [201, 150, 47], goldBottom: [138, 93, 12], gold: [227, 176, 75], note: [255, 246, 220], grey: [62, 82, 85], white: [255, 255, 255] };
const PW = 1240, PH = 1754;   // A4 at 150 dots an inch, as the certificate

let FONT = null, FRAME = null;
function font() {
  if (FONT) return FONT;
  const F = require('./results-font'); FONT = {};
  for (const [k, s] of Object.entries(F)) FONT[k] = Object.assign({}, s, { cov: zlib.inflateSync(Buffer.from(s.bits, 'base64')) });
  return FONT;
}
function frame() {
  if (FRAME) return FRAME;
  const F = require('./results-frame'), open = (b64) => P.decode(Buffer.from(b64, 'base64'));
  FRAME = { img: open(F.frame), geo: F.geo, cards: Object.fromEntries(Object.entries(F.cards).map(([id, c]) => [id, Object.assign({ name: c.name }, open(c.png))])) };
  return FRAME;
}
// the photographed card of an area, without the background around its rounded corners (it was photographed on another part of the page)
function pasteCard(img, c, x0, y0) {
  const pad = 2, r = 27.5, x1 = c.w - pad, y1 = c.h - pad;
  for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
    const px = x + 0.5, py = y + 0.5, cx = Math.min(Math.max(px, pad + r), x1 - r), cy = Math.min(Math.max(py, pad + r), y1 - r), d = Math.hypot(px - cx, py - cy) - r;
    const f = px < pad || py < pad || px > x1 || py > y1 ? 0 : d <= -0.5 ? 1 : d >= 0.5 ? 0 : 0.5 - d; if (!f) continue;
    const s = (y * c.w + x) * 3, t = ((y0 + y) * img.w + x0 + x) * 3;
    for (let k = 0; k < 3; k++) img.data[t + k] = Math.round(img.data[t + k] * (1 - f) + c.data[s + k] * f);
  }
}
const copyOf = (img) => ({ w: img.w, h: img.h, data: Buffer.from(img.data), words: [] });
function rect(img, x0, y0, x1, y1, c) { for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x++) { const i = (y * img.w + x) * 3; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; } }
// a rounded box with a border, as the certificate's cards
function card(img, x0, y0, x1, y1, r, fill, line, lw) {
  const inside = (x, y, rr) => { const cx = Math.min(Math.max(x, x0 + rr), x1 - rr), cy = Math.min(Math.max(y, y0 + rr), y1 - rr), dx = x - cx, dy = y - cy; return dx * dx + dy * dy <= rr * rr; };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const px = x + 0.5, py = y + 0.5; if (!inside(px, py, r)) continue; const c = inside(px, py, r - lw) && px > x0 + lw && px < x1 - lw && py > y0 + lw && py < y1 - lw ? fill : line; const i = (y * img.w + x) * 3; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; }
}

// right to left, with runs of Latin and digits kept left to right inside it; brackets turned in a Hebrew run
const LTR = /[A-Za-z0-9@]/, JOIN = /[.:/\-%+&_]/;
function runs(text) {
  const ch = [...text], out = [];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i], ltr = LTR.test(c) || (JOIN.test(c) && i > 0 && LTR.test(ch[i - 1]) && i + 1 < ch.length && LTR.test(ch[i + 1]));
    const last = out[out.length - 1]; if (last && last.ltr === ltr) last.s += c; else out.push({ ltr, s: c });
  }
  return out;
}
const MIRROR = { '(': ')', ')': '(' };
function glyph(st, c) { const g = st.glyphs[c]; return g ? { a: g[0], w: g[1], x: g[2], off: g[3] } : null; }
function width(st, text) { let w = 0; for (const c of text) { const g = glyph(st, c) || glyph(st, ' '); w += g ? g.a : 0; } return w; }
function stamp(img, st, g, left, top, c) {   // c: a colour, or a function of the row (the gold of the title runs from light to dark, as in the certificate)
  for (let r = 0; r < st.H; r++) {
    const y = top + r; if (y < 0 || y >= img.h) continue; const col = typeof c === 'function' ? c(r / st.H) : c;
    for (let k = 0; k < g.w; k++) {
      const a = st.cov[g.off + r * g.w + k]; if (!a) continue;
      const x = Math.round(left) - g.x + k; if (x < 0 || x >= img.w) continue;
      const i = (y * img.w + x) * 3, f = a / 255;
      img.data[i] = Math.round(img.data[i] * (1 - f) + col[0] * f); img.data[i + 1] = Math.round(img.data[i + 1] * (1 - f) + col[1] * f); img.data[i + 2] = Math.round(img.data[i + 2] * (1 - f) + col[2] * f);
    }
  }
}
// one line, its right edge at `right`, the top of the line at `top`; returns the left edge. The line also goes, as real text, into the hidden layer of the page.
function text(img, style, t, right, top, c) {
  const st = font()[style]; let x = right; const visual = [];
  for (const r of runs(t)) {
    if (r.ltr) { const w = width(st, r.s); let l = x - w; for (const ch of r.s) { const g = glyph(st, ch); if (g) { stamp(img, st, g, l, top, c); l += g.a; } } x -= w; visual.unshift(r.s); }
    else for (const ch0 of r.s) { const ch = MIRROR[ch0] || ch0, g = glyph(st, ch) || glyph(st, ' '); if (!g) continue; x -= g.a; stamp(img, st, g, x, top, c); visual.unshift(ch0); }   // the layer keeps the letter as written: a reader turns brackets itself
  }
  // letters left to right, as PDF readers expect; a Hebrew line starts with RLM, so that a reader that reorders by itself knows it runs right to left; ActualText carries the line as it is read
  if (img.words && right > x) img.words.push({ left: x, top, width: right - x, size: st.size, base: top + st.asc, text: '\u200f' + visual.join(''), logical: t });   // every line here is in a right-to-left paragraph, also one that holds only the address
  return x;
}
const center = (img, style, t, top, c) => { const w = width(font()[style], t); return text(img, style, t, Math.round(PW / 2 + w / 2), top, c); };
function wrap(style, t, max) {
  const st = font()[style], lines = []; let cur = '';
  for (const w of String(t).split(/\s+/).filter(Boolean)) { const next = cur ? cur + ' ' + w : w; if (cur && width(st, next) > max) { lines.push(cur); cur = w; } else cur = next; }
  if (cur) lines.push(cur);
  return lines;
}
const gold = (f) => C.goldTop.map((v, i) => Math.round(v + (C.goldBottom[i] - v) * Math.min(1, Math.max(0, (f - 0.15) / 0.7))));

// areas: [{ id, name, items: [{ key, title }] }] in the order of the questionnaire; recheck: the address to go on (to check again, or the personal area); o.saved: the questionnaire is saved there.
// -> Buffer (PDF) or null. Page 1: the certificate of these areas (when it can be made: areas it knows, in its order); then the details, on as many pages as they need.
function make(areas, recheck, o) {
  try {
    const F = font(), fr = frame(), g = fr.geo, url = /^https:\/\//.test(String(recheck || '')) ? recheck : 'https://kaspchem.com/kaspchem/' + (o && o.saved ? 'my' : 'family');
    const pages = [], X0 = Math.round((PW - (fr.cards.tax || { w: 996 }).w) / 2), X1 = PW - X0, R = X1 - 6, TOP = g.top + 26, BOTTOM = g.pill[1] - 70;
    // 1. the certificate itself, unchanged (certificate.js)
    try {
      const cert = require('./certificate'), order = Object.keys(require('./certificate-art').areas);
      const known = areas.filter((a) => order.includes(a.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      const pic = known.length === areas.length ? cert.picture(known.map((a) => ({ id: a.id, name: a.name }))) : null;
      if (pic) pages.push({ img: Object.assign(pic.img, { words: [] }), links: [{ rect: pic.link, url: 'https://kaspchem.com' }], cert: true });
    } catch (e) { logError('family-results-pdf', { code: 'certificate' }); }
    // 2. the details, on the frame of the certificate. First the blocks and their heights, then the pages: an area card never stands alone at the foot of a page (it goes on with its first
    // service), an area that goes on to the next page carries its card again, and the close never stands alone on a page (the last service goes with it).
    const intro = (() => { const note = wrap('b', WORDS.note, X1 - X0 - 90); return { note, h: F.dt.H + 2 + F.b.H + 24 + note.length * (F.b.H + 6) + 34 + 30 }; })(), moreH = F.dp.H + 20;
    const headH = (a) => (fr.cards[a.id] ? fr.cards[a.id].h + 14 : F.dp.H + 12);
    const blocks = [];
    for (const a of areas) {
      blocks.push({ kind: 'head', a, h: headH(a) });
      a.items.forEach((it, k) => { const more = line(it.key) ? wrap('s', line(it.key), X1 - X0 - 120) : []; blocks.push({ kind: 'item', a, it, more, h: F.st.H + more.length * (F.s.H + 4) + 20 + (k === a.items.length - 1 ? 16 : 0) }); });
    }
    const closeLines = wrap('b', o && o.saved ? WORDS.closeSaved : WORDS.close, X1 - X0 - 40);
    blocks.push({ kind: 'close', h: 27 + closeLines.length * (F.b.H + 6) + 10 + F.dp.H });
    const plan = [[]]; let used = intro.h, room = BOTTOM - TOP;
    for (let b = 0; b < blocks.length; b++) {
      const x = blocks[b], page = plan[plan.length - 1];
      const need = x.kind === 'head' && blocks[b + 1] ? x.h + blocks[b + 1].h : x.h;   // a card with its first service
      if (used + need <= room) { page.push(x); used += x.h; continue; }
      const next = []; plan.push(next); used = moreH;
      if (x.kind === 'close') {   // take the last service (and its card, when it stood alone with it) along
        const last = page.pop(); if (page.length && page[page.length - 1].kind === 'head') next.push(page.pop()); else if (last && last.kind === 'item') next.push(Object.assign({}, blocks.find((y) => y.kind === 'head' && y.a === last.a), { again: true })); if (last) next.push(last);
      } else if (x.kind === 'item') next.push(Object.assign({}, blocks.find((y) => y.kind === 'head' && y.a === x.a), { again: true }));
      next.forEach((y) => { used += y.h; }); next.push(x); used += x.h;
    }
    plan.forEach((list, pi) => {
      const img = copyOf(fr.img); pages.push({ img, links: [{ rect: [g.pill[0] / PW, g.pill[1] / PH, g.pill[2] / PW, g.pill[3] / PH], url }] }); let y = TOP;
      if (pi === 0) {
        center(img, 'dt', WORDS.title, y, gold); y += F.dt.H + 2;
        center(img, 'b', WORDS.sub, y, C.ink); y += F.b.H + 24;
        const nh = intro.note.length * (F.b.H + 6) + 34; card(img, X0, y, X1, y + nh, 22, C.note, C.gold, 4);
        intro.note.forEach((l, i) => center(img, 'b', l, y + 17 + i * (F.b.H + 6), C.ink)); y += nh + 30;
      } else { center(img, 'dp', WORDS.more, y, C.deep); y += moreH; }
      for (const x of list) {
        if (x.kind === 'head') {
          const c = fr.cards[x.a.id];
          if (c) { pasteCard(img, c, X0, y); img.words.push({ left: X0 + 140, top: y + 30, width: X1 - X0 - 280, size: F.dp.size, base: y + Math.round(c.h / 2) + 10, text: '‏' + [...x.a.name].reverse().join(''), logical: x.a.name }); }
          else text(img, 'dp', x.a.name, R, y, C.deep);
        } else if (x.kind === 'item') {
          rect(img, R - 46, y + Math.round(F.st.H / 2) - 6, R - 34, y + Math.round(F.st.H / 2) + 6, C.gold);
          text(img, 'st', x.it.title, R - 62, y, C.ink); let yy = y + F.st.H + 2;
          for (const l of x.more) { text(img, 's', l, R - 62, yy, C.grey); yy += F.s.H + 4; }
        } else {
          rect(img, X0 + 120, y, X1 - 120, y + 3, C.gold); let yy = y + 24;
          closeLines.forEach((l) => { const left = center(img, 'b', l, yy, C.ink); if (/kaspchem\.com/.test(l)) pages[pages.length - 1].links.push({ rect: [left / PW, yy / PH, (PW - left) / PW, (yy + F.b.H) / PH], url }); yy += F.b.H + 6; });
          center(img, 'dp', WORDS.sign, yy + 10, C.deep);
        }
        y += x.h;
      }
    });
    const n = pages.length;
    pages.forEach((p, i) => { if (!p.cert && n > 1) center(p.img, 'n', 'עמוד ' + (i + 1) + ' מתוך ' + n, g.pill[1] - 44, C.grey); p.idat = P.body(p.img); p.words = p.img.words; });
    return P.pdfPages(pages, { title: WORDS.title + ' – כספכם', author: 'כספכם' });
  } catch (e) { logError('family-results-pdf', { code: (e && e.code) || 'pdf' }); return null; }
}

module.exports = { make, line, LINES, WORDS, runs };

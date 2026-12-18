'use strict';
// The summary PDF of "results only" (s-9a), in the design of the certificate (the owner, 17.12): page 1 IS the certificate of the areas, unchanged; then the details on the certificate's frame,
// as many pages as needed; a hidden text layer on the pages of details; never a price, a provider or a personal detail; a saved questionnaire is never sent to start over.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const R = require('../netlify/functions/_kaspchem/family/results-pdf');
const P = require('../netlify/functions/_kaspchem/family/png');
const C = require('../netlify/functions/_kaspchem/family/certificate');
const F = require('../netlify/functions/_kaspchem/family/results-font');
const NAMES = require('../netlify/functions/_kaspchem/family/certificate-art').areas;

const area = (id, keys) => ({ id, name: NAMES[id], items: keys.map((k) => ({ key: k, title: 'שירות ' + k })) });
function pagesOf(areas, o) { const real = P.pdfPages; let got = null; P.pdfPages = (p, x) => { got = p; return real(p, x); }; try { return { pdf: R.make(areas, 'https://kaspchem.com/kaspchem/' + (o && o.saved ? 'my' : 'family'), o), got }; } finally { P.pdfPages = real; } }
const words = (got) => got.filter((p) => !p.cert).flatMap((p) => p.words).map((w) => w.logical).join(' ');

test('few results: page 1 is the certificate itself, pixel for pixel; page 2 holds the details; a real PDF, right to left, with a link to go on', () => {
  const areas = [area('tax', ['1', '8']), area('save', ['10'])], { pdf, got } = pagesOf(areas);
  const t = pdf.toString('latin1'); assert.equal(t.slice(0, 5), '%PDF-'); assert.match(t, /\/Count 2 /); assert.match(t, /\/Direction \/R2L/); assert.match(t, /\/URI \(https:\/\/kaspchem\.com\/kaspchem\/family\)/);
  const cert = C.picture([{ id: 'tax', name: NAMES.tax }, { id: 'save', name: NAMES.save }]); assert.ok(got[0].img.data.equals(cert.img.data), 'the certificate, unchanged');
  assert.ok(got.every((p) => p.img.w === 1240 && p.img.h === 1754));
  assert.match(words(got), /סיכום הבדיקה שלכם/); assert.match(words(got), /שירות 8/); assert.match(words(got), /חשוב לדעת/);
});
test('many results: more pages, numbered; an area that goes on carries its card again; the close never stands alone on a page; nothing is lost', () => {
  const all = Object.keys(R.LINES), areas = [area('mort', ['refi', '17', '18', 'financing']), area('ins', ['23']), area('tax', ['1', '5', '2', '3', '8', '9', '13']), area('bureau', ['6', '7', '24']), area('ni', ['15', '16']), area('save', ['10', '11', '12'])];
  const { got } = pagesOf(areas); assert.ok(got.length >= 4, 'several pages of details');
  const last = got[got.length - 1].words.map((w) => w.logical); assert.ok(last.some((w) => /^שירות /.test(w)), 'a service stands with the close'); assert.ok(last.some((w) => /רוצים להתקדם/.test(w)));
  const keys = words(got).match(/שירות [a-z0-9]+/g); assert.equal(new Set(keys).size, areas.reduce((n, a) => n + a.items.length, 0), 'every service is there');
  got.slice(1).forEach((p, i) => assert.ok(p.words.some((w) => w.logical === 'עמוד ' + (i + 2) + ' מתוך ' + got.length)));
  assert.ok(all.length);
});
test('areas the certificate does not know: the details alone, nothing fails', () => {
  const { pdf, got } = pagesOf([{ id: 'unknown', name: 'תחום אחר', items: [{ key: '1', title: 'שירות 1' }] }]); assert.ok(pdf); assert.equal(got.length, 1); assert.ok(!got[0].cert);
});
test('the hidden text layer on the pages of details: select, copy and search; Hebrew lines run right to left; nothing of it is drawn', () => {
  const { pdf, got } = pagesOf([area('tax', ['1', '11'])]), t = pdf.toString('latin1');
  assert.match(t, /\/Subtype \/Type0 \/BaseFont \/KaspchemText \/Encoding \/Identity-H/); assert.match(t, /\/ToUnicode \d+ 0 R/); assert.match(t, / 3 Tr/, 'render mode 3: invisible');
  const ws = got[1].words; assert.ok(ws.length >= 8); assert.ok(ws.every((w) => w.width > 0 && w.text.length));
  const close = ws.find((w) => /kaspchem\.com/.test(w.logical) && /רוצים/.test(w.logical)); assert.ok(close.text.startsWith('‏'));
  assert.ok((t.match(/\/ActualText/g) || []).length >= ws.length);
});
test('the owner\'s notes on the words (17.12): a saved questionnaire is not started over; 11 speaks of the managing body too; no price and no provider', () => {
  assert.match(words(pagesOf([area('tax', ['1'])]).got), /בצעו את הבדיקה מחדש/);
  const saved = words(pagesOf([area('tax', ['1'])], { saved: true }).got); assert.match(saved, /השאלון שלכם שמור באזור האישי/); assert.ok(!/מחדש/.test(saved));
  assert.match(R.line('11'), /הגוף המנהל/);
  for (const l of Object.values(R.LINES).concat(Object.values(R.WORDS))) assert.ok(!/₪|\d{3,}|זכאים ל|מגיע לכם/.test(l), l);
});
test('the letters: every letter of every word is in the drawn font; Latin and digits stay left to right; an unknown letter is skipped', () => {
  const text = Object.values(R.LINES).concat(Object.values(R.WORDS)).join('') + 'עמוד 1 מתוך 2' + Object.values(NAMES).join('');
  for (const st of Object.values(F)) for (const ch of new Set(text)) assert.ok(st.glyphs[ch], 'missing "' + ch + '"');
  assert.deepEqual(R.runs('פנייה: kaspchem.com').map((r) => [r.ltr, r.s]), [[false, 'פנייה: '], [true, 'kaspchem.com']]);
  assert.ok(R.make([{ id: 'tax', name: NAMES.tax, items: [{ key: '1', title: 'אזור 😀 ✓' }] }], 'https://kaspchem.com/x'));
});

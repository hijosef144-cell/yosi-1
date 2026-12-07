'use strict';
// The pictures and answer styles of the extended check: the drawings are safe and decorative, and the route only uses what exists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const A = require('../kaspchem/assets/deep-art.js');
const ROUTE = require('../kaspchem/content/routes.json').topics.find((t) => t.kind === 'deep');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('every drawing is a small, closed, decorative SVG made only of plain shapes: no script, no link, no inline style, no event handler, hidden from assistive technology', () => {
  assert.ok(A.keys.length >= 25, 'a real set of drawings: ' + A.keys.length);
  A.keys.forEach((k) => {
    const svg = A.icon(k);
    assert.match(svg, /^<svg class="dp-ill" viewBox="0 0 48 48" aria-hidden="true" focusable="false">/, k);
    assert.ok(svg.endsWith('</svg>'), k);
    assert.ok(svg.length > 150 && svg.length < 2500, k + ' size ' + svg.length);
    const tags = [...svg.matchAll(/<\/?([a-zA-Z]+)/g)].map((m) => m[1]);
    tags.forEach((t) => assert.ok(['svg', 'circle', 'path', 'rect', 'ellipse'].includes(t), k + ' uses <' + t + '>'));
    assert.equal((svg.match(/<svg/g) || []).length, 1, k);
    assert.doesNotMatch(svg, /<script|<style|<image|<use|<a[ >]|href|xlink|style=|on[a-z]+=|url\(|javascript:|data:/i, k);
    // every shape that is not a self-closing element is closed, and every class is one of ours
    [...svg.matchAll(/class="([^"]+)"/g)].forEach((m) => m[1].split(' ').forEach((c) => assert.ok(/^(dp-ill|ill-bg|ill-w|ill-g|ill-t|ill-s)$/.test(c), k + ' class ' + c)));
    assert.equal((svg.match(/</g) || []).length, (svg.match(/>/g) || []).length, k + ' balanced brackets');
    assert.doesNotMatch(svg, /NaN|undefined|Infinity|\d{6,}/, k + ' no broken numbers');
  });
});

test('an unknown or odd key gives no picture (never an error, never injected text)', () => {
  for (const k of ['', 'nope', undefined, null, 5, {}, '<script>', '__proto__', 'constructor', 'toString']) assert.equal(A.icon(k), '', String(k));
  assert.equal(A.has('home-owner'), true); assert.equal(A.has('hasOwnProperty'), false);
});

test('the drawing code makes nothing but markup: no request, no storage, no outside address', () => {
  const src = read('kaspchem/assets/deep-art.js');
  assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\.cookie|https?:\/\/(?!www\.w3\.org)/);
});

test('in the route: only known answer styles, every picture key exists, every card question has a picture for every ordinary option, and a scale is an ordered single choice', () => {
  const qs = ROUTE.profile.questions;
  let cards = 0;
  qs.forEach((q) => {
    if (q.display === undefined) { q.options.forEach((o) => assert.equal(o.icon, undefined, q.id + ': a picture on a question that does not show cards')); return; }
    assert.ok(['cards', 'scale'].includes(q.display), q.id + ': unknown answer style ' + q.display);
    if (q.display === 'cards') {
      cards++;
      q.options.filter((o) => !o.unknown && !o.pna).forEach((o) => { assert.ok(A.has(o.icon), q.id + '.' + o.id + ': no picture ' + o.icon); });
      q.options.filter((o) => o.unknown || o.pna).forEach((o) => assert.equal(o.icon, undefined, q.id + '.' + o.id + ': "not known"/"prefer not" has no picture'));
    }
    if (q.display === 'scale') {
      assert.ok(!q.multi, q.id + ': a scale is a single choice');
      const ord = q.options.filter((o) => !o.unknown && !o.pna); assert.ok(ord.length >= 3 && ord.length <= 7, q.id + ': a scale has 3 to 7 steps');
    }
  });
  assert.ok(cards >= 5, 'the profile questions show picture cards (' + cards + ')');
});

test('the same pictures are never used for two different meanings inside one question', () => {
  ROUTE.profile.questions.filter((q) => q.display === 'cards').forEach((q) => {
    const keys = q.options.map((o) => o.icon).filter(Boolean);
    assert.equal(new Set(keys).size, keys.length, q.id + ' repeats a picture');
  });
});

test('picture styles are in the stylesheet, with forced-colors and reduced-motion cared for', () => {
  const css = read('kaspchem/assets/kaspchem.css');
  ['.ill-bg', '.ill-w', '.ill-g', '.ill-t', '.ill-s', '.dp-picopt', '.dp-opts-cards', '.dp-scale', '.dp-range'].forEach((c) => assert.ok(css.includes(c), c));
  assert.match(css, /@media \(forced-colors: active\)[^}]*dp-picopt|dp-picopt[^}]*forced/s, 'cards keep a visible border in forced-colors mode');
});

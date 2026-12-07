/*
 * The pictures of the extended check's answer cards: small flat illustrations drawn here as inline SVG (no image request, nothing from outside, nothing to track).
 * A question opts in with `display: "cards"` and gives each option an `icon` key; an option without a known key simply has no picture.
 * Every picture is decoration: the answer is still the plain button with its own label (the SVG is aria-hidden), so nothing depends on seeing it.
 * Colours come from classes in kaspchem.css (ill-*), so the pictures follow the site's palette and forced-colors mode.
 */
(function (root, factory) {
  var core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core; else root.KaspArt = core;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // building blocks (48 x 48): ill-w white fill, ill-g gold fill, ill-t teal fill, ill-s outline only
  var HOUSE = '<path class="ill-w" d="M11 23 24 12l13 11v14H11z"/><path class="ill-s" d="M8 24 24 10l16 14"/>';
  var BRIEFCASE = '<rect class="ill-w" x="10" y="17" width="28" height="19" rx="3"/><path class="ill-s" d="M18 17v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3M10 26h28"/><rect class="ill-g" x="21.500" y="24" width="5" height="5" rx="1"/>';
  var LAPTOP = '<rect class="ill-w" x="12" y="13" width="24" height="16" rx="2"/><path class="ill-s" d="M8 33h32l-2.500 4h-27z"/><path class="ill-g" d="m24 16.500 1.800 3.600 4 .6-2.900 2.800.7 4-3.600-1.900-3.600 1.900.7-4-2.900-2.800 4-.6z"/>';
  var SUN = '<circle class="ill-g" cx="24" cy="24" r="7"/><path class="ill-s" d="M24 9v4M24 35v4M9 24h4M35 24h4M13.500 13.500l2.800 2.800M31.700 31.700l2.800 2.800M34.500 13.500l-2.800 2.800M16.300 31.700l-2.800 2.800"/>';
  var NONE = '<circle class="ill-w" cx="24" cy="24" r="12"/><path class="ill-s" d="m15.500 32.500 17-17"/>';
  function r1(v) { return Math.round(v * 10) / 10; }
  function person(x, y, s, cls) { // head and shoulders, centred on x, head centre at y, scale s
    // the shoulders scale with the head (an unscaled body would cover a small head)
    return '<circle class="' + cls + '" cx="' + r1(x) + '" cy="' + r1(y) + '" r="' + r1(6 * s) + '"/><path class="ill-w" d="M' + r1(x - 13 * s) + ' ' + r1(y + 21 * s) + 'c0-' + r1(8 * s) + ' ' + r1(6 * s) + '-' + r1(13 * s) + ' ' + r1(13 * s) + '-' + r1(13 * s) + 's' + r1(13 * s) + ' ' + r1(5 * s) + ' ' + r1(13 * s) + ' ' + r1(13 * s) + 'z"/>';
  }
  var HEART = '<path class="ill-g" d="M24 33C16 27.500 14 24 14 21a5 5 0 0 1 10-2 5 5 0 0 1 10 2c0 3-2 6.500-10 12z"/>';

  var ICONS = {
    // where the family lives
    'home-owner': HOUSE + '<path class="ill-g" d="M24 35c-4-2.800-5.500-4.800-5.500-6.800a2.800 2.800 0 0 1 5.500-.9 2.800 2.800 0 0 1 5.500.9c0 2-1.500 4-5.500 6.800z"/>',
    'home-rent': HOUSE + '<circle class="ill-g" cx="34" cy="31" r="4"/><path class="ill-s" d="M31.200 33.800 22 42.500M26.500 38l2.800 2.800"/>',
    'home-both': '<path class="ill-w" d="M5 29 13 22l8 7v9H5z"/><path class="ill-w" d="M19 24 31 13l12 11v14H19z"/><path class="ill-g" d="M28 38v-8h6v8z"/>',
    'home-bill': '<rect class="ill-w" x="11" y="9" width="17" height="30" rx="2"/><path class="ill-s" d="M15 15h3M21 15h3M15 21h3M21 21h3M15 27h3M21 27h3"/><path class="ill-g" d="M30 20h10v19l-2-1.500-2 1.500-2-1.500-2 1.500z"/><path class="ill-s" d="M33 25h4M33 29h4"/>',
    'home-family': '<path class="ill-s" d="M6 22 24 8l18 14"/>' + person(17, 25, .55, 'ill-g') + person(31, 25, .55, 'ill-t') + '<path class="ill-s" d="M10 40h28"/>',
    // mortgage
    'mortgage-yes': HOUSE + '<circle class="ill-g" cx="34" cy="33" r="7"/><path class="ill-s" d="M34 29v8M31.500 31.500c0-1.100 1-1.700 2.500-1.700s2.500.8 2.500 1.800c0 2.300-5 1.400-5 3.700 0 1 1 1.700 2.500 1.700s2.500-.6 2.500-1.600"/>',
    'mortgage-plan': HOUSE + '<circle class="ill-w" cx="33" cy="31" r="6"/><path class="ill-s" d="m37.500 35.500 5 5"/>',
    'mortgage-no': HOUSE + '<circle class="ill-g" cx="34" cy="33" r="7"/><path class="ill-s" d="m30.500 33 2.800 2.800 5-5.300"/>',
    // work
    'work-employee': BRIEFCASE,
    'work-self': LAPTOP,
    'work-stopped': '<rect class="ill-w" x="10" y="11" width="17" height="26" rx="2"/><circle class="ill-g" cx="23" cy="25" r="1.600"/><path class="ill-s" d="M30 24h10m-4-4 4 4-4 4"/>',
    'work-retired': SUN,
    'work-student': '<path class="ill-t" d="M24 13 6 22l18 9 18-9z"/><path class="ill-w" d="M13 26v7c0 2 5 5 11 5s11-3 11-5v-7"/><path class="ill-s" d="M42 22v10"/>',
    'none': NONE,
    // family events
    'birth': '<circle class="ill-w" cx="24" cy="25" r="12"/><circle cx="20" cy="24" r="1.400" fill="#0a2a2f"/><circle cx="28" cy="24" r="1.400" fill="#0a2a2f"/><path class="ill-s" d="M20.500 29c2 2 5 2 7 0M24 13c-2-3 2-5 3-2"/><circle class="ill-g" cx="17" cy="28" r="1.800"/><circle class="ill-g" cx="31" cy="28" r="1.800"/>',
    'kids': person(17, 22, .62, 'ill-g') + person(31, 24, .5, 'ill-t'),
    'health': '<path class="ill-g" d="M24 39C12 31 10 25 10 20a7 7 0 0 1 14-2 7 7 0 0 1 14 2c0 5-2 11-14 19z"/><path class="ill-s" d="M24 20v9M19.500 24.500h9"/>',
    'reserve': '<path class="ill-t" d="M24 8 11 13.500v9.500c0 8 5 13.500 13 17 8-3.500 13-9 13-17v-9.500z"/><path class="ill-g" d="m24 16.500 2.100 4.300 4.700.7-3.400 3.300.8 4.700-4.200-2.200-4.200 2.200.8-4.700-3.400-3.300 4.700-.7z"/>',
    'retire': SUN,
    'care': HEART + '<path class="ill-s" d="M9 31q6 10 15 10t15-10"/>',
    'candle': '<rect class="ill-w" x="19" y="23" width="10" height="16" rx="2"/><path class="ill-g" d="M24 9c3.500 3.500 4.500 5.800 4.500 8a4.500 4.500 0 0 1-9 0c0-2.200 1-4.500 4.500-8z"/><path class="ill-s" d="M24 21v2"/>',
    // who it is about
    'who-me': person(24, 17, 1, 'ill-g'),
    'who-spouse': person(18, 18, .8, 'ill-g') + person(31, 18, .8, 'ill-t'),
    'who-child': person(22, 22, .7, 'ill-g') + '<ellipse class="ill-t" cx="36" cy="14" rx="4.500" ry="5.500"/><path class="ill-s" d="M36 19.500V30"/>',
    'who-parent': person(21, 17, .9, 'ill-t') + '<path class="ill-s" d="M37 29v11M37 29q3.500 0 3.500 3.500"/>'
  };

  function has(key) { return Object.prototype.hasOwnProperty.call(ICONS, key); }
  // the picture for an option: a round tinted disc with the drawing on it; '' when the key is unknown
  function icon(key) {
    if (typeof key !== 'string' || !has(key)) return '';
    return '<svg class="dp-ill" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle class="ill-bg" cx="24" cy="24" r="23"/>' + ICONS[key] + '</svg>';
  }
  return { icon: icon, has: has, keys: Object.keys(ICONS) };
});

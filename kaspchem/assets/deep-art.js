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

  // 1.1: building blocks of the answer cards of every check
  var DOC = '<path class="ill-w" d="M13 9h15l7 7v23H13z"/><path class="ill-s" d="M28 9v7h7M18 22h12M18 28h12M18 34h7"/>';
  var BANK = '<path class="ill-w" d="M9 19 24 10l15 9z"/><path class="ill-s" d="M13 22v12M20 22v12M28 22v12M35 22v12"/><rect class="ill-t" x="9" y="35" width="30" height="4" rx="1"/>';
  var SHIELD = '<path class="ill-t" d="M24 8 11 13.500v9.500c0 8 5 13.500 13 17 8-3.500 13-9 13-17v-9.500z"/>';
  var COIN = function (x, y, r) { return '<circle class="ill-g" cx="' + x + '" cy="' + y + '" r="' + r + '"/><path class="ill-s" d="M' + x + ' ' + r1(y - r / 2) + 'v' + r1(r) + '"/>'; };
  var CAL = '<rect class="ill-w" x="10" y="12" width="28" height="26" rx="3"/><path class="ill-s" d="M10 20h28M17 9v6M31 9v6"/>';

  var ICONS = {
    // where the family lives
    'home-owner': HOUSE + '<path class="ill-g" d="M24 35c-4-2.800-5.500-4.800-5.500-6.800a2.800 2.800 0 0 1 5.500-.9 2.800 2.800 0 0 1 5.500.9c0 2-1.500 4-5.500 6.800z"/>',
    'home-rent': HOUSE + '<circle class="ill-g" cx="34" cy="31" r="4"/><path class="ill-s" d="M31.200 33.800 22 42.500M26.500 38l2.800 2.800"/>',
    'home-both': '<path class="ill-w" d="M5 29 13 22l8 7v9H5z"/><path class="ill-w" d="M19 24 31 13l12 11v14H19z"/><path class="ill-g" d="M28 38v-8h6v8z"/>',
    'home-bill': '<rect class="ill-w" x="11" y="9" width="17" height="30" rx="2"/><path class="ill-s" d="M15 15h3M21 15h3M15 21h3M21 21h3M15 27h3M21 27h3"/><path class="ill-g" d="M30 20h10v19l-2-1.500-2 1.500-2-1.500-2 1.500z"/><path class="ill-s" d="M33 25h4M33 29h4"/>',
    'home-family': '<path class="ill-s" d="M6 22 24 8l18 14"/>' + person(17, 25, .55, 'ill-g') + person(31, 25, .55, 'ill-t') + '<path class="ill-s" d="M10 40h28"/>',
    // mortgage
    'mortgage-yes': HOUSE + '<circle class="ill-g" cx="34" cy="33" r="7"/><path class="ill-s" d="M30.600 36.500v-7h3a1.300 1.300 0 0 1 1.300 1.300v3M37.400 29.500v7h-3"/>',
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
    'who-parent': person(21, 17, .9, 'ill-t') + '<path class="ill-s" d="M37 29v11M37 29q3.500 0 3.500 3.500"/>',
    // 1.1: answers in plain words, each with its own drawing
    'yes': '<circle class="ill-g" cx="24" cy="24" r="13"/><path class="ill-s" d="m17.500 24.500 4.500 4.500 8.500-9.500"/>',
    'no': '<circle class="ill-w" cx="24" cy="24" r="13"/><path class="ill-s" d="m19 19 10 10M29 19 19 29"/>',
    'unsure': '<circle class="ill-w" cx="24" cy="24" r="13"/><path class="ill-s" d="M20 20.500a4 4 0 1 1 5.500 3.700c-1.200.5-1.500 1.300-1.500 2.800"/><circle class="ill-g" cx="24" cy="31.500" r="1.800"/>',
    'help': '<path class="ill-w" d="M9 28h8l7 3h7a2.500 2.500 0 0 1 0 5H20"/><path class="ill-s" d="m31 34 8-5a2.500 2.500 0 0 1 3 4l-9 7H20l-5-2H9"/>' + '<path class="ill-g" d="M24 22c-5-3.500-6.500-6-6.500-8.500a3.400 3.400 0 0 1 6.500-1.200 3.400 3.400 0 0 1 6.500 1.200c0 2.500-1.500 5-6.500 8.500z"/>',
    'renew': '<circle class="ill-w" cx="24" cy="24" r="8"/><path class="ill-s" d="M12 22a12.500 12.500 0 0 1 22-6l3 3m0-8v8h-8M36 26a12.500 12.500 0 0 1-22 6l-3-3m0 8v-8h8"/>',
    'recent': CAL + '<path class="ill-s" d="m18 29 4 4 8-8"/>',
    'old': '<circle class="ill-w" cx="24" cy="25" r="13"/><path class="ill-s" d="M24 17v8l6 4M18 9h12"/>',
    'never': CAL + '<path class="ill-s" d="m20 25 8 8M28 25l-8 8"/>',
    'mid': CAL + '<circle class="ill-g" cx="24" cy="29" r="4"/>',
    'money': '<rect class="ill-w" x="8" y="15" width="32" height="19" rx="3"/><circle class="ill-g" cx="24" cy="24.500" r="5.500"/><path class="ill-s" d="M13 20v1M35 28v1"/>',
    'coins': COIN(18, 28, 8) + COIN(31, 20, 8),
    'savings': '<rect class="ill-w" x="9" y="21" width="30" height="18" rx="3"/><path class="ill-s" d="M18 21h12M13 39v2M35 39v2"/><circle class="ill-g" cx="24" cy="12.500" r="5.500"/><path class="ill-s" d="M24 10v5"/><circle class="ill-t" cx="24" cy="30" r="5"/><path class="ill-s" d="M24 30v-3M31.500 27v6"/>',   // a money box with a coin above it (owner, 14.12: never the animal bank)
    'bank': BANK,
    'card': '<rect class="ill-w" x="8" y="13" width="32" height="22" rx="3"/><path class="ill-s" d="M8 20h32M13 29h9"/><rect class="ill-g" x="29" y="26" width="7" height="5" rx="1"/>',
    'loan': '<rect class="ill-w" x="9" y="22" width="30" height="16" rx="3"/><circle class="ill-g" cx="24" cy="30" r="4"/><path class="ill-s" d="M24 8v10m-4-4 4 4 4-4"/>',
    'overdraft': '<path class="ill-s" d="M9 9v30h30"/><path class="ill-s" d="m13 17 8 8 6-5 10 13m0-8v8h-8"/><circle class="ill-g" cx="13" cy="17" r="2.500"/>',
    'percent': '<circle class="ill-g" cx="24" cy="24" r="14"/><path class="ill-s" d="m18 31 12-14"/><circle class="ill-w" cx="19" cy="20" r="3"/><circle class="ill-w" cx="29" cy="29" r="3"/>',
    'doc': DOC,
    'doc-ok': DOC + '<circle class="ill-g" cx="34" cy="34" r="7"/><path class="ill-s" d="m30.500 34 2.500 2.500 4.500-5"/>',
    'doc-missing': DOC + '<circle class="ill-g" cx="34" cy="34" r="7"/><path class="ill-s" d="M34 30.500v4M34 37.500v.500"/>',
    'letter': '<rect class="ill-w" x="8" y="14" width="32" height="22" rx="3"/><path class="ill-s" d="m9 16 15 12 15-12"/><circle class="ill-g" cx="36" cy="14" r="4"/>',
    'warning': '<path class="ill-g" d="M24 9 41 38H7z"/><path class="ill-s" d="M24 19v9M24 33v.500"/>',
    'search': '<circle class="ill-w" cx="21" cy="21" r="11"/><path class="ill-s" d="m29 29 11 11"/><circle class="ill-g" cx="21" cy="21" r="4"/>',
    'offers': '<rect class="ill-w" x="8" y="13" width="20" height="25" rx="2"/><rect class="ill-g" x="20" y="9" width="20" height="25" rx="2"/><path class="ill-s" d="M25 16h10M25 22h10M25 28h6"/>',
    'pen': '<path class="ill-g" d="m31 9 8 8-20 20-10 2 2-10z"/><path class="ill-s" d="m27 13 8 8M9 42h30"/>',
    'shield': SHIELD + '<path class="ill-s" d="m18.500 23.500 4 4 7.500-8"/>',
    'shield-double': '<path class="ill-w" d="M17 9 6 13.500v8c0 6.500 4 11 11 14 7-3 11-7.500 11-14v-8z"/><path class="ill-t" d="M31 14 20 18.500v8c0 6.500 4 11 11 14 7-3 11-7.500 11-14v-8z"/>',
    'shield-none': '<path class="ill-w" d="M24 8 11 13.500v9.500c0 8 5 13.500 13 17 8-3.500 13-9 13-17v-9.500z"/><path class="ill-s" d="m19 19 10 10M29 19 19 29"/>',
    'clinic': '<rect class="ill-w" x="10" y="14" width="28" height="25" rx="2"/><path class="ill-g" d="M21 18h6v5h5v6h-5v5h-6v-5h-5v-6h5z"/>',
    'work-company': '<rect class="ill-w" x="11" y="10" width="26" height="29" rx="2"/><path class="ill-s" d="M17 17h3M28 17h3M17 24h3M28 24h3"/><rect class="ill-g" x="20.500" y="30" width="7" height="9"/>',
    'work-both': '<rect class="ill-w" x="6" y="20" width="22" height="16" rx="3"/><path class="ill-s" d="M12 20v-3h10v3M6 27h22"/><rect class="ill-t" x="25" y="13" width="17" height="13" rx="2"/><path class="ill-s" d="M22 31h22l-2 3H24z"/>',
    'work-search': '<rect class="ill-w" x="7" y="17" width="24" height="18" rx="3"/><path class="ill-s" d="M13 17v-4h12v4"/><circle class="ill-g" cx="33" cy="30" r="7"/><path class="ill-s" d="m38 35 5 5"/>',
    'payslip': '<path class="ill-w" d="M12 8h24v32l-4-2.500-4 2.500-4-2.500-4 2.500-4-2.500-4 2.500z"/><path class="ill-s" d="M18 16h12M18 22h12"/><circle class="ill-g" cx="24" cy="30" r="3.500"/>',
    'clock-plus': '<circle class="ill-w" cx="22" cy="24" r="13"/><path class="ill-s" d="M22 16v8l5 4"/><circle class="ill-g" cx="35" cy="34" r="7"/><path class="ill-s" d="M35 30.500v7M31.500 34h7"/>',
    'moon': '<path class="ill-g" d="M31 9a15 15 0 1 0 8 25 13 13 0 0 1-8-25z"/><path class="ill-s" d="M36 15v5M33.500 17.500h5"/>',
    'manager': '<circle class="ill-g" cx="24" cy="15" r="7"/><path class="ill-w" d="M11 39c0-8 6-13 13-13s13 5 13 13z"/><path class="ill-t" d="m22 27 2 3 2-3 1 11-3 2-3-2z"/>',
    'bill': '<path class="ill-w" d="M12 8h24v32l-4-2.500-4 2.500-4-2.500-4 2.500-4-2.500-4 2.500z"/><path class="ill-s" d="M18 16h12M18 22h12M18 28h6"/>',
    'bill-double': '<path class="ill-w" d="M8 10h18v28H8z"/><path class="ill-g" d="M22 14h18v28l-3-2-3 2-3-2-3 2-3-2-3 2z"/><path class="ill-s" d="M27 22h8M27 29h8"/>',
    'bolt': '<circle class="ill-w" cx="24" cy="24" r="15"/><path class="ill-g" d="m27 11-12 15h8l-2 11 12-16h-8z"/>',
    'subs': '<rect class="ill-w" x="9" y="12" width="30" height="21" rx="3"/><path class="ill-s" d="M17 39h14M24 33v6"/><path class="ill-g" d="m20 17 10 5.500L20 28z"/>',
    'baby-daycare': '<rect class="ill-g" x="9" y="26" width="13" height="13" rx="2"/><rect class="ill-t" x="26" y="26" width="13" height="13" rx="2"/><rect class="ill-w" x="17.500" y="11" width="13" height="13" rx="2"/>',
    'home-empty': HOUSE + '<path class="ill-s" d="M18 37v-9h12v9M18 28l12 9M30 28l-12 9"/>',
    'home-damaged': HOUSE + '<path class="ill-g" d="m25 13-5 9 7 3-6 12 12-14-7-2z"/>',
    'single-parent': person(18, 17, .85, 'ill-g') + person(33, 24, .5, 'ill-t'),
    'immigrant': '<path class="ill-t" d="M42 12 6 23l12 4 3 12 7-8 9 6z"/><path class="ill-s" d="m18 27 24-15"/>',
    'income-low': '<rect class="ill-w" x="8" y="18" width="26" height="19" rx="3"/><path class="ill-s" d="M26 27h8M39 9v14m-4-4 4 4 4-4"/><circle class="ill-g" cx="26" cy="27" r="2"/>',
    'income-change': '<path class="ill-s" d="M9 39h30"/><rect class="ill-w" x="11" y="27" width="6" height="12"/><rect class="ill-t" x="21" y="18" width="6" height="21"/><rect class="ill-g" x="31" y="23" width="6" height="16"/>',
    'star': '<path class="ill-g" d="m24 8 4.700 9.800 10.800 1.4-7.900 7.5 2 10.700-9.600-5.200-9.6 5.2 2-10.7-7.9-7.5 10.8-1.4z"/>',
    'wheelchair': '<circle class="ill-g" cx="19" cy="11" r="4"/><circle class="ill-w" cx="21" cy="32" r="9"/><path class="ill-s" d="M19 17v11h11l4 10h5M19 22h9"/>',
    'elder': person(20, 17, .9, 'ill-t') + '<path class="ill-s" d="M37 27v13M37 27q4 0 4 4"/>',
    'unemployed': '<rect class="ill-w" x="10" y="17" width="28" height="19" rx="3"/><path class="ill-s" d="M18 17v-4h12v4M19 27h10"/>',
    'severance': '<rect class="ill-w" x="9" y="15" width="20" height="24" rx="2"/><path class="ill-s" d="M15 22h8M15 28h8"/>' + COIN(34, 29, 8),
    'chuppah': '<path class="ill-s" d="M9 13v27M39 13v27"/><path class="ill-g" d="M6 9h36v4c-4.500 7-13.500 7-18 0-4.500 7-13.500 7-18 0z"/><circle class="ill-g" cx="9" cy="7" r="1.800"/><circle class="ill-g" cx="39" cy="7" r="1.800"/><path class="ill-t" d="M14 40c0-6 2.500-9 5.500-9s4.500 3 4.500 9z"/><circle class="ill-w" cx="19.500" cy="26.500" r="3.800"/><path class="ill-s" d="M14.500 24.500h10M17 24v-2.500h5V24"/><path class="ill-w" d="M24 40c0-5 1.500-9 1.500-13a4 4 0 0 1 8 0c0 4 1.500 8 1.500 13z"/>',   // the couple under the chuppah (owner, 14.12)
    'ring': '<circle class="ill-w" cx="19" cy="29" r="10"/><circle class="ill-s" cx="29" cy="29" r="10"/><path class="ill-g" d="m19 9-4 5 4 5 4-5z"/>',
    'separation': '<path class="ill-w" d="M22 37C13 31 10 26 10 21a6.500 6.500 0 0 1 12-3l-3 6 5 4z"/><path class="ill-g" d="M27 37c9-6 12-11 12-16a6.500 6.500 0 0 0-12-3l-2 6 5 4z"/>',
    'shtender': '<path class="ill-t" d="M9 23 35 12l4 7-26 11z"/><path class="ill-w" d="m17 17 8-3.400 3.400 6.800-8 3.400z"/><rect class="ill-w" x="22" y="27" width="6" height="10"/><rect class="ill-g" x="15" y="37" width="20" height="4" rx="1.500"/>',
    'study-work': '<path class="ill-w" d="M6 13c4-1.500 8-1 11 1 3-2 7-2.500 11-1v17c-4-1.500-8-1-11 1-3-2-7-2.500-11-1z"/><path class="ill-s" d="M17 14v17M29 27v-3h9v3"/><rect class="ill-g" x="23" y="27" width="20" height="13" rx="2.500"/><path class="ill-s" d="M23 33h20"/>',
    'school': '<path class="ill-w" d="M8 13c6-2 11-1 16 2 5-3 10-4 16-2v24c-6-2-11-1-16 2-5-3-10-4-16-2z"/><path class="ill-s" d="M24 15v24"/><path class="ill-g" d="M29 14v10l3-2 3 2V13z"/>',
    'tool': '<path class="ill-t" d="M33 9a8 8 0 0 0-8 10L10 34a3.500 3.500 0 0 0 5 5l15-15a8 8 0 0 0 10-8l-5 5-6-1-1-6z"/>',
    'voucher': '<path class="ill-g" d="M8 16h32v5a3.500 3.500 0 0 0 0 7v5H8v-5a3.500 3.500 0 0 0 0-7z"/><path class="ill-s" d="M29 18v3M29 24v3M29 30v2"/>',
    'phone': '<rect class="ill-w" x="15" y="7" width="18" height="34" rx="3"/><path class="ill-s" d="M21 36h6"/><circle class="ill-g" cx="24" cy="22" r="5"/>',
    'two': '<rect class="ill-w" x="9" y="13" width="14" height="22" rx="3"/><rect class="ill-t" x="26" y="13" width="14" height="22" rx="3"/><path class="ill-s" d="M16 20v8M30 24h6"/>',
    'one': '<circle class="ill-g" cx="24" cy="24" r="13"/><path class="ill-s" d="m21 20 4-3v15"/>',
    'many': '<rect class="ill-w" x="7" y="19" width="14" height="18" rx="2"/><rect class="ill-t" x="17" y="14" width="14" height="23" rx="2"/><rect class="ill-g" x="27" y="9" width="14" height="28" rx="2"/>'
  };

  function has(key) { return Object.prototype.hasOwnProperty.call(ICONS, key); }
  // the picture for an option: a round tinted disc with the drawing on it; '' when the key is unknown
  function icon(key) {
    if (typeof key !== 'string' || !has(key)) return '';
    return '<svg class="dp-ill" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle class="ill-bg" cx="24" cy="24" r="23"/>' + ICONS[key] + '</svg>';
  }
  return { icon: icon, has: has, keys: Object.keys(ICONS) };
});

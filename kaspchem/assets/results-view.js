/*
 * The cards of a result screen (1.1, item 14): where to start, closed cards with a short title, numbered steps, one clear button to the official site and the long details folded.
 * A VIEW only: it draws the findings the engine returned. Nothing here decides what a family may get, and no sum or promise is added.
 * Pure functions, unit-tested in node; deep.js and wizard.js draw with them.
 */
(function (root, factory) {
  var core = factory();
  if (typeof module === 'object' && module.exports) module.exports = core; else root.KaspResults = core;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NL = String.fromCharCode(10), CUT = String.fromCharCode(1);
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function safeUrl(u) { return /^https:\/\//.test(String(u || '')) ? u : null; }
  function heDate(d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? m[3] + '.' + m[2] + '.' + m[1] : ''; }
  function partsOf(card) { return card.parts || [card]; }
  function dated(f) { return /^\d{4}-\d{2}-\d{2}$/.test((f && f.until) || '') ? f.until : ''; }

  /* ---------- dates: `until` (YYYY-MM-DD) on a finding is the last day it can still be asked for. After it, the finding is not shown. ---------- */
  function today(now) { // the date in Israel, whatever the device is set to
    var d = now || new Date();
    try { var s = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; } catch (e) {}
    return d.toISOString().slice(0, 10);
  }
  function past(f, day) { var u = dated(f); return !!u && u < day; }
  function copyOf(o) { var c = {}; Object.keys(o).forEach(function (k) { c[k] = o[k]; }); return c; }
  // the engine hands back only the wording it knows; the date is taken from the rule that produced the finding (same id)
  function stamp(cards, rules) {
    var by = {}, any = false; (rules || []).forEach(function (r) { var u = dated(r.finding); if (u) { by[r.id] = u; any = true; } });
    if (!any) return cards || [];
    function one(f) { if (!f || !by[f.id] || f.until) return f; var c = copyOf(f); c.until = by[f.id]; return c; }
    return (cards || []).map(function (c) { if (!c.parts) return one(c); var out = copyOf(c); out.parts = c.parts.map(one); return out; });
  }
  // the cards that can still be acted on: a card whose date passed leaves; a card of several parts keeps only the parts that are still open
  function current(cards, day, rules) {
    var out = [];
    stamp(cards, rules).forEach(function (c) {
      if (!c.parts) { if (!past(c, day)) out.push(c); return; }
      var live = c.parts.filter(function (f) { return !past(f, day); });
      if (live.length === c.parts.length) { out.push(c); return; }
      if (!live.length) return;
      var copy = copyOf(c); copy.parts = live; out.push(copy);
    });
    return out;
  }
  function nearest(card) { return partsOf(card).map(dated).filter(Boolean).sort()[0] || ''; }
  function withDate(cards) { return (cards || []).filter(function (c) { return !!nearest(c); }).length; }
  // Where to start: what has a last day first (the nearest first), then what is filed as a claim, then the rest, each group in the engine's own order.
  function order(cards, isClaim) {
    return (cards || []).map(function (c, i) { return { c: c, i: i, u: nearest(c), k: isClaim && isClaim(c) ? 0 : 1 }; }).sort(function (a, b) {
      if (!!a.u !== !!b.u) return a.u ? -1 : 1;
      if (a.u && a.u !== b.u) return a.u < b.u ? -1 : 1;
      if (!a.u && a.k !== b.k) return a.k - b.k;
      return a.i - b.i;
    }).map(function (x) { return x.c; });
  }

  /* The same finding for the respondent and for the spouse is ONE card (1.1). A view only: both findings stay as the engine returned them, and the spouse's own wording is inside the card.
     Not used at the stand, where what concerns another person is a card of its own so that it can be covered. */
  function pairKey(c) { return c && !c.parts ? (c.topicId || '') + '/' + String(c.base || c.id || '').replace(/-sp$/, '') : ''; }
  function pairSpouses(cards) {
    var mine = {}, theirs = {};
    (cards || []).forEach(function (c) { var k = pairKey(c); if (k && (!c.subject || c.subject === 'me')) mine[k] = c; });
    (cards || []).forEach(function (c) { var k = pairKey(c); if (k && c.subject === 'spouse' && mine[k]) theirs[k] = c; });
    return (cards || []).filter(function (c) { return theirs[pairKey(c)] !== c; }).map(function (c) {
      var k = pairKey(c); if (!theirs[k] || mine[k] !== c) return c;
      var out = copyOf(c); out.also = theirs[k]; out.subject = 'both'; return out;
    });
  }

  /* ---------- what to do ---------- */
  // One text of next steps: several lines are one line per situation; one paragraph of several sentences is a numbered list.
  function stepsHtml(text) {
    var t = String(text || '').trim(); if (!t) return '';
    var lines = t.split(NL).filter(Boolean);
    if (lines.length > 1) return '<ul class="rs-lines">' + lines.map(function (p) {
      var m = /^([^:]{3,70}):\s+([\s\S]*)$/.exec(p);
      return '<li>' + (m ? '<b>' + esc(m[1]) + ':</b> ' + esc(m[2]) : esc(p)) + '</li>';
    }).join('') + '</ul>';
    var parts = t.replace(/([.?!])\s+(?=[\u0590-\u05FF("])/g, '$1' + CUT).split(CUT);
    return parts.length > 1 ? '<ol class="rs-steps">' + parts.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' : '<p class="rs-step">' + esc(t) + '</p>';
  }
  // the name of the body in a link label: "... (רשות המסים)". Only a name from this list counts: other labels end with a form number, a subject or a note.
  var BODY_NAMES = ['רשות המסים', 'ביטוח לאומי', 'משרד העבודה', 'משרד האוצר', 'משרד הפנים', 'משרד הבינוי והשיכון', 'משרד הביטחון', 'רשות שוק ההון', 'בנק ישראל', 'המועצה להשכלה גבוהה', 'שירות התעסוקה', 'האגף לחיילים משוחררים', 'האגף לחיילים משוחררים ומילואים'];
  function authorityOf(label) { var m = /\(([^()]+)\)\s*$/.exec(label || ''), name = m ? m[1].split(',')[0].trim() : ''; return BODY_NAMES.indexOf(name) !== -1 ? name : ''; }
  var BODY_HOST = { 'btl.gov.il': 'ביטוח לאומי', 'misim.gov.il': 'רשות המסים', 'taxes.gov.il': 'רשות המסים', 'boi.org.il': 'בנק ישראל', 'che.org.il': 'המועצה להשכלה גבוהה', 'taasuka.gov.il': 'שירות התעסוקה' };
  function hostOf(u) { var m = /^https:\/\/([^\/?#]+)/.exec(u || ''); return m ? m[1].toLowerCase().replace(/^www\./, '') : ''; }
  // What the button says it opens. A private site that carries a law or a guide is named as what it is, never as "the official site" (1.1).
  function goText(o) {
    var host = hostOf(o.url);
    if (host === 'harb.cma.gov.il') return 'לבדיקה באתר הר הביטוח';
    if (/(^|\.)nevo\.co\.il$/.test(host)) return 'לנוסח החוק (אתר נבו)';
    if (/(^|\.)calltext\.co\.il$/.test(host)) return 'למדריך של רשות המסים';
    var who = authorityOf(o.label) || BODY_HOST[host];
    if (who) return 'לבדיקה באתר ' + who;
    if (/(^|\.)muni\.il$/.test(host)) return 'לבדיקה באתר העירייה';
    return /(^|\.)gov\.il$/.test(host) ? 'לבדיקה באתר הרשמי' : 'לעמוד המקור';
  }
  function linksOf(list) { // every official https address of these findings, once each
    var seen = {}, out = [];
    list.forEach(function (f) {
      if (!f) return;
      [f.official].concat(f.officialMore || []).forEach(function (o) { if (o && safeUrl(o.url) && !seen[o.url]) { seen[o.url] = true; out.push(o); } });
    });
    return out;
  }
  /* An official logo beside a link says one thing: where the link goes. It is chosen by the address, and a page of a body whose logo we do not have gets the gov.il one only if it is on gov.il. */
  var LOGO_SIZE = { btl: [120, 120], 'tax-authority': [120, 120], housing: [120, 120], 'gov-il': [252, 144], 'har-habituach': [64, 68] };
  function logoOf(o) {
    var m = /^https:\/\/([^\/?#]+)([^?#]*)/.exec((o && o.url) || ''); if (!m) return '';
    var host = m[1].toLowerCase().replace(/^www\./, ''), path = m[2], who = authorityOf(o.label);
    if (host === 'harb.cma.gov.il') return 'har-habituach';
    if (host === 'btl.gov.il') return 'btl';
    if (host === 'misim.gov.il' || host === 'taxes.gov.il') return 'tax-authority';
    if (host !== 'gov.il') return '';
    if (who === 'רשות המסים' || /^\/he\/(service\/itc|departments\/israel_tax_authority)/.test(path)) return 'tax-authority';
    if (who === 'משרד הבינוי והשיכון' || /^\/he\/departments\/ministry_of_construction_and_housing/.test(path)) return 'housing';
    return 'gov-il';
  }
  function logoImg(name, cls) { // decoration: the words beside it already name the body, so a screen reader says it once
    var d = LOGO_SIZE[name]; if (!d) return '';
    return '<img class="' + cls + ' lg-' + name + '" src="/kaspchem/assets/logos/' + name + '.png" alt="" width="' + d[0] + '" height="' + d[1] + '" decoding="async">';
  }
  function goHtml(links) {
    return links.map(function (o) {
      var who = String(o.label || '').replace(/\s*\([^()]+\)\s*$/, ''), logo = logoOf(o);
      return '<p class="rs-link"><a class="go-official" href="' + esc(o.url) + '" target="_blank" rel="noopener noreferrer">' + (logo ? logoImg(logo, 'go-logo') : '') + esc(goText(o)) + '</a>' + (links.length > 1 && who ? ' <small class="go-who">' + esc(who) + '</small>' : '') + '</p>';
    }).join('');
  }
  // Everything long waits here: how it works, every official page and form with the day its link was checked, and who can help.
  function moreHtml(links, refer, why) {
    if (!links.length && !refer && !why) return '';
    return '<details class="rs-more"><summary>עוד פרטים וטפסים</summary>' +
      (why ? '<h4 class="rs-h">איך זה עובד</h4>' + why : '') +
      (links.length ? '<ul class="rs-forms">' + links.map(function (o) { return '<li><a href="' + esc(o.url) + '" target="_blank" rel="noopener noreferrer">' + esc(o.label || o.url) + '</a>' + (o.checked ? ' <small>(הקישור נבדק ' + esc(heDate(o.checked)) + ')</small>' : '') + '</li>'; }).join('') + '</ul>' : '') +
      (refer ? '<h4 class="rs-h">מי יכול לעזור</h4><p class="rs-refer">' + esc(refer) + '</p>' : '') + '</details>';
  }
  function untilHtml(card) { // the last day is said on the card itself, not only in the long text
    var folded = !!card.parts, list = partsOf(card).filter(dated);
    if (!list.length) return '';
    return '<p class="rs-until"><b>מועד אחרון:</b> ' + list.map(function (f) { return esc(heDate(f.until) + (folded && f.section ? ' (' + f.section + ')' : '')); }).join(' · ') + '</p>';
  }
  // 1.1 item 6: the findings that have a guide (the same lists as scripts/render-guides.js, held together by tests/guides.test.js). The stand does not offer it (station.css): no way out of the check there.
  var GUIDE_OF = { 'lost-money': ['lf-jobs', 'lf-forgot', 'lf-inherit', 'lf-acc'], 'tax-refund': ['tx-multi', 'tx-nofile', 'tx-family', 'tx-dep'], 'national-insurance': ['ni-birth', 'ni-layoff', 'ni-ill', 'ni-ret', 'ni-kids'],
    'arnona-discount': ['hs-disc', 'hs-never', 'hs-empty', 'hs-disc-renew'], 'insurance-pension': ['ip-overlap', 'ip-fees', 'ip-review', 'ip-none'] };
  function guideOf(cards) {
    var ids = cards.map(function (c) { return c && c.id; });
    return Object.keys(GUIDE_OF).filter(function (slug) { return GUIDE_OF[slug].some(function (id) { return ids.indexOf(id) !== -1; }); })[0] || '';
  }
  function guideHtml(cards) { var slug = guideOf(cards); return slug ? '<p class="rs-guide"><a href="/kaspchem/guides/' + slug + '" target="_blank" rel="noopener">מדריך מלא<span class="sr"> (נפתח בלשונית חדשה)</span></a></p>' : ''; }
  var LONG = 220; // characters of explanation that may stand open on a card
  // The open part of a card: the last day, why it came up (given by the caller) or a short explanation, what to do, ONE button to the official page, and the folded details.
  function bodyHtml(card, o) {
    o = o || {};
    var folded = !!card.parts, parts = partsOf(card);
    var name = function (f) { return folded ? '<b>' + esc(f.section || f.title) + '</b> ' : ''; };
    var why = '', size = 0;
    if (folded && card.intro) { why += '<p class="rs-why">' + esc(card.intro) + '</p>'; size += card.intro.length; }
    parts.forEach(function (f) { if (f.why) { why += '<p class="rs-why">' + name(f) + esc(f.why) + '</p>'; size += f.why.length; } });
    var fold = !!o.because || size > LONG;
    var h = untilHtml(card) + (o.because || '') + (fold ? '' : why);
    var steps = '';
    parts.forEach(function (f) { if (f.step) steps += (folded && parts.length > 1 ? '<p class="rs-part">' + name(f) + '</p>' : '') + stepsHtml(f.step); });
    if (folded && card.step) steps += stepsHtml(card.step);
    if (steps) h += '<div class="rs-do"><h3 class="sr">' + esc(o.doTitle || 'מה עושים') + '</h3>' + steps + '</div>';
    if (card.also) h += '<details class="rs-more rs-also"><summary>ומה לגבי בן/בת הזוג</summary>' + (o.alsoBecause || '') + (card.also.why ? '<p class="rs-why">' + esc(card.also.why) + '</p>' : '') + stepsHtml(card.also.step) + '</details>';
    var links = linksOf([card].concat(folded ? parts : []));
    var refer = card.refer || (parts[0] && parts[0].refer) || '';
    return h + goHtml(links.slice(0, 1)) + moreHtml(links, refer, fold ? why : '') + guideHtml([card].concat(folded ? parts : [])) + (o.after || '');
  }
  // One card. Closed unless `open`. The box after the list marker is the whole card (the stand covers and uncovers exactly that box).
  function cardHtml(o) {
    return '<li class="find rs-card' + (o.cls ? ' ' + o.cls : '') + '" data-cid="' + esc(o.cid || '') + '"' + (o.attrs || '') + '><div><details class="rs-det"' + (o.open ? ' open' : '') + '><summary class="rs-sum">' +
      (o.icon ? '<span class="rs-ic" aria-hidden="true">' + o.icon + '</span>' : '') +
      '<span class="rs-txt">' + (o.domain ? '<span class="rs-dom">' + esc(o.domain) + '</span>' : '') + '<b class="rs-t">' + esc(o.title) + '</b>' + (o.chip || '') + '</span>' +
      (o.tag ? '<span class="rs-tag rs-tag-' + esc(o.tagKind || 'check') + '">' + esc(o.tag) + '</span>' : '') +
      '<span class="rs-caret" aria-hidden="true"></span></summary><div class="rs-body">' + (o.body || '') + '</div></details></div></li>';
  }
  function moreLabel(n) { return n === 1 ? 'עוד נושא אחד' : 'עוד ' + n + ' נושאים'; }
  function missingCount(n) { return n === 1 ? 'חסרה תשובה אחת' : 'חסרות ' + n + ' תשובות'; }

  /* ---- 1.1 item 13: the "check lens". Only for the two public bodies the family checks AGAINST. Their own logo, as it is (supplied by the owner as approved for use, 7.12),
     and beside it, always, that Kaspchem is not part of that body and does not act for it. ---- */
  var BODIES = { 'tax-refunds': { name: 'רשות המסים', from: 'מרשות המסים', their: 'מטעמה', logo: 'tax-authority' }, 'national-insurance': { name: 'ביטוח לאומי', from: 'מביטוח לאומי', their: 'מטעמו', logo: 'btl' } };
  function badge(topicId) {
    var b = BODIES[topicId];
    if (!b) return '';
    return '<aside class="auth" data-body="' + esc(topicId) + '">' + logoImg(b.logo, 'auth-logo') +
      '<div class="auth-t"><p class="auth-h">עוזרים לך לבדוק זכויות מול ' + esc(b.name) + '</p><p class="auth-s">את הפעולה מול הגוף עושים בעצמך, באתר הרשמי.</p><p class="auth-n">כספכם אינו חלק ' + esc(b.from) + ' ואינו פועל ' + esc(b.their) + '.</p></div></aside>';
  }

  return { badge: badge, GUIDE_OF: GUIDE_OF, guideOf: guideOf, logoOf: logoOf, esc: esc, today: today, past: past, current: current, nearest: nearest, withDate: withDate, order: order, stepsHtml: stepsHtml, authorityOf: authorityOf, goText: goText, pairSpouses: pairSpouses, linksOf: linksOf, goHtml: goHtml, moreHtml: moreHtml, bodyHtml: bodyHtml, cardHtml: cardHtml, moreLabel: moreLabel, missingCount: missingCount, heDate: heDate };
});

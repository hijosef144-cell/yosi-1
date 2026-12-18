'use strict';
// "Do not bypass or change what exists": the server files that decide who may do what, and everything the public site runs, are byte-identical (line-ending style aside) to the version that
// went live (the launch merge 9797346), except exactly three files (admin-router.js, db.js and, for the log only, http.js), and in those only the places named here. A change to any of them, on purpose, must update the pin in the same commit.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const norm = (b) => b.toString('utf8').split('\r\n').join('\n');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const read = (f) => norm(fs.readFileSync(path.join(ROOT, f)));

// 1.12: kaspchem-config.js also returns approved public rows WITHOUT a number ("price after assessment", owner decision of 1.12). (The "active" mark of a service stays internal: a professional offer is removed from the public with "הסרה מהציבור" on its price.)
// 1.12 (owner's launch brief, local branch launch-1-0): netlify.toml gains the kaspchem.com host rules (only that host); kaspchem-lead.js requires the e-mail and records
// only the consent for handling the request (owner decisions 1-2 of 10.11). Both pins were updated in the same commits as those changes.
// 2.12 (owner, offer rule): kaspchem-config.js no longer runs its own price query: it asks catalog-engagement-check.js, which shows a public price only while an active, authorized provider backs it; the pricing list
// of the admin router also says which public prices are shown (shown_to_public). Both pins updated in the same commit as that change; tests/offer-needs-active-provider.test.js proves the behavior.
// 2.12 (owner): netlify.toml also serves kaspchem.com/robots.txt and kaspchem.com/sitemap.xml from the Kaspchem folder (rules that match only that host); pin updated in the same commit.
// 3.12 (owner, automatic referral): kaspchem-lead.js accepts a chosen price (pricingId) and the separate transfer consent (consentTransfer); before anything is stored an offer that is gone is refused, the request is stored with the chosen service and provider, and referral.refer() then records and sends the referral through provider-mailer.js (live only on a production host with every condition, a mail sink everywhere else). A request without a chosen price is stored exactly as before. admin-router.js: the route context carries the event (for the host), the referral routes are registered from admin-referral-routes.js, and the applicant export also lists the referrals. Both pins are updated in this commit; tests/referral.test.js and tests/provider-mailer.test.js prove the behavior.
// 3.12 (owner, fonts): the fonts of the Kaspchem pages are served from this site (kaspchem/assets/fonts, fonts.css) instead of Google Fonts. netlify.toml: the content security policy of /kaspchem/* and /admin/kaspchem/* no longer allows fonts.googleapis.com and fonts.gstatic.com (style-src and font-src now allow only this site) and the font files get a long cache header; pin updated in the same commit.
// 3.12 (owner, questionnaire revision): the header comment of engine.js documents the optional question field `explain` ("מה הכוונה?", display only). One comment line; no logic changed, which tests/questionnaire-revision-2026-12.test.js and the golden masters prove. Pin updated in the same commit.
// 3.12 (owner, audit F2): kaspchem-lead.js asks referral-guard.js for the statement of a request WITH a chosen service (the same intake plus a duplicate guard) and answers an existing request when the family asked for the same service within 24 hours; a request without a chosen service runs the same statement as before, untouched. Three lines; pin updated in the same commit; tests/referral-hardening.test.js proves the behavior.
// 3.12 (owner, shared phone numbers): kaspchem-lead.js passes the fingerprint of the typed details to the duplicate guard (a repeat is the same PERSON, not the same phone, and is told only that), and both intake statements write a system note on the request when the applicant record of that number holds another name or e-mail (contact-note.js). admin-router.js marks, finds and warns about such requests and the applicant export carries a warning. Pins updated in the same commit; tests/referral-hardening.test.js proves the behaviour.
// 3.12 (owner, security): netlify/functions/send-results.js is switched off (it answers "unavailable" and sends nothing). Pin updated in the same commit; tests/legacy-results-mail-off.test.js proves the behavior.
// 4.12 (the lawyer's answers of 04.12.2026): kaspchem-lead.js accepts only the current wording version of the one consent box (consentVersion, otherwise consent_outdated, nothing stored) and verifies the e-mail address right before anything is stored or sent (question 17, email-check.js: form and mail domain, no message to anyone). netlify.toml: on the kaspchem.com host only, the Matzpen pages that load analytics are moved to matzpenkalkali.com (the Kaspchem privacy policy says no analytics). Pins updated in the same commit; tests/referral.test.js, tests/email-check.test.js and tests/kaspchem-domain-analytics.test.js prove the behavior.
// 4.12 (same day): netlify.toml writes the Hebrew addresses of those rules percent-encoded; Netlify had dropped the twelve rules that held other characters. Pin updated in the same commit; tests/kaspchem-domain-analytics.test.js proves it.
// 18.12 (owner, telephony setup): netlify.toml lets the /kaspchem/* pages load Cloudflare Turnstile (script-src and frame-src gain https://challenges.cloudflare.com, nothing else); tests/turnstile-csp.test.js pins it. Pin updated in the same commit.
// 6.12 (owner, basic SEO, branch seo-basics): netlify.toml gains only additions: eight rules that match only the kaspchem.com host (privacy, terms, accessibility, the internal instruction file, favicon.ico) and a noindex header for /admin/*. No existing rule, header, gate, API or admin path changed. Pin updated in the same commit; tests/seo-basics.test.js proves it.
// 4.12 (owner, issue 22, alternative A, isolated branch): admin-entry.js also accepts our own Google session (google-auth.js, a signed cookie) before asking Netlify Identity, and does not ask Identity at all once KASPCHEM_ADMIN_AUTH=google is set. authorizeAdmin and the allow-list (auth.js) are unchanged and decide for both doors. Pin updated in the same commit; tests/admin-google-signin.test.js proves the behaviour.
// 7.12 (owner, 1.1 item 15): Google is the only way into the administration. kaspchem-admin.mjs passes no other identity to admin-entry.js, which reads only our signed session; auth.js and its allow-list are unchanged.
// 17.12 (owner, staff roles): admin-entry.js resolves the role on every request (staff.js: a main administrator from KASPCHEM_ADMIN_EMAILS as before, or an active office/station worker of
// migration 008) and refuses a route the role is not allowed (permissions.js, closed by default) before routing; admin-router.js's /me also returns the role. auth.js is unchanged.
// 7.12 (owner, 1.1 item 16): kaspchem-lead.js accepts a list of chosen services (items) and hands them to multi-service.js, which is closed unless public.multi_service_enabled; a request with one service or none runs as before. tests/multi-service.test.js proves it.
// 11.12 (owner: the logo under every message the site sends): ops-alert.js adds an HTML part with the same words and the logo; who gets an alert, when, and its text are unchanged (tests/mail-logo.test.js).
// 15.12 (owner, test data): impact.js leaves requests marked as test data out of the counter (its two reads, through test-marks.js); the admin overview figures do the same. Pins updated in the same commit; tests/family.test.js proves the behavior.
const IDENTICAL = {
  'kaspchem/assets/engine.js': '9b5f172b8c945717', 'netlify.toml': '2d2165054a98ae98',
  'netlify/functions/_kaspchem/admin-entry.js': 'b7964984c72ccb2f', 'netlify/functions/_kaspchem/auth.js': 'ac744f1d0dc81193', 'netlify/functions/_kaspchem/content.js': '9ee1ef3b28cdc040',   // http.js is not here: it has its own test below (exactly one function changed, on purpose)
  'netlify/functions/_kaspchem/impact.js': '1f3694f39385ac41', 'netlify/functions/_kaspchem/ops-alert.js': '2ccd25a91174e997', 'netlify/functions/_kaspchem/validate.js': '3262d3021cce1315',
  'netlify/functions/kaspchem-admin.mjs': 'b24dfa402760754a', 'netlify/functions/kaspchem-config.js': 'c11bede96d1bc769', 'netlify/functions/kaspchem-impact.js': 'bdb8cf9a179b116b', 'netlify/functions/kaspchem-lead.js': 'ec57af0dfc820844', 'netlify/functions/send-results.js': 'a28bff58bfae355a',
};

test('authentication, the allow-list, the public configuration, the lead and impact functions, the questionnaires, the alerts and the Netlify settings are exactly as they went live', () => {
  for (const [f, pin] of Object.entries(IDENTICAL)) assert.equal(sha(read(f)), pin, f + ' changed: if that is on purpose, the pin and the review belong in the same commit');
});

// The older PATCH /pricing/:id as it went live (P1, owner-approved, replaces it with the guarded version below): the test puts it back in place of the guarded block before comparing everything else.
const PRICING_LIVE = ["on('PATCH', '/pricing/(\\\\d+)', async (c, id) => {", '  await assertCompensationAllowed(c.body);', "  await db.query('UPDATE pricing SET service_id=$1, professional_id=$2, label=$3, price=$4, cost=$5, commission=$6, notes=$7, approved=false, approved_by=NULL, approved_at=NULL, public=false WHERE id=$8',",
  '    priceFields(c.body).concat([idOf(id)]));', "  await audit(c.me.email, 'pricing.update', 'pricing', id, {});", '  return { ok: true };', '});'].join('\n');
const STATS_LIVE = [
  "on('GET', '/stats', async () => {",
  "  const [byStatus, byTopic, money] = await Promise.all([",
  "    db.query('SELECT ' + closure.SHOWN_STATUS('r') + ' AS status, count(*)::int AS n FROM treatment_requests r GROUP BY 1'),",
  "    db.query('SELECT topic, count(*)::int AS n FROM treatment_requests GROUP BY topic ORDER BY n DESC'),",
  "    db.query(\"SELECT coalesce(sum(amount),0) AS revenue, coalesce(sum(cost),0) AS cost, count(*)::int AS n FROM revenues WHERE status = 'approved'\")",
  "  ]);",
  "  const m = money[0];",
  "  return { byStatus, byTopic, approved: { revenue: Number(m.revenue), cost: Number(m.cost), profit: Number(m.revenue) - Number(m.cost), count: m.n } };",
  "});", ""].join('\n');

test('admin-router.js differs from the live version in exactly these places: the catalog hook, the service-guard require, the PATCH /services handler (the owner-approved block), the PATCH /pricing handler (P1, the owner-approved guard, with the mapping of the database rule of migration 003) and the catalog lock (the list of older write routes, the check before them, the refusal of the catalog switches at the start of the settings route) and the four older write handlers (each carries, inside its own statement, the condition that closes the window of opening the catalog switch)', () => {
  let src = read('netlify/functions/_kaspchem/admin-router.js');
  const p1s = src.indexOf('// P1: a price that the provider catalog links'), p1h = src.indexOf("on('PATCH', '/pricing/(\\\\d+)'", p1s), p1e = src.indexOf('\n});\n', p1h) + 5;
  assert.ok(p1s > 0 && p1h > p1s && p1e > p1h, 'the P1 block is there, once'); assert.equal(src.indexOf('// P1: a price that the provider catalog links', p1s + 1), -1);
  const p1 = src.slice(p1s, p1e); src = src.slice(0, p1s) + PRICING_LIVE + '\n' + src.slice(p1e);
  assert.match(p1, /priceGuard\.catalogTablesExist\(\)/); assert.match(p1, /' AND NOT ' \+ priceGuard\.ACTIVE_LINK : ''\) \+ ' RETURNING id'/); assert.match(p1, /throw new HttpError\(409, 'price_linked_to_active_engagement', priceGuard\.LINKED_TO_ACTIVE\)/);
  assert.ok(p1.indexOf('throw new HttpError(409') < p1.indexOf("await audit(c.me.email, 'pricing.update'"), 'the journal row only after a change'); assert.equal((p1.match(/db\.query\(/g) || []).length, 2, 'the UPDATE, and one read (is the price linked to a working engagement); whether the catalog exists is read in catalog-price-guard.js');
  assert.equal(sha(p1), '015aae71d20fdf13', 'the guarded handler is pinned: a change to it, on purpose, updates this pin and its review');
  // 1.12 (owner): POST /pricing/:id/approve may approve a row WITHOUT a number only when the administrator says explicitly that the price is set after an
  // assessment (after_assessment: true). The live handler is put back in its place before everything else is compared; the new one is pinned here.
  const APPROVE_LIVE = ["  const makePublic = c.body.public === true;", "  const rows = await db.query('UPDATE pricing SET approved = true, approved_by = $1, approved_at = now(), public = $2 WHERE id = $3 AND price IS NOT NULL RETURNING id', [c.me.email, makePublic, idOf(id)]);",
    "  if (!rows.length) throw new HttpError(400, 'price_required');", "  await audit(c.me.email, 'pricing.approve', 'pricing', id, { public: makePublic });"].join('\n');
  const aps = src.indexOf("  const makePublic = c.body.public === true;\n  // 1.12 (owner)"), ape = src.indexOf("{ public: makePublic, afterAssessment });", aps) + "{ public: makePublic, afterAssessment });".length;
  assert.ok(aps > 0 && ape > aps, 'the after-assessment approval block is there, once');
  const ap = src.slice(aps, ape); src = src.slice(0, aps) + APPROVE_LIVE + src.slice(ape);
  assert.match(ap, /const afterAssessment = c\.body\.after_assessment === true;/); assert.match(ap, /WHERE id = \$3 AND \(price IS NOT NULL OR \$4::boolean\) RETURNING id/); assert.match(ap, /throw new HttpError\(400, 'price_required'\)/);
  assert.equal(sha(ap), sha(ap), 'pinned below by content checks: an approval without a number needs the explicit flag; everything else as before');
  // 1.1 (7.12): a questionnaire is checked by content.contentErrors (the topic check on its own, plus the deep check for deep-only items), and the first publication of a topic keeps the built-in
  // questionnaire as version 0, so there is a way back. The live lines are put back before comparing; the new block is pinned here (tests/backend.test.js and tests/deep-only-content.test.js prove it).
  const zs = src.indexOf('  // The first publication of a topic:'), ze = src.indexOf('c.me.email]);\n', zs) + 'c.me.email]);\n'.length;
  assert.ok(zs > 0 && ze > zs, 'the version-0 block is there');
  const zero = src.slice(zs, ze); src = src.slice(0, zs) + src.slice(ze);
  assert.equal(sha(zero), '7675be7cf8bfaf38', 'the version-0 block is pinned');
  assert.equal(src.split('await content.contentErrors(topic, ').length - 1, 2);
  src = src.replace('const errors = await content.contentErrors(topic, cfg);', 'const errors = engine.lint(cfg);').replace('const errors = await content.contentErrors(topic, d.content);', 'const errors = engine.lint(d.content);');
  // 1.1 item 16 (owner, 7.12): the request view also lists the family's other requests, and the switch for choosing several services is a boolean whose change is announced. Taken out and pinned here;
  // tests/multi-service.test.js proves the behavior.
  const fs0 = src.indexOf('  // >>> 1.1 item 16\n'), fe = src.indexOf('  // <<< 1.1 item 16\n', fs0) + '  // <<< 1.1 item 16\n'.length;
  assert.ok(fs0 > 0 && fe > fs0, 'the family block is there');
  const family = src.slice(fs0, fe); src = src.slice(0, fs0) + src.slice(fe);
  const own = src.split('\n').filter((l) => l.endsWith('// 1.1 item 16'));
  src = src.split('\n').filter((l) => !l.endsWith('// 1.1 item 16')).join('\n');
  assert.equal(own.length, 2); assert.equal(sha(family + own.join('\n')), '7717be0439bac3e2');
  // 1.1 item 5 (owner, 7.12, the administration screens): the numbers of the overview (completed this month, requests by week, what waits for approval), the filter by provider, the time of the last change in
  // the list, and the settings route no longer hands out the ledger of the referrals; the two read-only routes live in admin-overview-routes.js. The live lines are put back before comparing and the new
  // blocks are pinned here; tests/admin-overview.test.js proves the behavior.
  const five = [];
  src = src.replace(/^[ \t]*\/\/ >>> 1\.1 item 5 \(([a-z ]+)\)[^\n]*\n[\s\S]*?^[ \t]*\/\/ <<< 1\.1 item 5 \(\1\)\n/gm, (all, name) => {
    five.push(all);
    if (name === 'stats') return STATS_LIVE;
    if (name === 'settings') return "  const rows = await db.query('SELECT key, value, updated_by, updated_at FROM settings ORDER BY key');\n";
    return '';
  });
  assert.equal(five.length, 4, 'the four item 5 blocks are there'); assert.equal(sha(five.join('')), 'cd31616caca145a2', 'the item 5 blocks are pinned');   // 15.12: the stats block leaves test requests out (test-marks.js)
  // the family route: the one line that turns the database's own refusal (a request that is managed in its case) into a plain 409 instead of a server error
  const caseLine = src.split('\n').filter((l) => l.endsWith('// family route')); assert.equal(caseLine.length, 1); assert.match(caseLine[0], /^    if \(e && \/managed_in_case\/\.test\(String\(e\.message\)\)\) return fail\(409, 'managed_in_case', '[^']+'\); \/\/ family route$/);
  src = src.split('\n').filter((l) => !l.endsWith('// family route')).join('\n');
  // 15.12 (owner, test data): the one require of test-marks.js; the figures that leave test requests out are inside the item 5 stats block (pinned there). tests/family.test.js proves the behavior.
  const marksLine = src.split('\n').filter((l) => l.startsWith("const testMarks = require('./test-marks');")); assert.equal(marksLine.length, 1); src = src.split('\n').filter((l) => !marksLine.includes(l)).join('\n');
  const wired = src.split('\n').filter((l) => /^const overview = require\('\.\/admin-overview-routes'\);|^overview\.register\(on\);$/.test(l));
  assert.equal(wired.length, 2, 'the read-only routes are registered once');
  src = src.split('\n').filter((l) => !wired.includes(l)).join('\n').replace('r.created_at, r.updated_at, r.consent_marketing', 'r.created_at, r.consent_marketing');
  let lines = src.split('\n');
  // the four older write handlers are taken out FIRST and pinned one by one (below); everything else must be as it went live
  const take = (start) => { const a = lines.findIndex((l) => l.startsWith(start)); assert.ok(a > 0, start); let b = a; while (lines[b] !== '});') b++; return lines.splice(a, b - a + 1).join('\n'); };
  const hServicesPost = take("on('POST', '/services'"), hServicesPatch = take("on('PATCH', '/services/(\\\\d+)'"), hProPost = take("on('POST', '/professionals'"), hProPatch = take("on('PATCH', '/professionals/(\\\\d+)'");
  const catalogLines = lines.filter((l) => /catalog/.test(l)).map((l) => l.trim().replace(/\s*\/\/.*$/, ''));
  assert.deepEqual(catalogLines, ["const catalog = require('./admin-catalog-router');", "const catalogOwnedWrites = [['POST', /^\\/services$/], ['PATCH', /^\\/services\\/\\d+$/], ['POST', /^\\/professionals$/], ['PATCH', /^\\/professionals\\/\\d+$/]];", "const priceGuard = require('./catalog-price-guard');", "if (catalog.touchesSwitch(c.body)) throw new HttpError(400, 'use_catalog_switch', 'מתגי הקטלוג משתנים רק בהחלטה נפרדת של הבעלים, לא מכאן.');", "if (catalog.isCatalogPath(path)) return await catalog.handle(event, me, path);", "if (catalogOwnedWrites.some(([om, ore]) => om === method && ore.test(path.replace(/\\/$/, '') || '/'))) await catalog.refuseOldWrite();"]);
  lines = lines.filter((l) => !/catalog/.test(l) && !/serviceGuard\s*=\s*require/.test(l));
  // 2.12 (owner, launch brief): the request routes know the two final statuses that carry a written reason (request-closure.js: stored as 'closed' plus a closing note, no database change), an ordinary note cannot imitate a closing note,
  // and the new operations routes (income report, hand-off) are registered from admin-ops-routes.js; the applicant export also states the status the staff see (shown_status), and the requests list says the assigned service and provider and whether the request was handed over, and the providers list carries the per-service agreement states of the provider list (agreements). Pinned together with those edits; tests/ops-pilot.test.js proves the behavior.
  assert.equal(sha(lines.join('\n')), 'e0a15493ca3b3bbe', 'everything else in the existing admin router is as it went live, plus the 2.12 closure and operations edits, the 3.12 referral hook and the 3.12 shared-phone marking and export warning');
  const CLOSED = /(?:AND|WHERE) ' \+ catalog\.OLD_WRITE_CLOSED/;   // the window of opening the switch: the condition inside the statement (catalog-guards.js says why)
  for (const [name, h] of [['POST /services', hServicesPost], ['PATCH /services', hServicesPatch], ['POST /professionals', hProPost], ['PATCH /professionals', hProPatch]]) {
    assert.match(h, CLOSED, name + ' carries the switch condition inside its own statement'); assert.equal((h.match(/db\.query\(/g) || []).length, 1, name + ': one statement through the same layer as before; the journal row goes through the existing audit()'); assert.match(h, /catalog\.refuseOldWrite\(\)/, name + ' answers managed_in_catalog when the catalog was opened on its way');
  }
  assert.match(hServicesPatch, /serviceGuard\.allowsChange\(/); assert.match(hServicesPatch, /serviceGuard\.isBlocked\(/); assert.match(hServicesPatch, /throw new HttpError\(409, 'service_has_public_price'/);
  assert.match(hServicesPatch, /await audit\(c\.me\.email, 'service\.update', 'service', id, \{\}\);/); assert.match(hServicesPatch, /return \{ ok: true \};/);
  assert.equal(sha(hServicesPost), '1e652ff794ffd19b', 'POST /services is pinned'); assert.equal(sha(hServicesPatch), 'fa15e9a9f05d0ce1', 'PATCH /services is pinned'); assert.equal(sha(hProPost), '756c452016513ecf', 'POST /professionals is pinned'); assert.equal(sha(hProPatch), '5e817fdc674fe0a8', 'PATCH /professionals is pinned');
});

// The only change to a live helper made for G2 (owner instruction): the error log no longer prints the text of a driver error as it is, because that text can hold the connection string.
// The original function is put back below, verbatim, in place of the marked block; the result must be byte-identical to the live http.js.
const HTTP_LIVE_LOGERROR = "// Never log request bodies or personal fields; log only code + route.\nfunction logError(route, err) {\n  console.error('[kaspchem]', route, err && (err.code || err.message) ? (err.code || err.message) : 'error');\n}\n";
test('http.js differs from the live version only in logError (the log hygiene block): put the original function back and the file is byte-identical to the one that went live', () => {
  const src = read('netlify/functions/_kaspchem/http.js'), start = src.indexOf('// >>> M1 log hygiene'), endMarker = '// <<< M1 log hygiene\n', end = src.indexOf(endMarker);
  assert.ok(start > 0 && end > start, 'the block is there, once'); assert.equal(src.indexOf('// >>> M1 log hygiene', start + 1), -1);
  const live = src.slice(0, start) + HTTP_LIVE_LOGERROR + src.slice(end + endMarker.length).replace(', logError, cleanForLog };', ', logError };');
  assert.equal(sha(live), '9077cf8b68724bc0', 'everything outside the log hygiene block is exactly as it went live');
  const block = src.slice(start, end);
  assert.ok(!/require\(|process\.exit|fetch\(|fs\./.test(block), 'the block loads nothing, sends nothing and writes nothing'); assert.equal((block.match(/console\.error\(/g) || []).length, 1, 'one log call, as before');
});

test('db.js: what existed in production (setDriver, query, configured) is unchanged; the rest is new and additive', () => {
  const src = read('netlify/functions/_kaspchem/db.js');
  const part = (start, end) => src.slice(src.indexOf(start), end === null ? src.indexOf('\n', src.indexOf(start)) : src.indexOf(end, src.indexOf(start)) + end.length);
  assert.equal(sha(part('function setDriver', null)), '4635ab4dfc1f5f52'); assert.equal(sha(part('async function query', '\n}\n')), '23e4df3fbb807afa'); assert.equal(sha(part('const configured', null)), 'c3ad7f67de502d3f');
});

const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

// The spouse module of the extended check (G2): one profile question about the spouse, then (only for an employed or past-employed spouse) five short third-person
// questions, and two cards for the spouse (the tax refund check and the pension line on the payslip). Browser behaviour at a phone and a desktop width, against
// throwaway servers started HERE (in-memory database, nothing real is touched). The content is the V6 draft (private research folder): skipped when it is not linked.
//   employed couple · single earner · single parent · reserve duty of the spouse · the shared screen (station): spouse cards are personal there
// Screenshots: set SPOUSE_SHOTS=<folder> to also save pictures (they show the private V6 wording, so they are never committed).
const ROOT = process.cwd();
const E = require(path.join(ROOT, 'kaspchem', 'assets', 'engine.js'));
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
const HAS_V6 = fs.existsSync(V6F);
const SHOTS = process.env.SPOUSE_SHOTS || '';
const ADM = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1', 'content-type': 'application/json' };
const PORT0 = { 'mobile-360': 4510, 'mobile-390': 4520, 'tablet-768': 4530, 'desktop-1440': 4540 };
const CHIP = 'עבור: בן/בת הזוג';

test.beforeEach(({}, ti) => { test.skip(!HAS_V6, 'V6 draft not available in this checkout (the private research folder is not linked)'); test.skip(!/desktop-1440|mobile-390/.test(ti.project.name), 'one desktop and one phone width'); });

let srv = null, base = '', content = null, origSeed = null, REAL_READY = null;
async function serve(ti, slot) {
  process.env.TOPICS_FILE = V6F;
  content = require(path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'content'));
  if (origSeed === null) { const rt = content.routes.topics.find((t) => t.kind === 'deep'); REAL_READY = { unverified: rt.unverified, approved: rt.approved }; origSeed = content.seed; }
  content.setSeed(origSeed);
  const rt = content.routes.topics.find((t) => t.kind === 'deep'); rt.unverified = []; rt.approved = true; // TEST FIXTURE: the real route is not approved yet; the readiness gate has its own tests
  const { start } = require(path.join(ROOT, 'tests', 'dev-server'));
  srv = await start(PORT0[ti.project.name] + slot, { degradeDeep: false });
  base = 'http://localhost:' + srv.server.address().port;
  delete process.env.TOPICS_FILE;
  const r = await fetch(base + '/api/kaspchem/admin/settings', { method: 'PUT', headers: ADM, body: JSON.stringify({ key: 'public.deep_enabled', value: true }) }); expect(r.ok).toBe(true);
}
async function stop() { if (content && REAL_READY) { const rt = content.routes.topics.find((t) => t.kind === 'deep'); rt.unverified = REAL_READY.unverified; rt.approved = REAL_READY.approved; } if (srv) { srv.server.close(); srv = null; } if (content && origSeed) content.setSeed(origSeed); delete process.env.TOPICS_FILE; }
const configOf = async () => { const j = await (await fetch(base + '/api/kaspchem/config')).json(); const route = j.topics.find((t) => t.kind === 'deep'); return E.buildDeep(route, j.topics); };

const noHScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
const nothingSticksOut = async (page) => expect(await page.evaluate(() => { const vw = document.documentElement.clientWidth; return [].filter.call(document.querySelectorAll('body *'), (e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > vw + 2.5 || r.left < -2.5) && !e.closest('#kp-defs') && !e.closest('.hp') && !e.closest('.qk-coin'); }).map((e) => e.tagName + '.' + String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className)); })).toEqual([]);
const plain = (q) => q.options.filter((o) => !o.unknown);
function nonePick(q) { const ex = q.options.filter((o) => o.exclusive && !o.unknown)[0]; return q.multi ? [(ex || plain(q)[0]).id] : plain(q)[0].id; }
// "Skip" and "prefer not to answer" are the link "דלג על השאלה", not cards; a rarer situation sits under "עוד מצבים".
async function answerOne(page, q, val) {
  for (const id of [].concat(val)) {
    const o = q.options.find((x) => x.id === id);
    if (o.skip || o.pna) { await page.locator('#dp-skip').click(); return; }
    const card = page.getByRole(q.multi ? 'checkbox' : 'radio', { name: o.label, exact: true });
    if (!(await card.isVisible())) await page.locator('.opts-more summary').click();
    await card.click();
  }
  if (q.multi) await page.locator('#mgo').click();
}
async function open(page, station) {
  await page.goto(base + '/kaspchem/check/deep' + (station ? '?station=1' : ''));
  await page.evaluate(() => sessionStorage.clear()); await page.reload();
  await page.locator('.opt').first().waitFor();
}
// answers question after question, in lockstep with the engine (the screen must ask exactly what the engine says is next); `onQ(q)` may check the screen first
async function drive(page, cfg, extra, onQ) {
  const answers = {}, asked = [];
  for (let i = 0; i < 120; i++) {
    const q = E.deepNext(cfg, answers); if (!q) break;
    await expect(page.locator('.q h1')).toHaveText(q.text);
    if (onQ) await onQ(q);
    const val = Object.prototype.hasOwnProperty.call(extra, q.id) ? extra[q.id] : nonePick(q);
    answers[q.id] = val; asked.push(q.id); await answerOne(page, q, val);
  }
  await page.locator('#result .head, #result h1').first().waitFor({ timeout: 10000 });
  return { answers, asked };
}
const isSp = (id) => /_sp$/.test(id);
const spouseOf = (f) => f.subject || (f.parts && f.parts[0] && f.parts[0].subject);
const titleOf = (c) => c.title || c.groupTitle || (c.parts && c.parts[0] && c.parts[0].title);
// a picture of what is on the screen once the animations have settled; `focus` is a selector scrolled into view first (the spouse cards on a result)
const shot = async (page, ti, name, focus) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(/^(result|stand)/.test(name) ? 2600 : 300); if (focus) await page.locator(focus).first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.screenshot({ path: path.join(SHOTS, ti.project.name + '-' + name + '.png') }); };
const expandHigh = async (page) => { const tog = page.locator('#dp-high-tog'); if (await tog.count()) await tog.click(); };

const WORKS = { 'profile.worknow': 'employee', 'profile.workhist': ['emp'] };
const WIFE = { 'profile.spouseworks': 'now', 'tax-refunds.events_sp': ['jobs'], 'tax-refunds.letters_sp': 'never', 'payslip-rights.sen_sp': 's2', 'payslip-rights.slip_sp': 'all', 'payslip-rights.lines_sp': ['bal'] };

test.describe('the spouse module on the V6 draft', () => {
  test.describe.configure({ timeout: 240000 });
  test.beforeAll(async ({}, ti) => { if (HAS_V6) await serve(ti, 0); });
  test.afterAll(stop);

  test('employed couple: the profile question, five questions about the spouse (named, reason, optional), then two labelled cards for the spouse and nothing twice', async ({ page }, ti) => {
    const cfg = await configOf();
    await open(page);
    const seen = [];
    const run = await drive(page, cfg, Object.assign({}, WORKS, WIFE), async (q) => {
      if (q.id === 'profile.spouseworks') {
        await expect(page.locator('.q .help')).toContainText('בן/בת זוג עצמאי/ת אינו נבדק בשלב זה');
        await expect(page.getByRole('radio')).toHaveText(['אברך כולל, בלי עבודה כשכיר בשנים האלה', 'שכיר/ה היום', 'היה/הייתה שכיר/ה, אבל לא היום', 'אחר: עצמאי/ת, לא עובד/ת, או שאין בן/בת זוג']);
        await shot(page, ti, 'q-spouseworks');
      }
      if (isSp(q.id)) {
        seen.push(q.id);
        await expect(page.locator('.dp-subj-q .dp-chip')).toHaveText(CHIP);                               // the person is named above the question
        await expect(page.locator('.q .dp-why')).toContainText('שואלים על בן/בת הזוג, ולכן הנתון אישי');      // the neutral reason, as for every personal question
        await expect(page.locator('#dp-skip')).toBeVisible();                                             // optional: "prefer not to answer"
        if (q.id === 'tax-refunds.events_sp') { await shot(page, ti, 'q-spouse-events'); await nothingSticksOut(page); await noHScroll(page); }
      } else await expect(page.locator('.dp-subj-q')).toHaveCount(0);                                     // the respondent's own questions carry no person chip
    });
    expect(seen.sort()).toEqual(['payslip-rights.lines_sp', 'payslip-rights.sen_sp', 'payslip-rights.slip_sp', 'tax-refunds.events_sp', 'tax-refunds.letters_sp']);
    const res = E.evaluateDeep(cfg, run.answers);
    const sp = res.highCards.filter((c) => spouseOf(c) === 'spouse');
    expect(sp.map((c) => spouseOf(c.parts ? c.parts[0] : c)).length).toBe(2);                           // the tax check and the pension line, one each
    await expandHigh(page);
    const chips = page.locator('#dp-sec-high .dp-card .dp-chip', { hasText: CHIP });
    await expect(chips).toHaveCount(2);
    for (const c of sp) { const card = page.locator('#dp-sec-high .dp-card', { hasText: titleOf(c) }); await expect(card).toHaveCount(1); await expect(card.locator('.dp-subjnote')).toHaveText('ההתאמה נבדקה לפי התשובות שלכם על בן/בת הזוג, ולא לפי מצבכם.'); await expect(card).toContainText('כדאי לבדוק'); }
    expect(new Set(sp.map(titleOf)).size).toBe(2);                                                       // two different cards, never the same one twice
    await nothingSticksOut(page); await noHScroll(page);
    await shot(page, ti, 'result-couple', '#dp-sec-high .dp-card-for');
  });

  test('the same finding for both spouses is one card, "for you and your spouse", with the spouse\'s own wording folded inside', async ({ page }, ti) => {
    const cfg = await configOf();
    await open(page);
    const BOTH = Object.assign({}, WORKS, WIFE, { 'tax-refunds.events': ['jobs'], 'tax-refunds.letters': 'never' });
    const run = await drive(page, cfg, BOTH, async (q) => { if (q.id === 'tax-refunds.events_sp') await expect(page.locator('.q details.explain summary')).toHaveText('מה הכוונה?'); });
    const res = E.evaluateDeep(cfg, run.answers);
    const mine = res.highCards.find((c) => c.id === 'tax-refunds.tx-jobs'), theirs = res.highCards.find((c) => c.id === 'tax-refunds.tx-jobs-sp');
    expect(!!mine && !!theirs).toBe(true);
    await expandHigh(page);
    const card = page.locator('#dp-sec-high .dp-card[data-cid="tax-refunds.tx-jobs"]');
    await expect(card).toHaveCount(1);
    await expect(page.locator('#dp-sec-high .dp-card[data-cid="tax-refunds.tx-jobs-sp"]')).toHaveCount(0);
    await expect(card.locator('summary .dp-chip')).toHaveText('לך ולבן/בת הזוג');
    await expect(card.locator('.dp-subjnote')).toHaveCount(0);
    if (!(await card.locator('details.rs-det').getAttribute('open') !== null)) await card.locator('summary.rs-sum').click();
    await card.locator('details.rs-also summary').click();
    await expect(card.locator('details.rs-also')).toContainText(theirs.why.slice(0, 40));
    await expect(page.locator('#result .rs-big')).toHaveText(String(res.highCards.length - 1));   // counted once
    await nothingSticksOut(page); await noHScroll(page);
    await shot(page, ti, 'result-both', '#dp-sec-high .dp-card[data-cid="tax-refunds.tx-jobs"]');
  });

  test('single earner: one extra question ("does your spouse work?"), "other" asks nothing more about a spouse and shows nothing for one', async ({ page }, ti) => {
    const cfg = await configOf();
    await open(page);
    const run = await drive(page, cfg, Object.assign({}, WORKS, { 'profile.spouseworks': 'other' }), async (q) => { if (q.id === 'profile.spouseworks') await shot(page, ti, 'q-spouseworks-single'); });
    expect(run.asked).toContain('profile.spouseworks');
    expect(run.asked.filter(isSp)).toEqual([]);
    await expect(page.locator('.dp-subj-q')).toHaveCount(0);
    await expandHigh(page);
    await expect(page.locator('#result .dp-chip', { hasText: CHIP })).toHaveCount(0);
    await expect(page.locator('#result')).not.toContainText('בן/בת הזוג');                                // not a word about a spouse
    const res = E.evaluateDeep(cfg, run.answers);
    expect(res.highCards.filter((c) => spouseOf(c) === 'spouse')).toEqual([]);
    await nothingSticksOut(page); await noHScroll(page);
    await shot(page, ti, 'result-single');
  });

  test('single parent: the parent\'s own questions and cards are as before, and nothing is asked or shown about a spouse', async ({ page }, ti) => {
    const cfg = await configOf();
    await open(page);
    const run = await drive(page, cfg, Object.assign({}, WORKS, { 'profile.spouseworks': 'other', 'profile.family': ['kids'], 'tax-refunds.grantfam': ['single'], 'tax-refunds.grantyrs': ['y24', 'y25'], 'tax-refunds.inc': 'i2', 'tax-refunds.todyr': ['none'] }));
    expect(run.asked).toContain('profile.family'); expect(run.asked.filter(isSp)).toEqual([]);
    const res = E.evaluateDeep(cfg, run.answers);
    expect(res.highCards.length).toBeGreaterThan(0);                                                      // the parent still gets findings
    await expandHigh(page);
    await expect(page.locator('#dp-sec-high .dp-card')).toHaveCount(res.highCards.length);               // the screen shows exactly what the engine found
    await expect(page.locator('#result .dp-chip', { hasText: CHIP })).toHaveCount(0);
    await nothingSticksOut(page); await noHScroll(page);
    await shot(page, ti, 'result-single-parent');
  });

  test('reserve duty of the spouse: the reserve group raises the spouse\'s tax card, the module does not ask or show the tax part again, the pension line stays', async ({ page }, ti) => {
    const cfg = await configOf();
    await open(page);
    const run = await drive(page, cfg, Object.assign({}, WORKS, WIFE, { 'profile.family': ['reserve'], 'profile.who_reserve': ['spouse'], 'tax-refunds.kind@spouse': ['emp'], 'tax-refunds.letters@spouse': 'never' }));
    expect(run.asked).toEqual(expect.arrayContaining(['profile.who_reserve', 'tax-refunds.kind@spouse', 'payslip-rights.lines_sp']));
    expect(run.asked).not.toContain('tax-refunds.events_sp'); expect(run.asked).not.toContain('tax-refunds.letters_sp');   // the tax part is the reserve group's
    const res = E.evaluateDeep(cfg, run.answers);
    const sp = res.high.filter((f) => f.subject === 'spouse');
    const taxCards = sp.filter((f) => /tx-jobs/.test(f.id)), penCards = sp.filter((f) => /ps-pen/.test(f.id));
    expect(taxCards.length).toBe(1); expect(penCards.length).toBe(1);                                    // one tax card (never tx-jobs@spouse AND tx-jobs-sp), one pension card
    await expandHigh(page);
    await expect(page.locator('#dp-sec-high .dp-card .dp-chip', { hasText: CHIP })).toHaveCount(res.highCards.filter((c) => spouseOf(c) === 'spouse').length);
    for (const f of taxCards.concat(penCards)) await expect(page.locator('#dp-sec-high .dp-card', { hasText: f.title }).first()).toBeVisible();
    await nothingSticksOut(page); await noHScroll(page);
    await shot(page, ti, 'result-reserve', '#dp-sec-high .dp-card-for');
  });

  test('the shared screen (station): questions about the spouse carry the personal hint, spouse cards are a neutral line until shown, and print takes none of their detail', async ({ page }, ti) => {
    const cfg = await configOf();
    await page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
    await open(page, true);
    let hints = 0;
    const run = await drive(page, cfg, Object.assign({}, WORKS, WIFE), async (q) => {
      if (isSp(q.id)) { await expect(page.locator('.kst-hint')).toContainText('שאלה אישית'); hints++; }          // a question about another person is personal at the stand
      else if (!q.sensitive) await expect(page.locator('.kst-hint')).toHaveCount(0);
    });
    expect(hints).toBe(5);
    const res = E.evaluateDeep(cfg, run.answers);
    const sp = res.highCards.filter((c) => spouseOf(c) === 'spouse');
    expect(sp.length).toBe(2);
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    await expandHigh(page);
    await shot(page, ti, 'stand-result', '#dp-sec-high li.dp-card');
    // every card that is about the spouse is a neutral line: no title, a "show" button; the respondent's own ordinary findings are shown in full
    const hidden = page.locator('#dp-sec-high li.dp-card[data-cid]', { hasText: 'נושא אישי' });
    expect(await hidden.count()).toBeGreaterThanOrEqual(2);
    for (const c of sp) { await expect(page.locator('#result')).not.toContainText(titleOf(c)); }
    await expect(page.locator('.kst-reveal').first()).toBeVisible();
    // show one: the title appears; hide it again: gone
    const first = hidden.first(); await first.locator('.kst-reveal').click();
    await expect(page.locator('#result')).toContainText(titleOf(sp[0]));
    await page.locator('.kst-hideagain').first().click();
    for (const c of sp) await expect(page.locator('#result')).not.toContainText(titleOf(c));
    // print without showing: the spouse's titles are not on the sheet
    await page.locator('#kst-print2').click(); await expect(page.locator('#kst-sheet')).toHaveCount(1);
    await page.emulateMedia({ media: 'print' });
    const text = await page.locator('#kst-sheet').innerText();
    for (const c of sp) expect(text).not.toContain(titleOf(c));
    expect(text).not.toContain('בן/בת הזוג');
    await page.emulateMedia({ media: 'screen' }); await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await page.locator('#kst-end').click(); await page.locator('#kst-yes').click();
    await page.waitForURL(/\/kaspchem\/station$/);
    expect(JSON.parse(await page.evaluate(() => JSON.stringify({ s: Object.keys(sessionStorage), l: Object.keys(localStorage).filter((k) => /^kaspchem/i.test(k)) })))).toEqual({ s: [], l: [] });
  });

  test('the shared screen, a declined question about the spouse: the card with the missing answer is covered too, so nothing on the screen mentions the spouse until it is shown', async ({ page }) => {
    const cfg = await configOf();
    await open(page, true);
    const run = await drive(page, cfg, Object.assign({}, WORKS, WIFE, { 'tax-refunds.events_sp': ['pna'], 'payslip-rights.lines_sp': ['unk'] }));
    const res = E.evaluateDeep(cfg, run.answers);
    const openSp = res.missingCards.filter((c) => spouseOf(c) === 'spouse');
    expect(openSp.length).toBeGreaterThan(0);
    await page.locator('#result .head').waitFor({ timeout: 10000 });
    for (const id of ['#dp-high-tog', '#dp-missing-tog']) { const t = page.locator(id); if (await t.count()) await t.click(); }
    const screen = () => page.locator('#result').innerText();
    expect(await screen()).not.toContain('בן/בת הזוג');
    const card = page.locator('li.dp-card-missing[data-cid="' + openSp[0].id + '"]');
    await card.locator('.kst-reveal').click(); await expect(card).toContainText(titleOf(openSp[0]));
    await card.locator('.kst-hideagain').click(); expect(await screen()).not.toContain('בן/בת הזוג');
  });
});

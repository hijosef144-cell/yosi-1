'use strict';
// The "activate engagement" button. The pure parts of admin/kaspchem/catalog.js and catalog-edit.js run in a sandbox without a browser, and the screens are fed with what the REAL server code answers (in-memory Postgres,
// synthetic data). What the server itself refuses is proved in tests/catalog-api-write.test.js ("ACTIVATION"); the behaviour in a browser is covered by tests/e2e/catalog-activate.spec.js. No network, no Neon.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { world, closeAll, YOSI, AVI, STRANGER } = require('./fixtures/catalog-world.js');
const guards = require('../netlify/functions/_kaspchem/catalog-guards');
test.after(closeAll);

const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').split('\r\n').join('\n');
const CATALOG = read('admin', 'kaspchem', 'catalog.js'), EDIT = read('admin', 'kaspchem', 'catalog-edit.js');
const CODE = EDIT.replace(/\/\*[\s\S]*?\*\//g, '');
const sandbox = { window: {}, console }; vm.createContext(sandbox); vm.runInContext(CATALOG, sandbox); vm.runInContext(EDIT, sandbox);
const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const RAW = sandbox.window.KaspchemCatalogEdit._t, C = sandbox.window.KaspchemCatalog._t;
const T = new Proxy(RAW, { get: (t, k) => (typeof t[k] === 'function' ? (...a) => plain(t[k](...a)) : t[k]) });
const BLOCK = CODE.slice(CODE.indexOf('var ACT_PATH'), CODE.indexOf('function engagementBar'));
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const hooks = { labels: C.labels, num: (n) => String(n) };
const ready = (over) => ({ engagement: { provider_id: 21, service_id: 11, provider_name: 'דנה', service_name: 'בדיקה', activation: 'pending' }, approved_price: { id: 7, price: 450, label: 'בדיקה', approved: true, public: false },
  checklist: Object.assign({ items: [{ key: 'agreement_signed', label: 'הסכם חתום', ok: true, blocking: true, enforced: 'database' }], missing: [], can_activate: true, documented_only: false, seen: 'abc', switch_open: true }, over) });

test('the button opens only when the server says all three: the checklist is complete, the system-wide switch is open, and there is a view to send; anything unknown counts as closed', () => {
  assert.deepEqual(T.activationBlockers(ready()), []);
  assert.match(T.activationBlockers(ready({ can_activate: false, missing: ['agreement_signed'] })).join(' '), /חסר תנאי אחד/);
  assert.match(T.activationBlockers(ready({ can_activate: false, missing: ['a', 'b', 'c'] })).join(' '), /חסרים 3 תנאים/);
  assert.match(T.activationBlockers(ready({ can_activate: false, documented_only: true, missing: ['x'] })).join(' '), /אי אפשר להפעיל/);
  for (const sw of [false, undefined, null, 'true', 1]) assert.match(T.activationBlockers(ready({ switch_open: sw })).join(' '), /מתג ההפעלה של המערכת סגור/, String(sw));
  for (const can of [undefined, null, 'true', 1]) assert.ok(T.activationBlockers(ready({ can_activate: can })).length, 'can_activate ' + String(can));
  assert.match(T.activationBlockers(ready({ seen: '' })).join(' '), /לרענן/);
  for (const d of [undefined, null, {}, { checklist: {} }]) assert.ok(T.activationBlockers(d).length >= 2, 'no answer, no activation');
  const open = T.activateButton([]), shut = T.activateButton(['x']);
  assert.match(open, />הפעלת התקשרות</); assert.doesNotMatch(open, /disabled/); assert.match(shut, /disabled aria-describedby="ce-act-why"/);
});

test('the dialog says before anything is sent what will change, whether the price is public, what activation does not do, and that it is written down; names and labels are shown as text', () => {
  const quiet = text(T.activationIntro(hooks, ready()));
  assert.match(quiet, /ממתין לאישור/); assert.match(quiet, /״פעיל״/); assert.match(quiet, /מי שהפעיל, הזמן, התנאים שנבדקו והמחיר המאושר באותו רגע נרשמים ביומן/); assert.match(quiet, /450 ₪ · בדיקה/);
  assert.match(quiet, /המחיר המקושר אינו ציבורי\. ההפעלה אינה מפרסמת אותו/); assert.doesNotMatch(quiet, /יכולה להופיע באתר/);
  assert.match(quiet, /אינה שולחת דבר לנותן השירות או למשפחות ואינה משנה את שער הפניות/); assert.match(quiet, /אם הפניות וההפניה כבר פתוחות/); assert.match(quiet, /דיווח של הבעלים, והמערכת אינה מאמתת אותו/); assert.match(quiet, /התנאים שנבדקו \(1\)/); assert.match(quiet, /הסכם חתום/);
  const d = ready(); d.approved_price.public = true;
  assert.match(text(T.activationIntro(hooks, d)), /המחיר המקושר מוגדר כציבורי\. מרגע ההפעלה ההצעה של ההתקשרות הזו יכולה להופיע באתר/);
  const evil = '<img src=x onerror=alert(1)>', e = ready(); e.engagement.provider_name = evil; e.engagement.service_name = evil; e.approved_price.label = evil;
  assert.doesNotMatch(T.activationIntro(hooks, e), /<img/);
});

test('one request, by hand, from a pending engagement only: the state it saw, the typed word and the view it saw; no timer, no repeat, no reason of the server on the screen; never "resume"', () => {
  assert.ok(BLOCK.length > 2000, 'the activation block was found');
  assert.equal((BLOCK.match(/write\(h, ctl, 'POST', ACT_PATH\(e\),/g) || []).length, 1, 'one request, in one place');
  assert.ok(BLOCK.includes("{ expected_activation: 'pending', confirm: v.confirm.trim(), seen: seen }"), 'the body');
  assert.ok(BLOCK.includes("String(v.confirm || '').trim() === 'activate'"), 'the typed word is compared before anything is sent');
  assert.equal((BLOCK.match(/addEventListener|setTimeout|setInterval|\bretry\b|again\(|\bfetch\(/g) || []).length, 0);
  assert.equal((CODE.match(/activateDialog\(/g) || []).length, 2, 'the dialog is defined once and opened from one place');
  assert.ok(CODE.includes("if (act === 'pending') { html += activateButton(why); hs.activate = function () { if (!activationBlockers(d).length) activateDialog(h, d); }; }"));
  assert.doesNotMatch(CODE, /actions\/resume|catalog_activation_enabled|\/settings\/private/, 'no resume, and no way to open the switch');
  assert.equal(T.allowed('POST', '/catalog/engagements/21/11/actions/activate'), true);
  for (const [m, p] of [['GET', '/catalog/engagements/21/11/actions/activate'], ['POST', '/catalog/engagements/21/11/actions/resume'], ['POST', '/catalog/engagements/21/11/actions/activate/'], ['PUT', '/settings/private.catalog_activation_enabled']]) assert.equal(T.allowed(m, p), false, m + ' ' + p);
});

test('the answers of the server are said in words: a stale view is a panel with a refresh, a closed switch and a missing condition say so, an unknown result says what to check', () => {
  const E = (message, status, details) => ({ message, status, details, userMessage: 'SELECT secret FROM x' });
  const checklist = { items: [{ key: 'agreement_signed', label: 'הסכם חתום' }, { key: 'collaboration_active', label: 'שיתוף פעולה פעיל' }] };
  const R = (e) => T.activateRefine(e, T.describe(e), checklist);
  assert.deepEqual(R(E('seen_changed', 409)), { kind: 'stale', message: 'המצב השתנה מאז שצפיתם בו.' });
  const shut = R(E('activation_disabled', 403)); assert.equal(shut.kind, 'blocked', 'not "no permission"'); assert.match(shut.message, /מתג ההפעלה של המערכת סגור/);
  const lacking = R(E('transition_refused', 422, { errors: ['checklist_incomplete'], missing: ['agreement_signed', 'collaboration_active', 'new_unknown_key'] }));
  assert.equal(lacking.kind, 'blocked'); assert.match(lacking.message, /חסרים תנאים להפעלה\. חסר: הסכם חתום · שיתוף פעולה פעיל\./); assert.doesNotMatch(lacking.message, /_/);
  assert.equal(R(E('conflict', 409)).kind, 'conflict'); assert.equal(R(E('unauthenticated', 401)).kind, 'auth'); assert.equal(R(E('forbidden', 403)).kind, 'forbidden'); assert.equal(R(E('catalog_disabled', 403)).kind, 'closed');
  const u = R(E('result_unknown', 502)); assert.equal(u.kind, 'unknown'); assert.match(u.message, /אל תשלחו שוב/); assert.match(u.message, /רעננו את הכרטיס ובדקו/);
  for (const e of [E('seen_changed', 409), E('activation_disabled', 403), E('transition_refused', 422, { errors: ['x'] }), E('conflict', 409), E('server_error', 500)]) assert.doesNotMatch(JSON.stringify(R(e)), /SELECT|secret/);
});

// ---------- against the real server ----------
const E = (p, s) => '/catalog/engagements/' + p + '/' + s;
const card = async (w) => (await w.call('GET', E(21, 11), YOSI)).body;
const history = async (w) => (await w.call('GET', '/catalog/history?entity=engagement&entity_id=' + encodeURIComponent('21/11') + '&limit=200', YOSI)).body;
const rowState = async (w) => (await w.owner('SELECT activation FROM provider_services WHERE professional_id = 21 AND service_id = 11'))[0].activation;

test('INTEGRATION server -> screen: the card says whether the switch is open (only the JSON value true opens it; a switch that cannot be read counts as closed), and the button follows the real card', async () => {
  const w = await world(); await w.open();
  let c = await card(w); assert.equal(c.checklist.switch_open, false, 'no row: closed'); assert.match(T.activationBlockers(c).join(' '), /מתג ההפעלה של המערכת סגור/);
  await w.setSetting('private.catalog_activation_enabled', 'true'); assert.equal((await card(w)).checklist.switch_open, false, 'the string "true" does not open it');
  await w.setSetting('private.catalog_activation_enabled', true); c = await card(w); assert.equal(c.checklist.switch_open, true);
  assert.deepEqual([c.checklist.can_activate, c.checklist.missing], [false, ['agreement_signed', 'collaboration_active']]); assert.match(T.activationBlockers(c).join(' '), /חסרים 2 תנאים/);
  const real = guards.activationOpen; guards.activationOpen = async () => { throw new Error('unreachable'); };
  try { const broken = await w.call('GET', E(21, 11), YOSI); assert.equal(broken.status, 200, 'the card is still shown'); assert.equal(broken.body.checklist.switch_open, false); } finally { guards.activationOpen = real; }
  // the server does not rely on the screen: the very request the button would send is refused while conditions are missing
  const body = { expected_activation: 'pending', confirm: 'activate', seen: c.checklist.seen };
  const early = await w.call('POST', E(21, 11) + '/actions/activate', YOSI, { body }); assert.deepEqual([early.status, early.body.error], [422, 'transition_refused']);
  assert.equal((await w.call('POST', E(21, 11) + '/actions/activate', STRANGER, { body })).status >= 400, true, 'and a signed-in person who is not an owner gets nothing');
  assert.equal(await rowState(w), 'pending'); assert.equal(w.alerts.filter((a) => /הפעלת התקשרות/.test(a.subject)).length, 0);
});

test('INTEGRATION server -> screen: after a real activation the journal says who, when and at which price; a price changed later does not rewrite it; nothing about a person leaves', async () => {
  const w = await world(); await w.open(); await w.setSetting('private.catalog_activation_enabled', true);
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active' WHERE professional_id = 21 AND service_id = 11");
  const before = await card(w); assert.deepEqual(T.activationBlockers(before), [], 'the button is open');
  const publicBefore = JSON.stringify(await w.publicPrices()), pricing = await w.fingerprint(['pricing']), requests = await w.fingerprint(['applicants', 'treatment_requests']);
  const r = await w.call('POST', E(21, 11) + '/actions/activate', AVI, { body: { expected_activation: 'pending', confirm: 'activate', seen: before.checklist.seen } });
  assert.deepEqual([r.status, r.body.activation], [200, 'active']);
  const row = (await w.audits("action = 'catalog.engagement.activate'"))[0];
  assert.equal(row.actor, AVI); assert.deepEqual([row.detail.from, row.detail.to, row.detail.pricing_id, row.detail.price], ['pending', 'active', before.approved_price.id, before.approved_price.price]);
  assert.equal(JSON.stringify(await w.publicPrices()), publicBefore, 'no price was published'); assert.deepEqual(await w.fingerprint(['pricing']), pricing); assert.deepEqual(await w.fingerprint(['applicants', 'treatment_requests']), requests, 'no request was touched');
  assert.equal(w.alerts.length, 1); assert.doesNotMatch(w.alerts[0].text, /דנה|050|example\.test\/|₪/);
  const after = await card(w), hist = await history(w);
  const screen = text(C.lifecycleHistoryHtml(after.engagement, hist.history, hist.total > hist.history.length));
  assert.match(screen, /הופעלה \(לאחרונה\)/); assert.match(screen, /avi@example\.test/); const said = 'המחיר המאושר בעת ההפעלה: ' + C.ils(before.approved_price.price); assert.ok(screen.includes(said), said); assert.match(screen, /ההפעלה הנוכחית/);
  // later the price of the row changes in the older pricing screen (as the database owner here): the journal still says what was activated
  assert.equal((await w.call('POST', E(21, 11) + '/actions/pause', YOSI, { body: { expected_activation: 'active', reason: 'בדיקה', confirm: 'pause', seen: after.checklist.seen } })).status, 200);
  await w.owner('UPDATE pricing SET price = 999 WHERE id = ' + Number(before.approved_price.id));
  const later = await card(w), hist2 = await history(w), screen2 = text(C.lifecycleHistoryHtml(later.engagement, hist2.history, false));
  assert.ok(screen2.includes(said), said); assert.doesNotMatch(screen2, /999/); assert.match(screen2, /בעבר: ההתקשרות אינה פעילה כעת/);
});

test('the history of an engagement says nothing about an activation that never happened, and says so when it is active without a row', () => {
  const eng = { provider_id: 21, service_id: 11, activation: 'pending' };
  assert.doesNotMatch(C.lifecycleHistoryHtml(eng, [], false), /הופעלה \(לאחרונה\)/);
  assert.match(C.lifecycleHistoryHtml(Object.assign({}, eng, { activation: 'active' }), [], false), /ההתקשרות פעילה כעת, אך ההפעלה לא נרשמה ביומן הזה/);
  const old = { actor: 'a@x.test', action: 'catalog.engagement.activate', created_at: '2026-11-08T09:00:00Z', detail: { from: 'pending', to: 'active' } };   // a row from before the price was recorded
  const html = C.lifecycleHistoryHtml(Object.assign({}, eng, { activation: 'active' }), [old], false); assert.match(html, /a@x\.test/); assert.doesNotMatch(html, /בעת ההפעלה|NaN|undefined/);
});

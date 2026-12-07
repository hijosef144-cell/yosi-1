'use strict';
// 1.1 item 5: what the administrators' screens read. The state of the system is yes / no only; "what is active" says why a family does not see an engagement; requests can be asked by provider;
// the settings screen no longer receives the ledger of the referrals; the link in an alert mail leads to the administration's own address. In-memory database, invented data, no network, no mail.
const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./dev-server');
const { world, closeAll, YOSI } = require('./fixtures/catalog-world.js');
const db = require('../netlify/functions/_kaspchem/db');
const { opsAlert, setSender } = require('../netlify/functions/_kaspchem/ops-alert');
test.after(closeAll);

const ADMIN = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1', 'content-type': 'application/json' };
async function server() {
  const srv = await start(0); const base = 'http://localhost:' + srv.server.address().port;
  const adm = async (path) => { const r = await fetch(base + '/api/kaspchem/admin' + path, { headers: ADMIN }); return { status: r.status, body: await r.json(), text: '' }; };
  return { srv, base, adm };
}
async function lead(base, i) {
  const r = await fetch(base + '/api/kaspchem/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topic: 'mortgage', answers: { has: 'yes', when: 'old', reviewed: 'no', know: 'yes' }, name: 'משפחה ' + i, phone: '05012345' + String(60 + i), email: 'fam' + i + '@example.test', consentContact: true }) });
  assert.equal(r.status, 200, await r.text());
}

test('the overview numbers, the twelve weeks, what waits for approval, the provider filter and the settings without the referral ledger', async () => {
  const { srv, base, adm } = await server();
  try {
    await lead(base, 1); await lead(base, 2); await lead(base, 3);
    const q = async (t, p) => (await srv.pg.query(t, p)).rows;
    const ids = (await q('SELECT id FROM treatment_requests ORDER BY id')).map((r) => Number(r.id));
    const [pro] = await q("INSERT INTO professionals (name) VALUES ('נותן ניסוי') RETURNING id");
    await q('UPDATE treatment_requests SET professional_id = $1 WHERE id = $2', [pro.id, ids[0]]);
    await q("UPDATE treatment_requests SET status = 'done', updated_at = now() WHERE id = $1", [ids[1]]);
    await q("UPDATE treatment_requests SET created_at = now() - interval '15 days' WHERE id = $1", [ids[2]]);
    await q("INSERT INTO revenues (request_id, amount, entered_by) VALUES ($1, 100, 'yosi@example.test')", [ids[1]]);
    await q("INSERT INTO pricing (label, price) VALUES ('מחיר ניסוי', 10)");

    const s = (await adm('/stats')).body;
    assert.equal(s.doneThisMonth, 1);
    assert.equal(s.weekly.length, 12);
    assert.equal(s.weekly.reduce((t, w) => t + w.n, 0), 3, 'every request of the last twelve weeks is counted once');
    assert.equal(new Date(s.weekly[11].week + 'T12:00:00Z').getUTCDay(), 0, 'a week begins on Sunday');
    assert.ok(s.weekly[11].n >= 2 && s.weekly[11].n < 3, 'the one from fifteen days ago is in an earlier week');
    assert.deepEqual(s.pending, { prices: 1, incomes: 1, incomeRequests: [ids[1]] });

    const mine = (await adm('/requests?provider=' + pro.id)).body.requests;
    assert.deepEqual(mine.map((x) => Number(x.id)), [ids[0]]); assert.ok(mine[0].updated_at, 'the list says when the request last changed');
    assert.deepEqual((await adm('/requests?provider=none')).body.requests.map((x) => Number(x.id)).sort((a, b) => a - b), [ids[1], ids[2]]);
    assert.equal((await adm('/requests?provider=abc')).body.requests.length, 3, 'anything else is no filter');

    await q("INSERT INTO settings (key, value, updated_by) VALUES ('private.referral.7.3', '{\"recipient\":\"provider@example.test\",\"contact_hash\":\"abc\"}'::jsonb, 'system'), ('private.referral_email_enabled', 'false'::jsonb, 'yosi@example.test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value");
    const keys = (await adm('/settings')).body.settings.map((x) => x.key);
    assert.ok(keys.includes('private.referral_email_enabled'), 'the switch is a setting and stays');
    assert.ok(!keys.some((k) => k.startsWith('private.referral.')), 'the ledger rows stay on the server');
    assert.equal((await adm('/referrals/request/7')).body.referrals.length, 1, 'and the referral screens read them as before');
  } finally { srv.server.close(); }
});

test('the state of the system is yes / no only: no value of a setting or of a server variable is in the answer', async () => {
  const { srv, adm } = await server();
  const before = {};
  const secrets = { GMAIL_USER: 'mailbox-value@example.test', GMAIL_APP_PASSWORD: 'app-password-value', KASPCHEM_NOTIFY_EMAILS: 'notify-value@example.test', KASPCHEM_SESSION_SECRET: 'session-secret-value-0123456789abcdef', KASPCHEM_GOOGLE_CLIENT_ID: 'client-id-value', KASPCHEM_GOOGLE_CLIENT_SECRET: 'client-secret-value', KASPCHEM_ADMIN_ORIGIN: 'https://admin-value.example.test' };
  Object.keys(secrets).forEach((k) => { before[k] = process.env[k]; process.env[k] = secrets[k]; });
  try {
    const r = await adm('/system'); assert.equal(r.status, 200, JSON.stringify(r.body));
    const text = JSON.stringify(r.body);
    [...Object.values(secrets), 'test-salt', 'yosi@example.test'].forEach((v) => assert.ok(!text.includes(v), 'a value left the server: ' + v));
    Object.entries(r.body.flags).forEach(([k, v]) => assert.ok(v === true || v === false || v === null, k + ' is not yes/no'));
    Object.entries(r.body.public).forEach(([k, v]) => assert.ok(typeof v !== 'string', k));
    assert.deepEqual([r.body.flags.requests_open, r.body.flags.mail_account, r.body.flags.google_signin_set, r.body.flags.hash_key, r.body.flags.ack_mail_on], [true, true, true, true, false]);
    assert.equal(r.body.flags.provider_mail_live, false, 'a test server can never send to a provider');
  } finally {
    Object.keys(before).forEach((k) => { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; });
    srv.server.close();
  }
});

test('"what is active": every reason that holds an engagement back is named, and it is "shown" only when the public rule shows it', async () => {
  const w = await world({ guard003: true });
  const row = async () => { const r = await w.call('GET', '/live', YOSI); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.available, true); return r.body.rows; };
  const of = (rows) => rows.find((x) => x.price === 1200);
  await w.owner('UPDATE pricing SET public = true WHERE id = 7');
  await w.setSetting('public.legal_approved', true);
  let x = of(await row());
  assert.equal(x.shown, false); assert.ok(x.why.includes('not_active') && x.why.includes('activation_closed'), JSON.stringify(x.why));
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', activation = 'active' WHERE professional_id = 21 AND service_id = 11");
  await w.setSetting('private.catalog_activation_enabled', true);
  x = of(await row()); assert.deepEqual([x.shown, x.why], [true, []]);
  assert.deepEqual((await w.publicPrices()).map((p) => Number(p.id)), [7], 'the same answer the public site gets');
  await w.setSetting('public.legal_approved', false);
  x = of(await row()); assert.deepEqual([x.shown, x.why], [false, ['requests_closed']]);
  await w.setSetting('public.legal_approved', true);
  await w.owner("UPDATE provider_profiles SET paused_until = now() + interval '2 days' WHERE professional_id = 21");
  x = of(await row()); assert.deepEqual([x.shown, x.why], [false, ['provider_paused']]);
  const text = JSON.stringify(await row());
  assert.ok(!/cost|commission|contact_phone|contact_email|@/.test(text), 'no cost, compensation or contact detail');
  await w.owner('ALTER TABLE service_settings RENAME TO service_settings_broken');
  const broken = (await w.call('GET', '/live', YOSI)).body;
  assert.deepEqual([broken.available, broken.rows], [false, []], 'a catalog that cannot be asked is "not available", not "nothing to report"');
  await w.pg.close();
});

test('the link in an alert mail leads to the address where the administrators sign in', async () => {
  const sent = []; setSender(async (m) => sent.push(m.text));
  const before = process.env.KASPCHEM_ADMIN_ORIGIN;
  try {
    process.env.KASPCHEM_ADMIN_ORIGIN = 'https://kaspchem.com'; await opsAlert('בדיקה', 'גוף');
    delete process.env.KASPCHEM_ADMIN_ORIGIN; await opsAlert('בדיקה', 'גוף');
    process.env.KASPCHEM_ADMIN_ORIGIN = 'javascript:alert(1)'; await opsAlert('בדיקה', 'גוף');
    assert.match(sent[0], /https:\/\/kaspchem\.com\/admin\/kaspchem\/$/);
    assert.match(sent[1], /https:\/\/matzpenkalkali\.com\/admin\/kaspchem\/$/);
    assert.match(sent[2], /https:\/\/matzpenkalkali\.com\/admin\/kaspchem\/$/);
  } finally { setSender(null); if (before === undefined) delete process.env.KASPCHEM_ADMIN_ORIGIN; else process.env.KASPCHEM_ADMIN_ORIGIN = before; db.setDriver(null); }
});

'use strict';
// 2.12 (owner): "no offer shown to a family without an active, authorized provider". A price is shown on the public site only while an engagement is bound to exactly that price row and is ACTIVE,
// the service has a recorded legal clearance, the provider is available (not paused, not archived, capacity not zero) and the activation switch is open. Every one of those is proved below,
// each one by switching it off and on again. Code only: no schema change, no trigger change. In-memory Postgres, the real tables, grants and triggers (migrations 002 and 003), no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { world, closeAll, YOSI } = require('./fixtures/catalog-world.js');
const db = require('../netlify/functions/_kaspchem/db');
test.after(closeAll);

const config = async () => JSON.parse((await require('../netlify/functions/kaspchem-config.js').handler({ httpMethod: 'GET', queryStringParameters: {} })).body);
const ids = async (w) => (await w.publicPrices()).map((p) => Number(p.id)).sort((a, b) => a - b);
// price 7 (service 11, provider 21) of the world becomes public; the engagement (21, 11) is bound to it but only "pending"
async function ready(w) { await w.owner('UPDATE pricing SET public = true WHERE id = 7'); }
async function activate(w) {
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', activation = 'active' WHERE professional_id = 21 AND service_id = 11");
  await w.setSetting('private.catalog_activation_enabled', true);
}
const flip = async (w, off, on, label, expectBack) => { await w.owner(off); assert.deepEqual(await ids(w), [], label + ': hidden'); await w.owner(on); assert.deepEqual(await ids(w), expectBack || [7], label + ': shown again once restored'); };

test('a public price is hidden until an active, authorized provider backs it, and each condition is needed on its own', async () => {
  const w = await world({ guard003: true }); await ready(w);
  assert.deepEqual(await ids(w), [], 'approved and public, but the engagement is only pending: not shown');
  assert.deepEqual((await config()).prices, [], 'and the public configuration carries no price');
  // the activation switch is closed: even an active engagement shows nothing
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', activation = 'active' WHERE professional_id = 21 AND service_id = 11");
  assert.deepEqual(await ids(w), [], 'active engagement but the activation switch is closed: not shown');
  await w.setSetting('private.catalog_activation_enabled', true);
  assert.deepEqual(await ids(w), [7], 'everything in place: shown'); assert.deepEqual((await config()).prices.map((p) => [p.id, p.topic, p.price]), [[7, 'מיסים', '1200.00']]);
  await flip(w, "UPDATE settings SET value = 'false'::jsonb WHERE key = 'private.catalog_activation_enabled'", "UPDATE settings SET value = 'true'::jsonb WHERE key = 'private.catalog_activation_enabled'", 'activation switch closed again (the emergency stop)');
  await flip(w, "UPDATE service_settings SET legal_cleared = false, offered = false WHERE service_id = 11", "UPDATE service_settings SET legal_cleared = true WHERE service_id = 11", 'legal clearance revoked');
  await flip(w, "UPDATE provider_services SET activation = 'paused', paused_reason = 'x' WHERE professional_id = 21 AND service_id = 11", "UPDATE provider_services SET activation = 'active', paused_reason = NULL WHERE professional_id = 21 AND service_id = 11", 'engagement paused');
  await flip(w, "UPDATE provider_profiles SET paused_until = now() + interval '2 days' WHERE professional_id = 21", "UPDATE provider_profiles SET paused_until = NULL WHERE professional_id = 21", 'provider paused');
  await flip(w, "UPDATE provider_profiles SET archived_at = now() WHERE professional_id = 21", "UPDATE provider_profiles SET archived_at = NULL WHERE professional_id = 21", 'provider archived');
  await flip(w, "UPDATE provider_profiles SET capacity_open = 0 WHERE professional_id = 21", "UPDATE provider_profiles SET capacity_open = NULL WHERE professional_id = 21", 'no open capacity');
  // the engagement is re-bound to ANOTHER approved price (the database does not allow an active engagement with no price at all): price 7 is then no longer the one a family may see
  await w.owner("INSERT INTO pricing (id, service_id, professional_id, label, price, approved, approved_by, approved_at, public) VALUES (70, 11, 21, 'מחיר אחר', 500, true, 'yosi@example.test', now(), false)");
  await flip(w, "UPDATE provider_services SET pricing_id = 70 WHERE professional_id = 21 AND service_id = 11", "UPDATE provider_services SET pricing_id = 7 WHERE professional_id = 21 AND service_id = 11", 'the engagement is bound to another price');
  await w.pg.close();
});

test('only the price the engagement is bound to is shown: another public price of the same service stays hidden, a price with no number is never shown', async () => {
  const w = await world({ guard003: true }); await ready(w); await activate(w);
  await w.owner("INSERT INTO pricing (id, service_id, professional_id, label, price, approved, approved_by, approved_at, public) VALUES (70, 11, 21, 'מחיר אחר', 500, true, 'yosi@example.test', now(), true), (71, 11, NULL, 'לאחר בדיקה', NULL, true, 'yosi@example.test', now(), true)");
  assert.deepEqual(await ids(w), [7], 'the bound price only: 70 (not bound) and 71 (no number, cannot be bound to an active engagement) are hidden');
  await w.pg.close();
});

test('a general price (no provider) is shown when an active engagement of that service is bound to it; the answer of the config function stays valid when the question fails (no price, never "everything")', async () => {
  const w = await world({ guard003: true });
  await w.owner("UPDATE pricing SET approved = true, approved_by = 'yosi@example.test', approved_at = now(), public = true WHERE id = 8");   // general price of service 12 (no provider)
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', pricing_id = 8, activation = 'active' WHERE professional_id = 22 AND service_id = 12");
  await w.owner("INSERT INTO service_settings (service_id, code, legal_cleared, legal_cleared_by, legal_cleared_at) VALUES (12, 'mortgage-general', true, 'yosi@example.test', now()) ON CONFLICT (service_id) DO UPDATE SET legal_cleared = true, legal_cleared_by = 'yosi@example.test'");
  await w.setSetting('private.catalog_activation_enabled', true);
  assert.deepEqual(await ids(w), [8], 'general price, bound to the active engagement of provider 22');
  // a broken catalog question must not turn into "show every approved price": the function answers with the settings and NO prices
  await w.owner('ALTER TABLE service_settings RENAME TO service_settings_broken');
  const c = await config(); assert.deepEqual(c.prices, [], 'fail closed'); assert.ok(c.ok && typeof c.settings === 'object' && c.topics.length > 0, 'the rest of the configuration is still served');
  await w.owner('ALTER TABLE service_settings_broken RENAME TO service_settings');
  assert.deepEqual(await ids(w), [8]);
  await w.pg.close();
});

test('for the staff: the pricing list says which public prices are being shown to families and which are not (and why it matters: publishing early is harmless)', async () => {
  const w = await world({ guard003: true }); await ready(w);
  let r = await w.call('GET', '/pricing', YOSI); assert.equal(r.status, 200);
  const row = (rows, id) => rows.find((x) => Number(x.id) === id);
  assert.deepEqual([row(r.body.pricing, 7).public, row(r.body.pricing, 7).shown_to_public], [true, false], 'public but not shown: no active provider');
  assert.equal(row(r.body.pricing, 8).shown_to_public, false, 'a price that is not public is never "shown"');
  await activate(w);
  r = await w.call('GET', '/pricing', YOSI); assert.equal(row(r.body.pricing, 7).shown_to_public, true);
  await w.pg.close();
});

test('a database from before the catalog (no catalog tables) keeps the older rule: approved and public', async () => {
  const fs = require('fs'), path = require('path'); const { PGlite } = require('@electric-sql/pglite');
  const pg = new PGlite(); await pg.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'kaspchem-schema.sql'), 'utf8'));
  await pg.exec("INSERT INTO services (id, name, topic) VALUES (1, 'שירות', 'tax-refunds'); INSERT INTO pricing (id, service_id, label, price, approved, approved_by, approved_at, public) VALUES (1, 1, 'מחיר', 100, true, 'x', now(), true)");
  db.setDriver(async (t, p) => (await pg.query(t, p)).rows);
  assert.deepEqual((await config()).prices.map((p) => Number(p.id)), [1]);
  await pg.close();
});

// 3.12 (owner, review of PR 13): the catalog tables EXIST but the application role may not read one of them (a grant lost or taken back). That must HIDE the prices, never fall back to the older rule "approved AND public"
// (which would show a price with no active engagement, no available provider and no open switch). Only a database that has none of the catalog tables keeps the older rule (the test just above).
const READ_ALL = ['provider_services', 'service_settings', 'provider_profiles'];

test('the catalog tables exist but the application role may not read one of them: no price is shown, never the older rule; the grant back and the price is shown again', async () => {
  const w = await world({ guard003: true }); await ready(w);
  // the finding as reported: price 7 is approved and public, the engagement is only "pending". The offer rule hides it; the older rule would show it.
  for (const t of READ_ALL) {
    await w.owner('REVOKE SELECT ON ' + t + ' FROM kaspchem_app');
    assert.deepEqual(await ids(w), [], t + ': SELECT taken away, price approved and public but no active engagement: hidden (not the older rule)');
    assert.deepEqual((await config()).prices, [], t + ': the public configuration carries no price');
    await w.owner('GRANT SELECT ON ' + t + ' TO kaspchem_app');
  }
  assert.deepEqual(await ids(w), [], 'every grant back: still hidden, because the engagement is not active');
  await w.pg.close();
});

test('a price that WOULD be shown (active engagement, clearance, switch) is hidden while the role cannot read a catalog table, and shown again when the grant is back; the staff list agrees', async () => {
  const w = await world({ guard003: true }); await ready(w); await activate(w);
  assert.deepEqual(await ids(w), [7], 'everything in place: shown');
  for (const t of READ_ALL) {
    await w.owner('REVOKE SELECT ON ' + t + ' FROM kaspchem_app');
    assert.deepEqual(await ids(w), [], t + ': cannot be read: hidden (fail closed)');
    assert.deepEqual((await config()).prices, [], t + ': the public configuration carries no price');
    const r = await w.call('GET', '/pricing', YOSI); assert.equal(r.status, 200, 'the staff list still works');
    assert.equal(r.body.pricing.find((x) => Number(x.id) === 7).shown_to_public, false, t + ': and does not claim that the price is shown');
    await w.owner('GRANT SELECT ON ' + t + ' TO kaspchem_app');
    assert.deepEqual(await ids(w), [7], t + ': grant back: shown again');
  }
  await w.pg.close();
});

test('a catalog that is only partly there (one of its tables missing) hides the prices too; the older rule is only for a database with none of them', async () => {
  const w = await world({ guard003: true }); await ready(w); await activate(w);
  for (const t of READ_ALL) {
    await w.owner('ALTER TABLE ' + t + ' RENAME TO ' + t + '_gone');
    assert.deepEqual(await ids(w), [], t + ' missing, the others there: hidden');
    await w.owner('ALTER TABLE ' + t + '_gone RENAME TO ' + t);
  }
  assert.deepEqual(await ids(w), [7], 'all there again: shown');
  await w.pg.close();
});

test('the offer rule never asks the "tables exist and readable" helper of the older pricing route (it answers false for a table that exists but cannot be read): the state it uses tells the three cases apart', async () => {
  const fs = require('fs'), path = require('path'); const R = path.join(__dirname, '..', 'netlify', 'functions', '_kaspchem');
  const src = fs.readFileSync(path.join(R, 'catalog-engagement-check.js'), 'utf8');
  assert.ok(!/catalogTablesExist/.test(src.replace(/^\s*\/\/.*$/gm, '')), 'catalog-engagement-check.js does not use catalogTablesExist');
  assert.ok(/state === 'usable'/.test(src) && /state === 'absent'/.test(src), 'only an explicit "absent" gets the older rule; anything that is not "usable" gets no price');
  const w = await world({ guard003: true }); const guard = require('../netlify/functions/_kaspchem/catalog-price-guard');
  assert.equal(await guard.catalogState(), 'usable', 'tables there and readable');
  await w.owner('REVOKE SELECT ON provider_services FROM kaspchem_app');
  assert.equal(await guard.catalogState(), 'blocked', 'tables there, one unreadable');
  assert.equal(await guard.catalogTablesExist(), false, 'the helper of the older route says "false" here, which is exactly why the offer rule must not use it');
  await w.pg.close();
});

test('one system, two ways in (owner, 15.12.2026): once the family route is installed the older route offers nothing and refers no one, even with an active engagement, unless it is opened on purpose', async () => {
  const w = await world({ guard003: true }); await ready(w); await activate(w);
  const check = require('../netlify/functions/_kaspchem/catalog-engagement-check.js');
  assert.deepEqual(await ids(w), [7], 'before the family route exists: the older rule, as it was');
  await w.setSetting('public.family_enabled', false);   // the family route is installed (closed or open, the same)
  assert.deepEqual(await ids(w), [], 'installed: no price of the older route'); assert.deepEqual((await config()).prices, [], 'and none in the public configuration');
  assert.deepEqual(await check.offeredService(7), { none: true }, 'no automatic referral'); assert.equal((await check.engagementReady(21, 11)).engaged, false, 'no manual hand-off');
  await w.setSetting('public.family_enabled', true); assert.deepEqual(await ids(w), [], 'open: still nothing');
  await w.setSetting('private.legacy_referrals_enabled', true); assert.deepEqual(await ids(w), [7], 'only an explicit switch brings the older route back');
  await w.setSetting('private.legacy_referrals_enabled', 'yes'); assert.deepEqual(await ids(w), [], 'and only the value true');
  await w.pg.close();
});

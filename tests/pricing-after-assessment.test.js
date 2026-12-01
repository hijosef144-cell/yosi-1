'use strict';
// 1.12 (owner): a service whose price is set only after an assessment. An administrator may approve (and publish) a price row WITHOUT a number only by saying so
// explicitly (after_assessment: true); without that flag an empty price is still refused (price_required). The public configuration then returns the row with
// price null, and the result screen says "the price is set after an assessment" — it never shows or invents a number.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./dev-server');

let srv, base;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1' };
const call = async (method, url, body, headers) => {
  const r = await fetch(base + url, { method, headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const A = '/api/kaspchem/admin';
test.before(async () => { srv = await start(0); base = 'http://localhost:' + srv.server.address().port; });
test.after(async () => { srv.server.close(); });

test('an empty price is approved only with the explicit after-assessment flag; the public config then shows it without a number', async () => {
  const sv = await call('POST', A + '/services', { name: 'הצהרות הון', topic: 'tax-refunds', description: 'בדיקה' }, ADMIN);
  assert.equal(sv.status, 200, JSON.stringify(sv.body));
  const sid = sv.body.id;
  const pr = await call('POST', A + '/pricing', { label: 'הצהרת הון (לפי מורכבות)', service_id: sid, price: '' }, ADMIN);
  assert.equal(pr.status, 200, JSON.stringify(pr.body));
  const pid = pr.body.id;
  const refused = await call('POST', A + '/pricing/' + pid + '/approve', { public: true }, ADMIN);
  assert.deepEqual([refused.status, refused.body.error], [400, 'price_required'], 'no flag, no number: refused as before');
  assert.equal((await call('GET', '/api/kaspchem/config')).body.prices.filter((p) => p.id === pid).length, 0, 'nothing public yet');
  const ok = await call('POST', A + '/pricing/' + pid + '/approve', { public: true, after_assessment: true }, ADMIN);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const pub = (await call('GET', '/api/kaspchem/config')).body.prices.filter((p) => p.id === pid);
  assert.equal(pub.length, 1); assert.strictEqual(pub[0].price, null); assert.equal(pub[0].topic, 'tax-refunds'); assert.equal(pub[0].label, 'הצהרת הון (לפי מורכבות)');
  assert.deepEqual(Object.keys(pub[0]).sort(), ['id', 'label', 'price', 'topic'], 'the public row carries no cost, commission or note');
  const [audit] = (await srv.pg.query("SELECT detail FROM audit_log WHERE action = 'pricing.approve' AND entity_id = $1 ORDER BY id DESC LIMIT 1", [String(pid)])).rows;
  assert.deepEqual(audit.detail, { public: true, afterAssessment: true }, 'the journal records that it was approved as "after assessment"');
});

test('a disabled service is not offered: its approved public price leaves the public configuration', async () => {
  const sv = await call('POST', A + '/services', { name: 'שירות שיושבת', topic: 'tax-refunds', description: 'x' }, ADMIN); const sid = sv.body.id;
  const pr = await call('POST', A + '/pricing', { label: 'מחיר שירות שיושבת', service_id: sid, price: '250.5' }, ADMIN);
  assert.equal((await call('POST', A + '/pricing/' + pr.body.id + '/approve', { public: true }, ADMIN)).status, 200);
  const has = async () => (await call('GET', '/api/kaspchem/config')).body.prices.filter((p) => p.id === pr.body.id);
  const row = await has(); assert.equal(row.length, 1); assert.strictEqual(Number(row[0].price), 250.5, 'agorot are kept, not rounded');
  await srv.pg.query('UPDATE services SET active = false WHERE id = $1', [sid]);
  assert.equal((await has()).length, 0, 'service disabled -> not offered');
  await srv.pg.query('UPDATE services SET active = true WHERE id = $1', [sid]);
  assert.equal((await has()).length, 1, 'service enabled again -> offered again');
});

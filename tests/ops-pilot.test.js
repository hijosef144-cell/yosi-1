'use strict';
// 2.12 (owner brief): the operations needed for a pilot, on top of what exists: (1) "cancelled" and "not relevant" with a written reason, (2) income per service and provider,
// (3) the manual hand-off of a request to a provider. Runs on the in-memory database with the real function handlers; no network, no real data.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { start } = require('./dev-server');

process.env.PORT = process.env.PORT || '1';   // the dev server then lifts the per-address request caps (this test creates many requests from one address)
let srv, base;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1' };
const A = '/api/kaspchem/admin';
const call = async (method, url, body, headers) => {
  const r = await fetch(base + url, { method, headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};
const adm = (m, u, b) => call(m, A + u, b, ADMIN);
let n = 0;
async function newRequest(over) {
  n += 1;
  const r = await call('POST', '/api/kaspchem/lead', Object.assign({ topic: 'mortgage', answers: { has: 'yes', when: 'old', reviewed: 'no', know: 'yes' }, name: 'משפחה ' + n, phone: '050-123 45' + String(10 + n), email: 'fam' + n + '@example.test', consentContact: true }, over || {}));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return (await adm('GET', '/requests')).body.requests.sort((a, b) => b.id - a.id)[0].id;
}

test.before(async () => { srv = await start(0); base = 'http://localhost:' + srv.server.address().port; });
test.after(async () => { srv.server.close(); });

test('"cancelled" and "not relevant" need a written reason; the reason is kept with the request, shown in the list, the filter and the counts, and a plain "closed" is no longer a choice', async () => {
  const id = await newRequest();
  for (const bad of [{ status: 'cancelled' }, { status: 'not_relevant', reason: '' }, { status: 'cancelled', reason: 'x' }, { status: 'closed' }]) {
    const r = await adm('PATCH', '/requests/' + id, bad);
    assert.deepEqual([r.status, r.body.error], [400, 'reason_required'], JSON.stringify(bad));
  }
  assert.equal((await adm('GET', '/requests/' + id)).body.request.status, 'new', 'nothing changed by the refusals');

  const ok = await adm('PATCH', '/requests/' + id, { status: 'cancelled', reason: 'המשפחה ביטלה' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  let d = (await adm('GET', '/requests/' + id)).body;
  assert.equal(d.request.status, 'cancelled'); assert.equal(d.request.closure_reason, 'המשפחה ביטלה');
  assert.equal((await srv.pg.query('SELECT status FROM treatment_requests WHERE id = $1', [id])).rows[0].status, 'closed', 'stored with what already exists: closed + a closing note');
  assert.ok(d.notes.some((x) => x.body === 'סגירה (בוטל): המשפחה ביטלה' && x.author === 'yosi@example.test'));
  const list = (await adm('GET', '/requests?status=cancelled')).body.requests; assert.deepEqual(list.map((x) => [x.id, x.status]), [[id, 'cancelled']]);
  assert.equal((await adm('GET', '/requests?status=closed')).body.requests.length, 0, 'a request with a reason is not "closed without a reason"');
  assert.equal((await adm('GET', '/stats')).body.byStatus.find((x) => x.status === 'cancelled').n, 1);

  const notesBefore = d.notes.length;
  assert.equal((await adm('PATCH', '/requests/' + id, { status: 'cancelled', reason: 'המשפחה ביטלה', assignee: 'דני' })).status, 200);
  assert.equal((await adm('GET', '/requests/' + id)).body.notes.length, notesBefore, 'the same status and reason again records nothing new');

  assert.equal((await adm('PATCH', '/requests/' + id, { status: 'not_relevant', reason: 'מחוץ לתחום השירות' })).status, 200);
  d = (await adm('GET', '/requests/' + id)).body; assert.equal(d.request.status, 'not_relevant'); assert.equal(d.request.closure_reason, 'מחוץ לתחום השירות');
  assert.equal((await adm('GET', '/requests?status=not_relevant')).body.requests.length, 1);

  assert.equal((await adm('PATCH', '/requests/' + id, { status: 'in_progress' })).status, 200);
  d = (await adm('GET', '/requests/' + id)).body; assert.equal(d.request.status, 'in_progress'); assert.strictEqual(d.request.closure_reason, null, 'reopened: the old reason no longer shows');

  const forged = await adm('POST', '/requests/' + id + '/notes', { body: 'סגירה (בוטל): הערה מזויפת' });
  assert.deepEqual([forged.status, forged.body.error], [400, 'reserved_note'], 'an ordinary note cannot imitate a closing note');
  const journal = (await srv.pg.query("SELECT detail::text AS d FROM audit_log WHERE action = 'request.update'")).rows.map((x) => x.d).join('');
  assert.ok(!journal.includes('ביטלה') && !journal.includes('מחוץ לתחום'), 'the journal never holds the text of the reason');
});

test('a request closed before this change (status "closed", no reason) is shown as such, stays as it is, and can still be edited without touching its status', async () => {
  const id = await newRequest();
  await srv.pg.query("UPDATE treatment_requests SET status = 'closed' WHERE id = $1", [id]);
  assert.equal((await adm('GET', '/requests/' + id)).body.request.status, 'closed');
  assert.equal((await adm('GET', '/requests?status=closed')).body.requests.filter((x) => x.id === id).length, 1);
  assert.equal((await adm('PATCH', '/requests/' + id, { status: 'closed', assignee: 'רונית' })).status, 200, 'the form sends the current status back unchanged');
  assert.equal((await adm('GET', '/requests/' + id)).body.request.status, 'closed');
});

test('income report per service and per provider: approved entries count, pending are apart, rejected are left out, and the date range works', async () => {
  const s1 = (await adm('POST', '/services', { name: 'הצהרות הון', topic: 'tax-refunds', description: 'x' })).body.id, s2 = (await adm('POST', '/services', { name: 'בדיקת משכנתא', topic: 'mortgage', description: 'x' })).body.id;
  const p1 = (await adm('POST', '/professionals', { name: 'נותן א', contact: 'x', topics: ['tax-refunds'] })).body.id, p2 = (await adm('POST', '/professionals', { name: 'נותן ב', contact: 'x', topics: ['mortgage'] })).body.id;
  const r1 = await newRequest(), r2 = await newRequest(), r3 = await newRequest(), r4 = await newRequest();
  await adm('PATCH', '/requests/' + r1, { service_id: s1, professional_id: p1 }); await adm('PATCH', '/requests/' + r2, { service_id: s1, professional_id: p1 });
  await adm('PATCH', '/requests/' + r3, { service_id: s2, professional_id: p2 }); await adm('PATCH', '/requests/' + r4, { service_id: s2, professional_id: p2 });
  const rev = async (rid, amount, cost, status) => { await adm('POST', '/requests/' + rid + '/revenues', { amount, cost }); const row = (await srv.pg.query('SELECT id FROM revenues WHERE request_id = $1 ORDER BY id DESC LIMIT 1', [rid])).rows[0]; if (status) await adm('POST', '/revenues/' + row.id + '/decide', { status }); };
  await rev(r1, 300, 50, 'approved'); await rev(r2, 200.5, 0, 'approved'); await rev(r2, 999, 0, 'rejected'); await rev(r3, 400, 100, 'approved'); await rev(r4, 123, 0, null);
  const rep = (await adm('GET', '/revenue-report')).body;
  assert.deepEqual([rep.total.approved_revenue, rep.total.approved_cost, rep.total.approved_profit, rep.total.pending_revenue], [900.5, 150, 750.5, 123]);
  const svc = Object.fromEntries(rep.byService.map((x) => [x.name, x])), pro = Object.fromEntries(rep.byProvider.map((x) => [x.name, x]));
  assert.deepEqual([svc['הצהרות הון'].requests, svc['הצהרות הון'].approved_revenue, svc['הצהרות הון'].approved_profit], [2, 500.5, 450.5]);
  assert.deepEqual([svc['בדיקת משכנתא'].approved_revenue, svc['בדיקת משכנתא'].pending_revenue], [400, 123]);
  assert.deepEqual([pro['נותן א'].approved_revenue, pro['נותן ב'].approved_cost], [500.5, 100]);
  assert.ok(rep.pairs.every((x) => x.service_name && x.professional_name), 'every pair is named');
  const none = (await adm('GET', '/revenue-report?from=2999-01-01')).body; assert.equal(none.total.approved_revenue, 0); assert.deepEqual(none.byService, []);
  const today = new Date().toISOString().slice(0, 10), within = (await adm('GET', '/revenue-report?from=' + today + '&to=' + today)).body; assert.equal(within.total.approved_revenue, 900.5);
  assert.equal((await adm('GET', '/revenue-report?from=not-a-date')).body.total.approved_revenue, 900.5, 'a malformed date is ignored, never passed to the database');
  assert.equal((await call('GET', A + '/revenue-report', null, { 'x-kaspchem': '1' })).status, 401, 'administrators only');
});

test('hand-off: ready only with an ACTIVE engagement, the second switch open, a contact consent and an explicit confirmation; the message holds contact details and topics only; nothing is sent; the journal never holds the details', async () => {
  const m002 = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '002-provider-catalog.sql'), 'utf8');
  await srv.pg.exec(m002);
  const sid = (await adm('POST', '/services', { name: 'בדיקת משכנתא מלאה', topic: 'mortgage', description: 'x' })).body.id;
  const pid = (await adm('POST', '/professionals', { name: 'יועץ דוגמה', contact: 'x', topics: ['mortgage'] })).body.id;
  const id = await newRequest({ name: 'שרה לוי', phone: '052-999 8877', email: 'sara@example.test' });
  let h = (await adm('GET', '/requests/' + id + '/handoff')).body;
  assert.equal(h.ready, false); assert.deepEqual(h.missing.map((x) => x.code), ['no_service', 'no_provider']);
  await adm('PATCH', '/requests/' + id, { service_id: sid, professional_id: pid });
  h = (await adm('GET', '/requests/' + id + '/handoff')).body; assert.deepEqual(h.missing.map((x) => x.code), ['activation_closed', 'engagement_not_active'], 'the catalog tables exist, but nothing is active and the switch is closed');
  const refused = await adm('POST', '/requests/' + id + '/handoff', { consent_confirmed: true, professional_id: pid, service_id: sid }); assert.deepEqual([refused.status, refused.body.error], [409, 'handoff_not_ready']);
  // a signed, active, fixed-price engagement and the second switch open (what the owner does, after approval, in production)
  const price = (await srv.pg.query("INSERT INTO pricing (service_id, professional_id, label, price, approved, approved_by, approved_at, public) VALUES ($1,$2,'בדיקה',500,true,'yosi@example.test',now(),true) RETURNING id", [sid, pid])).rows[0].id;
  await srv.pg.query("INSERT INTO provider_services (professional_id, service_id, activation, contact_state, agreement_state, pricing_model, pricing_id) VALUES ($1,$2,'active','active','signed','fixed',$3)", [pid, sid, price]);
  await srv.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('private.catalog_activation_enabled', 'true', 'test')");
  h = (await adm('GET', '/requests/' + id + '/handoff')).body; assert.deepEqual([h.ready, h.missing, h.provider, h.service], [true, [], 'יועץ דוגמה', 'בדיקת משכנתא מלאה']);
  const noConfirm = await adm('POST', '/requests/' + id + '/handoff', {}); assert.deepEqual([noConfirm.status, noConfirm.body.error], [400, 'consent_not_confirmed']);
  assert.deepEqual([h.professional_id, h.service_id], [pid, sid], 'the readiness answer names the provider and the service that the confirmation is for');
  const noTarget = await adm('POST', '/requests/' + id + '/handoff', { consent_confirmed: true }); assert.deepEqual([noTarget.status, noTarget.body.error], [400, 'confirm_target_required'], 'a confirmation without the shown provider and service is refused');
  // the assignment changed after the preview (another administrator): the old confirmation does not carry over to the new provider
  const pid2 = (await adm('POST', '/professionals', { name: 'יועץ אחר', contact: 'x', topics: ['mortgage'] })).body.id;
  await adm('PATCH', '/requests/' + id, { professional_id: pid2 });
  const stale = await adm('POST', '/requests/' + id + '/handoff', { consent_confirmed: true, professional_id: pid, service_id: sid }); assert.deepEqual([stale.status, stale.body.error], [409, 'assignment_changed']);
  await adm('PATCH', '/requests/' + id, { professional_id: pid });
  // a provider-level pause, an archive or zero capacity stops new hand-offs even though the engagement is active
  const codes = async () => (await adm('GET', '/requests/' + id + '/handoff')).body.missing.map((x) => x.code);
  await srv.pg.query('INSERT INTO provider_profiles (professional_id) VALUES ($1)', [pid]); assert.deepEqual(await codes(), [], 'a profile with no pause is fine');
  await srv.pg.query("UPDATE provider_profiles SET paused_until = now() + interval '3 days' WHERE professional_id = $1", [pid]); assert.deepEqual(await codes(), ['provider_unavailable'], 'paused');
  await srv.pg.query("UPDATE provider_profiles SET paused_until = now() - interval '1 day' WHERE professional_id = $1", [pid]); assert.deepEqual(await codes(), [], 'the pause ended');
  await srv.pg.query('UPDATE provider_profiles SET archived_at = now() WHERE professional_id = $1', [pid]); assert.deepEqual(await codes(), ['provider_unavailable'], 'archived');
  await srv.pg.query('UPDATE provider_profiles SET archived_at = NULL, capacity_open = 0 WHERE professional_id = $1', [pid]); assert.deepEqual(await codes(), ['provider_unavailable'], 'no open capacity');
  await srv.pg.query('UPDATE provider_profiles SET capacity_open = NULL WHERE professional_id = $1', [pid]); assert.deepEqual(await codes(), []);
  const done = await adm('POST', '/requests/' + id + '/handoff', { consent_confirmed: true, professional_id: pid, service_id: sid });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  for (const part of ['יועץ דוגמה', 'בדיקת משכנתא מלאה', 'שרה לוי', '0529998877', 'sara@example.test', 'המשפחה אישרה במפורש', 'מספר זהות']) assert.ok(done.body.message.includes(part), 'the message has: ' + part);
  assert.ok(!/has|when|reviewed|know/.test(done.body.message.replace(/sara@example\.test/, '')), 'no raw answers in the message');
  const d = (await adm('GET', '/requests/' + id)).body;
  assert.equal(d.request.status, 'in_progress'); assert.ok(d.notes.some((x) => /^הועבר ליועץ דוגמה/.test(x.body) && x.body.includes('yosi@example.test')), 'the hand-off is in the notes: who and to whom');
  const journal = (await srv.pg.query("SELECT detail::text AS d FROM audit_log WHERE action = 'request.handoff'")).rows.map((x) => x.d).join('');
  assert.ok(journal.includes('professional_id') && !/שרה|052|sara@/.test(journal), 'the journal names the provider and the service, never the contact details');
  // a request that is cancelled cannot be handed over
  const id2 = await newRequest(); await adm('PATCH', '/requests/' + id2, { service_id: sid, professional_id: pid }); await adm('PATCH', '/requests/' + id2, { status: 'cancelled', reason: 'המשפחה ביטלה' });
  assert.deepEqual((await adm('GET', '/requests/' + id2 + '/handoff')).body.missing.map((x) => x.code), ['request_not_open']);
  // closing the second switch stops hand-offs again
  await srv.pg.query("UPDATE settings SET value = 'false' WHERE key = 'private.catalog_activation_enabled'");
  assert.ok((await adm('GET', '/requests/' + (await newRequest()) + '/handoff')).body.missing.length > 0);
  const id3 = await newRequest(); await adm('PATCH', '/requests/' + id3, { service_id: sid, professional_id: pid });
  assert.ok((await adm('GET', '/requests/' + id3 + '/handoff')).body.missing.some((x) => x.code === 'activation_closed'));
});

test('"cancelled" and "not relevant" are told apart everywhere even though both are stored as "closed": detail, list, filter, counts and the applicant export', async () => {
  const a = await newRequest(), b = await newRequest(), c = await newRequest();
  assert.equal((await adm('PATCH', '/requests/' + a, { status: 'cancelled', reason: 'ביטלו בטלפון' })).status, 200);
  assert.equal((await adm('PATCH', '/requests/' + b, { status: 'not_relevant', reason: 'מחוץ לתחום' })).status, 200);
  await srv.pg.query("UPDATE treatment_requests SET status = 'closed' WHERE id = $1", [c]);   // an old closed request without a reason
  const stored = (await srv.pg.query('SELECT id, status FROM treatment_requests WHERE id = ANY($1) ORDER BY id', [[a, b, c]])).rows; assert.deepEqual(stored.map((x) => x.status), ['closed', 'closed', 'closed'], 'the database holds only "closed"');
  const shown = async (st) => (await adm('GET', '/requests?status=' + st)).body.requests.map((x) => x.id).filter((id) => [a, b, c].includes(id)).sort((x, y) => x - y);
  assert.deepEqual(await shown('cancelled'), [a]); assert.deepEqual(await shown('not_relevant'), [b]); assert.deepEqual(await shown('closed'), [c], 'the three sets do not overlap');
  const list = (await adm('GET', '/requests')).body.requests; const st = (id) => list.find((x) => x.id === id).status; assert.deepEqual([st(a), st(b), st(c)], ['cancelled', 'not_relevant', 'closed']);
  const d = async (id) => (await adm('GET', '/requests/' + id)).body.request; assert.deepEqual([(await d(a)).closure_reason, (await d(b)).closure_reason, (await d(c)).closure_reason], ['ביטלו בטלפון', 'מחוץ לתחום', null]);
  const counts = Object.fromEntries((await adm('GET', '/stats')).body.byStatus.map((x) => [x.status, x.n])); assert.ok(counts.cancelled >= 1 && counts.not_relevant >= 1 && counts.closed >= 1, JSON.stringify(counts));
  const aid = (await srv.pg.query('SELECT applicant_id FROM treatment_requests WHERE id = $1', [a])).rows[0].applicant_id;
  const exp = (await adm('GET', '/applicants/' + aid + '/export')).body; const row = exp.requests.find((x) => x.id === a);
  assert.deepEqual([row.status, row.shown_status], ['closed', 'cancelled'], 'the export says which kind of closing it was'); assert.ok(exp.notes.some((x) => x.body === 'סגירה (בוטל): ביטלו בטלפון'), 'and holds the reason');
});

test('the requests list says which service and provider a request is assigned to and whether it was handed over', async () => {
  const sv = (await adm('POST', '/services', { name: 'שירות לרשימה', topic: 'mortgage', description: 'x' })).body.id, pr = (await adm('POST', '/professionals', { name: 'נותן לרשימה', contact: 'x', topics: ['mortgage'] })).body.id;
  const id = await newRequest(), other = await newRequest();
  let list = (await adm('GET', '/requests')).body.requests; let a = list.find((x) => x.id === id);
  assert.deepEqual([a.service_name, a.provider_name, a.handed_off], [null, null, false], 'not assigned yet');
  await adm('PATCH', '/requests/' + id, { service_id: sv, professional_id: pr });
  list = (await adm('GET', '/requests')).body.requests; a = list.find((x) => x.id === id);
  assert.deepEqual([a.service_name, a.provider_name, a.handed_off], ['שירות לרשימה', 'נותן לרשימה', false]); assert.deepEqual([list.find((x) => x.id === other).service_name, list.find((x) => x.id === other).provider_name], [null, null]);
  await srv.pg.query("INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ('yosi@example.test', 'request.handoff', 'request', $1, '{}')", [String(id)]);
  list = (await adm('GET', '/requests')).body.requests; assert.equal(list.find((x) => x.id === id).handed_off, true); assert.equal(list.find((x) => x.id === other).handed_off, false);
});

test('the older providers list shows the agreement per service from the provider list instead of a status that nobody updates', async () => {
  const fs = require('fs'), path = require('path');
  let pid = (await adm('POST', '/professionals', { name: 'נותן להסכם', contact: 'x', topics: ['mortgage'] })).body.id;
  const before = (await adm('GET', '/professionals')).body.professionals.find((x) => x.id === pid); assert.ok(before.agreements === null || before.agreements === undefined || before.agreements.total === undefined, 'no list of services yet: the older status stays');
  const m002 = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '002-provider-catalog.sql'), 'utf8'); await srv.pg.exec(m002).catch(() => {});
  const s1 = (await adm('POST', '/services', { name: 'שירות הסכם 1', topic: 'mortgage', description: 'x' })).body.id, s2 = (await adm('POST', '/services', { name: 'שירות הסכם 2', topic: 'mortgage', description: 'x' })).body.id, s3 = (await adm('POST', '/services', { name: 'שירות הסכם 3', topic: 'mortgage', description: 'x' })).body.id;
  await srv.pg.query("INSERT INTO provider_services (professional_id, service_id, agreement_state) VALUES ($1,$2,'signed'), ($1,$3,'signed'), ($1,$4,'draft')", [pid, s1, s2, s3]);
  const p = (await adm('GET', '/professionals')).body.professionals.find((x) => x.id === pid);
  assert.deepEqual([p.agreements.total, p.agreements.signed, p.agreements.draft, p.agreements.live], [3, 2, 1, 0]);
  assert.equal(p.agreement_status, 'none', 'the older single status is untouched (and stale)');
});

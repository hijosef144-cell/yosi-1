'use strict';
// The administration's roles (the owner's decisions, 17.12.2026): a main administrator, an office worker and a station worker, enforced by the server on every request.
// Closed by default; a station worker reaches only the cases assigned to them (taken in, or located with the full phone AND the full e-mail); an office worker asks for an erasure and a main
// administrator does it; an office worker may stop the sending, never start it; a worker's update never takes the place of a provider's decision; grouping never joins contradicting accounts;
// a revoked member is refused at once, also with a session that is still open. The real function code on an in-memory Postgres, mail to the sink only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const { seed } = require('./family-my-seed');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, S, ip = 0;
const OWNER = 'yosi@example.test|admin', OFFICE = 'office@example.test|', STATION = 'station@example.test|', STATION2 = 'station2@example.test|';
before(async () => {
  if (skip) return;
  Object.assign(process.env, { KASPCHEM_ADMIN_EMAILS: 'yosi@example.test', KASPCHEM_CODE_ANSWER_MS: '0', KASPCHEM_GOOGLE_CLIENT_ID: 'test-client', KASPCHEM_GOOGLE_CLIENT_SECRET: 'test-secret', KASPCHEM_SESSION_SECRET: crypto.randomBytes(24).toString('hex') });
  d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-staff-')) }); base = 'http://localhost:' + d.server.address().port; process.env.KASPCHEM_ADMIN_ORIGIN = base;
  S = await seed(base);
  for (const [e, r] of [['office@example.test', 'office'], ['station@example.test', 'station'], ['station2@example.test', 'station']]) await d.pg.query('INSERT INTO staff_members (email, role, added_by) VALUES ($1, $2, $3)', [e, r, 'yosi@example.test']);
});
after(async () => { if (d) await d.close(); });
async function call(who, method, path, body, extra) {
  const h = Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.6.' + (++ip % 250) + '.1' }, who ? { 'x-test-user': who } : {}, extra || {});
  const r = await fetch(base + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch (e) { /* empty */ }
  return { s: r.status, j };
}
const fam = (who, m, p, b) => call(who, m, '/api/kaspchem/family/admin' + p, b);
const adm = (who, m, p, b) => call(who, m, '/api/kaspchem/admin' + p, b);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const manyHandle = async () => (await fam(OWNER, 'GET', '/families')).j.families.find((f) => f.email === S.many.email).handle;

test('/me names the role; every role reaches its own routes and nothing else; a route that is not listed is closed to everyone but a main administrator', { skip }, async () => {
  assert.equal((await adm(OWNER, 'GET', '/me')).j.role, 'owner'); assert.equal((await adm(OFFICE, 'GET', '/me')).j.role, 'office'); assert.equal((await adm(STATION, 'GET', '/me')).j.role, 'station');
  assert.equal((await adm('stranger@example.test|', 'GET', '/me')).s, 403);
  for (const [m, p] of [['GET', '/board'], ['GET', '/families'], ['GET', '/search?q=ישראל'], ['GET', '/drafts'], ['GET', '/prices'], ['GET', '/providers']]) assert.equal((await fam(OFFICE, m, p)).s, 200, 'office ' + p);
  for (const [m, p] of [['GET', '/board'], ['GET', '/families'], ['GET', '/search?q=ישראל'], ['GET', '/drafts'], ['GET', '/cases'], ['GET', '/prices'], ['GET', '/staff']]) assert.equal((await fam(STATION, m, p)).s, 403, 'station ' + p);
  for (const [m, p, b] of [['GET', '/staff'], ['POST', '/staff', { email: 'x@example.test', role: 'office' }], ['PUT', '/prices/o-17', {}], ['PUT', '/offers/17', {}], ['POST', '/providers/invite', {}], ['POST', '/items/1/identity/erase', {}]]) assert.equal((await fam(OFFICE, m, p, b)).s, 403, 'office ' + m + ' ' + p);
  for (const [m, p, b] of [['PUT', '/settings', { key: 'public.legal_approved', value: true }], ['GET', '/audit'], ['GET', '/applicants/1/export'], ['POST', '/referrals/self-test', {}], ['PUT', '/impact', {}], ['GET', '/revenue-report']]) assert.equal((await adm(OFFICE, m, p, b)).s, 403, 'office ' + m + ' ' + p);
  for (const [m, p] of [['GET', '/stats'], ['GET', '/requests'], ['GET', '/settings']]) { assert.equal((await adm(OFFICE, m, p)).s, 200, 'office ' + p); assert.equal((await adm(STATION, m, p)).s, 403, 'station ' + p); }
  assert.equal((await fam(OFFICE, 'GET', '/no-such-route')).s, 403); assert.equal((await fam(OWNER, 'GET', '/no-such-route')).s, 404);   // closed by default for a worker; unknown to a main administrator
  { const c = await adm(OFFICE, 'GET', '/catalog/providers'); assert.ok(c.s !== 403 || c.j.error === 'catalog_disabled', JSON.stringify(c)); } assert.equal((await adm(OFFICE, 'POST', '/catalog/providers', { name: 'x' })).s, 403);
});

test('an office worker stops the sending in an emergency (written in the journal with the role), and cannot start it again; a main administrator can', { skip }, async () => {
  assert.equal((await adm(OFFICE, 'PUT', '/referrals/switch', { enabled: true })).s, 403);
  assert.equal((await adm(OFFICE, 'PUT', '/referrals/switch', { enabled: false })).s, 200);
  assert.ok((await sql("SELECT 1 FROM audit_log WHERE action = 'referral.switch' AND actor = 'office@example.test'")).length);
  assert.notEqual((await adm(OWNER, 'PUT', '/referrals/switch', { enabled: true })).s, 403);
});

test('identity details: an office worker asks to erase, cannot erase; the main administrator sees the task and does it', { skip }, async () => {
  const [it] = await sql("SELECT ci.request_id FROM item_identity ii JOIN case_items ci ON ci.request_id = ii.request_id WHERE ii.payload IS NOT NULL LIMIT 1");
  assert.ok(it, 'a service with identity details'); const id = Number(it.request_id);
  assert.equal((await fam(OFFICE, 'POST', '/items/' + id + '/identity/erase', {})).s, 403);
  assert.equal((await fam(OFFICE, 'POST', '/items/' + id + '/identity/erase-request', { reason: 'המשפחה ביקשה בטלפון' })).s, 200);
  assert.ok((await fam(OWNER, 'GET', '/board')).j.tasks.some((t) => t.kind === 'erase' && t.item === id)); assert.ok(!(await fam(OFFICE, 'GET', '/board')).j.tasks.some((t) => t.kind === 'erase'));
  assert.equal((await fam(OWNER, 'POST', '/items/' + id + '/identity/erase', {})).s, 200);
  assert.equal((await sql("SELECT state FROM staff_requests WHERE request_id = $1", [id]))[0].state, 'done'); assert.ok(!(await fam(OWNER, 'GET', '/board')).j.tasks.some((t) => t.kind === 'erase' && t.item === id));
});

test('a worker\'s update never replaces the provider\'s decision: an update, a note and a cancellation at the family\'s request are allowed; the provider\'s states are not; a main administrator may', { skip }, async () => {
  const [a, b] = await sql("SELECT request_id, status FROM case_items WHERE route = 'provider' AND status = 'new' ORDER BY request_id LIMIT 2"), ida = Number(a.request_id), idb = Number(b.request_id);
  const r1 = await fam(OFFICE, 'POST', '/items/' + ida + '/status', { status: 'received' }); assert.equal(r1.s, 403); assert.equal(r1.j.error, 'provider_decides');
  assert.equal((await fam(OFFICE, 'POST', '/items/' + ida + '/status', { status: 'new', family_update: 'דיברנו עם המשפחה, הכול בסדר.' })).s, 200);
  assert.equal((await fam(OFFICE, 'POST', '/items/' + ida + '/note', { body: 'הערה פנימית של המשרד' })).s, 200);
  assert.equal((await fam(OFFICE, 'POST', '/items/' + ida + '/status', { status: 'cancelled', reason: 'המשפחה ביקשה לבטל' })).s, 200);
  assert.equal((await fam(OFFICE, 'POST', '/items/' + ida + '/reopen', { reason: 'טעות' })).s, 403);
  assert.equal((await fam(OWNER, 'POST', '/items/' + idb + '/status', { status: 'received' })).s, 200);
});

test('the station worker: no list and no partial search; a family is located only with the full phone AND the full e-mail; the file is cut by the server; another worker sees none of it', { skip }, async () => {
  const handle = await manyHandle();
  assert.equal((await fam(STATION, 'GET', '/families/' + handle)).s, 404);
  assert.equal((await fam(STATION, 'POST', '/station/locate', { phone: '0527000015' })).s, 400);
  assert.equal((await fam(STATION, 'POST', '/station/locate', { phone: '0527000015', email: 'wrong@example.test' })).s, 404);
  assert.equal((await fam(STATION, 'POST', '/station/locate', { phone: '052700', email: S.many.email })).s, 400);
  const r = await fam(STATION, 'POST', '/station/locate', { phone: '052-7000015', email: S.many.email.toUpperCase() }); assert.equal(r.s, 200);
  const f = await fam(STATION, 'GET', '/families/' + r.j.handle); assert.equal(f.s, 200); assert.equal(f.j.restricted, true);
  const text = JSON.stringify(f.j); for (const no of ['readable', 'outbox', 'events', 'drafts', 'consent_version', S.many.email, 'answers']) assert.ok(!text.includes(no), 'no ' + no);
  assert.ok(f.j.cases.length >= 1 && f.j.cases.every((c) => c.items.every((i) => i.family_label)));
  assert.ok((await fam(STATION, 'GET', '/station/today')).j.cases.some((c) => c.source === 'located'));
  const oneHandle = (await fam(OWNER, 'GET', '/families')).j.families.find((x) => x.email === S.one.email).handle;
  assert.equal((await fam(STATION, 'GET', '/families/' + oneHandle)).s, 404);   // another family: as if it did not exist
  const [other] = await sql("SELECT ci.request_id FROM case_items ci JOIN family_cases c ON c.id = ci.case_id WHERE lower(c.contact_email) = $1", [S.one.email]);
  assert.equal((await fam(STATION, 'POST', '/items/' + other.request_id + '/status', { status: 'cancelled', reason: 'ניסיון' })).s, 404);
  assert.equal((await fam(STATION2, 'GET', '/families/' + r.j.handle)).s, 404);   // assigned to one worker, not to the station as such
  assert.ok((await sql("SELECT 1 FROM audit_log WHERE action = 'staff.locate'")).length);
});

test('taking in a family at an identified station assigns its case to that worker; the public stand (no worker session) assigns nothing', { skip }, async () => {
  const content = (await (await fetch(base + '/api/kaspchem/family/content')).json()).content, F = require('../kaspchem/assets/family-engine.js'), demo = (await (await fetch(base + '/__demo/content')).json()).demo;
  const available = Object.fromEntries(content.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])), a = F.prune(content, JSON.parse(JSON.stringify(demo.families.find((f) => f.id === 'single').answers)), { available });
  const key = F.evaluate(content, a, { available }).offers.map((o) => o.key).find((k) => !['23', '13'].includes(k));
  const send = (who, email) => call(who, 'POST', '/api/kaspchem/family/submit', { submission: crypto.randomUUID(), entry: 'family', station: true, consent: true, consentVersion: require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION, intake: Object.fromEntries(F.intake(content, a, [{ key }]).map((x) => [x.kind, content.intake.find((q) => q.id === x.kind).options[1].id])), seen: Object.fromEntries(content.offers.map((o) => [o.key, o.seen])), answers: a, chosen: [key], name: 'משפחת קליטה', phone: '0533' + String(crypto.randomInt(100000, 999999)), email });
  const r = await send(STATION, 'intake-' + crypto.randomInt(1e6) + '@example.test'); assert.equal(r.s, 200);
  assert.ok((await fam(STATION, 'GET', '/station/today')).j.cases.some((c) => c.case_id === r.j.case && c.source === 'intake'));
  assert.equal((await fam(STATION, 'GET', '/families/' + r.j.case)).s, 200);
  const p = await send(null, 'stand-' + crypto.randomInt(1e6) + '@example.test'); assert.equal(p.s, 200);
  assert.equal((await sql('SELECT count(*)::int n FROM staff_assignments WHERE case_id = $1', [p.j.case]))[0].n, 0);
});

test('grouping never joins contradicting accounts: the same phone and e-mail linked to two accounts are two families, "may be related"', { skip }, async () => {
  const cases = await sql('SELECT id FROM family_cases WHERE lower(contact_email) = $1 ORDER BY id', [S.many.email]);
  const [acc] = await sql("INSERT INTO portal_accounts (role, email) VALUES ('family', 'tel:0527000015') RETURNING id");
  await d.pg.query('DELETE FROM case_links WHERE case_id = $1', [cases[0].id]); await d.pg.query('INSERT INTO case_links (case_id, account_id) VALUES ($1, $2)', [cases[0].id, acc.id]);
  const rows = (await fam(OWNER, 'GET', '/families')).j.families.filter((f) => f.email === S.many.email); assert.equal(rows.length, 2); assert.ok(rows.every((f) => f.related >= 1));
  const file = (await fam(OWNER, 'GET', '/families/' + cases[0].id)).j; assert.ok(file.family.related.some((x) => x.how === 'accounts')); assert.equal(file.cases.length, 1);
});

test('revoking a worker refuses them at once, with the very session they still hold; a station session lasts 8 hours', { skip }, async () => {
  const gauth = require('../netlify/functions/_kaspchem/google-auth');
  await d.pg.query("INSERT INTO staff_members (email, role, added_by) VALUES ('temp@example.test', 'office', 'yosi@example.test')");
  const cookie = { cookie: gauth.SESSION_COOKIE + '=' + gauth._sealForTests('temp@example.test') };
  assert.equal((await call(null, 'GET', '/api/kaspchem/admin/me', null, cookie)).j.role, 'office');
  assert.equal((await call(null, 'GET', '/api/kaspchem/family/admin/board', null, cookie)).s, 200);
  const [m] = await sql("SELECT id FROM staff_members WHERE email = 'temp@example.test'");
  assert.equal((await fam(OFFICE, 'POST', '/staff/' + m.id + '/revoke', {})).s, 403);   // only a main administrator revokes
  assert.equal((await fam(OWNER, 'POST', '/staff/' + m.id + '/revoke', {})).s, 200);
  assert.equal((await call(null, 'GET', '/api/kaspchem/admin/me', null, cookie)).s, 403);
  assert.equal((await call(null, 'GET', '/api/kaspchem/family/admin/board', null, cookie)).s, 403);
  assert.ok((await sql("SELECT 1 FROM audit_log WHERE action = 'staff.revoke'")).length);
  assert.equal(gauth.STATION_SECONDS, 8 * 3600);
  // a main administrator cannot be added as staff, and nobody becomes a main administrator from a screen
  assert.equal((await fam(OWNER, 'POST', '/staff', { email: 'yosi@example.test', role: 'office' })).s, 409); assert.equal((await fam(OWNER, 'POST', '/staff', { email: 'new@example.test', role: 'owner' })).s, 400);
});

test('locating is a few tries an hour, never a search', { skip }, async () => {
  let last; for (let i = 0; i < 14; i++) last = await fam(STATION2, 'POST', '/station/locate', { phone: '05000000' + String(10 + i), email: 'nobody' + i + '@example.test' });
  assert.equal(last.s, 429);
});

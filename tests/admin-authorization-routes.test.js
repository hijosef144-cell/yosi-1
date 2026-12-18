'use strict';
// Every address of the administration is asked "who are you" by the server before anything else happens: no screen of the browser is trusted. The routes are read from the source, so a route
// added later is covered without anyone remembering to list it. Nothing leaves the machine; the database is a recorder, and a refused call must not reach it.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const auth = require('../netlify/functions/_kaspchem/google-auth');
const { run } = require('../netlify/functions/_kaspchem/admin-entry');
const catalog = require('../netlify/functions/_kaspchem/admin-catalog-router');
const db = require('../netlify/functions/_kaspchem/db');
const { setSender } = require('../netlify/functions/_kaspchem/ops-alert');

const FN = path.join(__dirname, '..', 'netlify', 'functions');
const ORIGIN = 'https://admin.example.test';
const SECRET = 'a-session-secret-for-tests-only-0123456789';
const KEYS = ['KASPCHEM_REQUIRE_ROLE', 'KASPCHEM_GOOGLE_ADMIN_ROLE_EMAILS', 'KASPCHEM_ADMIN_EMAILS', 'KASPCHEM_GOOGLE_CLIENT_ID', 'KASPCHEM_GOOGLE_CLIENT_SECRET', 'KASPCHEM_SESSION_SECRET', 'KASPCHEM_ADMIN_ORIGIN'];

// ---- the routes, from the source -----------------------------------------------------------------------------------------------------------------
const plain = [];
for (const f of ['admin-router.js', 'admin-ops-routes.js', 'admin-referral-routes.js', 'admin-overview-routes.js']) {
  const src = fs.readFileSync(path.join(FN, '_kaspchem', f), 'utf8');
  const found = [...src.matchAll(/\bon\('([A-Z]+)',\s*'([^']+)'/g)];
  assert.equal(found.length, (src.match(/^\s*on\(/gm) || []).length, f + ': a route is declared in a form this test cannot read');
  for (const m of found) plain.push([m[1], m[2].replace(/\(\\\\d\+\)/g, '1').replace(/\(\[a-z-\]\+\)/g, 'household')]);
}
const catalogRoutes = catalog.ROUTES.map((r) => ['GET', r.sample]).concat(catalog.WRITE_ROUTES.map((r) => [r.method, r.sample.path]));
const unknown = [['GET', '/'], ['GET', '/no-such-address'], ['DELETE', '/requests/1'], ['DELETE', '/catalog/services/1'], ['PUT', '/me']];
const ALL = plain.concat(catalogRoutes, unknown);

let statements;
function setEnv(extra) {
  KEYS.forEach((k) => delete process.env[k]);
  Object.assign(process.env, { KASPCHEM_GOOGLE_CLIENT_ID: 'client-id.apps.example.test', KASPCHEM_GOOGLE_CLIENT_SECRET: 'client-secret-for-tests', KASPCHEM_SESSION_SECRET: SECRET, KASPCHEM_ADMIN_ORIGIN: ORIGIN, KASPCHEM_ADMIN_EMAILS: 'first.admin@gmail.com,second.admin@gmail.com' }, extra || {});
}
test.beforeEach(() => { setEnv(); statements = []; db.setDriver(async (t) => { statements.push(t); return []; }); setSender(async () => {}); });
test.after(() => { KEYS.forEach((k) => delete process.env[k]); setSender(null); });

// A session cookie signed the way google-auth.js signs it (its format is what the server checks).
function sessionCookie(email, secret, exp) {
  const body = Buffer.from(JSON.stringify({ email, exp: exp || Math.floor(Date.now() / 1000) + 600 })).toString('base64url');
  return auth.SESSION_COOKIE + '=' + body + '.' + crypto.createHmac('sha256', secret || SECRET).update('session.' + body).digest('base64url');
}
async function call(method, route, o) {
  const opts = o || {}, headers = {};
  if (method !== 'GET' && !opts.noCsrf) { headers.origin = ORIGIN; headers['x-kaspchem'] = '1'; }
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.headers) Object.assign(headers, opts.headers);
  const res = await run(new Request(ORIGIN + '/api/kaspchem/admin' + route, { method, headers, body: method === 'GET' ? undefined : '{}' }), async () => opts.identity || null);
  return { status: res.status, body: await res.json() };
}
async function everyRoute(o, status, error) {
  for (const [method, route] of ALL) {
    const r = await call(method, route, o);
    assert.equal(r.status, status, method + ' ' + route + ' answered ' + r.status);
    if (error) assert.equal(r.body.error, error, method + ' ' + route);
    assert.deepEqual(Object.keys(r.body).sort().filter((k) => !['ok', 'error', 'message'].includes(k)), [], method + ' ' + route + ' told something to a refused caller');
  }
  assert.deepEqual(statements.filter((s) => !/FROM staff_members WHERE lower\(email\) = \$1 AND revoked_at IS NULL/.test(s)), [], 'a refused caller must not reach the database (the role lookup by address, staff roles 17.12, is the one read allowed)');
}

test('the list is the whole administration', () => {
  assert.ok(plain.length >= 45, 'routes read: ' + plain.length);
  assert.ok(catalog.ROUTES.length >= 12 && catalog.WRITE_ROUTES.length >= 10);
  assert.ok(plain.every(([, p]) => /^\/[a-z0-9/-]+$/.test(p)), 'every pattern became a real address: ' + plain.map(([, p]) => p).filter((p) => !/^\/[a-z0-9/-]+$/.test(p)));
});

test('nobody signed in: every address answers 401', async () => { await everyRoute({}, 401, 'unauthenticated'); });

test('a session cookie that is forged, signed with another secret, or expired is nobody: 401 everywhere', async () => {
  for (const cookie of [sessionCookie('first.admin@gmail.com', 'another-secret-another-secret-0123456789'), sessionCookie('first.admin@gmail.com', SECRET, Math.floor(Date.now() / 1000) - 5), auth.SESSION_COOKIE + '=eyJlbWFpbCI6ImZpcnN0LmFkbWluQGdtYWlsLmNvbSJ9.', 'x-test-user=first.admin@gmail.com']) {
    await everyRoute({ cookie, headers: { 'x-test-user': 'first.admin@gmail.com|admin' } }, 401, 'unauthenticated');
  }
});

test('an address that is not on the list, and an administrator taken off the list (with a session still valid): 403 everywhere', async () => {
  await everyRoute({ cookie: sessionCookie('stranger@gmail.com') }, 403, 'forbidden');
  await everyRoute({ identity: { email: 'stranger@gmail.com', roles: ['admin'] } }, 403, 'forbidden');
  setEnv({ KASPCHEM_ADMIN_EMAILS: 'second.admin@gmail.com' });
  await everyRoute({ cookie: sessionCookie('first.admin@gmail.com') }, 403, 'forbidden');
});

test('as deployed (no stand-in for the sign-in): a password session, an Identity token or a test header is nobody, even for an administrator on the list', async () => {
  for (const headers of [{ cookie: 'nf_jwt=aaa.bbb.ccc' }, { authorization: 'Bearer aaa.bbb.ccc' }, { 'x-test-user': 'first.admin@gmail.com|admin' }]) {
    for (const [method, route] of ALL) {
      const h = Object.assign({}, headers, method === 'GET' ? {} : { origin: ORIGIN, 'x-kaspchem': '1' });
      const res = await run(new Request(ORIGIN + '/api/kaspchem/admin' + route, { method, headers: h, body: method === 'GET' ? undefined : '{}' }));
      assert.equal(res.status, 401, method + ' ' + route);
    }
  }
  assert.deepEqual(statements, []);
});

test('a change sent from another site, or without the marker header, is refused before the caller is even looked at', async () => {
  for (const [method, route] of ALL.filter(([m]) => m !== 'GET')) {
    const cookie = sessionCookie('first.admin@gmail.com');
    for (const o of [{ cookie, noCsrf: true }, { cookie, noCsrf: true, headers: { origin: ORIGIN } }, { cookie, noCsrf: true, headers: { origin: 'https://elsewhere.example', 'x-kaspchem': '1' } }]) {
      const r = await call(method, route, o);
      assert.equal(r.status, 403, method + ' ' + route); assert.equal(r.body.error, 'csrf', method + ' ' + route);
    }
  }
  assert.deepEqual(statements, []);
});

test('an administrator on the list does get in (the refusals above are not a closed door for everybody)', async () => {
  const r = await call('GET', '/me', { cookie: sessionCookie('first.admin@gmail.com') });
  assert.equal(r.status, 200); assert.equal(r.body.email, 'first.admin@gmail.com');
});

test('the browser is not what protects: the only way to the routes is through the gate', () => {
  const users = [];
  for (const dir of [FN, path.join(FN, '_kaspchem')]) for (const f of fs.readdirSync(dir)) {
    if (!/\.(js|mjs)$/.test(f)) continue;
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    if (/require\('\.\/admin-router'\)|require\([^)]*_kaspchem\/admin-router/.test(src)) users.push(f);
    assert.ok(!/x-test-user/.test(src), f + ': the header of the local test server must mean nothing to the live functions');
  }
  assert.deepEqual(users, ['admin-entry.js']);
});

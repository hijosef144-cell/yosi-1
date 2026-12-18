'use strict';
// Sign-in to the administration with Google, checked by the server. 1.1: it is the only way in. Google itself is played here by a local key pair and a fake fetch: nothing leaves the machine.
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const auth = require('../netlify/functions/_kaspchem/google-auth');
const { run } = require('../netlify/functions/_kaspchem/admin-entry');
const db = require('../netlify/functions/_kaspchem/db');
const { setSender } = require('../netlify/functions/_kaspchem/ops-alert');

const ORIGIN = 'https://admin.example.test';
const ENV = { KASPCHEM_GOOGLE_CLIENT_ID: 'client-id.apps.example.test', KASPCHEM_GOOGLE_CLIENT_SECRET: 'client-secret-for-tests', KASPCHEM_SESSION_SECRET: 'a-session-secret-for-tests-only-0123456789', KASPCHEM_ADMIN_ORIGIN: ORIGIN };
const ADMINS = 'first.admin@gmail.com,second.admin@gmail.com';
const KEYS = ['KASPCHEM_REQUIRE_ROLE', 'KASPCHEM_GOOGLE_ADMIN_ROLE_EMAILS', 'KASPCHEM_ADMIN_EMAILS', ...Object.keys(ENV)];
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = Object.assign(key.publicKey.export({ format: 'jwk' }), { kid: 'k1', alg: 'RS256', use: 'sig' });

let journal, mail;
function setEnv(extra) {
  KEYS.forEach((k) => delete process.env[k]);
  Object.assign(process.env, ENV, { KASPCHEM_ADMIN_EMAILS: ADMINS }, extra || {});
  Object.keys(extra || {}).forEach((k) => { if (extra[k] === null) delete process.env[k]; });
}
test.beforeEach(() => { setEnv(); journal = []; mail = []; db.setDriver(async (t, p) => { journal.push([t, p]); return []; }); setSender(async (m) => { mail.push(m); }); });
test.after(() => { KEYS.forEach((k) => delete process.env[k]); setSender(null); });

const req = (path, opts) => new Request(ORIGIN + path, opts);
const cookiesOf = (res) => Object.fromEntries(res.headers.getSetCookie().map((c) => [c.slice(0, c.indexOf('=')), c]));
const valueOf = (line) => line.slice(line.indexOf('=') + 1, line.indexOf(';'));

async function begin() {
  const res = await auth.handle(req('/api/kaspchem/auth/google/start'));
  const to = new URL(res.headers.get('location'));
  return { res, to, flow: cookiesOf(res)[auth.FLOW_COOKIE] };
}
function idToken(claims, signer) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = part({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) + '.' + part(claims);
  return body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), signer || key.privateKey).toString('base64url');
}
// A whole attempt: start, then the way back from "Google" with a token built from `change`.
async function attempt(change, opts) {
  const o = opts || {};
  const b = await begin(), t = Math.floor(Date.now() / 1000), calls = [];
  const claims = Object.assign({ iss: 'https://accounts.google.com', aud: ENV.KASPCHEM_GOOGLE_CLIENT_ID, azp: ENV.KASPCHEM_GOOGLE_CLIENT_ID, sub: '1000', email: 'first.admin@gmail.com', email_verified: true, nonce: b.to.searchParams.get('nonce'), iat: t, exp: t + 3600 }, change || {});
  const fakeFetch = async (url, init) => {
    calls.push(String(url));
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      const p = new URLSearchParams(init.body);
      assert.equal(crypto.createHash('sha256').update(p.get('code_verifier')).digest('base64url'), b.to.searchParams.get('code_challenge'), 'PKCE: the verifier matches the challenge sent to Google');
      assert.equal(p.get('client_secret'), ENV.KASPCHEM_GOOGLE_CLIENT_SECRET); assert.equal(p.get('redirect_uri'), ORIGIN + '/api/kaspchem/auth/google/callback');
      return new Response(JSON.stringify({ id_token: idToken(claims, o.signer) }), { status: o.tokenStatus || 200 });
    }
    if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') return new Response(JSON.stringify({ keys: [jwk] }));
    throw new Error('unexpected address ' + url);
  };
  const state = o.state === undefined ? b.to.searchParams.get('state') : o.state;
  const res = await auth.handle(req('/api/kaspchem/auth/google/callback?' + new URLSearchParams(Object.assign({ code: 'the-code', state }, o.query || {})), { headers: o.noCookie ? {} : { cookie: auth.FLOW_COOKIE + '=' + valueOf(b.flow) } }), { fetch: fakeFetch });
  return { res, calls, begun: b, location: res.headers.get('location'), cookies: cookiesOf(res) };
}
const sessionCookie = (a) => auth.SESSION_COOKIE + '=' + valueOf(a.cookies[auth.SESSION_COOKIE]);
const me = (cookie, identity, extra) => run(new Request(ORIGIN + '/api/kaspchem/admin/me', Object.assign({ headers: cookie ? { cookie } : {} }, extra || {})), async () => identity || null);

test('without the Google values nothing starts, ends or is accepted: nobody gets in', async () => {
  for (const missing of Object.keys(ENV)) {
    setEnv({ [missing]: null });
    assert.deepEqual(await (await auth.handle(req('/api/kaspchem/auth/status'))).json(), { ok: true, google: false }, missing);
    for (const p of ['/api/kaspchem/auth/google/start', '/api/kaspchem/auth/google/callback?code=x&state=y']) {
      const res = await auth.handle(req(p), { fetch: async () => { throw new Error('must not be called'); } });
      assert.equal(res.status, 302); assert.equal(res.headers.get('location'), '/admin/kaspchem/?login=unavailable'); assert.equal(res.headers.getSetCookie().length, 0);
    }
  }
  setEnv({ KASPCHEM_SESSION_SECRET: 'too-short' }); assert.equal(auth.config(), null);
  setEnv({ KASPCHEM_ADMIN_ORIGIN: 'http://admin.example.test' }); assert.equal(auth.config(), null, 'an unencrypted address is not accepted');
  setEnv({ KASPCHEM_GOOGLE_CLIENT_ID: null });
  assert.equal((await run(new Request(ORIGIN + '/api/kaspchem/admin/me'))).status, 401);
});

test('start sends the person to Google with state, nonce and PKCE, and keeps the attempt in a short protected cookie', async () => {
  const { res, to, flow } = await begin();
  assert.equal(res.status, 302); assert.equal(to.origin + to.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(to.searchParams.get('redirect_uri'), ORIGIN + '/api/kaspchem/auth/google/callback'); assert.equal(to.searchParams.get('scope'), 'openid email'); assert.equal(to.searchParams.get('response_type'), 'code');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256'); assert.equal(to.searchParams.get('prompt'), 'select_account');
  for (const k of ['state', 'nonce', 'code_challenge']) assert.ok(to.searchParams.get(k).length >= 40, k);
  assert.match(flow, /^__Host-kc_oauth=[^;]+; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
  assert.ok(!res.headers.get('location').includes(ENV.KASPCHEM_GOOGLE_CLIENT_SECRET));
  // another address of the same site is first sent to the one address that Google knows
  const elsewhere = await auth.handle(new Request('https://other.example.test/api/kaspchem/auth/google/start'));
  assert.equal(elsewhere.headers.get('location'), ORIGIN + '/api/kaspchem/auth/google/start'); assert.equal(elsewhere.headers.getSetCookie().length, 0);
});

test('an allowed Google account gets a protected 12 hour session that opens the administration; the sign-in is written in the journal; no mail is sent', async () => {
  const a = await attempt();
  assert.equal(a.res.status, 302); assert.equal(a.location, ORIGIN + '/admin/kaspchem/?login=ok');
  assert.match(a.cookies[auth.SESSION_COOKIE], /; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Strict$/);
  assert.match(a.cookies[auth.FLOW_COOKIE], /=; Path=\/; Max-Age=0;/, 'the attempt cookie is used once');
  const res = await me(sessionCookie(a));
  assert.equal(res.status, 200); assert.deepEqual(await res.json(), { ok: true, email: 'first.admin@gmail.com', role: 'owner' });
  const rows = journal.filter(([t]) => /INSERT INTO audit_log/.test(t));
  assert.equal(rows.length, 1); assert.deepEqual(rows[0][1].slice(0, 2), ['first.admin@gmail.com', 'admin.google_signin']); assert.equal(mail.length, 0);
  // the second administrator, a Google Workspace address, upper case: all fine
  setEnv({ KASPCHEM_ADMIN_EMAILS: 'first.admin@gmail.com,boss@company.example' });
  assert.equal((await attempt({ email: 'Boss@Company.example', hd: 'company.example' })).location, ORIGIN + '/admin/kaspchem/?login=ok');
});

test('nothing of Google\'s way back reaches the address bar: every answer of the callback sends the person to an address with a query of its own (Netlify adds the incoming one to a redirect that has none)', async () => {
  const answers = [await attempt(), await attempt({ email: 'stranger@gmail.com' }), await attempt({}, { state: 'forged' }), await attempt({}, { query: { error: 'access_denied' } }), await attempt({}, { query: { iss: 'https://accounts.google.com', scope: 'openid email' } })];
  for (const a of answers) {
    const to = new URL(a.location);
    assert.equal(to.origin + to.pathname, ORIGIN + '/admin/kaspchem/');
    assert.deepEqual([...to.searchParams.keys()], ['login'], a.location);
    assert.ok(!a.location.includes('the-code'), a.location);
  }
});

test('a third Google account is refused: no session, no journal line, and no mail anyone could trigger', async () => {
  const a = await attempt({ email: 'stranger@gmail.com' });
  assert.equal(a.location, ORIGIN + '/admin/kaspchem/?login=forbidden'); assert.equal(a.cookies[auth.SESSION_COOKIE], undefined);
  assert.equal(journal.filter(([t]) => !/FROM staff_members WHERE lower\(email\) = \$1 AND revoked_at IS NULL/.test(t)).length, 0); assert.equal(mail.length, 0);   // the role lookup by address (staff roles, 17.12) is the one read; nothing is written
  setEnv({ KASPCHEM_ADMIN_EMAILS: null }); assert.equal((await attempt()).location, ORIGIN + '/admin/kaspchem/?login=forbidden', 'an empty list lets nobody in');
});

test('every doubtful answer from Google is refused', async () => {
  const t = Math.floor(Date.now() / 1000);
  const bad = [
    ['signed by someone else', {}, { signer: other.privateKey }],
    ['another application', { aud: 'someone-else', azp: 'someone-else' }],
    ['two audiences', { aud: [ENV.KASPCHEM_GOOGLE_CLIENT_ID, 'someone-else'] }],
    ['another issuer', { iss: 'https://evil.example.test' }],
    ['expired', { exp: t - 3600 }],
    ['issued in the future', { iat: t + 3600 }],
    ['another attempt (nonce)', { nonce: 'not-the-nonce' }],
    ['address not verified', { email_verified: false }],
    ['Google refuses the code', {}, { tokenStatus: 400 }]
  ];
  for (const [name, change, opts] of bad) {
    const a = await attempt(change, opts);
    assert.equal(a.location, ORIGIN + '/admin/kaspchem/?login=failed', name); assert.equal(a.cookies[auth.SESSION_COOKIE], undefined, name);
  }
  setEnv({ KASPCHEM_ADMIN_EMAILS: 'someone@mail.example' });
  assert.equal((await attempt({ email: 'someone@mail.example' })).location, ORIGIN + '/admin/kaspchem/?login=address', 'an address Google does not own');
});

test('an answer that does not belong to an attempt made here never reaches Google', async () => {
  for (const opts of [{ state: 'forged' }, { state: '' }, { noCookie: true }]) {
    const a = await attempt({}, opts);
    assert.equal(a.location, ORIGIN + '/admin/kaspchem/?login=expired'); assert.deepEqual(a.calls, []); assert.equal(a.cookies[auth.SESSION_COOKIE], undefined);
  }
  const c = await attempt({}, { query: { error: 'access_denied' } });
  assert.equal(c.location, ORIGIN + '/admin/kaspchem/?login=cancelled'); assert.deepEqual(c.calls, []);
});

test('a changed, expired, borrowed or forged session is nobody; removing an address from the list ends its access at once', async () => {
  const a = await attempt(), good = sessionCookie(a), value = valueOf(a.cookies[auth.SESSION_COOKIE]);
  const [body, sig] = value.split('.');
  const forged = Buffer.from(JSON.stringify({ email: 'first.admin@gmail.com', exp: Math.floor(Date.now() / 1000) + 999999 })).toString('base64url');
  const flowAsSession = valueOf(a.begun.flow);
  for (const v of [forged + '.' + sig, body + '.' + sig.slice(0, -2) + 'xx', body, '', flowAsSession]) assert.equal((await me(auth.SESSION_COOKIE + '=' + v)).status, 401, v.slice(0, 20));
  const realNow = Date.now; try { Date.now = () => realNow() + (auth.SESSION_SECONDS + 5) * 1000; assert.equal((await me(good)).status, 401, 'after 12 hours'); } finally { Date.now = realNow; }
  setEnv({ KASPCHEM_SESSION_SECRET: 'another-session-secret-0123456789-abcdefgh' }); assert.equal((await me(good)).status, 401, 'a new secret ends every session');
  setEnv({ KASPCHEM_ADMIN_EMAILS: 'second.admin@gmail.com' }); assert.equal((await me(good)).status, 403);
  setEnv({ KASPCHEM_REQUIRE_ROLE: '1' }); assert.equal((await me(good)).status, 403, 'the extra role check is not skipped for Google');
  assert.equal(mail.length, 0);
});

test('with the extra role check on (KASPCHEM_REQUIRE_ROLE=1) a Google account needs the role from the second server list; that list opens nothing by itself', async () => {
  const inside = ORIGIN + '/admin/kaspchem/?login=ok', refused = ORIGIN + '/admin/kaspchem/?login=forbidden';
  setEnv({ KASPCHEM_REQUIRE_ROLE: '1' });
  assert.equal((await attempt()).location, refused, 'no role granted: refused');
  const granted = { KASPCHEM_REQUIRE_ROLE: '1', KASPCHEM_GOOGLE_ADMIN_ROLE_EMAILS: ' First.Admin@gmail.com ,stranger@gmail.com' };
  setEnv(granted);
  const a = await attempt(); assert.equal(a.location, inside);
  assert.equal((await me(sessionCookie(a))).status, 200);
  assert.equal((await attempt({ email: 'second.admin@gmail.com' })).location, refused, 'an administrator without the role');
  assert.equal((await attempt({ email: 'stranger@gmail.com' })).location, refused, 'the role list alone opens nothing');
  setEnv({ KASPCHEM_REQUIRE_ROLE: '1' }); assert.equal((await me(sessionCookie(a))).status, 403, 'taking the role away ends the access of an open session');
  setEnv(); assert.equal((await me(sessionCookie(a))).status, 200, 'with the extra check off, the list of administrators decides, as before');
});

test('Google is the only door: the deployed function gets no other source of identity, and no setting, token or password session opens anything', async () => {
  const root = path.join(__dirname, '..');
  const entry = fs.readFileSync(path.join(root, 'netlify/functions/kaspchem-admin.mjs'), 'utf8');
  assert.match(entry, /export default async \(req\) => run\(req\);/, 'the deployed function passes nothing besides the request');
  for (const dir of ['netlify/functions', 'netlify/functions/_kaspchem']) for (const f of fs.readdirSync(path.join(root, dir))) {
    if (/\.(js|mjs)$/.test(f)) assert.ok(!/@netlify\/identity|clientContext|nf_jwt|KASPCHEM_ADMIN_AUTH/.test(fs.readFileSync(path.join(root, dir, f), 'utf8')), f);
  }
  for (const headers of [{}, { cookie: 'nf_jwt=aaa.bbb.ccc' }, { authorization: 'Bearer aaa.bbb.ccc' }, { 'x-test-user': 'first.admin@gmail.com|admin' }]) {
    assert.equal((await run(new Request(ORIGIN + '/api/kaspchem/admin/me', { headers }))).status, 401, JSON.stringify(headers));
  }
  for (const page of ['admin/kaspchem/index.html', 'admin/kaspchem/admin.js']) {
    const src = fs.readFileSync(path.join(root, page), 'utf8');
    assert.ok(!/type="password"|KaspAuth|identity\.bundle|שכחתי|סיסמה/.test(src), page + ': no password field and no password sign-in');
  }
  assert.ok(!fs.existsSync(path.join(root, 'admin/kaspchem/identity.bundle.js')));
  assert.deepEqual(await (await auth.handle(req('/api/kaspchem/auth/status'))).json(), { ok: true, google: true });
});

test('a Google session is protected from other sites like any other, and signing out removes it', async () => {
  const a = await attempt(), cookie = sessionCookie(a);
  for (const headers of [{ cookie }, { cookie, 'x-kaspchem': '1', origin: 'https://evil.example.test' }]) {
    const r = await run(new Request(ORIGIN + '/api/kaspchem/admin/settings', { method: 'PUT', headers, body: '{}' }), async () => null);
    assert.equal(r.status, 403); assert.equal((await r.json()).error, 'csrf');
    const out = await auth.handle(req('/api/kaspchem/auth/logout', { method: 'POST', headers })); assert.equal(out.status, 403);
  }
  const out = await auth.handle(req('/api/kaspchem/auth/logout', { method: 'POST', headers: { cookie, 'x-kaspchem': '1', origin: ORIGIN } }));
  assert.equal(out.status, 200); assert.match(out.headers.getSetCookie()[0], /^__Host-kc_admin=; Path=\/; Max-Age=0; HttpOnly; Secure; SameSite=Strict$/);
  assert.equal((await auth.handle(req('/api/kaspchem/auth/google/start', { method: 'POST' }))).status, 404);
  assert.equal((await auth.handle(req('/api/kaspchem/auth/nothing'))).status, 404);
});

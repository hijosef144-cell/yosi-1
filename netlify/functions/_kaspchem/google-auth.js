'use strict';
// Issue 22 (owner decision, alternative A): "Sign in with Google" to the Kaspchem administration, checked by this server (OpenID Connect, authorization code with PKCE).
// During the transition it is a SECOND door next to the existing Netlify Identity sign-in; KASPCHEM_ADMIN_AUTH=google shuts the old one (set only after both administrators got in with Google).
// Who may enter is decided, exactly as before, by authorizeAdmin (auth.js) against KASPCHEM_ADMIN_EMAILS. The session is a signed cookie; no password and no Google token is kept anywhere.
// Fail closed: without all of KASPCHEM_GOOGLE_CLIENT_ID, KASPCHEM_GOOGLE_CLIENT_SECRET, KASPCHEM_SESSION_SECRET (32+ characters) and KASPCHEM_ADMIN_ORIGIN, no Google sign-in starts, ends or is accepted.
const crypto = require('crypto');
const { authorizeAdmin } = require('./auth');
const { json, fail, header, sameOrigin, logError } = require('./http');
const db = require('./db');

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const SESSION_COOKIE = '__Host-kc_admin';
const FLOW_COOKIE = '__Host-kc_oauth';
const SESSION_SECONDS = 12 * 60 * 60;
const FLOW_SECONDS = 10 * 60;
const SKEW_SECONDS = 120;
const ADMIN_PAGE = '/admin/kaspchem/';
const BASE_PATH = '/api/kaspchem/auth';
const CALLBACK_PATH = BASE_PATH + '/google/callback';

const nowSeconds = () => Math.floor(Date.now() / 1000);
const random = () => crypto.randomBytes(32).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('base64url');

function config() {
  const clientId = (process.env.KASPCHEM_GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.KASPCHEM_GOOGLE_CLIENT_SECRET || '').trim();
  const secret = (process.env.KASPCHEM_SESSION_SECRET || '').trim();
  let origin = '', host = '';
  try {
    const u = new URL((process.env.KASPCHEM_ADMIN_ORIGIN || '').trim());
    if (u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) { origin = u.origin; host = u.host; }
  } catch (e) { /* not set or not an address */ }
  if (!clientId || !clientSecret || secret.length < 32 || !origin) return null;
  return { clientId, clientSecret, secret, origin, host, redirectUri: origin + CALLBACK_PATH };
}

// true once the owner shut the old e-mail and password door (the administration then ignores Netlify Identity altogether)
const passwordLoginClosed = () => (process.env.KASPCHEM_ADMIN_AUTH || '').trim().toLowerCase() === 'google';

// KASPCHEM_REQUIRE_ROLE=1 asks for the role "admin" besides the list of administrators. Netlify Identity carries roles; Google carries none. A Google account has the role only if the owner
// wrote its address in a second server list. It is read on every request (never kept in the cookie), and gives nothing to anyone off KASPCHEM_ADMIN_EMAILS, nor to the old sign-in.
function googleRoles(email) {
  const named = (process.env.KASPCHEM_GOOGLE_ADMIN_ROLE_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return named.includes(String(email).toLowerCase()) ? ['admin'] : [];
}

// ---- signed values ------------------------------------------------------------------------------------------------------------------------
const mac = (secret, purpose, body) => crypto.createHmac('sha256', secret).update(purpose + '.' + body).digest('base64url');
function sameText(a, b) {
  const x = Buffer.from(String(a == null ? '' : a)), y = Buffer.from(String(b == null ? '' : b));
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}
function seal(secret, purpose, data) { const body = Buffer.from(JSON.stringify(data)).toString('base64url'); return body + '.' + mac(secret, purpose, body); }
function unseal(secret, purpose, value) {
  const parts = String(value || '').split('.');
  if (parts.length !== 2 || !sameText(parts[1], mac(secret, purpose, parts[0]))) return null;
  try { const d = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); return d && typeof d.exp === 'number' && d.exp > nowSeconds() ? d : null; } catch (e) { return null; }
}

function readCookie(cookieHeader, name) {
  for (const part of String(cookieHeader || '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
  return null;
}
const cookie = (name, value, maxAge, sameSite) => name + '=' + value + '; Path=/; Max-Age=' + maxAge + '; HttpOnly; Secure; SameSite=' + sameSite;

// The signed-in administrator of a request, or null: no configuration, no cookie, a changed or expired cookie. Whether that address is still allowed is asked again on every request (authorizeAdmin).
function readSession(cookieHeader) {
  const c = config(); if (!c) return null;
  const d = unseal(c.secret, 'session', readCookie(cookieHeader, SESSION_COOKIE));
  return d && typeof d.email === 'string' && d.email ? { email: d.email, roles: googleRoles(d.email) } : null;
}

// ---- answers ------------------------------------------------------------------------------------------------------------------------------
const reply = (out) => new Response(out.body, { status: out.statusCode, headers: out.headers });
function redirect(location, cookies) {
  const h = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  (cookies || []).forEach((x) => h.append('Set-Cookie', x));
  return new Response(null, { status: 302, headers: h });
}
// Every way back to the administration names a query of its own ("ok" after a sign-in): to a redirect that has none, Netlify adds the query of the request being answered, and here that
// would put Google's code, state and iss in the address bar and in the browser's history.
const backToAdmin = (c, reason, cookies) => redirect((c ? c.origin : '') + ADMIN_PAGE + '?login=' + reason, cookies);

// ---- the flow -----------------------------------------------------------------------------------------------------------------------------
function start(c, url) {
  if (!c) return backToAdmin(null, 'unavailable');
  if (url.host !== c.host) return redirect(c.origin + BASE_PATH + '/google/start');   // one address for signing in: the cookie of the attempt must live where Google sends the person back
  const flow = { state: random(), nonce: random(), verifier: random(), exp: nowSeconds() + FLOW_SECONDS };
  const q = new URLSearchParams({ client_id: c.clientId, redirect_uri: c.redirectUri, response_type: 'code', scope: 'openid email', state: flow.state, nonce: flow.nonce, code_challenge: sha256(flow.verifier), code_challenge_method: 'S256', prompt: 'select_account' });
  return redirect(AUTHORIZE_URL + '?' + q.toString(), [cookie(FLOW_COOKIE, seal(c.secret, 'flow', flow), FLOW_SECONDS, 'Lax')]);   // Lax: the way back from Google is a navigation from another site
}

async function exchange(c, code, verifier, fetchImpl) {
  const res = await fetchImpl(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: c.redirectUri, grant_type: 'authorization_code', code_verifier: verifier }).toString() });
  if (!res.ok) throw new Error('token_exchange_' + res.status);
  const j = await res.json();
  if (!j || typeof j.id_token !== 'string') throw new Error('no_id_token');
  return j.id_token;
}

const decodePart = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
// The identity token is checked completely: Google's signature, issuer, our client id, expiry, the nonce of this attempt, and a verified address.
async function verifyIdToken(c, token, nonce, fetchImpl) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('bad_token');
  const head = decodePart(parts[0]);
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') throw new Error('bad_algorithm');
  const res = await fetchImpl(CERTS_URL, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('certs_' + res.status);
  const jwk = ((await res.json()).keys || []).find((k) => k && k.kid === head.kid && k.kty === 'RSA');
  if (!jwk) throw new Error('unknown_key');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  if (!crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'))) throw new Error('bad_signature');
  const d = decodePart(parts[1]), t = nowSeconds(), audience = [].concat(d.aud);
  if (!ISSUERS.includes(d.iss)) throw new Error('bad_issuer');
  if (audience.length !== 1 || audience[0] !== c.clientId || (d.azp !== undefined && d.azp !== c.clientId)) throw new Error('bad_audience');
  if (typeof d.exp !== 'number' || d.exp <= t - SKEW_SECONDS) throw new Error('token_expired');
  if (typeof d.iat !== 'number' || d.iat > t + SKEW_SECONDS) throw new Error('token_from_the_future');
  if (!sameText(d.nonce, nonce)) throw new Error('bad_nonce');
  if ((d.email_verified !== true && d.email_verified !== 'true') || typeof d.email !== 'string' || !d.email) throw new Error('address_not_verified');
  return d;
}

// Google vouches for an address only when it is Google's own (Gmail) or belongs to a Google Workspace domain (the hd claim). Other addresses may since have moved to someone else.
const googleOwnsAddress = (claims) => /@(gmail|googlemail)\.com$/i.test(claims.email) || (typeof claims.hd === 'string' && claims.hd.length > 0);

async function finish(c, request, url, fetchImpl) {
  if (!c) return backToAdmin(null, 'unavailable');
  const used = cookie(FLOW_COOKIE, '', 0, 'Lax');   // one attempt, one cookie
  const flow = unseal(c.secret, 'flow', readCookie(request.headers.get('cookie'), FLOW_COOKIE));
  if (!flow || !sameText(url.searchParams.get('state'), flow.state)) return backToAdmin(c, 'expired', [used]);
  const code = url.searchParams.get('code');
  if (url.searchParams.get('error') || !code) return backToAdmin(c, 'cancelled', [used]);
  let claims;
  try { claims = await verifyIdToken(c, await exchange(c, code, flow.verifier, fetchImpl), flow.nonce, fetchImpl); }
  catch (e) { logError('google-signin', e); return backToAdmin(c, 'failed', [used]); }
  if (!googleOwnsAddress(claims)) return backToAdmin(c, 'address', [used]);
  let me;
  // No alert e-mail here on purpose: anyone with a Google account can reach this point, and must not be able to make the system send mail.
  try { me = authorizeAdmin({ email: claims.email, roles: googleRoles(claims.email) }); }
  catch (e) { logError('google-signin', new Error('refused_account')); return backToAdmin(c, 'forbidden', [used]); }
  try { await db.query('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5::jsonb)', [me.email, 'admin.google_signin', 'session', '', '{}']); }
  catch (e) { logError('google-signin-journal', e); }   // the journal line is how the owners see that both got in; a failure to write it does not lock anyone out
  const session = seal(c.secret, 'session', { email: me.email, exp: nowSeconds() + SESSION_SECONDS });
  return backToAdmin(c, 'ok', [used, cookie(SESSION_COOKIE, session, SESSION_SECONDS, 'Strict')]);
}

// Everything under /api/kaspchem/auth/. `deps.fetch` is replaced only by tests.
async function handle(request, deps) {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^.*\/api\/kaspchem\/auth/, '').replace(/\/$/, '');
    const c = config(), method = request.method;
    if (method === 'GET' && path === '/status') return reply(json(200, { ok: true, google: !!c, password: !passwordLoginClosed() }));
    if (method === 'GET' && path === '/google/start') return start(c, url);
    if (method === 'GET' && path === '/google/callback') return await finish(c, request, url, (deps && deps.fetch) || fetch);
    if (method === 'POST' && path === '/logout') {
      const headers = Object.fromEntries(request.headers); if (!headers.host) headers.host = url.host;
      if (!sameOrigin({ headers }) || header({ headers }, 'x-kaspchem') !== '1') return reply(fail(403, 'csrf'));
      return reply(json(200, { ok: true }, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0, 'Strict') }));
    }
    return reply(fail(404, 'not_found'));
  } catch (e) { logError('auth', e); return reply(fail(500, 'server_error')); }
}

module.exports = { handle, readSession, passwordLoginClosed, config, SESSION_COOKIE, FLOW_COOKIE, SESSION_SECONDS };

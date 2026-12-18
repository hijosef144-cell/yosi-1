'use strict';
// Shared by the Netlify v2 function and the local test server. In production the ONLY way in is our own Google session (google-auth.js); the local test server passes `testUser` to stand in for it.
const staff = require('./staff');
const permissions = require('./permissions');
const { handle } = require('./admin-router');
const { HttpError, fail, sameOrigin } = require('./http');
const { readSession } = require('./google-auth');

async function run(req, testUser) {
  try {
    const url = new URL(req.url);
    const headers = Object.fromEntries(req.headers);
    if (!headers.host) headers.host = url.host;

    // Cookie-based session ⇒ protect state-changing calls from cross-site requests: same origin + a custom header browsers won't send cross-site.
    if (req.method !== 'GET') {
      if (!sameOrigin({ headers }) || headers['x-kaspchem'] !== '1') throw new HttpError(403, 'csrf');
    }

    // 1.1 (owner, 7.12): Google only, no password at all. The signed session cookie is the one credential the deployed function reads; kaspchem-admin.mjs passes no `testUser`.
    // Who may enter is still decided by authorizeAdmin against the same allow-list, on every request.
    const user = readSession(headers.cookie) || (testUser ? await testUser() : null);
    const me = await staff.resolve(user && { email: user.email, roles: user.roles || [] });   // a main administrator, an office or a station worker; asked again on every request
    const body = req.method === 'GET' ? '' : await req.text();
    let parsed = null; try { parsed = body ? JSON.parse(body) : null; } catch (e) { parsed = null; }
    const route = url.pathname.replace(/^.*\/api\/kaspchem\/admin/, '') || '/';
    if (!permissions.allowed('admin', me.role, req.method, route, parsed)) throw new HttpError(403, 'not_your_role', 'לתפקיד שלכם אין הרשאה לפעולה הזו.');   // closed by default: a route not listed for the role is refused before anything is read

    const event = {
      httpMethod: req.method, path: url.pathname, headers,
      queryStringParameters: Object.fromEntries(url.searchParams),
      body, isBase64Encoded: false
    };
    const out = await handle(event, me);
    return new Response(out.body, { status: out.statusCode, headers: out.headers });
  } catch (e) {
    const out = e instanceof HttpError ? fail(e.status, e.code) : fail(500, 'server_error');
    return new Response(out.body, { status: out.statusCode, headers: out.headers });
  }
}

module.exports = { run };

'use strict';
// Everything under /api/kaspchem/family/. Shared by the Netlify function and the local test server (which alone passes `testUser`, standing in for an administrator's Google sign-in).
// While public.family_enabled is not true the whole route answers "not found", to everyone, before anything else is read.
const { authorizeAdmin } = require('../auth');
const { readSession } = require('../google-auth');
const { HttpError, json, fail, parseBody, sameOrigin, logError } = require('../http');
const offers = require('./offers');
const portal = require('./portal');
const admin = require('./admin');
const { submit, certificate } = require('./submit');
const voice = require('./voice');

async function route(req, url, headers, event, testUser, later) {
  const method = req.method, path = url.pathname.replace(/^.*\/api\/kaspchem\/family/, '').replace(/\/$/, '') || '/';
  if (method !== 'GET' && method !== 'POST' && method !== 'PUT') throw new HttpError(405, 'method_not_allowed');
  // a change is accepted only from this site's own pages: the same origin and a header another site cannot add
  if (method !== 'GET' && (!sameOrigin(event) || headers['x-kaspchem'] !== '1')) throw new HttpError(403, 'csrf');
  const gate = await offers.gateValue(), adminHere = async () => { try { return !!authorizeAdmin(readSession(headers.cookie) || (testUser ? await testUser() : null)); } catch (e) { return false; } };
  if (!(path.startsWith('/admin/') ? (typeof gate === 'boolean' || gate === 'admins') : (gate === true || (gate === 'admins' && await adminHere())))) throw new HttpError(404, 'not_open', 'השאלון המשפחתי עדיין לא פתוח.');
  const b = method === 'GET' ? {} : parseBody(event, 20000); if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'bad_json');

  if (path.startsWith('/admin/')) {
    const me = authorizeAdmin(readSession(headers.cookie) || (testUser ? await testUser() : null));
    return admin.handle(method, path.slice(6), me, b, event);
  }
  if (method === 'GET' && path === '/content') { const c = await offers.openContent(); return { content: offers.publicContent(c, await offers.states(c)) }; }
  if (method === 'POST' && path === '/submit') return submit(event, b);
  if (method === 'POST' && path === '/certificate') return certificate(event, b);
  if (method === 'GET' && path === '/ways') { const call = await voice.ready(event); return { email: true, voice: call, demo: call || undefined }; }   // the ways into the family's personal area that really work now
  if (method === 'POST' && path === '/code') return portal.requestCode(event, b, later);
  if (method === 'POST' && path === '/enter') return portal.verifyCode(event, b);
  if (method === 'POST' && path === '/leave') return portal.logout(headers, b.role);
  let m;
  if (path === '/my' || path.startsWith('/my/')) {
    const me = await portal.session(headers, 'family');
    if (method === 'GET' && path === '/my') return portal.familyHome(me);
    if (method === 'POST' && path === '/my/link') return portal.link(me, b);
    if (method === 'POST' && path === '/my/identity') return portal.familyIdentity(me, b);
    if (method === 'POST' && path === '/my/help') return portal.familyHelp(me, b);
  }
  if (path === '/provider' || path.startsWith('/provider/')) {
    const me = await portal.session(headers, 'provider');
    if (method === 'GET' && path === '/provider') return portal.providerHome(me);
    if (method === 'GET' && (m = /^\/provider\/items\/(\d+)$/.exec(path))) return portal.providerItem(me, m[1]);
    if (method === 'POST' && (m = /^\/provider\/items\/(\d+)\/status$/.exec(path))) return portal.providerStatus(me, m[1], b);
    if (method === 'POST' && (m = /^\/provider\/items\/(\d+)\/identity$/.exec(path))) return portal.providerIdentity(me, m[1]);
    if (method === 'POST' && (m = /^\/provider\/items\/(\d+)\/identity\/done$/.exec(path))) return portal.providerIdentityDone(me, m[1], b);
    if (method === 'POST' && (m = /^\/provider\/items\/(\d+)\/authorization$/.exec(path))) return portal.providerAuthorization(me, m[1], b);
  }
  throw new HttpError(404, 'not_found');
}

async function run(req, testUser, later) {
  let out;
  try {
    const url = new URL(req.url), headers = Object.fromEntries(req.headers); if (!headers.host) headers.host = url.host;
    const event = { httpMethod: req.method, rawUrl: req.url, path: url.pathname, headers, body: req.method === 'GET' ? '' : await req.text(), isBase64Encoded: false };
    const r = await route(req, url, headers, event, testUser, later), cookie = r.setCookie; delete r.setCookie;
    out = json(200, Object.assign({ ok: true }, r), cookie ? { 'Set-Cookie': cookie } : undefined);
  } catch (e) {
    if (e instanceof HttpError) out = fail(e.status, e.code, e.userMessage); else { logError('family', e); out = fail(500, 'server_error', 'משהו השתבש. נסו שוב בעוד רגע.'); }
  }
  return new Response(out.body, { status: out.statusCode, headers: out.headers });
}

module.exports = { run };

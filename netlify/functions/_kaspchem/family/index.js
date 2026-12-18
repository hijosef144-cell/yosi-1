'use strict';
// Everything under /api/kaspchem/family/. Shared by the Netlify function and the local test server (which alone passes `testUser`, standing in for an administrator's Google sign-in).
// While public.family_enabled is not true the whole route answers "not found", to everyone, before anything else is read.
const staff = require('../staff');
const permissions = require('../permissions');
const { readSession } = require('../google-auth');
const { HttpError, json, fail, parseBody, sameOrigin, logError } = require('../http');
const offers = require('./offers');
const portal = require('./portal');
const admin = require('./admin');
const { submit, certificate } = require('./submit');
const voice = require('./voice');
const { GRANT_SWITCH } = require('./identity');
const drafts = require('./drafts');
const results = require('./results');
const methods = require('./methods');
const contact = require('./contact');

async function route(req, url, headers, event, testUser, later) {
  const method = req.method, path = url.pathname.replace(/^.*\/api\/kaspchem\/family/, '').replace(/\/$/, '') || '/';
  if (method !== 'GET' && method !== 'POST' && method !== 'PUT') throw new HttpError(405, 'method_not_allowed');
  // a change is accepted only from this site's own pages: the same origin and a header another site cannot add
  if (method !== 'GET' && (!sameOrigin(event) || headers['x-kaspchem'] !== '1')) throw new HttpError(403, 'csrf');
  const gate = await offers.gateValue(), adminHere = async () => { try { return !!(await staff.resolve(readSession(headers.cookie) || (testUser ? await testUser() : null))); } catch (e) { return false; } };
  if (!(path.startsWith('/admin/') ? (typeof gate === 'boolean' || gate === 'admins') : (gate === true || (gate === 'admins' && await adminHere())))) throw new HttpError(404, 'not_open', 'השאלון המשפחתי עדיין לא פתוח.');
  const b = method === 'GET' ? {} : parseBody(event, 20000); if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'bad_json');

  if (path.startsWith('/admin/')) {
    const me = await staff.resolve(readSession(headers.cookie) || (testUser ? await testUser() : null));
    if (!permissions.allowed('family', me.role, method, path.slice(6), b)) throw new HttpError(403, 'not_your_role', 'לתפקיד שלכם אין הרשאה לפעולה הזו.');   // closed by default, before anything is read
    return admin.handle(method, path.slice(6), me, b, event);
  }
  if (method === 'GET' && path === '/content') { const c = await offers.openContent(), on = await offers.settings([GRANT_SWITCH]); return { content: Object.assign(offers.publicContent(c, await offers.states(c)), { grantIdentity: on[GRANT_SWITCH] === true }) }; }
  if (method === 'POST' && path === '/submit') {
    const r = await submit(event, b);
    // a family taken in by an identified station or office worker (the worker's own administration session, never anything the page says): the case is assigned to that worker for the day
    if (r.case) { try { const w = await staff.resolve(readSession(headers.cookie) || (testUser ? await testUser() : null)); if (w.role === 'station' || w.role === 'office') await staff.assign(w.email, r.case, 'intake', w.email); } catch (e) { if (!(e instanceof HttpError)) logError('family-intake', e); } }
    // sent from a saved questionnaire: that draft is closed and points at its case. Only the signed-in owner's own draft; without a session the request is sent all the same (saving is an addition, never a condition, s-3)
    if (b.draft != null && r.case) { try { const me = await portal.session(headers, 'family'); await drafts.submitted(me.id, b.draft, r.case); } catch (e) { if (!(e instanceof HttpError)) logError('family-draft', e); } }
    return r;
  }
  if (method === 'POST' && path === '/certificate') return certificate(event, b);
  if (method === 'POST' && path === '/results') return results.send(event, headers, b);
  if (method === 'POST' && path === '/stop') return contact.stop(b);   // the link in a reminder: stops the messages, no sign-in (s-16)   // the results-only mail (s-9): no case, no provider, no account
  if (method === 'GET' && path === '/ways') { const call = await voice.ready(event); return { email: true, voice: call, demo: call && voice.demo() ? true : undefined, turnstile: call && process.env.TURNSTILE_SITE_KEY ? process.env.TURNSTILE_SITE_KEY : undefined }; }   // the ways into the family's personal area that really work now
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
    if (method === 'GET' && (m = /^\/my\/certificate\/(\d+)$/.exec(path))) return portal.familyCertificate(me, m[1]);
    if (method === 'POST' && path === '/my/leave-all') return portal.logoutAll(me);
    if (method === 'GET' && path === '/my/methods') return methods.view(me);
    if (method === 'POST' && path === '/my/methods') return portal.addMethod(event, me, b);
    if (method === 'POST' && (m = /^\/my\/methods\/(\d+)\/remove$/.exec(path))) return methods.remove(me, m[1]);
    if (method === 'POST' && path === '/my/reauth') return portal.reauth(event, me, b);
    if (method === 'GET' && path === '/my/security') return methods.history(me);
    if (method === 'GET' && path === '/my/consents') return contact.view(me);
    if (method === 'PUT' && path === '/my/consents') return contact.set(me, b);
    if (method === 'GET' && path === '/my/drafts') return drafts.list(me);
    if (method === 'POST' && path === '/my/drafts') return drafts.create(me, b);
    if (method === 'GET' && (m = /^\/my\/drafts\/(\d+)$/.exec(path))) return drafts.get(me, m[1]);
    if (method === 'PUT' && (m = /^\/my\/drafts\/(\d+)$/.exec(path))) return drafts.put(me, m[1], b);
    if (method === 'POST' && (m = /^\/my\/drafts\/(\d+)\/discard$/.exec(path))) return drafts.discard(me, m[1]);
  }
  if (path === '/provider' || path.startsWith('/provider/')) {
    const me = await portal.session(headers, 'provider');
    if (method === 'GET' && path === '/provider') return portal.providerHome(me);
    if (method === 'GET' && (m = /^\/provider\/items\/(\d+)$/.exec(path))) return portal.providerItem(me, m[1]);
    if (method === 'POST' && (m = /^\/provider\/items\/(\d+)\/status$/.exec(path))) return portal.providerStatus(me, m[1], b);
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
    if (e instanceof HttpError) out = e.extra ? json(e.status, Object.assign({ ok: false, error: e.code, message: e.userMessage }, e.extra)) : fail(e.status, e.code, e.userMessage); else { logError('family', e); out = fail(500, 'server_error', 'משהו השתבש. נסו שוב בעוד רגע.'); }
  }
  return new Response(out.body, { status: out.statusCode, headers: out.headers });
}

module.exports = { run };

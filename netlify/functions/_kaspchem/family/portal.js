'use strict';
// The two personal areas. A family enters with a one-time code, by e-mail or (once a calling service is connected, see voice.js) read aloud in a phone call; a provider only by the administration's invitation, as ONE professional. There are no passwords and no secret in any address.
// Every read and every write repeats the question "is this yours" inside its own SQL: an item of another family or another provider is answered as if it did not exist.
const crypto = require('crypto');
const db = require('../db');
const mailer = require('../provider-mailer');
const { HttpError, logError } = require('../http');
const { cleanEmail, normalizePhone } = require('../validate');
const offers = require('./offers');
const outbox = require('./outbox');
const { ITEM_KEY, ITEM_DELIVERY, ITEM_SENT_AT, NOT_HELD } = outbox;
const methods = require('./methods');
const messages = require('./messages');
const identity = require('./identity');
const flow = require('./flow');
const voice = require('./voice');
const testMarks = require('../test-marks');
const { throttle, ipHash } = require('./submit');
const { clientIp } = require('../http');

const COOKIE = { family: '__Host-kc_family', provider: '__Host-kc_provider' }, SESSION_SECONDS = { family: 7 * 24 * 3600, provider: 12 * 3600 }, CODE_MINUTES = 10, CODE_TRIES = 5;
const salt = () => process.env.KASPCHEM_HASH_SALT || 'dev-salt';
const hash = (...p) => crypto.createHash('sha256').update([salt()].concat(p).join('|')).digest('hex');
const roleOf = (v) => { if (v !== 'family' && v !== 'provider') throw new HttpError(400, 'bad_role'); return v; };
const cookie = (role, value, seconds) => COOKIE[role] + '=' + value + '; Path=/; Max-Age=' + seconds + '; HttpOnly; Secure; SameSite=Strict';
const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'not_found'); return n; };

/* ---- entering ---- */
// The answer is always the same, so nobody learns from it who has a case or who is a provider.
// It also arrives after the same time: what differs (is the address known, how long the mail takes) happens behind it.
// s-1: a family may sign in with ANY address, before, during or after the questionnaire; the account is made only when the code is verified. So the e-mail answer no longer says "if it is registered".
// a call: the same words whether the number is known or not (S6), now that a number may also sign up (H-5)
const asked = (ticket, call, role) => ({ ok: true, ticket, message: call ? 'אם המספר תקין, תקבלו בדקות הקרובות שיחה שמקריאה את הקוד. הקוד תקף עשר דקות.' : role === 'family' ? 'שלחנו קוד כניסה לכתובת שהזנתם. הקוד תקף לעשר דקות.' : 'אם הכתובת רשומה אצלנו, נשלח אליה קוד כניסה. הקוד תקף לעשר דקות.' });
// The address a code goes to: an e-mail, or (families only) a phone number, kept as tel:05…
const TEL = 'tel:', byPhone = (a) => String(a).startsWith(TEL);
function addressOf(role, b) {
  if (b.way !== 'voice') return cleanEmail(b.email);
  if (role !== 'family') throw new HttpError(400, 'bad_role');
  const p = normalizePhone(b.phone); return p ? TEL + p : null;
}
const ANSWER_MS = () => Number(process.env.KASPCHEM_CODE_ANSWER_MS) || 700;
async function requestCode(event, b, later) {
  const role = roleOf(b.role), email = addressOf(role, b), call = b.way === 'voice', purpose = ['results', 'link'].includes(b.purpose) ? b.purpose : 'signin';
  if (purpose !== 'signin' && (role !== 'family' || (call && purpose === 'results'))) throw new HttpError(400, 'bad_purpose');
  if (call && !(await voice.ready(event))) throw new HttpError(409, 'voice_not_ready', 'הכניסה בשיחת טלפון עדיין לא פעילה. אפשר לקבל קוד בדוא״ל.');
  // S2: a person, not a script, asks for a call (Turnstile, checked here). Off on local servers; on a hosted site a call is refused without it
  if (call && !(await voice.human(b.turnstile, 'voice_code', clientIp(event), String(event.headers && event.headers.host || '').toLowerCase().replace(/:\d+$/, '')))) throw new HttpError(403, 'not_human', 'לא הצלחנו לוודא שהבקשה מאדם. נסו שוב.');
  if (!email) throw call ? new HttpError(400, 'bad_phone', 'נא להזין מספר טלפון תקין') : new HttpError(400, 'bad_email', 'נא להזין כתובת דוא״ל תקינה');
  await throttle(ipHash(clientIp(event)), 'code-ip', Number(process.env.KASPCHEM_RATE_MAX) || 10);
  const ticket = crypto.randomBytes(18).toString('base64url');
  const work = sendCode(event, role, email, ticket, purpose).catch((e) => logError('family-code', { code: (e && e.code) || 'failed' }));
  if (later) later(work);   // the platform finishes it after the answer (kaspchem-family.mjs)
  await Promise.all([new Promise((r) => setTimeout(r, ANSWER_MS())), later ? null : work]);
  return asked(ticket, call, role);
}
// The code works only together with the ticket of the window that asked: whoever merely knows an address can neither guess at someone else's code nor use up its tries.
async function sendCode(event, role, email, ticket, purpose) {
  const from = ipHash(clientIp(event));
  // a provider only by invitation; a phone only with a case, or as a way being added to an account (link), or one an account already holds; a family's e-mail: any address (s-1). The limits below hold for all.
  // a number with a case or an account signs in; any other allowed number signs up (H-5: voice also opens a first account), under the stricter caps of voice.js (S3 to S5)
  const [known] = role === 'provider' ? await db.query("SELECT 1 AS x FROM portal_accounts WHERE role = 'provider' AND email = $1 AND revoked_at IS NULL", [email]) : [{ x: 1 }];
  const newNumber = byPhone(email) && purpose === 'signin' && !(await db.query("SELECT 1 AS x FROM family_cases WHERE contact_phone = $1 UNION ALL SELECT 1 FROM account_methods WHERE kind = 'phone' AND value = $1 AND removed_at IS NULL LIMIT 1", [email.slice(TEL.length)])).length;
  if (!known) return;
  const [recent] = await db.query("SELECT count(*) FILTER (WHERE asked_by = $3)::int AS here, count(*)::int AS n FROM portal_codes WHERE role = $1 AND email = $2 AND created_at > now() - interval '1 hour'", [role, email, from]);
  const max = Number(process.env.KASPCHEM_RATE_MAX) || 5; if (recent.here >= max || recent.n >= max * 6) return;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const [made] = await db.query("INSERT INTO portal_codes (role, email, code_hash, ticket_hash, asked_by, expires_at) VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' minutes')::interval) RETURNING id", [role, email, hash('code', role, email, code), hash('ticket', ticket), from, String(CODE_MINUTES)]);
  if (purpose !== 'signin') await db.query('INSERT INTO code_purposes (code_id, purpose) VALUES ($1, $2)', [made.id, purpose]);   // a code for the results-only mail never signs anyone in, and a sign-in code never sends results
  if (byPhone(email)) {
    await db.query('UPDATE portal_codes SET used_at = now() WHERE role = $1 AND email = $2 AND used_at IS NULL AND id <> $3', [role, email, made.id]);   // S7: a new code cancels the one before it
    await db.query('INSERT INTO code_holds (code_id) VALUES ($1)', [made.id]);   // P1: held until the replay of its call is confirmed off
    const r = await voice.dial(email.slice(TEL.length), code, { purpose: purpose === 'link' ? 'link' : newNumber ? 'signup' : 'signin', from });
    if (r && r.playback === 'off') await db.query('UPDATE code_holds SET released_at = now(), campaign_id = $2, tries = 1 WHERE code_id = $1', [made.id, r.campaignId ? String(r.campaignId).slice(0, 40) : null]);
    else await db.query('UPDATE code_holds SET campaign_id = $2, tries = 1 WHERE code_id = $1', [made.id, r && r.campaignId ? String(r.campaignId).slice(0, 40) : null]);
    return r;
  }
  try { const ctx = await outbox.context(event); if (ctx.switchOpen) await mailer.send(Object.assign({ to: email }, purpose === 'results' ? messages.resultsCode(code) : messages.loginCode(code)), ctx); } catch (e) { logError('family-code', { code: (e && e.code) || 'mail' }); }
}
async function verifyCode(event, b) {
  const role = roleOf(b.role), email = addressOf(role, b), code = String(b.code || '').replace(/\D/g, '');
  const wrong = () => new HttpError(400, 'bad_code', 'הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.');
  if (!email || code.length !== 6 || typeof b.ticket !== 'string' || b.ticket.length > 60) throw wrong();
  await throttle(ipHash(clientIp(event)), 'verify-ip', (Number(process.env.KASPCHEM_RATE_MAX) || 10) * 3);
  // the attempt is counted in the same statement that reads it, so two tries at once cannot share one
  await spend(role, email, code, b.ticket, 'signin', wrong);
  // a family: the account that holds this way in (007, after a link or a merge), or the one made with this address, or a new one
  const held = role === 'family' ? await methods.accountFor(email) : null;
  const [account] = role === 'provider' ? await db.query("UPDATE portal_accounts SET verified_at = COALESCE(verified_at, now()) WHERE role = 'provider' AND email = $1 AND revoked_at IS NULL RETURNING id", [email])
    : held ? [held] : await db.query("INSERT INTO portal_accounts (role, email, verified_at) VALUES ('family', $1, now()) ON CONFLICT (role, email) DO UPDATE SET verified_at = COALESCE(portal_accounts.verified_at, now()) RETURNING id, revoked_at", [email]);
  if (!account || account.revoked_at) throw wrong();
  if (role === 'family') { await methods.list(account.id); await methods.event(account.id, 'signin', { by: byPhone(email) ? 'phone' : 'email' }); }
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query("INSERT INTO portal_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, now() + ($3 || ' seconds')::interval)", [hash('session', token), account.id, String(SESSION_SECONDS[role])]);
  await db.query('DELETE FROM portal_sessions WHERE expires_at < now()');
  return { ok: true, setCookie: cookie(role, token, SESSION_SECONDS[role]) };
}
// One try of a code of one purpose: counted in the same statement that reads it, compared in constant time, and used once. A code of another purpose is wrong here.
async function spend(role, email, code, ticket, purpose, wrong) {
  await held(role, email, ticket, wrong);
  const [row] = await db.query(`UPDATE portal_codes c SET attempts = attempts + 1 WHERE ticket_hash = $4 AND role = $1 AND email = $2 AND used_at IS NULL AND expires_at > now() AND attempts < $3
    AND COALESCE((SELECT p.purpose FROM code_purposes p WHERE p.code_id = c.id), 'signin') = $5 RETURNING id, code_hash`, [role, email, CODE_TRIES, hash('ticket', ticket), purpose]);
  if (!row || !crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hash('code', role, email, code)))) throw wrong();
  const used = await db.query('UPDATE portal_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [row.id]); if (!used.length) throw wrong();
}
// P1: a code read aloud whose replay is not yet confirmed off is not accepted, and the try is not counted. Each try at it tries the replay switch once more (it never calls again);
// when the third try fails, the code is cancelled and the family asks for a new one, in the same words as a wrong code.
async function held(role, email, ticket, wrong) {
  const [h] = await db.query(`SELECT h.code_id, h.campaign_id, h.tries FROM code_holds h JOIN portal_codes c ON c.id = h.code_id
    WHERE c.ticket_hash = $3 AND c.role = $1 AND c.email = $2 AND c.used_at IS NULL AND c.expires_at > now() AND h.released_at IS NULL`, [role, email, hash('ticket', ticket)]);
  if (!h) return;
  if (await voice.retryPlayback(h.campaign_id)) { await db.query('UPDATE code_holds SET released_at = now(), tries = tries + 1 WHERE code_id = $1', [h.code_id]); return; }
  const [t] = await db.query('UPDATE code_holds SET tries = tries + 1 WHERE code_id = $1 AND released_at IS NULL RETURNING tries', [h.code_id]);
  if (t && t.tries >= voice.TRIES) {
    await db.query('UPDATE portal_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL', [h.code_id]);
    await voice.playbackFailed(h.campaign_id);
    throw wrong();
  }
  throw new HttpError(409, 'code_pending', 'הקוד עדיין לא פעיל. נסו שוב בעוד כמה שניות.');
}
// The results-only path (s-9): the address is proved by a code of its own purpose, with no account and no session. Returns the proved address.
async function proveForResults(event, b) {
  const email = cleanEmail(b.email), code = String(b.code || '').replace(/\D/g, ''), wrong = () => new HttpError(400, 'bad_code', 'הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.');
  if (!email || code.length !== 6 || typeof b.ticket !== 'string' || b.ticket.length > 60) throw wrong();
  await throttle(ipHash(clientIp(event)), 'verify-ip', (Number(process.env.KASPCHEM_RATE_MAX) || 10) * 3);
  await spend('family', email, code, b.ticket, 'results', wrong);
  return email;
}
function readCookie(headers, name) { const m = String(headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(name + '=')); return m ? m.slice(name.length + 1) : null; }
async function session(headers, role) {
  const token = readCookie(headers, COOKIE[role]);
  const [a] = token ? await db.query('SELECT a.id, a.email, a.professional_id, p.name AS provider_name FROM portal_sessions s JOIN portal_accounts a ON a.id = s.account_id LEFT JOIN professionals p ON p.id = a.professional_id WHERE s.token_hash = $1 AND s.expires_at > now() AND a.role = $2 AND a.revoked_at IS NULL', [hash('session', token), role]) : [];
  if (!a) throw new HttpError(401, 'signed_out', 'יש להיכנס מחדש.');
  // the codes proved these addresses: every request sent with any e-mail of the account is theirs to see, and only those (the owner, 15.12.2026; s-17: every e-mail way of the account)
  if (role === 'family') await db.query("INSERT INTO case_links (case_id, account_id) SELECT c.id, $2 FROM family_cases c WHERE lower(c.contact_email) = $1 OR lower(c.contact_email) IN (SELECT value FROM account_methods WHERE account_id = $2 AND kind = 'email' AND removed_at IS NULL) ON CONFLICT DO NOTHING", [byPhone(a.email) ? '' : a.email, a.id]);   // the code proved this address: every request sent with it is theirs to see, and only those (the owner, 15.12.2026)
  return { id: Number(a.id), email: a.email, role, professionalId: a.professional_id == null ? null : Number(a.professional_id), name: a.provider_name };
}
// "sign out everywhere": every session of the account ends at once (s-13, n-a option 6). Saved questionnaires stay.
async function logoutAll(me) { const r = await db.query('DELETE FROM portal_sessions WHERE account_id = $1 RETURNING token_hash', [me.id]); await methods.event(me.id, 'signout_all', {}); return { ok: true, ended: r.length, setCookie: cookie('family', '', 0) }; }
// A way in proved by a code of the purpose "link": a new way being added, or an existing one used to prove again (s-17)
async function proveLink(event, b) {
  const m = methods.methodOf(b), address = methods.asAddress(m), code = String(b.code || '').replace(/\D/g, ''), wrong = () => new HttpError(400, 'bad_code', 'הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.');
  if (code.length !== 6 || typeof b.ticket !== 'string' || b.ticket.length > 60) throw wrong();
  await throttle(ipHash(clientIp(event)), 'verify-ip', (Number(process.env.KASPCHEM_RATE_MAX) || 10) * 3);
  await spend('family', address, code, b.ticket, 'link', wrong);
  return m;
}
async function addMethod(event, me, b) { return methods.add(me, await proveLink(event, b), b); }
async function reauth(event, me, b) {
  const m = await proveLink(event, b), mine = (await methods.list(me.id)).some((w) => w.kind === m.kind && w.value === m.value);
  if (!mine) throw new HttpError(400, 'not_yours', 'הקוד צריך להישלח לדרך כניסה שכבר שייכת לחשבון.');
  await methods.event(me.id, 'signin', { reauth: true }); return { ok: true };
}
async function logout(headers, role) {
  const token = readCookie(headers, COOKIE[roleOf(role)]); if (token) await db.query('DELETE FROM portal_sessions WHERE token_hash = $1', [hash('session', token)]);
  return { ok: true, setCookie: cookie(role, '', 0) };
}

/* ---- the family's area ---- */
const MINE = 'JOIN case_links l ON l.case_id = ci.case_id AND l.account_id = $1';
async function familyHome(me) {
  const items = await db.query(`SELECT ci.request_id, ci.case_id, ci.professional_id, ci.offer_key, ci.title, ci.route, ci.persons, ci.status, ci.status_changed_at, ci.family_update, ci.family_next_action, ci.expected_start_on::text AS expected_start_on, ci.prep, ci.price_shown, c.created_at,
      p.name AS provider, pp.contact_phone AS provider_phone, pp.contact_email AS provider_email,
      ${ITEM_DELIVERY} AS delivery
    FROM case_items ci ${MINE} JOIN family_cases c ON c.id = ci.case_id LEFT JOIN professionals p ON p.id = ci.professional_id LEFT JOIN provider_profiles pp ON pp.professional_id = p.id ORDER BY ci.case_id DESC, ci.request_id`, [me.id]);
  const ids = items.map((x) => Number(x.request_id));
  const news = ids.length ? await db.query("SELECT request_id, actor_role, kind, body, created_at FROM case_item_events WHERE request_id = ANY($1::bigint[]) AND visibility = 'family' ORDER BY id DESC", [ids]) : [];
  const out = [], content = (await offers.loadContent()) || { messages: {} }, said = new Set();
  // the area of each service (its name and picture), for the lists of the personal area: read from the content, never stored again
  const offerOf = (k) => (content.offers || []).find((o) => String(o.key) === String(k)), moduleOf = (id) => (content.modules || []).find((x) => x.id === id);
  for (const it of items) {
    it.provider = offers.labelOf(content, it.professional_id, it.provider);
    const ready = await identity.readiness(it.request_id), open = !flow.CLOSED.includes(it.status), todo = [];
    const none = ready && ready.persons.every((p) => !p.provided), some = ready && !none && ready.persons.filter((p) => !p.provided);
    if (open && none) todo.push('להשלים פרטי זיהוי');
    if (open && ready && ready.persons.some((p) => p.provided && p.authorization !== 'signed')) todo.push('להיכנס לקישור שתקבלו במייל ממערכת Surense (שורנס), ולהשלים את הפרטים והאישורים');
    if (it.family_next_action) todo.push(it.family_next_action);
    const key = it.prep && it.case_id + '|' + it.prep.text, prep = open && it.prep && !said.has(key) ? it.prep : null; if (prep) said.add(key);   // the same instruction for two services of one case is said once
    // "new" with a provider means the message left; it never claims that the provider has it
    const label = flow.familyLabel(it.status, it.route, it.delivery);
    const of = offerOf(it.offer_key), mod = of && moduleOf(of.module);
    out.push({ id: Number(it.request_id), case: Number(it.case_id), created_at: it.created_at, title: it.title, icon: of ? of.icon : null, area: mod ? { id: mod.id, name: mod.name, icon: mod.icon } : null, persons: it.persons.map((p) => messages.PERSON_FAMILY[p]), provider: it.provider, phone: it.provider_phone, email: it.provider_email, internal: it.route === 'internal',
      status: it.status, label, updated_at: it.status_changed_at, update: it.family_update, expected_start_on: it.expected_start_on, todo, prep, price: it.price_shown,
      identity: ready ? { advice: open && some && some.length ? 'מומלץ להשלים גם את פרטי ' + messages.PERSON_FAMILY[some[0].person] + ', כדי שאפשר יהיה לבדוק את כל מה שיש למשפחה.' : null, persons: ready.persons.map((p) => ({ person: p.person, label: messages.PERSON_FAMILY[p.person], provided: p.provided, signed: p.authorization === 'signed' })) } : null, open,
      news: news.filter((n) => Number(n.request_id) === Number(it.request_id)).map((n) => ({ who: n.actor_role === 'family' ? 'אתם' : n.actor_role === 'provider' ? it.provider : 'כספכם', body: n.body, at: n.created_at })) });
  }
  const phone = byPhone(me.email), own = phone ? me.email.slice(TEL.length) : me.email;
  const waiting = await db.query('SELECT c.id, c.created_at FROM family_cases c WHERE ' + (phone ? 'c.contact_phone' : 'lower(c.contact_email)') + ' = $1 AND NOT EXISTS (SELECT 1 FROM case_links l WHERE l.case_id = c.id AND l.account_id = $2) ORDER BY c.id DESC LIMIT 20', [own, me.id]);
  // the requests of this account (what the family itself typed and was shown): the name for the greeting, the details of the latest one, the areas of each certificate
  const cases = await db.query('SELECT c.id, c.created_at, c.entry, c.areas, c.contact_name, c.contact_phone, c.contact_email FROM family_cases c JOIN case_links l ON l.case_id = c.id AND l.account_id = $1 ORDER BY c.id DESC LIMIT 50', [me.id]);
  const last = cases[0];
  return { who: own, by: phone ? 'phone' : 'email', name: last ? last.contact_name : null, details: last ? { case: Number(last.id), name: last.contact_name, phone: last.contact_phone, email: last.contact_email } : null,
    cases: cases.map((c) => ({ case: Number(c.id), created_at: c.created_at, entry: c.entry, areas: (c.areas || []).map((a) => ({ id: a.id, name: a.name, icon: a.icon })), services: out.filter((x) => x.case === Number(c.id)).length })), items: out, unlinked: waiting.map((c) => ({ case: Number(c.id), created_at: c.created_at })), identityConsent: content.messages.identityConsent, identityVersion: identity.CONSENT };
}
// Who came by e-mail needs nothing more: the code proved the address, and the requests sent with it are linked when the area opens. Who came by phone (not offered until a calling service is connected) gives the e-mail of THAT case once.
async function link(me, b) {
  await throttle(hash('link', String(me.id)).slice(0, 32), 'family-link', 6);
  const phone = byPhone(me.email); if (!phone) throw new HttpError(400, 'not_needed', 'הפניות שנשלחו עם הדוא״ל שלכם כבר מוצגות.');
  const own = me.email.slice(TEL.length), other = cleanEmail(b.email), match = 'c.contact_phone = $3 AND lower(c.contact_email) = $4';
  const rows = other ? await db.query('INSERT INTO case_links (case_id, account_id) SELECT c.id, $2 FROM family_cases c WHERE c.id = $1 AND ' + match + ' ON CONFLICT DO NOTHING RETURNING case_id', [idOf(b.case), me.id, own, other]) : [];
  if (!rows.length) throw new HttpError(400, 'no_match', 'הכתובת אינה תואמת לפנייה הזו.');
  return { ok: true };
}
async function mine(me, requestId) {
  const [it] = await db.query(`SELECT ci.* FROM case_items ci ${MINE} WHERE ci.request_id = $2`, [me.id, idOf(requestId)]);
  if (!it) throw new HttpError(404, 'not_found'); return it;
}
async function familyIdentity(me, b) {
  const it = await mine(me, b.item), ready = await identity.readiness(it.request_id);
  if (!ready || flow.CLOSED.includes(it.status)) throw new HttpError(404, 'not_found');
  if (b.consent !== identity.CONSENT) throw new HttpError(400, 'identity_consent_required', 'כדי להעביר את פרטי הזיהוי יש לאשר את תיבת הסימון.');
  const list = identity.parse(b.persons, ready.persons.filter((p) => !p.provided).map((p) => p.person)); if (!list.length) throw new HttpError(400, 'nothing_to_save');
  await identity.save(it.request_id, list);
  await flow.addEvent(it.request_id, 'family', 'family', 'identity', 'פרטי זיהוי הושלמו.', 'internal');
  return { ok: true };
}
async function familyCertificate(me, caseId) {
  const [c] = await db.query('SELECT c.areas FROM family_cases c JOIN case_links l ON l.case_id = c.id AND l.account_id = $1 WHERE c.id = $2', [me.id, idOf(caseId)]);
  if (!c || !(c.areas || []).length) throw new HttpError(404, 'not_found');
  await throttle(hash('cert', String(me.id)).slice(0, 32), 'family-cert', 20);   // a picture is built for each download
  const made = require('./certificate').make(c.areas); if (!made) throw new HttpError(404, 'not_found', 'אי אפשר להפיק את התעודה הזו כרגע.');
  return { pdf: made.pdf.toString('base64'), png: made.png.toString('base64') };
}
async function familyHelp(me, b) {
  const it = await mine(me, b.item), t = flow.words(b.text, 'במה אפשר לעזור', 3); if (!t) throw new HttpError(400, 'bad_text', 'נא לכתוב במה אפשר לעזור.');
  await throttle(hash('help', String(me.id)).slice(0, 32), 'family-help', 6);
  await flow.addEvent(it.request_id, 'family', 'family', 'help', t, 'family');
  return { ok: true };
}

/* ---- the provider's area ---- */
const THEIRS = "ci.professional_id = $1 AND ci.route = 'provider' AND " + NOT_HELD;   // a suspected duplicate is not the provider's until an administrator releases it (migration 005)
// The figures a provider sees about themselves (and the administration about everyone). Raw figures only: there is no score, because no formula was decided.
const LATER = "COALESCE((ci.flags->>'later')::boolean, false)";   // the family asked to be reminded another time: kept apart, never late
const FIGURES = `SELECT ci.professional_id, count(*) FILTER (WHERE ci.status = 'new' AND NOT ${LATER})::int AS fresh, count(*) FILTER (WHERE ci.status NOT IN ('completed','not_relevant','cancelled'))::int AS open, count(*) FILTER (WHERE ci.status = 'completed')::int AS completed,
    count(*) FILTER (WHERE ci.status IN ('not_relevant','cancelled'))::int AS closed_other, count(*) FILTER (WHERE (ci.status = 'new' AND NOT ${LATER} AND ci.first_acknowledged_at IS NULL AND o.state = 'sent' AND o.sent_at <= now() - interval '24 hours') OR (ci.status = 'not_started' AND ci.expected_start_on < CURRENT_DATE))::int AS overdue,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ci.first_acknowledged_at - o.sent_at) / 3600.0) FILTER (WHERE ci.first_acknowledged_at IS NOT NULL AND o.sent_at IS NOT NULL) AS median_hours
  FROM case_items ci LEFT JOIN case_outbox o ON o.dedupe_key = ${ITEM_KEY} WHERE ci.route = 'provider' AND ${NOT_HELD} AND ${testMarks.NOT_TEST('ci.request_id')}`;   // a test request is no part of a provider's figures
const figure = (r) => ({ fresh: r ? r.fresh : 0, open: r ? r.open : 0, completed: r ? r.completed : 0, closed_other: r ? r.closed_other : 0, overdue: r ? r.overdue : 0, median_hours: r && r.median_hours != null ? Math.round(Number(r.median_hours) * 10) / 10 : null });
async function providerHome(me) {
  const items = await db.query(`SELECT ci.request_id, ci.case_id, ci.title, ci.status, ci.status_changed_at, ${LATER} AS later, c.contact_name AS name, ${ITEM_SENT_AT} AS received_at
    FROM case_items ci JOIN family_cases c ON c.id = ci.case_id WHERE ${THEIRS} ORDER BY ci.request_id DESC LIMIT 500`, [me.professionalId]);
  const [f] = await db.query(FIGURES + ' AND ci.professional_id = $1 GROUP BY ci.professional_id', [me.professionalId]);
  return { name: me.name, email: me.email, items: items.map((x) => ({ id: Number(x.request_id), case: Number(x.case_id), title: x.title, status: x.status, label: flow.STAFF[x.status], later: x.later && x.status === 'new', name: x.name, received_at: x.received_at, updated_at: x.status_changed_at })), figures: figure(f), labels: flow.STAFF };
}
const CREDIT = { yes: 'כן, חזרו תשלומים בשנתיים האחרונות', no: 'לא חזרו תשלומים בשנתיים האחרונות', unk: 'המשפחה לא זוכרת' };   // only here, in the area of the adviser himself: never in an e-mail
async function theirs(me, requestId) {
  const [it] = await db.query(`SELECT ci.*, ci.expected_start_on::text AS start_on, c.contact_name, c.contact_phone, c.contact_email FROM case_items ci JOIN family_cases c ON c.id = ci.case_id WHERE ${THEIRS} AND ci.request_id = $2`, [me.professionalId, idOf(requestId)]);
  if (!it) throw new HttpError(404, 'not_found'); return it;
}
async function providerItem(me, requestId) {
  const it = await theirs(me, requestId), ready = await identity.readiness(it.request_id);
  // the identity details, on opening: only for the agency of this request (theirs), decrypted here, and every opening that shows them is recorded as a view
  const shown = ready ? await identity.values(it.request_id) : [];
  if (shown.length) await flow.addEvent(it.request_id, me.email, 'provider', 'identity', 'פרטי הזיהוי הוצגו לנותן השירות.', 'internal');
  const events = await db.query("SELECT actor_role, actor, kind, old_status, new_status, reason, body, visibility, created_at FROM case_item_events WHERE request_id = $1 AND ((visibility = 'family' AND kind <> 'help') OR (actor_role = 'provider' AND actor = $2)) ORDER BY id DESC", [it.request_id, me.email]);   // never the administration's internal notes
  const others = await db.query(`SELECT ci.request_id, ci.title, ci.status FROM case_items ci WHERE ${THEIRS} AND ci.case_id = $2 AND ci.request_id <> $3 ORDER BY ci.request_id`, [me.professionalId, it.case_id, it.request_id]);
  return { item: { id: Number(it.request_id), case: Number(it.case_id), title: it.title, persons: it.persons.map((p) => messages.PERSON[p]), subtypes: it.subtypes.map((s) => s.label), facts: it.shared_facts, later: !!it.flags.later, returns: it.flags.credit ? CREDIT[it.flags.credit] || null : null, price: it.price_shown, status: it.status, label: flow.STAFF[it.status],
    next: flow.NEXT[it.status].map((s) => [s, flow.STAFF[s]]), start_on: it.start_on, next_action: it.family_next_action, update: it.family_update, contact: { name: it.contact_name, phone: it.contact_phone, email: it.contact_email } },
  identity: ready ? { kind: ready.kind, qualified: ready.qualified, persons: ready.persons.map((p) => Object.assign(p, { label: messages.PERSON[p.person] })), values: shown.map((x) => Object.assign(x, { label: messages.PERSON[x.person] })) } : null,
  siblings: others.map((x) => ({ id: Number(x.request_id), title: x.title, label: flow.STAFF[x.status] })),
  events: events.map((e) => ({ who: e.actor_role === 'provider' ? 'אתם' : e.actor_role === 'family' ? 'המשפחה' : 'כספכם', kind: e.kind, from: flow.STAFF[e.old_status], to: flow.STAFF[e.new_status], reason: e.reason, body: e.body, family: e.visibility === 'family', at: e.created_at })) };
}
async function providerStatus(me, requestId, b) {
  await theirs(me, requestId);
  const ids = Array.isArray(b.also) ? [idOf(requestId)].concat(b.also.map(idOf)) : [idOf(requestId)];
  if (ids.length > 20) throw new HttpError(400, 'too_many');
  const who = { email: me.email, role: 'provider', professionalId: me.professionalId };
  for (const id of ids) await flow.change(id, who, b, true);   // all of them theirs and all of them possible, or nothing is changed
  for (const id of ids) await flow.change(id, who, b);
  return { ok: true };
}
async function providerAuthorization(me, requestId, b) {
  const it = await theirs(me, requestId); if (!['link_sent', 'signed'].includes(b.state)) throw new HttpError(400, 'bad_state');
  // only for a person whose details were given (18.12): never "both" when one of the couple gave nothing
  const rows = await db.query('UPDATE item_identity SET authorization_state = $3, authorization_at = now() WHERE request_id = $1 AND person = $2 AND (payload IS NOT NULL OR handed_over_at IS NOT NULL) RETURNING person', [it.request_id, String(b.person || ''), b.state]);
  if (!rows.length) throw new HttpError(400, 'no_details', 'לאדם הזה לא נמסרו פרטי זיהוי, ולכן אין לו הרשאה לרשום.');
  await flow.acknowledge(it.request_id); await flow.addEvent(it.request_id, me.email, 'provider', 'identity', b.state === 'signed' ? 'ההרשאה נחתמה (' + messages.PERSON[b.person] + ').' : 'קישור ההרשאה נשלח (' + messages.PERSON[b.person] + ').', 'internal');
  return { ok: true };
}

module.exports = { requestCode, verifyCode, proveForResults, addMethod, reauth, session, logout, logoutAll, familyHome, link, familyIdentity, familyHelp, familyCertificate, providerHome, providerItem, providerStatus, providerAuthorization, FIGURES, figure };

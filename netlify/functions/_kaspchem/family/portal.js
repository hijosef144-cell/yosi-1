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
const messages = require('./messages');
const identity = require('./identity');
const flow = require('./flow');
const voice = require('./voice');
const { throttle, ipHash } = require('./submit');
const { clientIp } = require('../http');

const COOKIE = { family: '__Host-kc_family', provider: '__Host-kc_provider' }, SESSION_SECONDS = { family: 2 * 3600, provider: 12 * 3600 }, CODE_MINUTES = 10, CODE_TRIES = 5;
const salt = () => process.env.KASPCHEM_HASH_SALT || 'dev-salt';
const hash = (...p) => crypto.createHash('sha256').update([salt()].concat(p).join('|')).digest('hex');
const roleOf = (v) => { if (v !== 'family' && v !== 'provider') throw new HttpError(400, 'bad_role'); return v; };
const cookie = (role, value, seconds) => COOKIE[role] + '=' + value + '; Path=/; Max-Age=' + seconds + '; HttpOnly; Secure; SameSite=Strict';
const idOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new HttpError(404, 'not_found'); return n; };

/* ---- entering ---- */
// The answer is always the same, so nobody learns from it who has a case or who is a provider.
// It also arrives after the same time: what differs (is the address known, how long the mail takes) happens behind it.
const asked = (ticket, call) => ({ ok: true, ticket, message: call ? 'אם המספר רשום אצלנו, תקבלו אליו עכשיו שיחה שמקריאה את הקוד. הקוד תקף לעשר דקות.' : 'אם הכתובת רשומה אצלנו, נשלח אליה קוד כניסה. הקוד תקף לעשר דקות.' });
// The address a code goes to: an e-mail, or (families only) a phone number, kept as tel:05…
const TEL = 'tel:', byPhone = (a) => String(a).startsWith(TEL);
function addressOf(role, b) {
  if (b.way !== 'voice') return cleanEmail(b.email);
  if (role !== 'family') throw new HttpError(400, 'bad_role');
  const p = normalizePhone(b.phone); return p ? TEL + p : null;
}
const ANSWER_MS = () => Number(process.env.KASPCHEM_CODE_ANSWER_MS) || 700;
async function requestCode(event, b, later) {
  const role = roleOf(b.role), email = addressOf(role, b), call = b.way === 'voice';
  if (call && !(await voice.ready(event))) throw new HttpError(409, 'voice_not_ready', 'הכניסה בשיחת טלפון עדיין לא פעילה. אפשר לקבל קוד בדוא״ל.');
  if (!email) throw call ? new HttpError(400, 'bad_phone', 'נא להזין מספר טלפון תקין') : new HttpError(400, 'bad_email', 'נא להזין כתובת דוא״ל תקינה');
  await throttle(ipHash(clientIp(event)), 'code-ip', Number(process.env.KASPCHEM_RATE_MAX) || 10);
  const ticket = crypto.randomBytes(18).toString('base64url');
  const work = sendCode(event, role, email, ticket).catch((e) => logError('family-code', { code: (e && e.code) || 'failed' }));
  if (later) later(work);   // the platform finishes it after the answer (kaspchem-family.mjs)
  await Promise.all([new Promise((r) => setTimeout(r, ANSWER_MS())), later ? null : work]);
  return asked(ticket, call);
}
// The code works only together with the ticket of the window that asked: whoever merely knows an address can neither guess at someone else's code nor use up its tries.
async function sendCode(event, role, email, ticket) {
  const from = ipHash(clientIp(event));
  const [known] = role === 'provider' ? await db.query("SELECT 1 AS x FROM portal_accounts WHERE role = 'provider' AND email = $1 AND revoked_at IS NULL", [email]) : byPhone(email) ? await db.query('SELECT 1 AS x FROM family_cases WHERE contact_phone = $1 LIMIT 1', [email.slice(TEL.length)]) : await db.query('SELECT 1 AS x FROM family_cases WHERE lower(contact_email) = $1 LIMIT 1', [email]);
  if (!known) return;
  const [recent] = await db.query("SELECT count(*) FILTER (WHERE asked_by = $3)::int AS here, count(*)::int AS n FROM portal_codes WHERE role = $1 AND email = $2 AND created_at > now() - interval '1 hour'", [role, email, from]);
  const max = Number(process.env.KASPCHEM_RATE_MAX) || 5; if (recent.here >= max || recent.n >= max * 6) return;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await db.query("INSERT INTO portal_codes (role, email, code_hash, ticket_hash, asked_by, expires_at) VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' minutes')::interval)", [role, email, hash('code', role, email, code), hash('ticket', ticket), from, String(CODE_MINUTES)]);
  if (byPhone(email)) return voice.dial(email.slice(TEL.length), code);
  try { const ctx = await outbox.context(event); if (ctx.switchOpen) await mailer.send(Object.assign({ to: email }, messages.loginCode(code)), ctx); } catch (e) { logError('family-code', { code: (e && e.code) || 'mail' }); }
}
async function verifyCode(event, b) {
  const role = roleOf(b.role), email = addressOf(role, b), code = String(b.code || '').replace(/\D/g, '');
  const wrong = () => new HttpError(400, 'bad_code', 'הקוד שגוי או שפג תוקפו. אפשר לבקש קוד חדש.');
  if (!email || code.length !== 6 || typeof b.ticket !== 'string' || b.ticket.length > 60) throw wrong();
  await throttle(ipHash(clientIp(event)), 'verify-ip', (Number(process.env.KASPCHEM_RATE_MAX) || 10) * 3);
  // the attempt is counted in the same statement that reads it, so two tries at once cannot share one
  const [row] = await db.query('UPDATE portal_codes SET attempts = attempts + 1 WHERE ticket_hash = $4 AND role = $1 AND email = $2 AND used_at IS NULL AND expires_at > now() AND attempts < $3 RETURNING id, code_hash', [role, email, CODE_TRIES, hash('ticket', b.ticket)]);
  if (!row || !crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hash('code', role, email, code)))) throw wrong();
  const used = await db.query('UPDATE portal_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [row.id]); if (!used.length) throw wrong();
  const [account] = role === 'provider' ? await db.query("UPDATE portal_accounts SET verified_at = COALESCE(verified_at, now()) WHERE role = 'provider' AND email = $1 AND revoked_at IS NULL RETURNING id", [email])
    : await db.query("INSERT INTO portal_accounts (role, email, verified_at) VALUES ('family', $1, now()) ON CONFLICT (role, email) DO UPDATE SET verified_at = COALESCE(portal_accounts.verified_at, now()) RETURNING id, revoked_at", [email]);
  if (!account || account.revoked_at) throw wrong();
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query("INSERT INTO portal_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, now() + ($3 || ' seconds')::interval)", [hash('session', token), account.id, String(SESSION_SECONDS[role])]);
  await db.query('DELETE FROM portal_sessions WHERE expires_at < now()');
  return { ok: true, setCookie: cookie(role, token, SESSION_SECONDS[role]) };
}
function readCookie(headers, name) { const m = String(headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(name + '=')); return m ? m.slice(name.length + 1) : null; }
async function session(headers, role) {
  const token = readCookie(headers, COOKIE[role]);
  const [a] = token ? await db.query('SELECT a.id, a.email, a.professional_id, p.name AS provider_name FROM portal_sessions s JOIN portal_accounts a ON a.id = s.account_id LEFT JOIN professionals p ON p.id = a.professional_id WHERE s.token_hash = $1 AND s.expires_at > now() AND a.role = $2 AND a.revoked_at IS NULL', [hash('session', token), role]) : [];
  if (!a) throw new HttpError(401, 'signed_out', 'יש להיכנס מחדש.');
  return { id: Number(a.id), email: a.email, role, professionalId: a.professional_id == null ? null : Number(a.professional_id), name: a.provider_name };
}
async function logout(headers, role) {
  const token = readCookie(headers, COOKIE[roleOf(role)]); if (token) await db.query('DELETE FROM portal_sessions WHERE token_hash = $1', [hash('session', token)]);
  return { ok: true, setCookie: cookie(role, '', 0) };
}

/* ---- the family's area ---- */
const MINE = 'JOIN case_links l ON l.case_id = ci.case_id AND l.account_id = $1';
async function familyHome(me) {
  const items = await db.query(`SELECT ci.request_id, ci.case_id, ci.professional_id, ci.title, ci.route, ci.persons, ci.status, ci.status_changed_at, ci.family_update, ci.family_next_action, ci.expected_start_on::text AS expected_start_on, ci.prep, ci.price_shown, c.created_at,
      p.name AS provider, pp.contact_phone AS provider_phone, pp.contact_email AS provider_email,
      (SELECT o.state FROM case_outbox o WHERE o.kind = 'provider_referral' AND o.case_id = ci.case_id AND o.professional_id = ci.professional_id) AS delivery
    FROM case_items ci ${MINE} JOIN family_cases c ON c.id = ci.case_id LEFT JOIN professionals p ON p.id = ci.professional_id LEFT JOIN provider_profiles pp ON pp.professional_id = p.id ORDER BY ci.case_id DESC, ci.request_id`, [me.id]);
  const ids = items.map((x) => Number(x.request_id));
  const news = ids.length ? await db.query("SELECT request_id, actor_role, kind, body, created_at FROM case_item_events WHERE request_id = ANY($1::bigint[]) AND visibility = 'family' ORDER BY id DESC", [ids]) : [];
  const out = [], content = (await offers.loadContent()) || { messages: {} }, said = new Set();
  for (const it of items) {
    it.provider = offers.labelOf(content, it.professional_id, it.provider);
    const ready = await identity.readiness(it.request_id), open = !flow.CLOSED.includes(it.status), todo = [];
    const none = ready && ready.persons.every((p) => !p.provided), some = ready && !none && ready.persons.filter((p) => !p.provided);
    if (open && none) todo.push('להשלים פרטי זיהוי');
    if (open && ready && ready.persons.some((p) => p.provided && p.authorization !== 'signed')) todo.push('להיכנס לקישור שתקבלו במייל ממערכת Surense (שורנס), ולהשלים את הפרטים והאישורים');
    if (it.family_next_action) todo.push(it.family_next_action);
    const key = it.prep && it.case_id + '|' + it.prep.text, prep = open && it.prep && !said.has(key) ? it.prep : null; if (prep) said.add(key);   // the same instruction for two services of one case is said once
    // "new" with a provider means the message left; it never claims that the provider has it
    const label = it.status !== 'new' ? flow.LABELS[it.status] : it.route === 'internal' ? 'התקבלה בכספכם. נחזור אליכם' : it.delivery === 'sent' ? 'הפנייה נשלחה לנותן השירות' : 'הפנייה נשמרה. נטפל בהעברה לנותן השירות';
    out.push({ id: Number(it.request_id), case: Number(it.case_id), created_at: it.created_at, title: it.title, persons: it.persons.map((p) => messages.PERSON_FAMILY[p]), provider: it.provider, phone: it.provider_phone, email: it.provider_email, internal: it.route === 'internal',
      status: it.status, label, updated_at: it.status_changed_at, update: it.family_update, expected_start_on: it.expected_start_on, todo, prep, price: it.price_shown == null ? null : Number(it.price_shown),
      identity: ready ? { advice: open && some && some.length ? 'מומלץ להשלים גם את פרטי ' + messages.PERSON_FAMILY[some[0].person] + ', כדי שאפשר יהיה לבדוק את כל מה שיש למשפחה.' : null, persons: ready.persons.map((p) => ({ person: p.person, label: messages.PERSON_FAMILY[p.person], provided: p.provided, signed: p.authorization === 'signed' })) } : null, open,
      news: news.filter((n) => Number(n.request_id) === Number(it.request_id)).map((n) => ({ who: n.actor_role === 'family' ? 'אתם' : n.actor_role === 'provider' ? it.provider : 'כספכם', body: n.body, at: n.created_at })) });
  }
  const phone = byPhone(me.email), own = phone ? me.email.slice(TEL.length) : me.email;
  const waiting = await db.query('SELECT c.id, c.created_at FROM family_cases c WHERE ' + (phone ? 'c.contact_phone' : 'lower(c.contact_email)') + ' = $1 AND NOT EXISTS (SELECT 1 FROM case_links l WHERE l.case_id = c.id AND l.account_id = $2) ORDER BY c.id DESC LIMIT 20', [own, me.id]);
  return { who: own, by: phone ? 'phone' : 'email', items: out, unlinked: waiting.map((c) => ({ case: Number(c.id), created_at: c.created_at })), identityConsent: content.messages.identityConsent, identityVersion: identity.CONSENT };
}
// A proven address is not enough (it may have been typed by mistake in someone else's case): the other detail of THAT case is asked once. Who came by e-mail gives the end of the phone number; who came by phone gives the e-mail.
async function link(me, b) {
  await throttle(hash('link', String(me.id)).slice(0, 32), 'family-link', 6);
  const phone = byPhone(me.email), own = phone ? me.email.slice(TEL.length) : me.email, other = phone ? cleanEmail(b.email) : String(b.last4 || '').replace(/\D/g, '');
  const match = phone ? 'c.contact_phone = $3 AND lower(c.contact_email) = $4' : 'lower(c.contact_email) = $3 AND right(c.contact_phone, 4) = $4';
  const rows = other && (phone || other.length === 4) ? await db.query('INSERT INTO case_links (case_id, account_id) SELECT c.id, $2 FROM family_cases c WHERE c.id = $1 AND ' + match + ' ON CONFLICT DO NOTHING RETURNING case_id', [idOf(b.case), me.id, own, other]) : [];
  if (!rows.length) throw new HttpError(400, 'no_match', phone ? 'הכתובת אינה תואמת לפנייה הזו.' : 'הספרות אינן תואמות לפנייה הזו.');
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
async function familyHelp(me, b) {
  const it = await mine(me, b.item), t = flow.words(b.text, 'במה אפשר לעזור', 3); if (!t) throw new HttpError(400, 'bad_text', 'נא לכתוב במה אפשר לעזור.');
  await throttle(hash('help', String(me.id)).slice(0, 32), 'family-help', 6);
  await flow.addEvent(it.request_id, 'family', 'family', 'help', t, 'family');
  return { ok: true };
}

/* ---- the provider's area ---- */
const THEIRS = "ci.professional_id = $1 AND ci.route = 'provider'";
// The figures a provider sees about themselves (and the administration about everyone). Raw figures only: there is no score, because no formula was decided.
const LATER = "COALESCE((ci.flags->>'later')::boolean, false)";   // the family asked to be reminded another time: kept apart, never late
const FIGURES = `SELECT ci.professional_id, count(*) FILTER (WHERE ci.status = 'new' AND NOT ${LATER})::int AS fresh, count(*) FILTER (WHERE ci.status NOT IN ('completed','not_relevant','cancelled'))::int AS open, count(*) FILTER (WHERE ci.status = 'completed')::int AS completed,
    count(*) FILTER (WHERE ci.status IN ('not_relevant','cancelled'))::int AS closed_other, count(*) FILTER (WHERE (ci.status = 'new' AND NOT ${LATER} AND ci.first_acknowledged_at IS NULL AND o.state = 'sent' AND o.sent_at <= now() - interval '24 hours') OR (ci.status = 'not_started' AND ci.expected_start_on < CURRENT_DATE))::int AS overdue,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ci.first_acknowledged_at - o.sent_at) / 3600.0) FILTER (WHERE ci.first_acknowledged_at IS NOT NULL AND o.sent_at IS NOT NULL) AS median_hours
  FROM case_items ci LEFT JOIN case_outbox o ON o.kind = 'provider_referral' AND o.case_id = ci.case_id AND o.professional_id = ci.professional_id WHERE ci.route = 'provider'`;
const figure = (r) => ({ fresh: r ? r.fresh : 0, open: r ? r.open : 0, completed: r ? r.completed : 0, closed_other: r ? r.closed_other : 0, overdue: r ? r.overdue : 0, median_hours: r && r.median_hours != null ? Math.round(Number(r.median_hours) * 10) / 10 : null });
async function providerHome(me) {
  await identity.purgeDue();
  const items = await db.query(`SELECT ci.request_id, ci.case_id, ci.title, ci.status, ci.status_changed_at, ${LATER} AS later, c.contact_name AS name, (SELECT o.sent_at FROM case_outbox o WHERE o.kind = 'provider_referral' AND o.case_id = ci.case_id AND o.professional_id = ci.professional_id) AS received_at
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
  const events = await db.query("SELECT actor_role, actor, kind, old_status, new_status, reason, body, visibility, created_at FROM case_item_events WHERE request_id = $1 AND ((visibility = 'family' AND kind <> 'help') OR (actor_role = 'provider' AND actor = $2)) ORDER BY id DESC", [it.request_id, me.email]);   // never the administration's internal notes
  const others = await db.query(`SELECT ci.request_id, ci.title, ci.status FROM case_items ci WHERE ${THEIRS} AND ci.case_id = $2 AND ci.request_id <> $3 ORDER BY ci.request_id`, [me.professionalId, it.case_id, it.request_id]);
  return { item: { id: Number(it.request_id), case: Number(it.case_id), title: it.title, persons: it.persons.map((p) => messages.PERSON[p]), subtypes: it.subtypes.map((s) => s.label), facts: it.shared_facts, later: !!it.flags.later, returns: it.flags.credit ? CREDIT[it.flags.credit] || null : null, price: it.price_shown == null ? null : Number(it.price_shown), status: it.status, label: flow.STAFF[it.status],
    next: flow.NEXT[it.status].map((s) => [s, flow.STAFF[s]]), start_on: it.start_on, next_action: it.family_next_action, update: it.family_update, contact: { name: it.contact_name, phone: it.contact_phone, email: it.contact_email } },
  identity: ready ? { qualified: ready.qualified, persons: ready.persons.map((p) => Object.assign(p, { label: messages.PERSON[p.person] })) } : null,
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
// The identity details themselves: one explicit request, only for the assigned agency, recorded without the values.
async function providerIdentity(me, requestId) {
  const it = await theirs(me, requestId);
  const rows = await db.query('SELECT person, payload, provided_at FROM item_identity WHERE request_id = $1 AND payload IS NOT NULL AND purge_after > now() ORDER BY person', [it.request_id]);
  if (!rows.length) throw new HttpError(404, 'nothing_here', 'אין כאן פרטי זיהוי להצגה.');
  await flow.acknowledge(it.request_id); await flow.addEvent(it.request_id, me.email, 'provider', 'identity', 'פרטי הזיהוי הוצגו לנותן השירות.', 'internal');
  return { persons: rows.map((r) => Object.assign({ person: r.person, at: new Date(r.provided_at).toISOString(), label: messages.PERSON[r.person] }, identity.open(String(it.request_id), r.person, r.payload))) };
}
async function providerIdentityDone(me, requestId, b) {   // only what was on the screen: details that arrived since stay
  const it = await theirs(me, requestId);
  const rows = [];
  for (const s of Array.isArray(b.seen) ? b.seen.slice(0, 2) : []) rows.push(...await db.query("UPDATE item_identity SET payload = NULL, handed_over_at = now(), purged_at = now() WHERE request_id = $1 AND person = $2 AND payload IS NOT NULL AND date_trunc('milliseconds', provided_at) = $3::timestamptz RETURNING person", [it.request_id, String(s.person), String(s.at)]));
  if (!rows.length) throw new HttpError(409, 'nothing_here', 'אין כאן פרטי זיהוי.');
  await flow.addEvent(it.request_id, me.email, 'provider', 'identity', 'נותן השירות אישר שקלט את פרטי הזיהוי, והם נמחקו מכספכם.', 'internal');
  return { ok: true };
}
async function providerAuthorization(me, requestId, b) {
  const it = await theirs(me, requestId); if (!['link_sent', 'signed'].includes(b.state)) throw new HttpError(400, 'bad_state');
  const rows = await db.query('UPDATE item_identity SET authorization_state = $3, authorization_at = now() WHERE request_id = $1 AND person = $2 RETURNING person', [it.request_id, String(b.person || ''), b.state]);
  if (!rows.length) throw new HttpError(404, 'not_found');
  await flow.acknowledge(it.request_id); await flow.addEvent(it.request_id, me.email, 'provider', 'identity', b.state === 'signed' ? 'ההרשאה נחתמה (' + messages.PERSON[b.person] + ').' : 'קישור ההרשאה נשלח (' + messages.PERSON[b.person] + ').', 'internal');
  return { ok: true };
}

module.exports = { requestCode, verifyCode, session, logout, familyHome, link, familyIdentity, familyHelp, providerHome, providerItem, providerStatus, providerIdentity, providerIdentityDone, providerAuthorization, FIGURES, figure };

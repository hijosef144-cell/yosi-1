'use strict';
// A family's submission: one case, one service item per chosen offer (each an ordinary treatment request underneath), one message per provider and one summary to the family.
// Everything is recomputed here from the stored content: what the browser claims about findings, providers or prices is not read at all. An offer that cannot be given any more refuses the whole submission before anything is stored.
const crypto = require('crypto');
const db = require('../db');
const { HttpError, clientIp, logError } = require('../http');
const { normalizePhone, cleanText, cleanEmail } = require('../validate');
const referral = require('../referral');
const emailCheck = require('../email-check');
const contactNote = require('../contact-note');
const { opsAlert } = require('../ops-alert');
const F = require('../../../../kaspchem/assets/family-engine.js');
const offers = require('./offers');
const outbox = require('./outbox');
const identity = require('./identity');
const { PERSON } = require('./messages');

const CONSENT_VERSION = referral.MULTI_CONSENT_VERSION;   // the one box the lawyer approved for several services, word for word
const CONSENT_WITH_ID = CONSENT_VERSION + '+identity-draft-2';   // the same box with one more clause, shown only when identity details are handed over (the owner, 14.12: one box, not two). DRAFT: the clause needs a lawyer before the route is opened
const HOURLY = 'private.family_hourly_limit';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_PER_HOUR = () => Number(process.env.KASPCHEM_RATE_MAX) || 5;
const ipHash = (ip) => crypto.createHash('sha256').update((process.env.KASPCHEM_HASH_SALT || 'dev-salt') + '|' + ip).digest('hex').slice(0, 32);

function viewOf(content, b, available) {
  if (!['family', 'quick', 'focus'].includes(b.entry) || (content.entries[b.entry] || {}).off) throw new HttpError(400, 'bad_entry');
  const v = { available, modules: null, questions: b.entry === 'quick' ? content.entries.quick.questions : null };
  if (b.entry === 'focus') {
    const ok = content.modules.map((m) => m.id).filter((m) => m !== 'profile');
    if (!Array.isArray(b.areas) || !b.areas.length || !b.areas.every((a) => ok.includes(a))) throw new HttpError(400, 'bad_entry');
    v.modules = b.areas;
  }
  return v;
}
const tooMany = () => new HttpError(429, 'rate_limited', 'בוצעו יותר מדי ניסיונות. נסו שוב מאוחר יותר.');
async function used(hash, bucket) { const [r] = await db.query("SELECT count(*)::int AS n FROM rate_limits WHERE bucket = $1 AND ($2::text IS NULL OR ip_hash = $2) AND hit_at > now() - interval '1 hour'", [bucket, hash]); return r.n; }
const count = (hash, bucket) => db.query('INSERT INTO rate_limits (bucket, ip_hash) VALUES ($1, $2)', [bucket, hash]);
async function throttle(hash, bucket, max) { if ((await used(hash, bucket)) >= max) throw tooMany(); await count(hash, bucket); }
// How many cases one address may open in an hour. A stand is one address for many families, so the owner can raise it for the day of an event (private.family_hourly_limit, 1 to 300): a page saying "I am the stand" is not believed.
async function hourly() { const v = Number((await offers.settings([HOURLY]))[HOURLY]); return Number.isInteger(v) && v >= 1 && v <= 300 ? v : MAX_PER_HOUR(); }
// only the fields the owner allowed for this offer, and only about the persons it is for
function factsFor(content, answers, o, persons, share) {
  return F.facts(content, answers, o.key, persons).filter((f) => share.includes(f.q)).map((f) => {
    return { label: f.label, value: f.value };
  });
}
const subtypeLabel = (o, t, item) => o.subtypeLabels[t.id] + (t.persons.length && t.persons.length < item.persons.length ? ' (' + t.persons.map((p) => PERSON[p]).join(' ו') + ')' : '');

const INSERT = `WITH a AS (
    INSERT INTO applicants (name, phone, email) VALUES ($1, $2, $3) ON CONFLICT (phone) DO UPDATE SET email = COALESCE(applicants.email, EXCLUDED.email) RETURNING id, name, email),
  c AS (
    INSERT INTO family_cases (submission_id, applicant_id, contact_name, contact_phone, contact_email, contact_hash, entry, station, content_version, answers, consent_version, areas)
    SELECT $4::uuid, a.id, $1, $2, $3, $5, $6, $7::boolean, $8, $9::jsonb, $10, $16::jsonb FROM a ON CONFLICT (submission_id) DO NOTHING RETURNING id, applicant_id),
  x AS (SELECT * FROM jsonb_to_recordset($11::jsonb) AS t(offer_key text, title text, service_id bigint, professional_id bigint, route text, persons jsonb, subtypes jsonb, flags jsonb, facts jsonb, price numeric, prep jsonb, id_persons jsonb)),
  r AS (
    INSERT INTO treatment_requests (applicant_id, topic, questionnaire_ver, answers, outcome, findings, consent_contact, service_id, professional_id)
    SELECT c.applicant_id, 'family', $8, jsonb_build_object('offer', x.offer_key, 'case', c.id), 'found', jsonb_build_array(x.title), true, x.service_id, x.professional_id FROM c CROSS JOIN x
    RETURNING id, applicant_id, answers->>'offer' AS offer_key),
  i AS (
    INSERT INTO case_items (request_id, case_id, offer_key, title, professional_id, route, persons, subtypes, flags, shared_facts, price_shown, prep)
    SELECT r.id, c.id, x.offer_key, x.title, x.professional_id, x.route, ARRAY(SELECT jsonb_array_elements_text(x.persons)), x.subtypes, x.flags, x.facts, x.price, x.prep FROM r JOIN x ON x.offer_key = r.offer_key CROSS JOIN c),
  d AS (
    INSERT INTO item_identity (request_id, person) SELECT r.id, p FROM r JOIN x ON x.offer_key = r.offer_key CROSS JOIN LATERAL jsonb_array_elements_text(x.id_persons) AS p WHERE x.id_persons IS NOT NULL),
  k AS (
    INSERT INTO consents (applicant_id, request_id, kind, granted, text_version, ip_hash) SELECT r.applicant_id, r.id, 'contact', true, $10, $12 FROM r),
  n AS (
    INSERT INTO request_notes (request_id, author, body) SELECT r.id, $13, $14 FROM r CROSS JOIN a WHERE a.name IS DISTINCT FROM $1 OR COALESCE(a.email, '') <> $3),
  o AS (
    INSERT INTO case_outbox (dedupe_key, kind, case_id, professional_id, recipient)
    SELECT 'ref:' || c.id || ':' || t.professional_id, 'provider_referral', c.id, t.professional_id, t.recipient FROM c CROSS JOIN jsonb_to_recordset($15::jsonb) AS t(professional_id bigint, recipient text)
    UNION ALL SELECT 'sum:' || c.id, 'family_summary', c.id, NULL, NULL FROM c)
  SELECT r.id AS request_id, r.offer_key, c.id AS case_id FROM r CROSS JOIN c ORDER BY r.id`;
const OPEN_DUPLICATES = `SELECT DISTINCT ci.offer_key, ci.title FROM case_items ci JOIN family_cases c ON c.id = ci.case_id
  WHERE c.contact_hash = $1 AND ci.offer_key = ANY($2::text[]) AND c.created_at > now() - interval '24 hours' AND ci.status NOT IN ('completed','not_relevant','cancelled')`;

async function submit(event, b) {
  if (b.website) return { ok: true };   // the hidden field: a robot learns nothing
  const content = await offers.openContent();
  if ((await offers.settings(['public.legal_approved']))['public.legal_approved'] !== true) throw new HttpError(403, 'not_open', 'השארת פרטים תיפתח בקרוב.');
  if (!UUID.test(String(b.submission || ''))) throw new HttpError(400, 'bad_submission');

  // contact details: the e-mail is required here, on the server, whatever page the request came from
  const typed = { name: cleanText(b.name, 2, 80), phone: normalizePhone(b.phone), email: cleanEmail(b.email) };
  if (!typed.name) throw new HttpError(400, 'bad_name', 'נא להזין שם');
  if (!typed.phone) throw new HttpError(400, 'bad_phone', 'נא להזין מספר טלפון תקין');
  if (!typed.email) throw new HttpError(400, 'bad_email', 'נא להזין כתובת דוא״ל תקינה');
  if (b.consent !== true) throw new HttpError(400, 'consent_required', 'כדי שנוכל לחזור אליכם, יש לאשר את תיבת הסימון');
  const withId = Array.isArray(b.identity) && b.identity.length > 0;
  if (b.consentVersion !== (withId ? CONSENT_WITH_ID : CONSENT_VERSION)) throw new HttpError(409, 'consent_outdated', 'נוסח ההסכמה באתר התעדכן. רעננו את הדף ושלחו שוב.');

  const again = await db.query('SELECT id FROM family_cases WHERE submission_id = $1', [b.submission]);
  if (again.length) return answerFor(Number(again[0].id), typed, { repeat: true });

  const st = await offers.states(content), view = viewOf(content, b, offers.available(st));
  if (!F.validate(content, b.answers, view)) throw new HttpError(409, 'bad_answers', 'השאלון השתנה בינתיים. חזרו לתשובות ונסו שוב.');
  const keys = Array.isArray(b.chosen) ? b.chosen : [];
  if (!keys.length || new Set(keys).size !== keys.length) throw new HttpError(400, 'nothing_chosen', 'יש לבחור לפחות שירות אחד.');
  const found = F.evaluate(content, b.answers, view).offers, chosen = found.filter((f) => keys.includes(f.key));
  if (chosen.length !== keys.length) throw new HttpError(409, 'offer_unavailable', 'אחד השירותים אינו זמין כרגע. בדקו את הרשימה ושלחו שוב.');
  const given = b.intake && typeof b.intake === 'object' && !Array.isArray(b.intake) ? b.intake : {};
  if (!F.intakeOk(content, b.answers, chosen, given)) throw new HttpError(400, 'intake_missing', 'חסרה תשובה על אחד השירותים שבחרתם.');
  let list = F.items(content, b.answers, chosen, given);

  const seen = b.seen && typeof b.seen === 'object' ? b.seen : {};
  if (list.some((x) => seen[x.key] !== offers.mark(st[x.key]))) throw new HttpError(409, 'offer_changed', 'פרטי אחד השירותים השתנו בזמן שמילאתם. בדקו את הרשימה ושלחו שוב.');

  // the insurance agency cannot start without identity details: one person in full is required, both are recommended. At the stand nobody is asked for them: they are completed from home, in the personal area.
  const idItem = list.find((x) => F.offer(content, x.key).identity), needsId = !!idItem && st[idItem.key].state === 'open', idPersons = F.idPersons(b.answers);
  let ids = [];
  if (withId) {
    if (b.station === true || !needsId) throw new HttpError(400, 'identity_not_here', 'את פרטי הזיהוי משלימים באזור האישי.');
    ids = identity.parse(b.identity, idPersons);
  } else if (needsId && b.station !== true) throw new HttpError(400, 'identity_required', idPersons.length > 1 ? 'יש למלא מספר זהות ותאריך הנפקה של הבעל או של האישה.' : 'יש למלא מספר זהות ותאריך הנפקה.');

  const hash = ipHash(clientIp(event));
  const limit = await hourly();
  await throttle(hash, 'family-try', limit * 6);   // tries, also the mistyped ones; only a case that was stored counts towards the real limit
  if ((await used(hash, 'family')) >= limit || (await used(null, 'family')) >= Math.max(60, limit * 2)) throw tooMany();
  const mailbox = await emailCheck.check(typed.email);
  if (!mailbox.ok) throw new HttpError(400, 'bad_email', mailbox.message);

  // the same person asking for the same service again within a day, while it is open: no second item and no second message
  const contact = referral.contactHash(typed), dup = await db.query(OPEN_DUPLICATES, [contact, list.map((x) => x.key)]), dupTitles = dup.map((x) => x.title);
  list = list.filter((x) => !dup.some((d) => d.offer_key === x.key));
  if (!list.length) return { ok: true, duplicate: true, duplicates: dupTitles };

  const providers = {};
  const rows = list.map((x) => {
    const o = F.offer(content, x.key), s = st[x.key], toProvider = s.state === 'open', flags = Object.assign({}, x.flags);
    if (toProvider) providers[s.provider.id] = s.provider.email;
    const prep = toProvider && s.prep && (s.prep.when === 'always' || x.flags.credit === 'yes') ? s.prep : null;
    return {
      offer_key: x.key, title: o.title, service_id: o.catalogIds.length === 1 ? o.catalogIds[0] : null,   // two possible numbers (a refinance) or none (financing): no number is guessed
      professional_id: toProvider ? s.provider.id : null, route: toProvider ? 'provider' : 'internal', persons: x.persons, subtypes: x.subtypes.map((t) => ({ id: t.id, label: subtypeLabel(o, t, x) })), flags,
      facts: toProvider ? factsFor(content, b.answers, o, x.persons, s.share) : [], price: toProvider ? s.price : null,
      prep, id_persons: toProvider && o.identity ? idPersons : null
    };
  });
  const made = await db.query(INSERT, [typed.name, typed.phone, typed.email, b.submission, contact, b.entry, b.station === true, content.versionLabel, JSON.stringify(b.answers), b.consentVersion, JSON.stringify(rows), hash,
    contactNote.AUTHOR, contactNote.noteBody(typed), JSON.stringify(Object.keys(providers).map((id) => ({ professional_id: Number(id), recipient: providers[id] }))), JSON.stringify(F.areas(content, found))]);
  if (!made.length) {   // two sends of one submission in the same moment: the other one made the case
    const [c] = await db.query('SELECT id FROM family_cases WHERE submission_id = $1', [b.submission]);
    return answerFor(Number(c.id), typed, { repeat: true });
  }
  const caseId = Number(made[0].case_id);
  await count(hash, 'family');
  if (ids.length) {   // not kept: the item simply stays "to be completed"
    const target = made.find((m) => m.offer_key === idItem.key);
    try { if (target) await identity.save(Number(target.request_id), ids, CONSENT_WITH_ID); } catch (e) { logError('family-identity', e); }
  }
  await identity.purgeDue();
  const sent = await outbox.deliverCase(caseId, event), trouble = Object.values(sent).some((s) => s !== 'sent');
  await opsAlert('התקבלה פנייה משפחתית חדשה', 'תיק מספר ' + caseId + ', ' + rows.length + ' שירותים. הפרטים זמינים בדשבורד בלבד.' + (trouble ? ' לפחות הודעה אחת לא נשלחה: נדרשת בדיקה.' : ''));
  return answerFor(caseId, typed, { duplicates: dupTitles });
}

// What the browser learns: the case number and, for each service, who has it and whether the message really went out. Never an address.
async function answerFor(caseId, typed, o) {
  const [c] = await db.query('SELECT contact_hash FROM family_cases WHERE id = $1', [caseId]);
  if (c.contact_hash !== referral.contactHash(typed)) throw new HttpError(409, 'bad_submission', 'רעננו את הדף ונסו שוב.');
  const list = await outbox.itemsOf(caseId), box = await db.query('SELECT kind, professional_id, state, mail_mode FROM case_outbox WHERE case_id = $1', [caseId]);
  const referralOf = (it) => box.find((x) => x.kind === 'provider_referral' && Number(x.professional_id) === Number(it.professional_id));
  const items = [], content = await offers.loadContent();
  for (const it of list) {
    const r = await identity.readiness(it.request_id);
    items.push({ title: it.title, provider: offers.labelOf(content, it.professional_id, it.provider_name), state: it.route === 'internal' ? 'internal' : (referralOf(it) || {}).state || 'queued', identity: r ? (r.persons.every((p) => p.provided) ? 'provided' : 'missing') : undefined });
  }
  return { ok: true, case: caseId, repeat: o.repeat, demo: box.some((x) => x.mail_mode === 'sink') || undefined, duplicates: o.duplicates && o.duplicates.length ? o.duplicates : undefined,
    summary: (box.find((x) => x.kind === 'family_summary') || {}).state, items };
}

// "Send the certificate to my e-mail": only to the address of that very case, once, and only for the window that sent it (it alone knows the number of the submission, 122 random bits), on the day it was sent.
async function certificate(event, b) {
  await offers.openContent();
  if (!UUID.test(String(b.submission || ''))) throw new HttpError(404, 'not_found');
  await throttle(ipHash(clientIp(event)), 'family-cert', (await hourly()) * 4);
  const [c] = await db.query("SELECT id FROM family_cases WHERE submission_id = $1 AND created_at > now() - interval '24 hours' AND jsonb_array_length(areas) > 0", [b.submission]);
  if (!c) throw new HttpError(404, 'not_found', 'לא מצאנו את הפנייה הזו. אפשר להדפיס את התעודה.');
  await db.query("INSERT INTO case_outbox (dedupe_key, kind, case_id) VALUES ('cert:' || $1::bigint, 'certificate', $1::bigint) ON CONFLICT (dedupe_key) DO NOTHING", [c.id]);
  const [o] = await db.query("SELECT id, state FROM case_outbox WHERE dedupe_key = 'cert:' || $1::bigint", [c.id]);
  const state = o.state === 'sent' ? 'sent' : await outbox.deliver(o.id, event);
  if (state !== 'sent') throw new HttpError(503, 'not_sent', 'התעודה עוד לא נשלחה. אפשר לנסות שוב בעוד רגע, או להדפיס אותה.');
  return { sent: true };
}

module.exports = { submit, certificate, throttle, ipHash, CONSENT_VERSION, CONSENT_WITH_ID };

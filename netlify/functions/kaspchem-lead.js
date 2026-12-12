'use strict';
const crypto = require('crypto');
const { json, fail, HttpError, parseBody, sameOrigin, clientIp, header, logError } = require('./_kaspchem/http');
const { normalizePhone, cleanText, cleanEmail } = require('./_kaspchem/validate');
const content = require('./_kaspchem/content');
const db = require('./_kaspchem/db');
const { opsAlert } = require('./_kaspchem/ops-alert');
const referral = require('./_kaspchem/referral');   // 3.12: the automatic referral of the request to the provider of the chosen service (see referral.js)
const multiService = require('./_kaspchem/multi-service');   // 1.1 item 16: several services at once, one request and one referral each (closed unless public.multi_service_enabled)
const referralGuard = require('./_kaspchem/referral-guard');   // 3.12 hardening (audit F2): the same person asking for the same service again within 24 hours creates no second request or message
const contactNote = require('./_kaspchem/contact-note');   // a shared phone: the details this requester confirmed are kept on the request when the applicant record holds others
const ackMail = require('./_kaspchem/ack-mail');   // 1.1 item 2: the acknowledgement to the family. Built off: nothing is sent unless private.ack_email_enabled is true
const emailCheck = require('./_kaspchem/email-check');   // 4.12 (the lawyer, question 17): the address is verified behind the scenes before anything is stored or sent
const engine = require('../../kaspchem/assets/engine.js');

const CONSENT_VERSION = 'consent-2026-12-v2'; // bump whenever the on-screen consent wording changes (v2: one consent for handling the request, no marketing box; e-mail required)
const MAX_PER_HOUR = () => Number(process.env.KASPCHEM_RATE_MAX) || 5;

const ipHash = (ip) => crypto.createHash('sha256').update((process.env.KASPCHEM_HASH_SALT || 'dev-salt') + '|' + ip).digest('hex').slice(0, 32);


exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return fail(405, 'method_not_allowed');
  try {
    if (!sameOrigin(event)) throw new HttpError(403, 'bad_origin');
    const b = parseBody(event, 20000);

    // Honeypot: real users never fill the hidden field. Respond as if it worked so bots learn nothing.
    if (b.website) return json(200, { ok: true });

    // Launch gate: leads are accepted only after an admin confirms the legal texts were approved by counsel.
    const gate = await db.query("SELECT value FROM settings WHERE key = 'public.legal_approved'");
    if (!gate.length || gate[0].value !== true) throw new HttpError(403, 'not_open', 'השארת פרטים תיפתח בקרוב.');

    let topic = await content.loadTopic(String(b.topic || ''));
    if (!topic) throw new HttpError(400, 'bad_topic');
    topic = content.standalone(topic); // a topic check is judged without the deep-only questions and rules
    // The deep check is accepted only while it is switched on (public.deep_enabled). Switched off, it is an unknown topic: visitors cannot use it.
    let deep = null;
    if (topic.kind === 'deep') {
      if (!(await content.deepEnabled())) throw new HttpError(400, 'bad_topic');
      deep = await content.loadDeepConfig();
      if (!deep || deep.unavailable) throw new HttpError(400, 'bad_topic'); // a required part is not served: the check is not run, in no reduced form
    }

    const name = cleanText(b.name, 2, 80);
    const phone = normalizePhone(b.phone);
    const email = cleanEmail(b.email);
    if (!name) throw new HttpError(400, 'bad_name', 'נא להזין שם');
    if (!phone) throw new HttpError(400, 'bad_phone', 'נא להזין מספר טלפון תקין');
    if (!email) throw new HttpError(400, 'bad_email', 'נא להזין כתובת דוא״ל תקינה'); // required since the owner's decision of 10.11 (decision 1)
    if (b.consentContact !== true) throw new HttpError(400, 'consent_required', 'נדרש אישור לחזרה אליכם בנושא הבדיקה');
    // 3.12: the family chose one service (pricingId) and confirmed that its details go to THAT provider. Since the lawyer's answers of 04.12.2026 the page shows ONE box for both; it also says which wording
    // it showed, and a request made under another wording (a page left open across an update) is refused, so the recorded consent is always the text the family saw. Everything is checked before anything
    // is stored: an offer that is gone (the stop switch, a paused provider, a price that changed) is refused with nothing saved, so a consent is never recorded for a transfer that cannot happen.
    let offer = null, rctx = null, several = null;
    if (b.items !== undefined) several = await multiService.precheck(event, b);   // several services: the same checks for each one, before anything is stored
    else if (b.pricingId !== undefined && b.pricingId !== null) {
      if (b.consentTransfer !== true) throw new HttpError(400, 'transfer_consent_required', 'כדי להעביר את הפנייה לנותן השירות יש לאשר את תיבת ההסכמה להעברה');
      if (b.consentVersion !== referral.CONSENT_VERSION) throw new HttpError(409, 'consent_outdated', 'נוסח ההסכמה באתר התעדכן. רעננו את הדף ושלחו שוב.');
      if (topic.kind === 'deep' || topic.kind === 'router') throw new HttpError(400, 'bad_topic');
      ({ offer, ctx: rctx } = await referral.precheck(event, b.pricingId, topic));
    }

    // The outcome is recomputed here from the stored rules; whatever the browser claims is ignored.
    const answers = b.answers;
    let outcome, findingIds;
    if (deep) {
      // Same shared engine, three tiers. Stored in the existing columns: outcome (found = at least one high-likelihood item, insufficient = only missing-information
      // items, none) and findings = "tier:ruleId" strings. The profile and topic answers are stored as typed.
      if (!engine.deepValidate(deep, answers)) throw new HttpError(400, 'bad_answers');
      const r = engine.evaluateDeep(deep, answers);
      outcome = r.outcome; findingIds = engine.deepFindingIds(r);
    } else {
      if (!engine.validateAnswers(topic, answers)) throw new HttpError(400, 'bad_answers');
      const result = engine.evaluate(topic, answers);
      outcome = result.outcome; findingIds = result.findings.map((f) => f.id);
    }

    const hash = ipHash(clientIp(event));
    if (db.configured()) {
      const recent = await db.query("SELECT count(*) FILTER (WHERE ip_hash = $1)::int AS n, count(*)::int AS total FROM rate_limits WHERE bucket = 'lead' AND hit_at > now() - interval '1 hour'", [hash]);
      // per-IP cap, plus a global cap so a botnet can't flood the inbox from many addresses
      const globalCap = Number(process.env.KASPCHEM_RATE_GLOBAL) || 60;
      if (recent[0].total >= globalCap) {
        // many different senders at once: possible flood. One alert per hour (a marker row in the same throttle table).
        const seen = await db.query("SELECT count(*)::int AS n FROM rate_limits WHERE bucket = 'alert-flood' AND hit_at > now() - interval '1 hour'");
        if (!seen[0].n) { await db.query("INSERT INTO rate_limits (bucket, ip_hash) VALUES ('alert-flood', 'global')"); await opsAlert('חריגה ממגבלת הפניות הכללית (חשד לספאם)', 'מספר הפניות בשעה האחרונה הגיע למגבלה (' + globalCap + '). בדקו את הדשבורד.'); }
      }
      if (recent[0].n >= MAX_PER_HOUR() || recent[0].total >= globalCap) throw new HttpError(429, 'rate_limited', 'בוצעו יותר מדי ניסיונות. נסו שוב מאוחר יותר.');
    }
    await db.query("INSERT INTO rate_limits (bucket, ip_hash) VALUES ('lead', $1)", [hash]);
    await db.query("DELETE FROM rate_limits WHERE hit_at < now() - interval '1 day'");
    // The e-mail address: its domain must exist and take mail. Where that cannot be verified the form goes back to the family; nothing is stored and no verification message is sent. (After the throttle, so it cannot be used to flood.)
    const mailbox = await emailCheck.check(email);
    if (!mailbox.ok) throw new HttpError(400, mailbox.reason === 'unverified' ? 'email_unverified' : 'bad_email', mailbox.message);

    const typed = { name, phone, email };
    if (several) {
      const sent = await multiService.submit({ chosen: several, typed, topic, versionLabel: deep ? deep.versionLabel : topic.versionLabel, answers, outcome, findingIds, ipHash: hash });
      await ackMail.acknowledge(event, email, sent.multi.map((x) => x.ref).filter(Boolean));
      return json(200, sent);
    }
    const fingerprint = offer ? referral.contactHash(typed) : null;   // who is asking: the typed details, never the phone number alone
    const base = [name, phone, email, topic.id, topic.questionnaireId, deep ? deep.versionLabel : topic.versionLabel, JSON.stringify(answers), outcome,
      JSON.stringify(findingIds), false, offer ? referral.CONSENT_VERSION : CONSENT_VERSION, hash, offer ? offer.service_id : null, offer ? offer.professional_id : null]; // no marketing consent is asked or recorded (decision 2); the column stays false
    const rows = await db.query(
      offer ? referralGuard.REQUEST_SQL :   // with a chosen service: the same intake plus the duplicate guard (referral-guard.js); a request without one runs the statement below
      `WITH a AS (
         INSERT INTO applicants (name, phone, email) VALUES ($1, $2, NULLIF($3, ''))
         ON CONFLICT (phone) DO UPDATE SET email = COALESCE(applicants.email, EXCLUDED.email)
         RETURNING id, name, email),
       r AS (
         INSERT INTO treatment_requests (applicant_id, topic, questionnaire_id, questionnaire_ver, answers, outcome, findings, consent_contact, consent_marketing, service_id, professional_id)
         SELECT id, $4, $5::bigint, $6, $7::jsonb, $8, $9::jsonb, true, $10::boolean, $13::bigint, $14::bigint FROM a
         RETURNING id, applicant_id),
       c AS (
         INSERT INTO consents (applicant_id, request_id, kind, granted, text_version, ip_hash)
         SELECT applicant_id, id, 'contact', true, $11, $12 FROM r
         RETURNING 1),
       n AS (
         ${contactNote.noteSql('$1', '$3', '$15')})
       SELECT id, applicant_id FROM r`,
      offer ? base.concat([fingerprint, contactNote.noteBody(typed)]) : base.concat([contactNote.noteBody(typed)]));

    // F2: the guard created nothing because the same person already asked for this service in the last 24 hours. The answer says only that: no number, no state. No alert, no referral, no second message.
    if (offer && rows[0].id == null) return json(200, await referralGuard.duplicateAnswer(fingerprint, offer));
    if (offer) await referralGuard.remember(fingerprint, offer.service_id, rows[0].id);

    // Every successfully received lead alerts everyone in KASPCHEM_NOTIFY_EMAILS. Only a request number and the field of the check: no name, phone, e-mail or answers.
    await opsAlert('התקבלה פנייה חדשה', 'התקבלה פנייה חדשה בתחום "' + topic.name + '" (מספר פנייה ' + rows[0].id + '). הפרטים זמינים בדשבורד בלבד.');
    // 3.12: the referral itself. It never throws (the request is stored); the answer says only what the family may know: the state in words and the names it already saw.
    let referred = null;
    if (offer) referred = await referral.refer({ rid: rows[0].id, applicantId: rows[0].applicant_id, offer, applicant: { name, phone, email }, topic, findingIds, ipHash: hash, ctx: rctx });
    await ackMail.acknowledge(event, email, [Number(rows[0].id)]);
    return json(200, referred ? { ok: true, ref: Number(rows[0].id), referral: referred } : { ok: true, ref: Number(rows[0].id) });
  } catch (e) {
    if (e instanceof HttpError) return fail(e.status, e.code, e.userMessage);
    logError('lead', e);
    await opsAlert('תקלה בקליטת פנייה', 'אירעה שגיאת שרת בקליטת פנייה (קוד: ' + String((e && (e.code || e.name)) || 'unknown').slice(0, 40) + '). ייתכן שפונה לא הצליח להשאיר פרטים.');
    return fail(500, 'server_error', 'משהו השתבש בקליטת הפנייה. נסו שוב בעוד רגע.');
  }
};
exports.CONSENT_VERSION = CONSENT_VERSION;

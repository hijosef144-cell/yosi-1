'use strict';
// Duplicate guard of the automatic referral (audit finding F2, reworked after the shared-phone finding). A request is a duplicate only when the SAME PERSON (the name, phone and e-mail typed on the form,
// compared as a salted fingerprint: referral.contactHash) asks for the SAME SERVICE again within 24 hours: no second request, ledger row or message to the provider. The applicant row is one per phone
// number, and a phone is often shared in a family, so it never decides who is who: another name or e-mail on the same number is another request. The answer to a duplicate says only that it is one:
// no request number, no state, no provider, nothing taken from the earlier request.
//
// Why a guard row: the lead function runs the whole intake as ONE statement (applicant, request, consent) over a connection that cannot hold an interactive transaction, and under READ COMMITTED a
// plain "insert unless a recent request exists" is NOT safe against a parallel twin: both statements read their snapshot before either one commits, and both insert. The one thing PostgreSQL does
// guarantee under that isolation level is how INSERT ... ON CONFLICT DO UPDATE behaves: the second statement waits for the first, then evaluates the WHERE on the row the first one committed (even
// though its own snapshot cannot see it). So the statement below claims a settings row per (fingerprint, service), and the request is inserted only when the claim succeeded. The claim and the request
// are one statement, hence one transaction: a request without its claim, or a claim without its request, cannot exist. No migration, no new table, no new permission (the application role already
// writes the referral ledger in the same table). A claim older than 24 hours is simply taken over; nothing needs cleaning up. The claim holds a time and, a moment later, the request number: no name,
// phone or e-mail. If the salt is rotated, a claim made under the old one no longer matches, so one repeated request can pass within those 24 hours.
const db = require('./db');
const { HttpError } = require('./http');
const contact = require('./contact-note');

const WINDOW = "interval '24 hours'";
const GUARD_PREFIX = 'private.referral_dedupe.';   // NOT under private.referral. : the ledger lists, counts and exports match that prefix and must never see these rows
const guardKey = (contactHash, serviceId) => GUARD_PREFIX + String(contactHash) + '.' + Number(serviceId);

// The intake statement of kaspchem-lead.js for a request WITH a chosen service. $1..$14 are exactly those of the other statement there; $15 is the fingerprint of the typed contact details, $16 the body
// of the note that is written when the applicant record holds other details (contact-note.js). It returns one row: the new request id (NULL when this is a duplicate) and the applicant id.
// The e-mail of an existing record is filled in only for the same name, so one person's address never lands on another person's record.
const REQUEST_SQL = `WITH a AS (
         INSERT INTO applicants (name, phone, email) VALUES ($1, $2, NULLIF($3, ''))
         ON CONFLICT (phone) DO UPDATE SET email = CASE WHEN applicants.name = EXCLUDED.name THEN COALESCE(applicants.email, EXCLUDED.email) ELSE applicants.email END
         RETURNING id, name, email),
       g AS (
         INSERT INTO settings (key, value, updated_by)
         SELECT '${GUARD_PREFIX}' || $15::text || '.' || $13::bigint::text, jsonb_build_object('at', now()::text), 'system:referral' FROM a
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by
           WHERE (settings.value->>'at')::timestamptz < now() - ${WINDOW}
         RETURNING key),
       r AS (
         INSERT INTO treatment_requests (applicant_id, topic, questionnaire_id, questionnaire_ver, answers, outcome, findings, consent_contact, consent_marketing, service_id, professional_id)
         SELECT id, $4, $5::bigint, $6, $7::jsonb, $8, $9::jsonb, true, $10::boolean, $13::bigint, $14::bigint FROM a WHERE EXISTS (SELECT 1 FROM g)
         RETURNING id, applicant_id),
       c AS (
         INSERT INTO consents (applicant_id, request_id, kind, granted, text_version, ip_hash)
         SELECT applicant_id, id, 'contact', true, $11, $12 FROM r
         RETURNING 1),
       n AS (
         ${contact.noteSql('$1', '$3', '$16')})
       SELECT (SELECT id FROM r) AS id, (SELECT id FROM a) AS applicant_id`;

// right after the request was stored: the claim remembers which request it stands for. Best effort: a claim without the number still guards.
async function remember(contactHash, serviceId, rid) {
  try { await db.query("UPDATE settings SET value = jsonb_set(value, '{request_id}', to_jsonb($2::bigint)), updated_at = now() WHERE key = $1", [guardKey(contactHash, serviceId), Number(rid)]); } catch (e) { /* never blocks the request */ }
}

async function audit(rid, detail) {
  try { await db.query("INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ('system:referral', 'referral.duplicate', 'request', $1, $2::jsonb)", [String(rid || ''), JSON.stringify(detail)]); } catch (e) { /* the journal never blocks the answer */ }
}

// The answer when the statement above created nothing: { ok, duplicate } and nothing else.
async function duplicateAnswer(contactHash, offer) {
  const key = guardKey(contactHash, offer.service_id);
  const [claim] = await db.query('SELECT value FROM settings WHERE key = $1', [key]);
  const rid = claim && claim.value && claim.value.request_id ? Number(claim.value.request_id) : null;
  if (rid) {
    const [ex] = await db.query('SELECT id FROM treatment_requests WHERE id = $1', [rid]);
    if (!ex) {   // the claim is fresh but the request it stood for is gone (removed by hand): free the claim, ask to try again, never answer "received" for a request that does not exist
      await db.query("UPDATE settings SET value = jsonb_set(value - 'request_id', '{at}', to_jsonb('1970-01-01 00:00:00+00'::text)), updated_at = now() WHERE key = $1", [key]);
      throw new HttpError(409, 'try_again', 'לא הצלחנו לקלוט את הפנייה הפעם. נסו שוב.');
    }
  }
  await audit(rid, { service_id: Number(offer.service_id), professional_id: Number(offer.professional_id) });
  return { ok: true, duplicate: true };
}

module.exports = { REQUEST_SQL, duplicateAnswer, remember, guardKey, GUARD_PREFIX };

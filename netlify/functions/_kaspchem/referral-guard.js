'use strict';
// Duplicate guard of the automatic referral (audit finding F2). The same family (the same applicant: one row per phone number) asking for the same service again within 24 hours must not create a
// second request, a second ledger row and a second message to the provider: the existing request is answered instead, and the family is told, honestly, that it was already received.
//
// Why a guard row: the lead function runs the whole intake as ONE statement (applicant, request, consent) over a connection that cannot hold an interactive transaction, and under READ COMMITTED a
// plain "insert unless a recent request exists" is NOT safe against a parallel twin: both statements read their snapshot before either one commits, and both insert. The one thing PostgreSQL does
// guarantee under that isolation level is how INSERT ... ON CONFLICT DO UPDATE behaves: the second statement waits for the first, then evaluates the WHERE on the row the first one committed (even
// though its own snapshot cannot see it). So the statement below claims a settings row per (applicant, service), and the request is inserted only when the claim succeeded. The claim and the request
// are one statement, hence one transaction: a request without its claim, or a claim without its request, cannot exist. No migration, no new table, no new permission (the application role already
// writes the referral ledger in the same table). A claim older than 24 hours is simply taken over; nothing needs cleaning up.
// The check against treatment_requests (a request of the same applicant and service in the last 24 hours) is inside the same statement too, so a request that was stored without a claim is respected.
const db = require('./db');
const { HttpError } = require('./http');
const referral = require('./referral');

const WINDOW = "interval '24 hours'";
const GUARD_PREFIX = 'private.referral_dedupe.';   // NOT under private.referral. : the ledger lists, counts and exports match that prefix and must never see these rows
const guardKey = (applicantId, serviceId) => GUARD_PREFIX + Number(applicantId) + '.' + Number(serviceId);

// The intake statement of kaspchem-lead.js for a request WITH a chosen service. The parameters ($1..$14) are exactly those of the older statement there, which is still used, untouched, for a request
// without a service. It returns one row: the new request id (NULL when this is a duplicate) and the applicant id.
const REQUEST_SQL = `WITH a AS (
         INSERT INTO applicants (name, phone, email) VALUES ($1, $2, NULLIF($3, ''))
         ON CONFLICT (phone) DO UPDATE SET email = COALESCE(applicants.email, EXCLUDED.email)
         RETURNING id),
       g AS (
         INSERT INTO settings (key, value, updated_by)
         SELECT '${GUARD_PREFIX}' || a.id::text || '.' || $13::bigint::text, jsonb_build_object('at', now()::text), 'system:referral' FROM a
         WHERE NOT EXISTS (SELECT 1 FROM treatment_requests x WHERE x.applicant_id = a.id AND x.service_id = $13::bigint AND x.created_at > now() - ${WINDOW})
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
         RETURNING 1)
       SELECT (SELECT id FROM r) AS id, (SELECT id FROM a) AS applicant_id`;

async function audit(rid, detail) {
  try { await db.query("INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ('system:referral', 'referral.duplicate', 'request', $1, $2::jsonb)", [String(rid), JSON.stringify(detail)]); } catch (e) { /* the journal never blocks the answer */ }
}

// The answer to a family whose statement above created nothing: the existing request, in the shape the browser already understands ({ ok, ref, referral }), plus duplicate: true. `referral` is the
// state of the existing referral as the family was told it the first time (its ledger row), so an older page that does not know `duplicate` still shows something true. No new request, ledger row or message exists after this.
async function duplicateAnswer(applicantId, offer) {
  const [ex] = await db.query('SELECT id FROM treatment_requests WHERE applicant_id = $1 AND service_id = $2 AND created_at > now() - ' + WINDOW + ' ORDER BY id DESC LIMIT 1', [applicantId, offer.service_id]);
  if (!ex) {   // the claim is fresh but the request it stood for is gone (removed by hand): free the claim, ask the family to try again, never answer "received" for a request that does not exist
    await db.query("UPDATE settings SET value = jsonb_set(value, '{at}', to_jsonb('1970-01-01 00:00:00+00'::text)), updated_at = now() WHERE key = $1", [guardKey(applicantId, offer.service_id)]);
    throw new HttpError(409, 'try_again', 'לא הצלחנו לקלוט את הפנייה הפעם. נסו שוב.');
  }
  const rid = Number(ex.id);
  const [row] = await db.query('SELECT value FROM settings WHERE key = $1', [referral.keyOf(rid, offer.service_id)]);
  await audit(rid, { service_id: Number(offer.service_id), professional_id: Number(offer.professional_id) });
  return { ok: true, ref: rid, duplicate: true, referral: referral.summary(row ? row.value : { status: 'held', provider_name: offer.provider_name, service_name: offer.service_name, mail_mode: null }) };
}

module.exports = { REQUEST_SQL, duplicateAnswer, guardKey, GUARD_PREFIX };

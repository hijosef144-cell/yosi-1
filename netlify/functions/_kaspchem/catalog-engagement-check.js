'use strict';
// The questions the application asks of the provider catalog outside the catalog screens, kept in this one file so that no other file names the catalog tables. All of them READ ONLY, and all
// of them answer "no" when in doubt (a failed question is a "no", never a "yes").
//   1. engagementReady: is this provider ACTIVE for this service, is the provider itself available (not paused, not archived, capacity not zero), and is the second switch
//      (private.catalog_activation_enabled) open? Used by the manual hand-off of a request.
//   2. publicPrices / shownPriceIds: which approved, public prices may a FAMILY see (owner decision of 2.12: no offer without an active, authorized provider). A price is shown only while
//      an engagement is bound to exactly that price row (pricing_id) and is ACTIVE, the service carries a recorded legal clearance, the provider is available, and the activation switch is
//      open. Pause, retire, revoke the clearance or close the switch and the offer disappears (the answer of the config function is cached for a minute). Where the catalog tables do not
//      exist at all (a database from before the catalog), the older rule applies as it was: approved AND public. Where they exist but this role cannot read one of them (or only some exist) NO price is shown (3.12: never the older rule).
const db = require('./db');
const guards = require('./catalog-guards');
const priceGuard = require('./catalog-price-guard');

async function engagementReady(professionalId, serviceId) {
  try {
    const open = await guards.activationOpen();
    const rows = await db.query("SELECT (pp.professional_id IS NULL OR (pp.archived_at IS NULL AND (pp.paused_until IS NULL OR pp.paused_until <= now()) AND (pp.capacity_open IS NULL OR pp.capacity_open > 0))) AS available FROM provider_services ps LEFT JOIN provider_profiles pp ON pp.professional_id = ps.professional_id WHERE ps.professional_id = $1 AND ps.service_id = $2 AND ps.activation = 'active'", [professionalId, serviceId]);
    return { switchOpen: open, engaged: rows.length > 0, available: rows.length > 0 && rows[0].available === true };
  } catch (e) {
    return { switchOpen: false, engaged: false, available: false };
  }
}

const PUBLIC_BASE = 'SELECT p.id, p.label, p.price, s.topic FROM pricing p LEFT JOIN services s ON s.id = p.service_id WHERE p.approved AND p.public';
const OFFER_ALLOWED = " AND EXISTS (SELECT 1 FROM provider_services ps JOIN service_settings ss ON ss.service_id = ps.service_id LEFT JOIN provider_profiles pp ON pp.professional_id = ps.professional_id" +
  " WHERE ps.pricing_id = p.id AND ps.service_id = p.service_id AND ps.activation = 'active' AND ss.legal_cleared = true AND (p.professional_id IS NULL OR p.professional_id = ps.professional_id)" +
  " AND (pp.professional_id IS NULL OR (pp.archived_at IS NULL AND (pp.paused_until IS NULL OR pp.paused_until <= now()) AND (pp.capacity_open IS NULL OR pp.capacity_open > 0))))" +
  " AND EXISTS (SELECT 1 FROM settings sw WHERE sw.key = 'private.catalog_activation_enabled' AND sw.value = 'true'::jsonb)";

// The same rows as PUBLIC_BASE with three more columns, used only where the catalog is usable: the service (so that a family can choose exactly one), the NAME of the provider that is
// active for that price (the family's consent names the provider), and `referral`: the automatic e-mail referral route is open (private.referral_email_enabled = true, the owner's immediate stop).
// No address, no internal id of the provider and no cost leave this file in a public row.
const REFERRAL_SWITCH = "EXISTS (SELECT 1 FROM settings sr WHERE sr.key = 'private.referral_email_enabled' AND sr.value = 'true'::jsonb)";
const PUBLIC_USABLE = "SELECT p.id, p.label, p.price, s.topic, p.service_id, (SELECT pr.name FROM provider_services eps JOIN professionals pr ON pr.id = eps.professional_id WHERE eps.pricing_id = p.id AND eps.service_id = p.service_id AND eps.activation = 'active' ORDER BY eps.professional_id LIMIT 1) AS provider, " + REFERRAL_SWITCH + " AS referral " +
  "FROM pricing p LEFT JOIN services s ON s.id = p.service_id WHERE p.approved AND p.public";

// What the public configuration returns as "prices". A failure here is NOT turned into "show everything": the caller (kaspchem-config) already answers with no prices when this throws.
async function publicPrices() {
  const state = await priceGuard.catalogState();
  if (state === 'usable') return db.query(PUBLIC_USABLE + OFFER_ALLOWED);
  if (state === 'absent') return db.query(PUBLIC_BASE);   // no catalog at all (before migration 002): the older rule, as it was
  return [];   // 'blocked' or anything unexpected: the catalog is there but cannot be asked: no offer, and certainly not the older rule
}
// The automatic referral asks, at the moment a family submits, whether the chosen price is offered RIGHT NOW (every condition of OFFER_ALLOWED plus the stop switch) and which provider and address stand behind it.
// Returns { offer } (exactly one provider), { none: true } (not offered, or the catalog cannot be asked) or { ambiguous: true } (more than one active provider on the same price: never guess). READ ONLY.
async function offeredService(pricingId) {
  const id = Number(pricingId); if (!Number.isInteger(id) || id <= 0) return { none: true };
  let state; try { state = await priceGuard.catalogState(); } catch (e) { return { none: true }; }
  if (state !== 'usable') return { none: true };
  const rows = await db.query("SELECT p.id AS pricing_id, p.label, p.price, p.service_id, s.name AS service_name, s.topic, eps.professional_id, pr.name AS provider_name, pe.contact_email AS provider_email " +
    "FROM pricing p JOIN services s ON s.id = p.service_id JOIN provider_services eps ON eps.pricing_id = p.id AND eps.service_id = p.service_id AND eps.activation = 'active' JOIN professionals pr ON pr.id = eps.professional_id LEFT JOIN provider_profiles pe ON pe.professional_id = eps.professional_id " +
    "WHERE p.id = $1 AND p.approved AND p.public AND p.price IS NOT NULL AND " + REFERRAL_SWITCH + OFFER_ALLOWED + " ORDER BY eps.professional_id", [id]);
  if (!rows.length) return { none: true };
  if (rows.length > 1) return { ambiguous: true };
  const r = rows[0];
  return { offer: { pricing_id: Number(r.pricing_id), label: r.label, price: r.price == null ? null : Number(r.price), service_id: Number(r.service_id), service_name: r.service_name, topic: r.topic, professional_id: Number(r.professional_id), provider_name: r.provider_name, provider_email: r.provider_email || null } };
}

// For the staff: which public prices are being shown to families (when the request gate is open) right now.
async function shownPriceIds() {
  try { return new Set((await publicPrices()).map((r) => Number(r.id))); } catch (e) { return new Set(); }
}

// For the older "providers" tab: per provider, how many of its services are in each agreement state in the provider catalog (the older per-provider status there is not kept up to date).
// Nothing (an empty map) where there is no catalog.
async function agreementSummary() {
  try {
    if ((await priceGuard.catalogState()) !== 'usable') return new Map();
    const rows = await db.query("SELECT professional_id, count(*)::int AS total, (count(*) FILTER (WHERE agreement_state = 'signed'))::int AS signed, (count(*) FILTER (WHERE agreement_state = 'draft'))::int AS draft, (count(*) FILTER (WHERE activation = 'active'))::int AS live FROM provider_services GROUP BY professional_id");
    return new Map(rows.map((r) => [Number(r.professional_id), { total: r.total, signed: r.signed, draft: r.draft, live: r.live }]));
  } catch (e) { return new Map(); }
}

module.exports = { engagementReady, publicPrices, shownPriceIds, agreementSummary, offeredService };

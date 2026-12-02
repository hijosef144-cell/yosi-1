'use strict';
// P1: what the older pricing route needs to know about the provider catalog, kept in one place (a file of its own, so that the older router does not mention the catalog's states).
// A price that is linked to an ACTIVE engagement is not changed by the older PATCH /pricing/:id: that route replaces the service, the provider and the amount of a row and takes its approval away, which would leave an active
// engagement linked to a price that no longer fits (the rule of the catalog: approved, with an amount, of the engagement's service, general or the provider's own). Engagements that are pending, paused, draft or retired do not
// block: their activation and resumption look at the price again. Where the catalog tables do not exist yet (before their migration) no engagement can exist, and the older route is exactly what it was.
const db = require('./db');

// the condition, to be used inside the UPDATE of the pricing table (the table is not aliased there)
const ACTIVE_LINK = "EXISTS (SELECT 1 FROM provider_services ps WHERE ps.pricing_id = pricing.id AND ps.activation = 'active')";
// "Usable by this role": the table exists AND the role the application connects as may read it. Between migration 002 (the tables exist) and the grants step the role cannot read them, and no engagement exists for it to protect (it cannot create
// one either): asking the table then would only make the older route fail with a permission error although nothing is wrong. Once the grants are in, the guard applies. If an engagement should exist while the grants were taken back, migration 003's
// trigger still refuses the edit in the database. A missing table gives NULL from to_regclass, hence NULL from the privilege function, hence false.
// NOT for the offer rule: it answers false for a table that EXISTS but cannot be read, and an answer of false must never send the offer rule back to the older "approved AND public" (see catalogState below).
const catalogTablesExist = async () => { const r = await db.query("SELECT coalesce(has_table_privilege(current_user, to_regclass('public.provider_services'), 'SELECT'), false) AS has"); return !!(r[0] && r[0].has); };
// The state of the catalog for the one who asks "may a family see this price" (catalog-engagement-check.js). Three answers, and only the first lets the older rule apply:
//   'absent'  : NONE of the catalog tables the offer rule reads exists (a database from before migration 002): there are no engagements, the older rule "approved AND public" is what it always was.
//   'usable'  : all of them exist and this role may read each of them: the offer rule applies.
//   'blocked' : anything else (the tables exist but the role may not read one of them, or only some of them exist): the offer rule cannot be evaluated, so NO price is shown. Never the older rule.
// A failed question is not an answer: it throws, and the caller shows no price.
const OFFER_TABLES = 3;   // provider_services, service_settings, provider_profiles: the tables OFFER_ALLOWED (catalog-engagement-check.js) reads
const catalogState = async () => {
  const r = await db.query("SELECT t.name, (to_regclass('public.' || t.name) IS NOT NULL) AS present, coalesce(has_table_privilege(current_user, to_regclass('public.' || t.name), 'SELECT'), false) AS readable FROM (VALUES ('provider_services'), ('service_settings'), ('provider_profiles')) AS t(name)");
  if (r.length !== OFFER_TABLES) throw new Error('catalog state: unexpected answer');
  if (r.every((x) => x.present === false)) return 'absent';
  if (r.every((x) => x.present === true && x.readable === true)) return 'usable';
  return 'blocked';
};
const LINKED_TO_ACTIVE = 'המחיר משויך להתקשרות פעילה בקטלוג הספקים. יש להשהות אותה בקטלוג לפני שינוי המחיר. לא נשמר דבר.';

module.exports = { ACTIVE_LINK, catalogTablesExist, catalogState, LINKED_TO_ACTIVE };

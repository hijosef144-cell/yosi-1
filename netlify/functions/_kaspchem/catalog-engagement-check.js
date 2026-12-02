'use strict';
// 2.12: the ONE question the hand-off of a request asks of the provider catalog, kept here so that no other file names the catalog tables:
// "is this provider ACTIVE for this service, is the provider itself available (not paused, not archived, capacity not zero), and is the second switch (private.catalog_activation_enabled) open?" Read only. If the catalog tables do not exist (an older
// database) or anything fails, the answer is "no": nothing can be handed over on a guess.
const db = require('./db');
const guards = require('./catalog-guards');

async function engagementReady(professionalId, serviceId) {
  try {
    const open = await guards.activationOpen();
    const rows = await db.query("SELECT (pp.professional_id IS NULL OR (pp.archived_at IS NULL AND (pp.paused_until IS NULL OR pp.paused_until <= now()) AND (pp.capacity_open IS NULL OR pp.capacity_open > 0))) AS available FROM provider_services ps LEFT JOIN provider_profiles pp ON pp.professional_id = ps.professional_id WHERE ps.professional_id = $1 AND ps.service_id = $2 AND ps.activation = 'active'", [professionalId, serviceId]);
    return { switchOpen: open, engaged: rows.length > 0, available: rows.length > 0 && rows[0].available === true };
  } catch (e) {
    return { switchOpen: false, engaged: false, available: false };
  }
}

module.exports = { engagementReady };

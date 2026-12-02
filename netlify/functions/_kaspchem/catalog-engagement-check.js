'use strict';
// 2.12: the ONE question the hand-off of a request asks of the provider catalog, kept here so that no other file names the catalog tables:
// "is this provider ACTIVE for this service, and is the second switch (private.catalog_activation_enabled) open?" Read only. If the catalog tables do not exist (an older
// database) or anything fails, the answer is "no": nothing can be handed over on a guess.
const db = require('./db');
const guards = require('./catalog-guards');

async function engagementReady(professionalId, serviceId) {
  try {
    const open = await guards.activationOpen();
    const rows = await db.query("SELECT 1 FROM provider_services WHERE professional_id = $1 AND service_id = $2 AND activation = 'active'", [professionalId, serviceId]);
    return { switchOpen: open, engaged: rows.length > 0 };
  } catch (e) {
    return { switchOpen: false, engaged: false };
  }
}

module.exports = { engagementReady };

'use strict';
// LOCAL VIEWING SERVER ONLY (never deployed, never connected to Neon, nothing is sent anywhere): the real pages and the real function code on an in-memory Postgres, serving the PRIVATE V6 draft
// (docs/research/drafts-v6/PUBLISHABLE-v6.draft.json, which a Netlify Deploy Preview cannot contain because the folder is git-ignored) with the extended check switched ON, so that it can be tried by hand.
// To see the spouse module: node scripts/add-spouse-module.js   (adds it to that private file; needs docs/research/drafts-v6/spouse-module.texts.json)   then:   node tests/deep-demo-server.js
//   http://localhost:4790/kaspchem/check/deep            the extended check          http://localhost:4790/kaspchem/station   the stand
// The readiness checklist of the real route is NOT satisfied (unverified rules, wording not approved), so this server marks the route ready the same way the tests do. That is a fixture of THIS process only.
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const V6F = path.join(ROOT, 'docs', 'research', 'drafts-v6', 'PUBLISHABLE-v6.draft.json');
if (!fs.existsSync(V6F)) { console.error('The private V6 file is not here: ' + V6F); process.exit(1); }
process.env.TOPICS_FILE = V6F;
const content = require('../netlify/functions/_kaspchem/content');
const rt = content.routes.topics.find((t) => t.kind === 'deep'); rt.unverified = []; rt.approved = true;
const { start } = require('./dev-server');
(async () => {
  const port = Number(process.env.PORT) || 4790;
  const { server } = await start(port, { degradeDeep: false });
  const base = 'http://localhost:' + server.address().port;
  const r = await fetch(base + '/api/kaspchem/admin/settings', { method: 'PUT', headers: { 'x-test-user': 'yosi@example.test|admin', 'x-kaspchem': '1', 'content-type': 'application/json' }, body: JSON.stringify({ key: 'public.deep_enabled', value: true }) });
  if (!r.ok) throw new Error('could not switch the check on in this local server: ' + r.status);
  console.log('Local viewing server (in-memory, invented data): ' + base + '/kaspchem/check/deep   (Ctrl+C to stop)');
})().catch((e) => { console.error(e); process.exit(1); });

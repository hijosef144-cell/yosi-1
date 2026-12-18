'use strict';
// LOCAL REVIEW SERVER of the family route (never deployed, never connected to Neon): the real pages and the real function code on an in-memory Postgres, with the PRIVATE wording and provider names read from a git-ignored folder.
// Every address is invented (example.test) and the mail sink is the only mailbox: nothing can be sent anywhere. Closing the server forgets everything except the owner's review notes, which are kept beside the wording.
//   node tests/family-demo-server.js     ->   http://localhost:4795/review
// FAMILY_DIR names the private folder (family-content.json, family-demo.json). Without it the folder docs/research/handoff-v10 is looked for here and in the main checkout next to this one.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { start } = require('./dev-server');
const db = require('../netlify/functions/_kaspchem/db');
const art = require('../kaspchem/assets/deep-art.js');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const voice = require('../netlify/functions/_kaspchem/family/voice');
const M = require('../scripts/kaspchem-migrate.js');
const ROOT = path.join(__dirname, '..'), FAM = path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'family');

const DIRS = [process.env.FAMILY_DIR, path.join(ROOT, 'docs', 'research', 'handoff-v10'), path.join(ROOT, '..', 'yosi-1', 'docs', 'research', 'handoff-v10')].filter(Boolean);
const privateDir = () => DIRS.find((d) => fs.existsSync(path.join(d, 'family-content.json'))) || null;
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sql = (f) => fs.readFileSync(path.join(ROOT, 'db', f), 'utf8');

const put = (pg, key, value) => pg.query("INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, 'demo') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [key, JSON.stringify(value)]);
// all: every offer open. waiting: what waits for the owner stays closed. today: nothing was opened, agreements as recorded.
const WAITING = ['22', '24', 'financing'];
async function preset(pg, content, demo, name) {
  for (const p of demo.providers) await pg.query("UPDATE provider_services SET agreement_state = CASE WHEN $2 OR ($3 AND NOT service_id = ANY($4::bigint[])) THEN 'signed' ELSE 'draft' END WHERE professional_id = $1", [p.id, name !== 'today', p.signed === true, p.unsigned || []]);
  await pg.query('DELETE FROM offer_settings');
  for (const o of content.offers) {
    const on = name === 'all' || (name === 'waiting' && !WAITING.includes(o.key));
    await pg.query("INSERT INTO offer_settings (offer_key, route_state, prep_when, updated_by) VALUES ($1, $2, $3, 'demo')", [o.key, on ? 'open' : 'hold', ((content.prep || {})[o.key] || {}).when || 'always']);
  }
}

// The owners' corrections, laid over a copy of the wording so that the local questionnaire shows them at once. Something marked for removal gets a condition that is never true: whatever depended on it disappears with it, and no
// rule points at something missing. The original file is never written. An added answer has no meaning yet (what would it lead to?), so it is only listed.
function overlay(original, r) {
  const c = JSON.parse(JSON.stringify(original)), E = r.edits || {}, gone = r.remove || {}, icons = r.icons || {}, NEVER = { any: [] };
  const text = (o, k, path) => { if (typeof E[path] === 'string' && E[path]) o[k] = E[path]; };
  for (const q of c.questions.concat(c.intake)) {
    text(q, 'text', 'q.' + q.id + '.text'); text(q, 'help', 'q.' + q.id + '.help'); if (gone['q.' + q.id]) q.showIf = NEVER;
    for (const o of q.options) { const p = 'q.' + q.id + '.o.' + o.id; text(o, 'label', p); if (art.has(icons[p])) o.icon = icons[p]; if (gone[p]) o.showIf = NEVER; }
  }
  c.intake = c.intake.filter((q) => !gone['q.' + q.id]); c.intake.forEach((q) => { const left = q.options.filter((o) => !gone['q.' + q.id + '.o.' + o.id]); if (left.length) q.options = left; });
  for (const o of c.offers) { const p = 'offer.' + o.key; text(o, 'title', p + '.title'); text(o, 'reason', p + '.reason'); if (c.prep[o.key]) text(c.prep[o.key], 'text', p + '.prep'); for (const k of Object.keys(o.subtypeLabels || {})) text(o.subtypeLabels, k, p + '.sub.' + k); }
  for (const k of Object.keys(c.messages)) text(c.messages, k, 'msg.' + k);
  for (const k of Object.keys(c.entries)) { text(c.entries[k], 'title', 'entry.' + k + '.title'); text(c.entries[k], 'text', 'entry.' + k + '.text'); }
  return c;
}

async function startFamilyDemo(port, opts) {
  const dir = privateDir(); if (!dir) throw new Error('the private folder with family-content.json is not here');
  const content = readJson(path.join(dir, 'family-content.json')), demo = readJson(path.join(dir, 'family-demo.json')), catalog = readJson(path.join(dir, demo.catalog)).catalog, outDir = (opts && opts.notesDir) || path.join(dir, 'owner-review'), notesFile = path.join(outDir, 'corrections.json');
  // the corrections of the owners: one file, kept through every restart. Before the first change of each run the earlier state is copied aside, and every write goes to a temporary file first, so a crash leaves the last good one.
  fs.mkdirSync(outDir, { recursive: true }); let kept = false; const stamp = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()).replace(' ', '-').replace(/:/g, '');
  const readNotes = () => (fs.existsSync(notesFile) ? readJson(notesFile) : { rev: 0, notes: {} });
  const writeNotes = (notes, rev) => { if (!kept && fs.existsSync(notesFile)) fs.copyFileSync(notesFile, path.join(outDir, 'earlier-' + stamp() + '.json')); kept = true; fs.writeFileSync(notesFile + '.tmp', JSON.stringify({ kind: 'kaspchem-family-review', content: content.version, saved: new Date().toISOString(), rev, notes }, null, 1)); fs.renameSync(notesFile + '.tmp', notesFile); };
  mailer.setSink({}); voice.setSink(true);
  if (!process.env.KASPCHEM_IDENTITY_KEY) process.env.KASPCHEM_IDENTITY_KEY = crypto.randomBytes(32).toString('base64');   // of this process only
  if (!(opts && opts.realLimits)) process.env.KASPCHEM_RATE_MAX = '1000';
  const { server, pg } = await start(port);
  await pg.exec(sql('migrations/002-provider-catalog.sql'));
  for (const s of M.splitDdl(sql('migrations/003-price-race-guard.sql'))) await pg.exec(s);
  for (const s of M.splitDdl(sql('migrations/004-family-cases.sql'))) await pg.exec(s);
  for (const s of M.splitDdl(sql('migrations/005-dedupe-identity.sql'))) await pg.exec(s);
  for (const s of M.splitDdl(sql('migrations/006-drafts.sql'))) await pg.exec(s);
  for (const s of M.splitDdl(sql('migrations/007-sign-in-methods.sql'))) await pg.exec(s);
  for (const s of M.splitDdl(sql('migrations/008-staff-roles.sql'))) await pg.exec(s);
  for (const p of demo.providers) {
    await pg.query('INSERT INTO professionals (id, name) VALUES ($1, $2)', [p.id, p.name]);
    await pg.query('INSERT INTO provider_profiles (professional_id, contact_email, contact_phone) VALUES ($1, $2, $3)', [p.id, 'provider' + p.id + '@example.test', '03-500000' + p.id]);
    await pg.query("INSERT INTO portal_accounts (role, email, professional_id, invited_by) VALUES ('provider', $1, $2, 'demo')", ['provider' + p.id + '@example.test', p.id]);
  }
  for (const s of catalog) {
    await pg.query('INSERT INTO services (id, name, topic, active) VALUES ($1, $2, $3, false)', [s.id, s.name, s.topic]);
    await pg.query("INSERT INTO provider_services (professional_id, service_id, activation, contact_state, updated_by) VALUES ($1, $2, 'pending', 'contacted', 'demo')", [s.provider, s.id]);
  }
  await pg.query("INSERT INTO questionnaire_versions (topic, version, status, content, created_by, published_at) VALUES ('family', 1, 'published', $1::jsonb, 'demo', now())", [JSON.stringify(overlay(content, readNotes().notes))]);
  // the price list goes in by the door the owner uses (its checks included); in the demonstration what waits for a decision is shown too, marked in the administration
  const prices = require(path.join(FAM, 'prices.js')); for (const x of readJson(path.join(dir, 'price-list.json')).prices) await prices.save({ email: 'demo' }, x.key, Object.assign({ shown: true }, x), content, async () => {});
  for (const [k, v] of [['public.family_enabled', true], ['private.family_mail_enabled', true], [voice.SWITCH, true], ['meta.environment', 'simulation']]) await put(pg, k, v);
  await preset(pg, content, demo, (opts && opts.preset) || 'all');
  let current = (opts && opts.preset) || 'all';

  const family = require(FAM), admins = (req) => async () => { const u = req.headers['x-test-user']; if (!u) return null; const [email, roles] = u.split('|'); return { email, roles: roles ? roles.split(',') : [] }; };
  const pages = { '/kaspchem/family': 'kaspchem/family.html', '/kaspchem/my': 'kaspchem/my.html', '/kaspchem/provider': 'kaspchem/provider.html', '/review': 'tests/family-demo/review.html', '/review/review.js': 'tests/family-demo/review.js', '/review/review.css': 'tests/family-demo/review.css' };
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
  const original = server.listeners('request').slice(); server.removeAllListeners('request');
  server.on('request', async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), p = url.pathname;
    const send = (o, status, headers) => { res.writeHead(status || 200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers)); res.end(JSON.stringify(o)); };
    try {
      if (pages[p]) {
        let body = fs.readFileSync(path.join(ROOT, pages[p]), 'utf8');
        if (p.startsWith('/kaspchem/')) body = body.replace('</body>', '<a href="/review#walks" style="position:fixed;inset-block-end:14px;inset-inline-start:14px;z-index:60;padding:9px 18px;border-radius:999px;background:#0e3b41;color:#f4d27f;font:700 15px Arial;text-decoration:none;box-shadow:0 3px 12px rgba(0,0,0,.35)">חזרה לביקורת</a></body>');   // only here, on the local server
        res.writeHead(200, { 'Content-Type': types[path.extname(pages[p])] + '; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(body);
      }
      if (p === '/') { res.writeHead(302, { Location: '/review' }); return res.end(); }
      if (!p.startsWith('/__demo/') && !p.startsWith('/api/kaspchem/family/')) return original.forEach((l) => l.call(server, req, res));
      const chunks = []; for await (const c of req) chunks.push(c); const text = Buffer.concat(chunks).toString('utf8');
      if (p.startsWith('/api/kaspchem/family/')) {
        const out = await family.run(new Request('http://' + req.headers.host + req.url, { method: req.method, headers: req.headers, body: req.method === 'GET' ? undefined : text }), admins(req));
        res.writeHead(out.status, Object.assign(Object.fromEntries(out.headers), out.headers.getSetCookie().length ? { 'set-cookie': out.headers.getSetCookie() } : {})); return res.end(await out.text());
      }
      if (req.method !== 'GET' && req.headers['x-kaspchem'] !== '1') return send({ ok: false }, 403);
      const b = text ? JSON.parse(text) : {};
      if (p === '/__demo/content') return send({ content, demo: { families: demo.families, providers: demo.providers }, states: await require(path.join(FAM, 'offers.js')).states(content), prices: (await prices.list(content)).prices, priceNotes: readJson(path.join(dir, 'price-list.json')).decisions || [], preset: current });
      if (p === '/__demo/calls') return send({ calls: voice.calls().reverse() });
      if (p === '/__demo/mail') return send({ mail: mailer.sinkMessages().map((m) => ({ id: m.id, at: m.at, to: m.intended_to, subject: m.subject, text: m.text,
        html: (m.attachments || []).filter((a) => a.cid).reduce((h, a) => h.split('cid:' + a.cid).join('data:' + a.type + ';base64,' + a.content), m.html), files: (m.attachments || []).map((a, i) => ({ name: a.filename, size: a.size, inline: !!a.cid, url: '/__demo/file/' + m.id + '/' + i })) })).reverse() });
      const att = /^\/__demo\/file\/(\d+)\/(\d)$/.exec(p), msg = att && mailer.sinkMessages().find((m) => m.id === Number(att[1])), one = msg && (msg.attachments || [])[Number(att[2])];
      if (one) { res.writeHead(200, { 'Content-Type': one.type, 'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(one.filename) }); return res.end(Buffer.from(one.content, 'base64')); }
      if (p === '/__demo/notes' && req.method === 'POST') {
        const cur = readNotes(); if (!b.notes || typeof b.notes !== 'object') return send({ ok: false }, 400);
        if (Number(b.rev) !== cur.rev) return send({ ok: false, message: 'התיקונים נערכו בחלון אחר' }, 409);   // an older window never writes over a newer one
        writeNotes(b.notes, cur.rev + 1); await pg.query("UPDATE questionnaire_versions SET content = $1::jsonb WHERE topic = 'family'", [JSON.stringify(overlay(content, b.notes))]); return send({ ok: true, rev: cur.rev + 1 });
      }
      if (p === '/__demo/notes') return send(readNotes());
      if (p === '/__demo/export' && req.method === 'POST') {   // one readable file, and beside it the same list for the work that follows
        const name = 'family-corrections-' + stamp(); fs.writeFileSync(path.join(outDir, name + '.html'), String(b.html || '')); fs.writeFileSync(path.join(outDir, name + '.json'), JSON.stringify(b.data || {}, null, 1)); return send({ ok: true, name, folder: outDir });
      }
      const file = /^\/__demo\/exported\/(family-corrections-[0-9-]+\.html)$/.exec(p);
      if (file && fs.existsSync(path.join(outDir, file[1]))) { res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, url.searchParams.get('download') ? { 'Content-Disposition': 'attachment; filename="' + file[1] + '"' } : {})); return res.end(fs.readFileSync(path.join(outDir, file[1]))); }
      if (p === '/__demo/preset' && req.method === 'POST' && ['all', 'waiting', 'today'].includes(b.name)) { await preset(pg, content, demo, b.name); current = b.name; return send({ ok: true }); }
      if (p === '/__demo/clock' && req.method === 'POST') { await pg.exec("UPDATE case_outbox SET sent_at = sent_at - interval '25 hours' WHERE kind = 'provider_referral' AND state = 'sent'"); return send({ ok: true }); }   // as if 25 hours went by
      if (p === '/__demo/enter' && req.method === 'POST') {   // the real way in (a code by e-mail, read here from the sink), in one click
        const portal = require(path.join(FAM, 'portal.js')), event = { headers: req.headers, rawUrl: 'http://' + req.headers.host + req.url };
        const asked = await portal.requestCode(event, b); const m = mailer.sinkMessages().filter((x) => x.intended_to === b.email && /קוד הכניסה/.test(x.subject)).pop();
        if (!m) return send({ ok: false, message: 'אין פנייה עם הכתובת הזו' }, 404);
        const r = await portal.verifyCode(event, Object.assign({ code: /\d{6}/.exec(m.text)[0], ticket: asked.ticket }, b));
        if (b.role === 'family') await db.query("INSERT INTO case_links (case_id, account_id) SELECT c.id, a.id FROM family_cases c JOIN portal_accounts a ON a.role = 'family' AND a.email = lower(c.contact_email) WHERE a.email = $1 ON CONFLICT DO NOTHING", [b.email]);
        return send({ ok: true }, 200, { 'Set-Cookie': r.setCookie });
      }
      if (p === '/__demo/people') return send({ families: (await pg.query('SELECT DISTINCT ON (contact_email) contact_email AS email, contact_name AS name, id FROM family_cases ORDER BY contact_email, id DESC')).rows, providers: demo.providers.map((x) => ({ name: x.name, email: 'provider' + x.id + '@example.test' })) });
      return send({ ok: false }, 404);
    } catch (e) { console.error(e); if (!res.headersSent) send({ ok: false }, 500); }
  });
  return { server, pg, content, demo, preset: (n) => preset(pg, content, demo, n), close: () => new Promise((r) => { server.close(() => r()); if (server.closeAllConnections) server.closeAllConnections(); pg.close().catch(() => {}); mailer.setSink(null); voice.setSink(false); }) };
}

module.exports = { startFamilyDemo, privateDir, overlay };
if (require.main === module) startFamilyDemo(Number(process.env.PORT) || 4795).then((d) => console.log('Family review (in memory, invented addresses): http://localhost:' + d.server.address().port + '/review   (Ctrl+C to stop)')).catch((e) => { console.error(e); process.exit(1); });

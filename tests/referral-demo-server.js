'use strict';
// LOCAL TEST SERVER ONLY (never deployed, never connected to Neon): the real pages and the real function code on an in-memory Postgres (PGlite) with the catalog tables and INVENTED data: one service
// of the topic "tax-refunds" ("[דמו] ..."), one invented provider with an example.test address, the price approved and public, the engagement active, the gate and the automatic referral open.
// The mail sink is the only mailbox: nothing can be sent anywhere, and no real provider address exists in this file. Used by tests/e2e/referral-flow.spec.js.
//   /__demo/sink.json       the messages in the sink          /__demo/switch?open=0|1   the stop switch of THIS server
const fs = require('fs'); const path = require('path');
const { start } = require('./dev-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const M = require('../scripts/kaspchem-migrate.js');
const ROOT = path.join(__dirname, '..');
const M002 = fs.readFileSync(path.join(ROOT, 'db', 'migrations', '002-provider-catalog.sql'), 'utf8'), M003 = fs.readFileSync(path.join(ROOT, 'db', 'migrations', '003-price-race-guard.sql'), 'utf8');

// opts.multi (1.1 item 16): a second invented provider with one service of another topic, and the switch for choosing several services. /__demo/multi?on=0|1 turns that switch.
async function startReferralDemo(port, opts) {
  mailer.setSink({});
  const { server, pg } = await start(port);
  await pg.exec(M002); for (const stmt of M.splitDdl(M003)) await pg.exec(stmt);
  await pg.exec(`
    INSERT INTO services (id, name, topic, description, active) VALUES (501, '[דמו] בדיקת והגשת החזר מס', 'tax-refunds', 'נתוני דמה', true), (502, '[דמו] תיאום מס', 'tax-refunds', 'נתוני דמה', true);
    INSERT INTO service_settings (service_id, code, finding_tags, topics, legal_cleared, legal_cleared_by, legal_cleared_at, legal_note, offered) VALUES
      (501, 'demo-refund', '{}', '{tax-refunds}', true, 'demo@example.test', now(), 'דמו', true), (502, 'demo-coordination', '{}', '{tax-refunds}', true, 'demo@example.test', now(), 'דמו', true);
    INSERT INTO professionals (id, name, topics) VALUES (701, '[דמו] נותן שירות לדוגמה', '{}');
    INSERT INTO provider_profiles (professional_id, business_name, contact_email) VALUES (701, '[דמו] משרד לדוגמה', 'demo-provider@example.test');
    INSERT INTO pricing (id, service_id, professional_id, label, price, approved, approved_by, approved_at, public) VALUES
      (601, 501, 701, '[דמו] בדיקת והגשת החזר מס', 120, true, 'demo@example.test', now(), true), (602, 502, 701, '[דמו] תיאום מס', 80, true, 'demo@example.test', now(), true);
    INSERT INTO provider_services (professional_id, service_id, activation, contact_state, agreement_state, pricing_model, pricing_id, external_ref, updated_by) VALUES
      (701, 501, 'pending', 'active', 'signed', 'fixed', 601, 'DEMO-1', 'demo'), (701, 502, 'pending', 'active', 'signed', 'fixed', 602, 'DEMO-2', 'demo');
    UPDATE provider_services SET activation = 'active' WHERE professional_id = 701;
    INSERT INTO settings (key, value, updated_by) VALUES ('private.catalog_activation_enabled', 'true', 'demo'), ('private.referral_email_enabled', 'true', 'demo'), ('meta.environment', '"simulation"', 'demo') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    UPDATE settings SET value = 'true' WHERE key = 'public.legal_approved';`);
  if (opts && opts.multi) await pg.exec(`
    INSERT INTO services (id, name, topic, description, active) VALUES (503, '[דמו] בדיקת תנאי המשכנתה', 'mortgage', 'נתוני דמה', true);
    INSERT INTO service_settings (service_id, code, finding_tags, topics, legal_cleared, legal_cleared_by, legal_cleared_at, legal_note, offered) VALUES (503, 'demo-mortgage', '{}', '{mortgage}', true, 'demo@example.test', now(), 'דמו', true);
    INSERT INTO professionals (id, name, topics) VALUES (702, '[דמו] יועץ משכנתאות לדוגמה', '{}');
    INSERT INTO provider_profiles (professional_id, business_name, contact_email) VALUES (702, '[דמו] משרד משכנתאות לדוגמה', 'demo-mortgage@example.test');
    INSERT INTO pricing (id, service_id, professional_id, label, price, approved, approved_by, approved_at, public) VALUES (603, 503, 702, '[דמו] בדיקת תנאי המשכנתה', 350, true, 'demo@example.test', now(), true);
    INSERT INTO provider_services (professional_id, service_id, activation, contact_state, agreement_state, pricing_model, pricing_id, external_ref, updated_by) VALUES (702, 503, 'pending', 'active', 'signed', 'fixed', 603, 'DEMO-3', 'demo');
    UPDATE provider_services SET activation = 'active' WHERE professional_id = 702;
    INSERT INTO settings (key, value, updated_by) VALUES ('public.multi_service_enabled', 'true', 'demo') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;`);
  const original = server.listeners('request').slice(); server.removeAllListeners('request');
  server.on('request', async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (url.pathname === '/__demo/sink.json') return send(mailer.sinkMessages().map((m) => ({ id: m.id, to: m.intended_to, replyTo: m.replyTo, subject: m.subject, text: m.text })));
    if (url.pathname === '/__demo/switch') { const open = url.searchParams.get('open') === '1'; await pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('private.referral_email_enabled', $1::jsonb, 'demo') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(open)]); return send({ ok: true, open }); }
    if (url.pathname === '/__demo/multi') { const on = url.searchParams.get('on') === '1'; await pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('public.multi_service_enabled', $1::jsonb, 'demo') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(on)]); return send({ ok: true, on }); }
    original.forEach((l) => l.call(server, req, res));
  });
  return { server, pg, close: () => new Promise((r) => { server.close(() => r()); pg.close().catch(() => {}); mailer.setSink(null); }) };
}
module.exports = { startReferralDemo };

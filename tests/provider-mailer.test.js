'use strict';
// Owner's safety rule (3.12): no test message may ever reach a real provider. Proved here, with no network and no real address anywhere:
//  - the decision (live / sink / blocked) for every combination of host, database environment, mode, stop switch and context;
//  - in sink mode no SMTP connection is ever created (nodemailer is spied on) and the message is only in the sink box;
//  - live delivery needs every condition; a failing or hanging transport becomes "mail_failed", never a silent success;
//  - no real provider address exists in any tracked source or test file; only provider-mailer.js (and the older internal alert) may create a transport.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');

const ENV_KEYS = ['KASPCHEM_PROVIDER_MAIL_MODE', 'NODE_ENV', 'NETLIFY_DEV', 'CONTEXT', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'KASPCHEM_MAIL_SINK_DIR', 'KASPCHEM_PROVIDER_MAIL_TIMEOUT_MS'];
function withEnv(vars, fn) {
  const saved = {}; for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }   // an undefined value must delete the variable (assigning it would store the text "undefined")
  const done = () => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } mailer.setLiveTransportFactory(null); mailer.setSink(null); };
  return Promise.resolve().then(fn).finally(done);
}
const PROD = { host: 'kaspchem.com', dbEnv: 'production', switchOpen: true };
const LIVE_ENV = { KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x' };
const MSG = { to: 'provider@example.test', replyTo: 'family@example.test', subject: 'נושא בדיקה', text: 'גוף\nשורה', html: '<p dir="rtl">גוף</p>' };

test('decision: live needs ALL six conditions, and each missing one blocks or sinks (never sends)', async () => {
  await withEnv(LIVE_ENV, () => {
    assert.equal(mailer.decide(PROD).mode, 'live');
    assert.equal(mailer.decide({ ...PROD, host: 'www.kaspchem.com:443' }).mode, 'live', 'port and case are ignored');
    assert.equal(mailer.decide({ ...PROD, host: 'matzpenkalkali.com' }).mode, 'live');
    const blocked = (ctx, reason) => { const d = mailer.decide(ctx); assert.equal(d.mode, 'blocked', JSON.stringify(ctx)); assert.equal(d.reason, reason); };
    blocked({ ...PROD, switchOpen: false }, 'stop_switch_closed');
    blocked({ ...PROD, switchOpen: undefined }, 'stop_switch_closed');
    blocked({ ...PROD, switchOpen: 'true' }, 'stop_switch_closed');   // only the boolean true
    blocked({ ...PROD, host: 'deploy-preview-13--matzpenkalkali.netlify.app' }, 'production_database_from_non_production_host');
    blocked({ ...PROD, host: 'localhost:4181' }, 'production_database_from_non_production_host');
    blocked({ ...PROD, host: '' }, 'production_database_from_non_production_host');
    blocked({ ...PROD, host: 'kaspchem.com.evil.example' }, 'production_database_from_non_production_host');
    blocked({ ...PROD, dbEnv: 'test' }, 'production_host_without_production_database');
    blocked({ ...PROD, dbEnv: undefined }, 'production_host_without_production_database');
  });
  await withEnv({ ...LIVE_ENV, KASPCHEM_PROVIDER_MAIL_MODE: undefined }, () => assert.equal(mailer.decide(PROD).reason, 'live_mode_not_enabled'));
  await withEnv({ ...LIVE_ENV, KASPCHEM_PROVIDER_MAIL_MODE: 'sink' }, () => assert.equal(mailer.decide(PROD).reason, 'live_mode_not_enabled'));
  await withEnv({ ...LIVE_ENV, KASPCHEM_PROVIDER_MAIL_MODE: 'LIVE ' }, () => assert.equal(mailer.decide(PROD).mode, 'live', 'case and spaces of the variable are tolerated'));
  await withEnv({ ...LIVE_ENV, KASPCHEM_PROVIDER_MAIL_MODE: 'lvie' }, () => assert.equal(mailer.decide(PROD).reason, 'unknown_mail_mode', 'a typo in the mode blocks everything'));
  await withEnv({ ...LIVE_ENV, GMAIL_APP_PASSWORD: undefined }, () => assert.equal(mailer.decide(PROD).reason, 'smtp_not_configured'));
  for (const [k, v] of [['NODE_ENV', 'test'], ['NETLIFY_DEV', 'true'], ['CONTEXT', 'deploy-preview'], ['CONTEXT', 'branch-deploy'], ['CONTEXT', 'dev']])
    await withEnv({ ...LIVE_ENV, [k]: v }, () => assert.equal(mailer.decide(PROD).reason, 'test_context_on_production', k + '=' + v));
});

test('decision: a non-production database is a sink only when a sink was configured on purpose, otherwise blocked; live mode in the environment never makes it live', async () => {
  await withEnv({}, () => {
    assert.equal(mailer.decide({ host: 'localhost:4181', dbEnv: undefined, switchOpen: true }).reason, 'no_sink_configured', 'no sink: blocked');
    mailer.setSink({});
    assert.equal(mailer.decide({ host: 'localhost:4181', dbEnv: undefined, switchOpen: true }).mode, 'sink');
    assert.equal(mailer.decide({ host: 'deploy-preview-1--x.netlify.app', dbEnv: 'test', switchOpen: true }).mode, 'sink');
  });
  await withEnv(LIVE_ENV, () => {
    mailer.setSink({});
    for (const ctx of [{ host: 'localhost', dbEnv: 'test' }, { host: 'deploy-preview-1--x.netlify.app', dbEnv: undefined }, { host: 'main--x.netlify.app', dbEnv: 'staging' }, { host: 'localhost', dbEnv: 'simulation', switchOpen: true }])
      assert.equal(mailer.decide(ctx).mode, 'sink', 'live variable set, still a sink: ' + JSON.stringify(ctx));
  });
  await withEnv({ KASPCHEM_MAIL_SINK_DIR: 'C:/nowhere/sink' }, () => assert.equal(mailer.decide({ host: 'localhost', dbEnv: 'test' }).mode, 'sink', 'a sink folder in the environment counts as a configured sink'));
});

test('sink: the message is built exactly as for delivery, kept in the box, and NO SMTP connection is ever created (nodemailer is spied on)', async () => {
  const nm = require('nodemailer'); const real = nm.createTransport; const calls = [];
  nm.createTransport = (opts) => { calls.push(opts); return real.call(nm, opts); };
  try {
    await withEnv({ ...LIVE_ENV }, async () => {   // even with the live variables present
      mailer.setSink({});
      const r = await mailer.send(MSG, { host: 'localhost:4181', dbEnv: 'simulation', switchOpen: true });
      assert.equal(r.mode, 'sink'); assert.ok(r.messageId);
      assert.deepEqual(calls, [{ jsonTransport: true }], 'the only transport ever created is the one with no network');
      const box = mailer.sinkMessages(); assert.equal(box.length, 1);
      assert.equal(box[0].intended_to, 'provider@example.test'); assert.equal(box[0].subject, MSG.subject); assert.equal(box[0].replyTo, 'family@example.test');
      assert.ok(/גוף/.test(box[0].text) && /<p dir="rtl">/.test(box[0].html));
      assert.ok(!/sender@example\.test/.test(JSON.stringify(box[0])), 'the sender account is not used in a sink');
      mailer.clearSink(); assert.equal(mailer.sinkMessages().length, 0);
    });
  } finally { nm.createTransport = real; }
});

test('blocked: nothing is built and no transport is created (no sink, unknown mode, production without live mode, production database from a preview)', async () => {
  const nm = require('nodemailer'); const real = nm.createTransport; let created = 0; nm.createTransport = (o) => { created++; return real.call(nm, o); };
  try {
    const cases = [
      [{}, { host: 'localhost', dbEnv: 'test' }, 'no_sink_configured'],
      [{ KASPCHEM_PROVIDER_MAIL_MODE: 'oops' }, { host: 'localhost', dbEnv: 'test' }, 'unknown_mail_mode'],
      [{ GMAIL_USER: 'a@example.test', GMAIL_APP_PASSWORD: 'x' }, { ...PROD }, 'live_mode_not_enabled'],
      [{ ...LIVE_ENV }, { ...PROD, host: 'deploy-preview-13--matzpenkalkali.netlify.app' }, 'production_database_from_non_production_host'],
    ];
    for (const [env, ctx, reason] of cases) await withEnv(env, async () => {
      await assert.rejects(() => mailer.send(MSG, ctx), (e) => e.code === 'mail_blocked' && e.reason === reason, reason);
    });
    assert.equal(created, 0, 'a blocked message creates no transport at all');
  } finally { nm.createTransport = real; }
});

test('live: delivered through the transport when every condition holds; a failing, a hanging and an erroring transport all become mail_failed (never success)', async () => {
  await withEnv({ ...LIVE_ENV, KASPCHEM_PROVIDER_MAIL_TIMEOUT_MS: '60' }, async () => {
    const sent = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { sent.push(m); return { messageId: '<abc@mail>' }; } }));
    const r = await mailer.send(MSG, PROD);
    assert.deepEqual(r, { mode: 'live', messageId: '<abc@mail>' }); assert.equal(sent.length, 1); assert.equal(sent[0].to, 'provider@example.test'); assert.deepEqual(sent[0].from, { name: 'כספכם', address: 'sender@example.test' }); assert.equal(sent[0].replyTo, 'family@example.test');
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('Invalid login'), { code: 'EAUTH' }); } }));
    await assert.rejects(() => mailer.send(MSG, PROD), (e) => e.code === 'mail_failed' && e.cause.code === 'EAUTH', 'SMTP refusal');
    mailer.setLiveTransportFactory(() => ({ sendMail: () => new Promise(() => {}) }));
    await assert.rejects(() => mailer.send(MSG, PROD), (e) => e.code === 'mail_failed' && e.cause.code === 'ETIMEDOUT', 'a transport that never answers');
    mailer.setLiveTransportFactory(() => { throw new Error('cannot create'); });
    await assert.rejects(() => mailer.send(MSG, PROD), (e) => e.code === 'mail_failed', 'the transport cannot be created');
  });
});

test('recipient: exactly one plain address; lists, names with brackets, empty and malformed values are refused before anything happens', async () => {
  await withEnv({}, async () => {
    mailer.setSink({});
    for (const to of ['', null, 'a@b', 'a@example.test, b@example.test', 'a@example.test;b@example.test', 'Name <a@example.test>', 'a b@example.test'])
      await assert.rejects(() => mailer.send({ ...MSG, to }, { host: 'localhost', dbEnv: 'test' }), (e) => e.code === 'mail_bad_recipient', JSON.stringify(to));
    assert.equal(mailer.sinkMessages().length, 0);
  });
});

test('hygiene: no real provider address in any tracked source or test; only provider-mailer.js and the internal alert may create a mail transport; referral code never touches nodemailer', () => {
  const ROOT = path.join(__dirname, '..'); const hits = [], makers = [];
  const real = ['askal', '5719'].join('');   // built from parts so that this file does not contain the address itself
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name), rel = path.relative(ROOT, full).replace(/\\/g, '/');
      if (e.isDirectory()) { if (!['node_modules', '.git', 'docs', '.netlify', 'test-results', 'playwright-report'].includes(e.name)) walk(full); continue; }
      if (!/\.(js|mjs|cjs|html|json|toml|sql|md|txt|css)$/i.test(e.name) || fs.statSync(full).size > 3000000) continue;
      const t = fs.readFileSync(full, 'utf8');
      if (t.toLowerCase().includes(real)) hits.push(rel);
      if (/createTransport\s*\(/.test(t) && /netlify\/functions\//.test(rel)) makers.push(rel);
    }
  })(ROOT);
  assert.deepEqual(hits, [], 'a real provider address is in: ' + hits.join(', '));
  assert.deepEqual(makers.sort(), ['netlify/functions/_kaspchem/ops-alert.js', 'netlify/functions/_kaspchem/provider-mailer.js', 'netlify/functions/send-results.js'].sort(), 'who creates a transport: ' + makers.join(', '));
  const ref = path.join(ROOT, 'netlify', 'functions', '_kaspchem', 'referral.js');
  if (fs.existsSync(ref)) { const t = fs.readFileSync(ref, 'utf8'); assert.ok(!/nodemailer|createTransport|setLiveTransportFactory/.test(t), 'referral.js sends only through provider-mailer.send'); }
  for (const f of fs.readdirSync(path.join(ROOT, 'netlify', 'functions', '_kaspchem')).filter((x) => x.endsWith('.js') && x !== 'provider-mailer.js')) {
    const t = fs.readFileSync(path.join(ROOT, 'netlify', 'functions', '_kaspchem', f), 'utf8'); assert.ok(!/setLiveTransportFactory/.test(t), f + ' must not install a live transport');
  }
});

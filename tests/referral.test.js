'use strict';
// 3.12 (owner): the family picks one service, confirms the transfer to THAT provider in the form, and the request is e-mailed to the provider automatically, with no administrator in between.
// Proved here on the real tables, grants and triggers (the catalog world, in-memory Postgres), with NO network and NO real address:
//  - the flow end to end into the MAIL SINK (what is in the message and what is not; what is stored; what the family is told);
//  - the safety net: every way of reaching a provider by mistake (preview host on the production database, live mode missing, stop switch, unknown mode, no sink) sends nothing;
//  - duplicates, concurrent attempts, a failing SMTP, a hanging SMTP, retries with a cap, the immediate stop;
//  - nothing but the lawful fields leaves: no ID number, no document, no raw answer; and the public answers never carry an address.
const test = require('node:test');
const assert = require('node:assert/strict');
const { world, closeAll } = require('./fixtures/catalog-world.js');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const referral = require('../netlify/functions/_kaspchem/referral');
const lead = require('../netlify/functions/kaspchem-lead.js');
require('./fake-dns');   // no test asks the real DNS about an address
const content = require('../netlify/functions/_kaspchem/content');
const engine = require('../kaspchem/assets/engine.js');

// every referral test runs with nodemailer spied on: the only transport that may ever be created is the one with no network
const nm = require('nodemailer'); const realCreate = nm.createTransport; const created = [];
nm.createTransport = (o) => { created.push(o); return realCreate.call(nm, o); };
test.after(() => { nm.createTransport = realCreate; closeAll(); });
test.after(() => assert.ok(created.every((o) => o && o.jsonTransport === true), 'no SMTP transport was created in any referral test: ' + JSON.stringify(created.filter((o) => !(o && o.jsonTransport)))));

const ENV_KEYS = ['KASPCHEM_PROVIDER_MAIL_MODE', 'NODE_ENV', 'NETLIFY_DEV', 'CONTEXT', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'KASPCHEM_MAIL_SINK_DIR', 'KASPCHEM_PROVIDER_MAIL_TIMEOUT_MS', 'KASPCHEM_RATE_MAX', 'KASPCHEM_RATE_GLOBAL', 'KASPCHEM_HASH_SALT'];
async function withEnv(vars, fn) {
  const saved = {}; for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.KASPCHEM_RATE_MAX = '1000'; process.env.KASPCHEM_RATE_GLOBAL = '100000';
  for (const [k, v] of Object.entries(vars || {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } mailer.setLiveTransportFactory(null); mailer.setSink(null); }
}
const ANSWERS = { work: 'part', multi: 'yes', filed: 'no', family: 'no', deposits: 'no' };
const FAMILY = { name: 'דנה לוי', phone: '0501234567', email: 'family@example.test' };
const PROVIDER_EMAIL = 'provider@example.test';

// the catalog world with price 7 (service 11, provider 21) fully offered: public, an active engagement bound to it, cleared service, activation switch open; the gate and the referral switch open
async function offered(w, extra) {
  const o = extra || {};
  await w.owner("UPDATE pricing SET public = true WHERE id = 7");
  await w.owner("UPDATE services SET topic = 'tax-refunds' WHERE id = 11");
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', activation = 'active' WHERE professional_id = 21 AND service_id = 11");
  await w.owner("INSERT INTO provider_profiles (professional_id, contact_email) VALUES (21, '" + PROVIDER_EMAIL + "') ON CONFLICT (professional_id) DO UPDATE SET contact_email = EXCLUDED.contact_email");
  await w.setSetting('private.catalog_activation_enabled', true);
  await w.setSetting('public.legal_approved', true);
  if (o.referralSwitch !== false) await w.setSetting('private.referral_email_enabled', true);
  if (o.dbEnv) await w.setSetting('meta.environment', o.dbEnv);
}
const post = (b, host) => lead.handler({ httpMethod: 'POST', headers: { host: host || 'localhost', origin: 'http://' + (host || 'localhost'), 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' }, body: JSON.stringify(b) });
const form = (over) => Object.assign({ topic: 'tax-refunds', answers: ANSWERS, website: '', consentContact: true, pricingId: 7, consentTransfer: true, consentVersion: 'single-2026-12-v1' }, FAMILY, over || {});
const parse = (r) => JSON.parse(r.body);
const ledger = async (w) => (await w.owner("SELECT key, value FROM settings WHERE key LIKE 'private.referral.%' ORDER BY key")).map((r) => ({ key: r.key, v: r.value }));
const counts = async (w) => ({ applicants: await w.count('applicants'), requests: await w.count('treatment_requests'), ledger: (await ledger(w)).length });

test('the answers used by the tests are valid and produce the finding that the message must carry (so the tests prove something)', () => {
  const topic = content.seed.topics.find((t) => t.id === 'tax-refunds');
  assert.equal(engine.validateAnswers(topic, ANSWERS), true);
  const res = engine.evaluate(topic, ANSWERS); assert.equal(res.outcome, 'found'); assert.ok(res.findings.some((f) => f.id === 'tx-multi'));
});

test('FLOW into the mail sink: stored first, one message with the lawful fields only, the ledger without personal details, the request assigned and noted, the family told in words', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const r = await post(form()); assert.equal(r.statusCode, 200); const j = parse(r);
    assert.equal(j.ok, true); assert.ok(j.ref > 0);
    assert.deepEqual(j.referral, { status: 'sunk', provider: (await w.owner('SELECT name FROM professionals WHERE id = 21'))[0].name, service: (await w.owner('SELECT name FROM services WHERE id = 11'))[0].name, mail_mode: 'sink' });
    assert.ok(!JSON.stringify(j).includes('@'), 'the answer to the browser carries no address');
    // the request: stored with the chosen service and provider, moved on by the system, with a note
    const [req] = await w.owner('SELECT service_id, professional_id, status, consent_contact FROM treatment_requests WHERE id = $1', [j.ref]);
    assert.deepEqual([req.service_id, req.professional_id, req.status, req.consent_contact], [11, 21, 'in_progress', true]);
    const notes = await w.owner("SELECT author, body FROM request_notes WHERE request_id = $1", [j.ref]); assert.equal(notes.length, 1); assert.equal(notes[0].author, 'system:referral'); assert.match(notes[0].body, /בתיבת בדיקות בלבד/);
    // exactly one message, to the provider's address (intended: a sink never delivers)
    const box = mailer.sinkMessages(); assert.equal(box.length, 1); const m = box[0];
    assert.equal(m.intended_to, PROVIDER_EMAIL); assert.equal(m.replyTo, FAMILY.email); assert.deepEqual([m.from.name, m.from.address], ['כספכם', 'sink@kaspchem.invalid']); assert.match(m.text, /ב־\u2066\d{2}\.\d{2}\.\d{4}\u2069 בשעה \u2066\d{2}:\d{2}\u2069/, 'the consent time: date and time apart, left to right, Israeli format');
    assert.match(m.subject, new RegExp('מספר ' + j.ref)); assert.match(m.subject, /פנייה חדשה מכספכם/);
    for (const part of [FAMILY.name, FAMILY.phone, FAMILY.email, 'עבודה חלקית או אצל כמה מעסיקים', 'המחיר המוסכם לשירות זה', 'השירות נבחר על ידי הפונה. הבדיקה באתר היא כללית ואינה קובעת צורך או זכאות', 'single-2026-12-v1', 'לא נמסרו: מספר זהות, מסמכים ותשובות הבדיקה המלאות']) { assert.ok(m.text.includes(part), 'text carries: ' + part); }
    assert.ok(m.html.includes(FAMILY.name) && /dir="rtl"/.test(m.html));
    // what must NOT be in it: any raw answer key or value, any ID-number-like value
    for (const bad of ['"work"', '"multi"', 'answers', 'part', 'consent_ip_hash', 'ת.ז']) assert.ok(!m.text.includes(bad) || bad === 'part' && !/\bpart\b/.test(m.text), 'not in the message: ' + bad);
    assert.ok(!/\b\d{9}\b/.test(m.text), 'no nine-digit identity number');
    // the ledger: state and consent record, ids and field names only (no name, phone or e-mail of the family)
    const L = await ledger(w); assert.equal(L.length, 1); assert.equal(L[0].key, 'private.referral.' + j.ref + '.11');
    assert.deepEqual([L[0].v.status, L[0].v.attempts, L[0].v.mail_mode, L[0].v.consent_version, L[0].v.recipient], ['sunk', 1, 'sink', 'single-2026-12-v1', PROVIDER_EMAIL]);
    assert.deepEqual(L[0].v.fields_sent, referral.FIELDS_SENT); assert.ok(L[0].v.consent_at && L[0].v.sent_at);
    const flat = JSON.stringify(L[0].v); for (const pii of [FAMILY.name, FAMILY.phone, FAMILY.email]) assert.ok(!flat.includes(pii), 'ledger holds no ' + pii);
    // the journal and the own alert (no personal details in either)
    const acts = (await w.audits("entity = 'request' AND entity_id = '" + j.ref + "'")).map((a) => a.action); assert.deepEqual(acts, ['referral.created', 'referral.sunk']);
    assert.ok(w.alerts.some((a) => /התקבלה פנייה חדשה/.test(a.subject)) && w.alerts.every((a) => !a.text.includes(FAMILY.phone)));
  });
  await w.pg.close();
});

test('the public configuration carries the service and the provider NAME for the chooser, never an address, and says whether the automatic route is open (the stop switch)', async () => {
  const w = await world({ guard003: true }); await offered(w);
  const p = (await w.publicPrices()).find((x) => Number(x.id) === 7);
  assert.equal(p.service_id, 11); assert.equal(p.referral, true); assert.ok(p.provider && !JSON.stringify(p).includes('@') && !JSON.stringify(p).includes('example.test'));
  await w.setSetting('private.referral_email_enabled', false);
  assert.equal((await w.publicPrices()).find((x) => Number(x.id) === 7).referral, false, 'switch closed: the chooser is not offered');
  await w.setSetting('private.referral_email_enabled', undefined);
  assert.equal((await w.publicPrices()).find((x) => Number(x.id) === 7).referral, false, 'no switch row: closed');
  await w.pg.close();
});

test('REFUSED with nothing stored and nothing sent: no transfer consent, a closed stop switch, an offer that is gone, a wrong topic, a deep or router topic, a gate that is closed', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); const before = await counts(w);
    const refuse = async (over, status, code, label) => { const r = await post(form(over)); assert.equal(r.statusCode, status, label); assert.equal(parse(r).error, code, label); assert.deepEqual(await counts(w), before, label + ': nothing stored'); assert.equal(mailer.sinkMessages().length, 0, label + ': nothing sent'); };
    await refuse({ consentTransfer: false }, 400, 'transfer_consent_required', 'no transfer consent');
    await refuse({ consentTransfer: undefined }, 400, 'transfer_consent_required', 'transfer consent missing');
    await refuse({ consentTransfer: 'true' }, 400, 'transfer_consent_required', 'only the boolean true counts');
    await refuse({ consentContact: false }, 400, 'consent_required', 'no contact consent');
    await refuse({ pricingId: 999 }, 409, 'offer_unavailable', 'unknown price');
    await refuse({ pricingId: 'x' }, 409, 'offer_unavailable', 'not a number');
    await refuse({ topic: 'housing' }, 400, 'bad_service', 'a service of another topic');
    await refuse({ topic: 'quick' }, 400, 'bad_topic', 'a router topic');
    await w.setSetting('private.referral_email_enabled', false); await refuse({}, 409, 'offer_unavailable', 'stop switch closed');
    await w.setSetting('private.referral_email_enabled', true);
    await w.owner("UPDATE provider_profiles SET paused_until = now() + interval '2 days' WHERE professional_id = 21"); await refuse({}, 409, 'offer_unavailable', 'provider paused');
    await w.owner("UPDATE provider_profiles SET paused_until = NULL WHERE professional_id = 21");
    await w.owner("UPDATE provider_profiles SET contact_email = NULL WHERE professional_id = 21"); await refuse({}, 409, 'offer_unavailable', 'provider without an address');
    await w.owner("UPDATE provider_profiles SET contact_email = '" + PROVIDER_EMAIL + "' WHERE professional_id = 21");
    await w.setSetting('private.catalog_activation_enabled', false); await refuse({}, 409, 'offer_unavailable', 'activation switch closed');
    await w.setSetting('private.catalog_activation_enabled', true);
    await w.setSetting('public.legal_approved', false); await refuse({}, 403, 'not_open', 'request gate closed');
    await w.setSetting('public.legal_approved', true);
    const r = await post(form()); assert.equal(r.statusCode, 200, 'and everything restored: it works again');
  });
  await w.pg.close();
});

test('the older route is unchanged: a request without a service is stored as before, no referral, no message, and the answer has the old shape', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); const r = await post(form({ pricingId: undefined, consentTransfer: undefined })); const j = parse(r);
    assert.deepEqual(Object.keys(j).sort(), ['ok', 'ref']); assert.equal((await ledger(w)).length, 0); assert.equal(mailer.sinkMessages().length, 0);
    const [req] = await w.owner('SELECT service_id, professional_id, status FROM treatment_requests WHERE id = $1', [j.ref]); assert.deepEqual([req.service_id, req.professional_id, req.status], [null, null, 'new']);
  });
  await w.pg.close();
});

test('SAFETY NET: a Deploy Preview or a local server in front of the PRODUCTION database creates no referral and sends nothing; production without live mode holds the referral and sends nothing', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv({ KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {
    mailer.setSink({}); let sends = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { sends++; return { messageId: 'x' }; } }));
    const before = await counts(w);
    for (const host of ['deploy-preview-13--matzpenkalkali.netlify.app', 'main--matzpenkalkali.netlify.app', 'localhost', 'kaspchem.com.evil.example', '']) {
      const r = await post(form(), host); assert.equal(r.statusCode, 409, 'host ' + JSON.stringify(host)); assert.equal(parse(r).error, 'offer_unavailable');
    }
    assert.deepEqual(await counts(w), before, 'nothing stored by any of them'); assert.equal(sends, 0); assert.equal(mailer.sinkMessages().length, 0);
    // a preview whose Host and URL disagree is treated as unknown, never as production
    assert.equal(referral.hostOf({ headers: { host: 'kaspchem.com' }, rawUrl: 'https://deploy-preview-1--x.netlify.app/api' }), '');
  });
  await withEnv({ GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {   // production host, production database, but the live mode variable is not set
    mailer.setSink({}); let sends = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { sends++; return {}; } }));
    const r = await post(form(), 'kaspchem.com'); const j = parse(r); assert.equal(r.statusCode, 200); assert.equal(j.referral.status, 'held');
    assert.equal(sends, 0); assert.equal(mailer.sinkMessages().length, 0, 'no sink on production data either');
    const L = await ledger(w); assert.deepEqual([L[0].v.status, L[0].v.attempts, L[0].v.last_error], ['held', 0, 'mail_blocked:live_mode_not_enabled']);
    assert.ok(w.alerts.some((a) => /נשמרה ולא נשלחה/.test(a.subject)), 'the owners are told');
  });
  await w.pg.close();
});

test('LIVE path (a fake SMTP, production host and database, every condition met): delivered once, ledger says sent/live; then the same request can never be sent again', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv({ KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {
    const sent = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { sent.push(m); return { messageId: '<m1@mail>' }; } }));
    const r = await post(form(), 'kaspchem.com'); const j = parse(r); assert.equal(j.referral.status, 'sent'); assert.equal(j.referral.mail_mode, 'live');
    assert.equal(sent.length, 1); assert.equal(sent[0].to, PROVIDER_EMAIL); assert.equal(sent[0].replyTo, FAMILY.email); assert.deepEqual(sent[0].from, { name: 'כספכם', address: 'sender@example.test' });
    const L = await ledger(w); assert.deepEqual([L[0].v.status, L[0].v.mail_mode, L[0].v.message_id, L[0].v.attempts], ['sent', 'live', '<m1@mail>', 1]);
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', { headers: { host: 'kaspchem.com' } }), (e) => e.status === 409 && e.code === 'already_sent');
    assert.equal(sent.length, 1, 'no second message');
  });
  await w.pg.close();
});

test('DUPLICATES: the same request and service is created once and sent once, even when two callers race', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); const j = parse(await post(form())); assert.equal(mailer.sinkMessages().length, 1);
    const topic = content.seed.topics.find((t) => t.id === 'tax-refunds'); const { offer, ctx } = await referral.precheck({ headers: { host: 'localhost' } }, 7, topic);
    const args = { rid: j.ref, applicantId: 1, offer, applicant: FAMILY, topic, findingIds: ['tx-multi'], ipHash: 'h', ctx };
    const results = await Promise.all([referral.refer(args), referral.refer(args), referral.refer(args)]);
    assert.ok(results.every((x) => x.status === 'sunk'), 'every caller sees the one that exists'); assert.equal(mailer.sinkMessages().length, 1, 'still one message');
    assert.equal((await ledger(w)).length, 1);
    // a second request of ANOTHER family is a new request with its own referral and message (the same family asking for the same service again gets the existing request: tests/referral-hardening.test.js)
    const j2 = parse(await post(form({ name: 'אבי כהן', phone: '0527654321', email: 'avi.cohen@example.test' }))); assert.notEqual(j2.ref, j.ref); assert.equal(mailer.sinkMessages().length, 2); assert.equal((await ledger(w)).length, 2);
  });
  await w.pg.close();
});

test('FAILURES: a refusing SMTP ends as "failed" (two tries at submit time), the family is told the truth, an administrator retry succeeds once the fault is gone, and attempts are capped at 3', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv({ KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {
    let mode = 'fail', calls = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { calls++; if (mode === 'fail') throw Object.assign(new Error('Invalid login'), { code: 'EAUTH' }); return { messageId: '<ok@mail>' }; } }));
    const j = parse(await post(form(), 'kaspchem.com'));
    assert.equal(j.referral.status, 'failed'); assert.equal(calls, 2, 'one immediate second try'); assert.ok(!JSON.stringify(j).includes('EAUTH'), 'no technical detail for the family');
    let L = await ledger(w); assert.deepEqual([L[0].v.status, L[0].v.attempts, L[0].v.last_error], ['failed', 2, 'mail_failed:EAUTH']);
    assert.ok(w.alerts.some((a) => /העברת פנייה לספק נכשלה/.test(a.subject)));
    assert.ok((await w.owner('SELECT body FROM request_notes WHERE request_id = $1', [j.ref])).some((n) => /נכשלה/.test(n.body)));
    mode = 'ok'; const view = await referral.retry(j.ref, 11, 'yosi@example.test', { headers: { host: 'kaspchem.com' } });
    assert.deepEqual([view.status, view.attempts, view.mail_mode], ['sent', 3, 'live']); assert.equal(calls, 3);
    assert.deepEqual((await w.audits("action LIKE 'referral.%'")).map((a) => a.action), ['referral.created', 'referral.failed', 'referral.failed', 'referral.retry', 'referral.sent']);
    // a request that keeps failing stops at 3 attempts
    mode = 'fail'; calls = 0; const j2 = parse(await post(form({ name: 'אבי כהן', phone: '0527654321', email: 'avi.cohen@example.test' }), 'kaspchem.com')); assert.equal(calls, 2);   // another family: the same family asking for the same service again would get the existing request
    await referral.retry(j2.ref, 11, 'yosi@example.test', { headers: { host: 'kaspchem.com' } }); assert.equal(calls, 3);
    await assert.rejects(() => referral.retry(j2.ref, 11, 'yosi@example.test', { headers: { host: 'kaspchem.com' } }), (e) => e.status === 409 && e.code === 'attempts_exhausted'); assert.equal(calls, 3, 'the cap is final');
  });
  await w.pg.close();
});

test('A HANGING SMTP never holds the family: the timeout answers quickly as "unconfirmed", with no automatic second send; and a crashed attempt ("sending" for minutes) is sent again only on purpose and after the confirmation', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv({ KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_PROVIDER_MAIL_TIMEOUT_MS: '40', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {
    let hung = 0; mailer.setLiveTransportFactory(() => ({ sendMail: () => { hung++; return new Promise(() => {}); } }));
    const t0 = Date.now(); const j = parse(await post(form(), 'kaspchem.com')); assert.ok(Date.now() - t0 < 3000, 'answered in time');
    assert.equal(j.referral.status, 'unconfirmed'); assert.match((await ledger(w))[0].v.last_error, /ETIMEDOUT/); assert.equal(hung, 1, 'a message that may be on its way is not sent again by itself');
    // simulate a function that died mid-send: "sending", attempt 1, started 20 minutes ago
    await w.owner("UPDATE settings SET value = jsonb_set(jsonb_set(value, '{status}', '\"sending\"'), '{last_attempt_at}', to_jsonb((now() - interval '20 minutes')::text)) || '{\"attempts\":1}'::jsonb WHERE key LIKE 'private.referral.%'");
    let sent = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { sent++; return { messageId: '<m>' }; } }));
    const v1 = await referral.retry(j.ref, 11, 'yosi@example.test', { headers: { host: 'kaspchem.com' } }); assert.equal(v1.status, 'sending', 'without the explicit flag a stale "sending" is not touched'); assert.equal(sent, 0);
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', { headers: { host: 'kaspchem.com' } }, { allowStale: true }), (e) => e.status === 409 && e.code === 'confirm_required'); assert.equal(sent, 0, 'a crashed attempt may have sent: not without the confirmation');
    const v2 = await referral.retry(j.ref, 11, 'yosi@example.test', { headers: { host: 'kaspchem.com' } }, { allowStale: true, confirmResend: true }); assert.equal(v2.status, 'sent'); assert.equal(sent, 1);
  });
  await w.pg.close();
});

test('RACE: two administrators press retry together on a failed referral: exactly one message goes out', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv({ KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }); } })); const j = parse(await post(form(), 'kaspchem.com'));
    let sent = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { await new Promise((r) => setTimeout(r, 60)); sent++; return { messageId: '<m>' }; } }));
    const ev = { headers: { host: 'kaspchem.com' } };
    const out = await Promise.allSettled([referral.retry(j.ref, 11, 'a@example.test', ev), referral.retry(j.ref, 11, 'b@example.test', ev), referral.retry(j.ref, 11, 'c@example.test', ev)]);
    assert.equal(sent, 1, 'one message'); assert.equal((await ledger(w))[0].v.status, 'sent');
    assert.ok(out.some((o) => o.status === 'fulfilled' && o.value.status === 'sent'));
  });
  await w.pg.close();
});

test('THE STOP: closing the switch ends the offer at once (no new referral), and a referral that was created but not yet sent is held, not sent', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv({ KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {
    let sent = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { sent++; return { messageId: '<m>' }; } }));
    await referral.setSwitch(false, 'yosi@example.test');
    assert.equal((await post(form(), 'kaspchem.com')).statusCode, 409); assert.equal(sent, 0);
    assert.deepEqual((await w.audits("action = 'referral.switch'")).map((a) => a.detail), [{ enabled: false }]);
    await referral.setSwitch(true, 'yosi@example.test'); const j = parse(await post(form(), 'kaspchem.com')); assert.equal(j.referral.status, 'sent'); assert.equal(sent, 1);
  });
  await w.pg.close();
});

test('the lead function and the mailer never expose or log an address: logs hold codes only (checked on a failing send)', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  const logged = []; const orig = console.error; console.error = (...a) => logged.push(a.join(' '));
  try {
    await withEnv({ KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' }, async () => {
      mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('550 rejected ' + PROVIDER_EMAIL + ' for ' + FAMILY.email), { code: 'EENVELOPE' }); } }));
      const j = parse(await post(form(), 'kaspchem.com')); assert.equal(j.referral.status, 'failed');
      const L = await ledger(w); assert.equal(L[0].v.last_error, 'mail_failed:EENVELOPE', 'only the code is kept, not the server text with addresses');
      assert.ok(!JSON.stringify(await w.audits()).includes(FAMILY.email) && !JSON.stringify(await w.audits()).includes(FAMILY.phone));
    });
  } finally { console.error = orig; }
  assert.ok(logged.every((l) => !l.includes(FAMILY.email) && !l.includes(FAMILY.phone)), 'no family detail in the logs');
  await w.pg.close();
});

// ---- the administration (follow-up, the stop, retry, the mail check, the export of the right of access) ---------------------------------------------------------------------------------------
const { YOSI, STRANGER } = require('./fixtures/catalog-world.js');

test('ADMIN: the list shows state, attempts, consent record and field names, never an address; the stop switch is audited and refuses a wrong body and a stranger', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); const j = parse(await post(form()));
    let r = await w.call('GET', '/referrals', YOSI); assert.equal(r.status, 200);
    assert.equal(r.body.enabled, true); assert.equal(r.body.mail.mode, 'sink'); assert.equal(r.body.mail.sink_messages, 1); assert.equal(r.body.counts.sunk, 1); assert.equal(r.body.max_attempts, 3);
    const x = r.body.referrals[0]; assert.deepEqual([x.request_id, x.service_id, x.status, x.attempts, x.consent_version, x.mail_mode], [j.ref, 11, 'sunk', 1, 'single-2026-12-v1', 'sink']); assert.deepEqual(x.fields_sent, referral.FIELDS_SENT);
    assert.equal(x.recipient, PROVIDER_EMAIL, 'the administrators see where the message was meant to go'); assert.ok(!JSON.stringify(r.body).includes(FAMILY.phone) && !JSON.stringify(r.body).includes(FAMILY.email), 'no family detail in the list');
    r = await w.call('GET', '/referrals/request/' + j.ref, YOSI); assert.equal(r.body.referrals.length, 1);
    r = await w.call('PUT', '/referrals/switch', YOSI, { body: { enabled: 'no' } }); assert.equal(r.status, 400);
    assert.equal((await w.call('PUT', '/referrals/switch', STRANGER, { body: { enabled: false } })).status, 403, 'only the allow-listed administrators');
    r = await w.call('PUT', '/referrals/switch', YOSI, { body: { enabled: false } }); assert.deepEqual([r.status, r.body.enabled], [200, false]);
    assert.equal((await w.call('GET', '/referrals', YOSI)).body.enabled, false); assert.equal((await post(form())).statusCode, 409, 'the stop is immediate for the next family');
    assert.deepEqual((await w.audits("action = 'referral.switch'")).map((a) => [a.actor, a.detail.enabled]), [[YOSI, false]]);
  });
  await w.pg.close();
});

test('ADMIN retry: a referral held because no mailbox was ready is sent once the cause is gone, only on purpose; unknown and already-sent ones are refused', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink(null);   // nothing configured to receive mail: the referral is HELD (nothing built, nothing sent)
    const j = parse(await post(form())); assert.equal(j.referral.status, 'held'); assert.equal(mailer.sinkMessages().length, 0);
    const L0 = (await ledger(w))[0].v; assert.deepEqual([L0.status, L0.attempts, L0.last_error], ['held', 0, 'mail_blocked:no_sink_configured']);
    mailer.setSink({});
    let r = await w.call('POST', '/referrals/' + j.ref + '/11/retry', YOSI, { body: {} }); assert.equal(r.status, 200); assert.deepEqual([r.body.referral.status, r.body.referral.attempts], ['sunk', 1]); assert.equal(mailer.sinkMessages().length, 1);
    r = await w.call('POST', '/referrals/' + j.ref + '/11/retry', YOSI, { body: {} }); assert.deepEqual([r.status, r.body.error], [409, 'already_sent']); assert.equal(mailer.sinkMessages().length, 1);
    r = await w.call('POST', '/referrals/99999/11/retry', YOSI, { body: {} }); assert.equal(r.status, 404);
  });
  await w.pg.close();
});

test('ADMIN mail check: one labelled message to the signed-in administrator only (never a provider or a family), through the same mailer; blocked where no mailbox is ready; no CSRF header, no message', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); let r = await w.call('POST', '/referrals/self-test', YOSI, { body: {} }); assert.deepEqual([r.status, r.body.mode], [200, 'sink']);
    const box = mailer.sinkMessages(); assert.equal(box.length, 1); assert.equal(box[0].intended_to, YOSI); assert.match(box[0].subject, /בדיקת תשתית דואר/); assert.match(box[0].text, /לא נשלח דבר לנותן שירות/); assert.ok(!box[0].text.includes(PROVIDER_EMAIL));
    assert.equal((await w.audits("action = 'referral.self_test'")).length, 1);
    assert.equal((await w.call('POST', '/referrals/self-test', YOSI, { body: {}, noCsrf: true })).status, 403, 'a write needs the CSRF header'); assert.equal(mailer.sinkMessages().length, 1);
    mailer.setSink(null); r = await w.call('POST', '/referrals/self-test', YOSI, { body: {} }); assert.deepEqual([r.status, r.body.error], [409, 'mail_blocked']);
    assert.equal((await w.call('POST', '/referrals/self-test', STRANGER, { body: {} })).status, 403);
  });
  await w.pg.close();
});

test('RIGHT OF ACCESS: the applicant export lists the referrals (provider, service, consent record, field names, state) and no address', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); const j = parse(await post(form())); const [a] = await w.owner('SELECT applicant_id AS id FROM treatment_requests WHERE id = $1', [j.ref]);
    const r = await w.call('GET', '/applicants/' + a.id + '/export', YOSI); assert.equal(r.status, 200); assert.equal(r.body.referrals.length, 1);
    const x = r.body.referrals[0]; assert.deepEqual([x.request_id, x.status, x.consent_version], [j.ref, 'sunk', 'single-2026-12-v1']); assert.ok(x.consent_at && x.fields_sent.includes('finding_titles'));
    assert.ok(!JSON.stringify(r.body.referrals).includes(PROVIDER_EMAIL), 'the provider address is not part of the export');
  });
  await w.pg.close();
});

// ---- RETRY SAFETY (owner's review of PR #15): a retry is a new decision to send, so the catalog is checked again NOW and the stop is honoured; nothing goes to an address the ledger merely remembers ------------------
const LIVE = { KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' };
const EV = { headers: { host: 'kaspchem.com' } };
const NEW_ADDRESS = 'new-address@example.test';
// a referral whose two automatic attempts failed (the SMTP was down), on the production host and database with every live condition met
async function failedReferral() { mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }); } })); const j = parse(await post(form(), 'kaspchem.com')); assert.equal(j.referral.status, 'failed'); return j; }
function counting() { const sent = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { sent.push(m); return { messageId: '<m>' }; } })); return sent; }
const refused = (reason) => (e) => e.status === 409 && e.code === 'offer_changed' && e.userMessage.startsWith('ההפניה לא נשלחה');
async function ledgerRow(w) { return (await ledger(w))[0].v; }

test('RETRY SAFETY: the engagement is no longer active, or the price is no longer approved: refused, held with the reason, nothing sent, no attempt used', async () => {
  for (const [name, change, reason] of [
    ['engagement paused', "UPDATE provider_services SET activation = 'paused' WHERE professional_id = 21 AND service_id = 11", 'offer_unavailable'],
    ['price no longer public', "UPDATE pricing SET public = false WHERE id = 7", 'offer_unavailable'],
    ['provider archived', "UPDATE provider_profiles SET archived_at = now() WHERE professional_id = 21", 'offer_unavailable'],
    ['provider paused for a while', "UPDATE provider_profiles SET paused_until = now() + interval '3 days' WHERE professional_id = 21", 'offer_unavailable']]) {
    const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
    await withEnv(LIVE, async () => {
      const j = await failedReferral(); const before = await ledgerRow(w); assert.equal(before.attempts, 2);
      await w.owner(change); const sent = counting();
      await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), refused(reason), name);
      const row = await ledgerRow(w); assert.deepEqual([row.status, row.last_error, row.attempts], ['held', 'offer_changed:' + reason, 2], name + ': held, the reason recorded, no attempt used');
      assert.equal(sent.length, 0, name + ': nothing was sent');
      assert.equal((await w.audits("action = 'referral.retry_refused'")).length, 1, 'the refusal is in the journal'); assert.equal((await w.audits("action = 'referral.retry'")).length, 0, 'no retry was recorded as done');
    });
    await w.pg.close();
  }
});

test('RETRY SAFETY: another provider is now the active one on the same price, or the price changed after the family agreed: refused, and neither the old nor the new address receives anything', async () => {
  // the provider changed
  let w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    const j = await failedReferral(); const sent = counting();
    await w.owner("UPDATE provider_services SET activation = 'paused' WHERE professional_id = 21 AND service_id = 11");
    await w.owner("INSERT INTO professionals (id, name, topics) VALUES (22, 'ספק אחר', '{}') ON CONFLICT (id) DO NOTHING");
    await w.owner("INSERT INTO provider_profiles (professional_id, contact_email) VALUES (22, 'other@example.test') ON CONFLICT (professional_id) DO NOTHING");
    await w.owner("INSERT INTO provider_services (professional_id, service_id, activation, contact_state, agreement_state, pricing_model, pricing_id, external_ref, updated_by) VALUES (22, 11, 'active', 'active', 'signed', 'fixed', 7, 'T-22', 'test')");
    await w.owner('UPDATE pricing SET professional_id = 22 WHERE id = 7');   // the approved price now belongs to the new provider
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), refused('provider_changed'));
    assert.equal((await ledgerRow(w)).last_error, 'offer_changed:provider_changed'); assert.equal(sent.length, 0, 'no message to the old provider and none to the new one');
  });
  await w.pg.close();
  // the price changed
  w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    const j = await failedReferral(); const sent = counting(); const [p] = await w.owner('SELECT price FROM pricing WHERE id = 7');
    await w.owner('UPDATE pricing SET price = price + 30 WHERE id = 7');
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), refused('price_changed'));
    assert.equal((await ledgerRow(w)).last_error, 'offer_changed:price_changed'); assert.equal(sent.length, 0); assert.ok(p.price != null);
  });
  await w.pg.close();
});

test('RETRY SAFETY: the same provider with a new address: nothing is sent, neither to the new address nor to the old one; the referral is held for handling by hand and no address reaches the journal', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    const j = await failedReferral(); assert.equal((await ledgerRow(w)).recipient, PROVIDER_EMAIL);
    await w.owner("UPDATE provider_profiles SET contact_email = '" + NEW_ADDRESS + "' WHERE professional_id = 21"); const sent = counting();
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), refused('recipient_changed')); assert.equal(sent.length, 0);
    const row = await ledgerRow(w); assert.deepEqual([row.status, row.last_error, row.recipient, row.attempts], ['held', 'offer_changed:recipient_changed', PROVIDER_EMAIL, 2], 'the ledger keeps the address that stood behind the request');
    const aud = await w.audits("action = 'referral.retry_refused'"); assert.equal(aud.length, 1); assert.ok(!JSON.stringify(aud).includes(NEW_ADDRESS) && !JSON.stringify(aud).includes(PROVIDER_EMAIL), 'no address in the journal');
    // the address put back as it was: the retry goes to it
    await w.owner("UPDATE provider_profiles SET contact_email = '" + PROVIDER_EMAIL + "' WHERE professional_id = 21");
    assert.equal((await referral.retry(j.ref, 11, 'yosi@example.test', EV)).status, 'sent'); assert.equal(sent.length, 1); assert.equal(sent[0].to, PROVIDER_EMAIL);
  });
  // and a provider left without an address (the database already refuses a malformed one): refused
  const w2 = await world({ guard003: true }); await offered(w2, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    const j = await failedReferral(); await w2.owner("UPDATE provider_profiles SET contact_email = NULL WHERE professional_id = 21"); const sent = counting();
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), refused('bad_recipient')); assert.equal(sent.length, 0);
  });
  await w.pg.close(); await w2.pg.close();
});

test('RETRY SAFETY: while the stop is on nothing is retried (409 stopped, the referral is untouched); an attempt that is already running is left alone; a stale one is re-checked like any other', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    const j = await failedReferral(); const sent = counting(); const before = await ledgerRow(w);
    // the stop is on
    await w.setSetting('private.referral_email_enabled', false);
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), (e) => e.status === 409 && e.code === 'stopped'); assert.equal(sent.length, 0);
    const during = await ledgerRow(w); assert.deepEqual([during.status, during.attempts, during.last_error], [before.status, before.attempts, before.last_error], 'the referral is exactly as it was');
    await w.setSetting('private.referral_email_enabled', true);
    // an attempt that is running right now (started a moment ago): the retry does not touch it and sends nothing
    await w.owner("UPDATE settings SET value = jsonb_set(jsonb_set(value, '{status}', '\"sending\"'), '{last_attempt_at}', to_jsonb(now()::text)) WHERE key LIKE 'private.referral.%'");
    const running = await referral.retry(j.ref, 11, 'yosi@example.test', EV); assert.equal(running.status, 'sending'); assert.equal(sent.length, 0); assert.equal((await ledgerRow(w)).attempts, 2);
    assert.equal((await w.audits("action = 'referral.retry_ignored'")).length, 1);
    // a stale one that the administrator knowingly reclaims is checked like any other: here the engagement was paused meanwhile, so it is refused
    await w.owner("UPDATE settings SET value = jsonb_set(value, '{last_attempt_at}', to_jsonb((now() - interval '20 minutes')::text)) WHERE key LIKE 'private.referral.%'");
    await w.owner("UPDATE provider_services SET activation = 'paused' WHERE professional_id = 21 AND service_id = 11");
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV, { allowStale: true }), (e) => e.code === 'confirm_required', 'a crashed attempt may have sent'); assert.equal(sent.length, 0);
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV, { allowStale: true, confirmResend: true }), refused('offer_unavailable')); assert.equal(sent.length, 0);
    assert.deepEqual([(await ledgerRow(w)).status, (await ledgerRow(w)).maybe_delivered], ['held', true]);
  });
  await w.pg.close();
});

test('RETRY SAFETY: the stop pressed in the instant between the claim and the send gives the attempt back and sends nothing', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    const j = await failedReferral(); const sent = counting();
    // the administrator presses the stop exactly when the retry claims the row: a trigger closes the switch inside that very update
    await w.owner("CREATE FUNCTION zz_press_stop() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN UPDATE settings SET value = 'false'::jsonb WHERE key = 'private.referral_email_enabled'; RETURN NEW; END $f$");
    await w.owner("CREATE TRIGGER zz_press_stop AFTER UPDATE ON settings FOR EACH ROW WHEN (NEW.key LIKE 'private.referral.%' AND NEW.value->>'status' = 'sending') EXECUTE FUNCTION zz_press_stop()");
    const out = await referral.retry(j.ref, 11, 'yosi@example.test', EV);
    assert.equal(out.status, 'held'); assert.equal(sent.length, 0, 'nothing was sent');
    const row = await ledgerRow(w); assert.deepEqual([row.status, row.attempts, row.last_error], ['held', 2, 'mail_blocked:stop_switch_closed'], 'the attempt was given back');
  });
  await w.pg.close();
});

// ---- MAIL OUTCOME (owner, 3.12): the mail service may take a message and the answer be lost. Such a message is never called failed, never re-sent by itself, and the family is promised nothing about it. --------
test('MAIL OUTCOME: only failures where SMTP guarantees that nothing was taken count as not sent; everything else is unknown', () => {
  for (const e of [{ code: 'EAUTH' }, { code: 'EDNS' }, { code: 'EENVELOPE', responseCode: 550 }, { code: 'EMESSAGE', responseCode: 554 }, { code: 'ECONNECTION', responseCode: 421 }, { code: 'ECONNREFUSED' }, { code: 'ENOTFOUND' }, { code: 'ESOCKET', syscall: 'connect' }, { code: 'ESOCKET', syscall: 'getaddrinfo' }]) assert.equal(mailer.delivery(e), 'not_sent', JSON.stringify(e));
  for (const e of [{ code: 'ETIMEDOUT' }, { code: 'ECONNECTION' }, { code: 'ECONNECTION', responseCode: 250 }, { code: 'ESOCKET', syscall: 'read' }, { code: 'ECONNRESET' }, { code: 'EPROTOCOL' }, { code: 'ESTREAM' }, {}, null, new Error('anything')]) assert.equal(mailer.delivery(e), 'unknown', String(e && e.code));
});

test('MAIL OUTCOME: the service took the message and the answer was lost: one message only, "unconfirmed" and never "failed", the administrators are told where to look, and a second send needs their confirmation', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    const taken = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { taken.push(m); throw Object.assign(new Error('Connection closed unexpectedly'), { code: 'ECONNECTION' }); } }));
    const j = parse(await post(form(), 'kaspchem.com'));
    assert.equal(taken.length, 1, 'no automatic second send'); assert.equal(j.referral.status, 'unconfirmed');
    let row = await ledgerRow(w); assert.deepEqual([row.status, row.maybe_delivered, row.attempts, row.last_error], ['unconfirmed', true, 1, 'mail_failed:ECONNECTION']);
    assert.ok(w.alerts.some((a) => /ייתכן שפנייה נמסרה לספק/.test(a.subject) && a.text.includes(taken[0].subject)), 'the alert names the subject to look for');
    assert.ok((await w.owner('SELECT body FROM request_notes WHERE request_id = $1', [j.ref])).some((n) => /ייתכן שנמסרה/.test(n.body)));
    assert.equal((await referral.counts()).unconfirmed, 1);
    const seen = (await referral.forRequest(j.ref))[0]; assert.deepEqual([seen.needs_confirm, seen.subject], [true, taken[0].subject]);
    const sent = counting();
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), (e) => e.status === 409 && e.code === 'confirm_required' && e.userMessage.includes(taken[0].subject));
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV, { allowStale: true }), (e) => e.code === 'confirm_required');
    assert.equal(sent.length, 0, 'nothing without the confirmation'); assert.equal((await ledgerRow(w)).attempts, 1);
    const out = await referral.retry(j.ref, 11, 'yosi@example.test', EV, { confirmResend: true });
    assert.deepEqual([out.status, out.attempts, out.needs_confirm, out.maybe_delivered], ['sent', 2, false, true]); assert.equal(sent.length, 1);
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV, { confirmResend: true }), (e) => e.code === 'already_sent'); assert.equal(sent.length, 1);
  });
  await w.pg.close();
});

test('MAIL OUTCOME: the mark "it may have arrived" survives a hold, and two confirmed retries at once still send one message', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT', command: 'CONN' }); } }));
    const j = parse(await post(form(), 'kaspchem.com')); assert.equal(j.referral.status, 'unconfirmed');
    await referral.setSwitch(false, 'yosi@example.test');
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV, { confirmResend: true }), (e) => e.code === 'stopped');
    await referral.setSwitch(true, 'yosi@example.test');
    await w.owner("UPDATE pricing SET public = false WHERE id = 7"); const sent = counting();
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV, { confirmResend: true }), refused('offer_unavailable'));
    let row = await ledgerRow(w); assert.deepEqual([row.status, row.maybe_delivered], ['held', true]);
    await w.owner("UPDATE pricing SET public = true WHERE id = 7");
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), (e) => e.code === 'confirm_required', 'held, and still not without the confirmation');
    mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { await new Promise((r) => setTimeout(r, 60)); sent.push(m); return { messageId: '<m>' }; } }));
    await Promise.allSettled([referral.retry(j.ref, 11, 'a@example.test', EV, { confirmResend: true }), referral.retry(j.ref, 11, 'b@example.test', EV, { confirmResend: true })]);
    assert.equal(sent.length, 1, 'one message'); assert.equal((await ledgerRow(w)).status, 'sent');
  });
  await w.pg.close();
});

test('MAIL OUTCOME: the message was taken but the record could not be saved: not "failed", not sent again, the family is told it was handed over, the administrators are told not to resend', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    await w.owner("CREATE FUNCTION zz_no_sent() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'simulated outage while recording'; END $f$");
    await w.owner("CREATE TRIGGER zz_no_sent BEFORE UPDATE ON settings FOR EACH ROW WHEN (NEW.key LIKE 'private.referral.%' AND NEW.value->>'status' = 'sent') EXECUTE FUNCTION zz_no_sent()");
    const sent = counting(); const j = parse(await post(form(), 'kaspchem.com'));
    assert.equal(sent.length, 1); assert.equal(j.referral.status, 'sent');
    const row = await ledgerRow(w); assert.deepEqual([row.status, row.maybe_delivered, row.last_error, row.attempts], ['unconfirmed', true, 'record_failed_after_send', 1]);
    assert.ok(w.alerts.some((a) => /נשלחה לספק אך לא נרשמה/.test(a.subject) && /אין לשלוח שוב/.test(a.text)));
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), (e) => e.code === 'confirm_required'); assert.equal(sent.length, 1);
  });
  await w.pg.close();
});

test('MAIL OUTCOME: what the family and the administration are shown: no promise that nothing was passed on, and a confirmation before a second send', () => {
  const read = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  const wizard = read('kaspchem/assets/wizard.js'), admin = read('admin/kaspchem/admin.js'), routes = read('netlify/functions/_kaspchem/admin-referral-routes.js');
  assert.ok(!wizard.includes('לא הועברו לאף גורם')); assert.ok(wizard.includes('לא קיבלנו אישור שההודעה אל '));
  assert.ok(admin.includes('לא אושרה: ייתכן שנמסרה')); assert.ok(admin.includes('data-confirm')); assert.ok(admin.includes('confirm_resend')); assert.ok(routes.includes('confirmResend: c.body.confirm_resend === true'));
});

test('4.12 (the lawyer, question 17): the e-mail address is verified behind the scenes before anything is stored or sent; and a consent is stored only for the wording the page showed', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); const before = await counts(w);
    const refuse = async (over, status, code, label) => { const r = await post(form(over)); assert.equal(r.statusCode, status, label); assert.equal(parse(r).error, code, label); assert.ok(parse(r).message, label + ': said in words'); assert.deepEqual(await counts(w), before, label + ': nothing stored'); assert.equal(mailer.sinkMessages().length, 0, label + ': nothing sent'); };
    await refuse({ email: 'family@nodomain.test' }, 400, 'bad_email', 'no such domain');
    await refuse({ email: 'family@nullmx.test' }, 400, 'bad_email', 'the domain takes no mail');
    await refuse({ email: 'family@nomail.test' }, 400, 'bad_email', 'no mail record and no address');
    await refuse({ email: 'fam..ily@example.test' }, 400, 'bad_email', 'a broken address');
    await refuse({ email: 'family@dnsdown.test' }, 400, 'email_unverified', 'cannot be verified now');
    await refuse({ pricingId: undefined, consentTransfer: undefined, email: 'family@nodomain.test' }, 400, 'bad_email', 'the manual route is verified too');
    await refuse({ consentVersion: undefined }, 409, 'consent_outdated', 'a page that does not say which wording it showed');
    await refuse({ consentVersion: 'transfer-2026-12-v2' }, 409, 'consent_outdated', 'the older two-box wording');
    const r = await post(form({ email: 'family@aonly.test' })); assert.equal(r.statusCode, 200, 'a domain without MX but with an address receives mail');
    const kept = await w.owner('SELECT kind, text_version FROM consents WHERE request_id = $1', [parse(r).ref]); assert.deepEqual(kept.map((c) => [c.kind, c.text_version]), [['contact', 'single-2026-12-v1']]);
    assert.ok(mailer.sinkMessages().every((m) => m.intended_to === PROVIDER_EMAIL), 'the only message goes to the provider: nothing is sent to the family to verify the address');
    assert.match(mailer.sinkMessages()[0].text, /כספכם או נותן השירות מטעמם ייצרו קשר/);
  });
  await w.pg.close();
});

test('4.12 (the lawyer, question 14): more than 14 days after the consent, nothing is sent again before a person states that the family was asked', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    const EV = { headers: { host: 'localhost' } };
    mailer.setSink(null); const j = parse(await post(form())); assert.equal(j.referral.status, 'held');
    assert.equal((await referral.forRequest(j.ref))[0].needs_family, false);
    await w.owner("UPDATE settings SET value = jsonb_set(value, '{consent_at}', to_jsonb((now() - interval '15 days')::text)) WHERE key LIKE 'private.referral.%'");
    assert.equal((await referral.forRequest(j.ref))[0].needs_family, true);
    mailer.setSink({});
    await assert.rejects(() => referral.retry(j.ref, 11, 'yosi@example.test', EV), (e) => e.status === 409 && e.code === 'family_contact_required' && /14/.test(e.userMessage));
    assert.equal(mailer.sinkMessages().length, 0); assert.equal((await ledger(w))[0].v.attempts, 0, 'no attempt was used');
    const out = await referral.retry(j.ref, 11, 'yosi@example.test', EV, { familyContacted: true }); assert.equal(out.status, 'sunk'); assert.equal(out.needs_family, false); assert.equal(mailer.sinkMessages().length, 1);
    const [a] = await w.audits("action = 'referral.retry'"); assert.equal((typeof a.detail === 'string' ? JSON.parse(a.detail) : a.detail).family_contacted, true);
  });
  await w.pg.close();
});

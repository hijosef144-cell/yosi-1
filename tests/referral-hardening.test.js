'use strict';
// Two audit findings of the pilot route (docs/research/raw/KASPCHEM-PILOT-ROUTE-AUDIT-2026-12-03.md), proved on the real tables, grants and triggers (in-memory Postgres), mail SINK only, invented families, example.test addresses:
//  F2  the same family (the same applicant = the same phone) asking for the same service again within 24 hours gets the EXISTING request: no second request, ledger row, consent row, alert or message; in sequence and in parallel;
//      another service, another family, or the same family after 24 hours is accepted; a request WITHOUT a service is stored exactly as before.
//  F3  a retry never sends someone else's name or e-mail: the ledger keeps a salted fingerprint of the contact tuple the family confirmed (never the details); a retry from the applicant row that differs, or a ledger row with
//      no fingerprint, is held (reason contact_changed / contact_unverified), nothing is sent and no attempt is used; a normal retry still works.
// PGlite has ONE connection, so "parallel" here proves the logic and the atomicity of the statement, not a race between two real connections (see referral-guard.js for why the design holds on PostgreSQL).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { world, closeAll, YOSI } = require('./fixtures/catalog-world.js');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const referral = require('../netlify/functions/_kaspchem/referral');
const guard = require('../netlify/functions/_kaspchem/referral-guard');
const lead = require('../netlify/functions/kaspchem-lead.js');

const nm = require('nodemailer'); const realCreate = nm.createTransport; const created = [];
nm.createTransport = (o) => { created.push(o); return realCreate.call(nm, o); };
test.after(() => { nm.createTransport = realCreate; closeAll(); });
test.after(() => assert.ok(created.every((o) => o && o.jsonTransport === true), 'no SMTP transport was created in any test: ' + JSON.stringify(created.filter((o) => !(o && o.jsonTransport)))));

const ENV_KEYS = ['KASPCHEM_PROVIDER_MAIL_MODE', 'NODE_ENV', 'NETLIFY_DEV', 'CONTEXT', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'KASPCHEM_MAIL_SINK_DIR', 'KASPCHEM_PROVIDER_MAIL_TIMEOUT_MS', 'KASPCHEM_RATE_MAX', 'KASPCHEM_RATE_GLOBAL', 'KASPCHEM_HASH_SALT'];
async function withEnv(vars, fn) {
  const saved = {}; for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.KASPCHEM_RATE_MAX = '1000'; process.env.KASPCHEM_RATE_GLOBAL = '100000';
  for (const [k, v] of Object.entries(vars || {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } mailer.setLiveTransportFactory(null); mailer.setSink(null); }
}
const ANSWERS = { work: 'part', multi: 'yes', filed: 'no', family: 'no', deposits: 'no' };
const FAMILY = { name: 'דנה לוי', phone: '0501234567', email: 'family@example.test' };
const OTHER_FAMILY = { name: 'אבי כהן', phone: '0527654321', email: 'avi.cohen@example.test' };
const SAME_PHONE_OTHER_PERSON = { name: 'רונית שמש', phone: FAMILY.phone, email: 'ronit.shemesh@example.test' };
const PROVIDER_EMAIL = 'provider@example.test';
const LIVE = { KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x' };
const EV = { headers: { host: 'kaspchem.com' } };

// the catalog world with price 7 (service 11, provider 21) fully offered, as in referral.test.js, plus a SECOND offered service of the same topic (price 17, service 15, same provider)
async function offered(w, extra) {
  const o = extra || {};
  await w.owner("UPDATE pricing SET public = true WHERE id = 7");
  await w.owner("UPDATE services SET topic = 'tax-refunds' WHERE id = 11");
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', activation = 'active' WHERE professional_id = 21 AND service_id = 11");
  await w.owner("INSERT INTO provider_profiles (professional_id, contact_email) VALUES (21, '" + PROVIDER_EMAIL + "') ON CONFLICT (professional_id) DO UPDATE SET contact_email = EXCLUDED.contact_email");
  await w.setSetting('private.catalog_activation_enabled', true);
  await w.setSetting('public.legal_approved', true);
  await w.setSetting('private.referral_email_enabled', true);
  if (o.dbEnv) await w.setSetting('meta.environment', o.dbEnv);
  if (o.second) {
    await w.owner("INSERT INTO services (id, name, topic, description) VALUES (15, 'תיאום מס (בדיקה)', 'tax-refunds', NULL)");
    await w.owner("INSERT INTO service_settings (service_id, code, finding_tags, topics, legal_cleared, legal_cleared_by, legal_cleared_at, legal_note) VALUES (15, 'tax-coordination-check', '{t2}', '{}', true, 'yosi@example.test', now(), 'אושר בכתב')");
    await w.owner("INSERT INTO pricing (id, service_id, professional_id, label, price, approved, approved_by, approved_at, public) VALUES (17, 15, 21, 'תיאום מס', 100, true, 'yosi@example.test', now(), true)");
    await w.owner("INSERT INTO provider_services (professional_id, service_id, activation, contact_state, agreement_state, pricing_model, pricing_id, external_ref, updated_by) VALUES (21, 15, 'active', 'active', 'signed', 'fixed', 17, 'T-15', 'test')");
  }
}
const post = (b, host) => lead.handler({ httpMethod: 'POST', headers: { host: host || 'localhost', origin: 'http://' + (host || 'localhost'), 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' }, body: JSON.stringify(b) });
const form = (over) => Object.assign({ topic: 'tax-refunds', answers: ANSWERS, website: '', consentContact: true, pricingId: 7, consentTransfer: true }, FAMILY, over || {});
const parse = (r) => JSON.parse(r.body);
const ledger = async (w) => (await w.owner("SELECT key, value FROM settings WHERE key LIKE 'private.referral.%' ORDER BY key")).map((r) => ({ key: r.key, v: r.value }));
const guards = async (w) => w.owner("SELECT key, value FROM settings WHERE key LIKE 'private.referral_dedupe.%' ORDER BY key");
const counts = async (w) => ({ applicants: await w.count('applicants'), requests: await w.count('treatment_requests'), consents: await w.count('consents'), ledger: (await ledger(w)).length });
const newRequestAlerts = (w) => w.alerts.filter((a) => /התקבלה פנייה חדשה/.test(a.subject)).length;
const hoursAgo = (hours) => "now() - interval '" + hours + " hours'";
// pretend that everything the first request left behind happened `hours` ago (its request row and its claim)
async function age(w, hours) {
  await w.owner('UPDATE treatment_requests SET created_at = ' + hoursAgo(hours));
  await w.owner("UPDATE settings SET value = jsonb_set(value, '{at}', to_jsonb((" + hoursAgo(hours) + ")::text)) WHERE key LIKE 'private.referral_dedupe.%'");
}

// ---- F2: the same family, the same service ------------------------------------------------------------------------------------------------------------------------------------------------------------
test('F2 SEQUENTIAL: the same family asking for the same service twice gets the existing request: one request, one ledger row, one consent, one alert, one message; the answer says so and carries no address', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const j1 = parse(await post(form())); assert.equal(j1.ok, true); assert.equal(j1.duplicate, undefined, 'the first answer has the shape it always had'); assert.deepEqual(Object.keys(j1).sort(), ['ok', 'ref', 'referral']);
    const before = await counts(w); assert.deepEqual(before, { applicants: 1, requests: 1, consents: 1, ledger: 1 });
    const r2 = await post(form()); assert.equal(r2.statusCode, 200); const j2 = parse(r2);
    assert.equal(j2.ok, true); assert.equal(j2.duplicate, true); assert.equal(j2.ref, j1.ref, 'the EXISTING request number');
    assert.deepEqual(j2.referral, j1.referral, 'the state of the existing referral, in the shape the browser already understands'); assert.ok(!JSON.stringify(j2).includes('@'), 'no address in the answer');
    assert.deepEqual(await counts(w), before, 'nothing new was stored'); assert.equal(mailer.sinkMessages().length, 1, 'one message to the provider, not two');
    assert.equal(newRequestAlerts(w), 1, 'the duplicate is not announced as a new request');
    assert.deepEqual((await w.audits("entity = 'request' AND entity_id = '" + j1.ref + "'")).map((a) => a.action), ['referral.created', 'referral.sunk', 'referral.duplicate']);
    const gs = await guards(w); assert.equal(gs.length, 1); assert.equal(gs[0].key, 'private.referral_dedupe.1.11'); assert.ok(!JSON.stringify(gs).match(/example\.test|0501234567/), 'the claim holds ids and a time only');
    // a third and fourth time: still the same one
    for (let i = 0; i < 2; i++) assert.equal(parse(await post(form())).ref, j1.ref);
    assert.deepEqual(await counts(w), before); assert.equal(mailer.sinkMessages().length, 1);
    // the claim rows are invisible to the ledger: its list, counts and the applicant export count exactly one referral
    assert.equal((await referral.list(50)).length, 1); assert.equal(Object.values(await referral.counts()).reduce((a, b) => a + b, 0), 1);
  });
  await w.pg.close();
});

test('F2 PARALLEL: five identical submissions at once (two tabs, an impatient family) create one request, one ledger row and one message; every caller is answered, one as the new request and the rest as that same request', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const out = (await Promise.all([1, 2, 3, 4, 5].map(() => post(form())))).map((r) => { assert.equal(r.statusCode, 200); return parse(r); });
    assert.equal(new Set(out.map((j) => j.ref)).size, 1, 'one request number for everyone');
    assert.equal(out.filter((j) => !j.duplicate).length, 1, 'exactly one of them created it'); assert.equal(out.filter((j) => j.duplicate === true).length, 4);
    assert.deepEqual(await counts(w), { applicants: 1, requests: 1, consents: 1, ledger: 1 }); assert.equal(mailer.sinkMessages().length, 1); assert.equal(newRequestAlerts(w), 1);
    // the answer of each one names the provider and service the family chose and a true state: the one that created the request ends 'sunk'; a twin that was answered while that referral was still being made says "held" (saved, not yet passed on)
    assert.ok(out.every((j) => j.referral && j.referral.provider && j.referral.service && ['sunk', 'held', 'pending', 'sending'].includes(j.referral.status)), JSON.stringify(out.map((j) => j.referral)));
    assert.equal(out.find((j) => !j.duplicate).referral.status, 'sunk');
  });
  await w.pg.close();
});

test('F2: another service from the same family is accepted; another family for the same service is accepted; each gets its own request, ledger row and message', async () => {
  const w = await world({ guard003: true }); await offered(w, { second: true });
  await withEnv({}, async () => {
    mailer.setSink({});
    const a = parse(await post(form())); assert.equal(a.duplicate, undefined);
    const other = parse(await post(form({ pricingId: 17 }))); assert.equal(other.duplicate, undefined, 'a different service is not a duplicate'); assert.notEqual(other.ref, a.ref);
    const fam = parse(await post(form(OTHER_FAMILY))); assert.equal(fam.duplicate, undefined, 'a different family is not a duplicate'); assert.notEqual(fam.ref, a.ref);
    const again = parse(await post(form({ pricingId: 17, topic: 'tax-refunds' }))); assert.equal(again.duplicate, true, 'but the second service asked for twice is one'); assert.equal(again.ref, other.ref);
    assert.deepEqual(await counts(w), { applicants: 2, requests: 3, consents: 3, ledger: 3 }); assert.equal(mailer.sinkMessages().length, 3);
    assert.deepEqual((await ledger(w)).map((x) => x.key), ['private.referral.' + a.ref + '.11', 'private.referral.' + other.ref + '.15', 'private.referral.' + fam.ref + '.11']);
    assert.equal((await guards(w)).length, 3);
  });
  await w.pg.close();
});

test('F2 THE WINDOW: after 24 hours the same family may ask again (a new request, ledger row and message); within 24 hours it may not', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const first = parse(await post(form()));
    await age(w, 23); const within = parse(await post(form())); assert.equal(within.duplicate, true); assert.equal(within.ref, first.ref, '23 hours later: still the same request'); assert.equal(await w.count('treatment_requests'), 1);
    await age(w, 25); const later = parse(await post(form())); assert.equal(later.duplicate, undefined, '25 hours later: a new request'); assert.notEqual(later.ref, first.ref);
    assert.deepEqual(await counts(w), { applicants: 1, requests: 2, consents: 2, ledger: 2 }); assert.equal(mailer.sinkMessages().length, 2);
    assert.equal((await guards(w)).length, 1, 'the old claim was taken over, not duplicated'); assert.equal(parse(await post(form())).ref, later.ref, 'and the new one guards the new request');
    // a request that has no claim (stored by an older version, or the claim removed) is respected as well, because the statement also looks at the requests themselves
    await w.owner("DELETE FROM settings WHERE key LIKE 'private.referral_dedupe.%'"); const noClaim = parse(await post(form())); assert.equal(noClaim.duplicate, true); assert.equal(noClaim.ref, later.ref);
    assert.equal((await guards(w)).length, 0, 'a refused request does not create a claim'); assert.equal(await w.count('treatment_requests'), 2);
  });
  await w.pg.close();
});

test('F2: the answer for a duplicate shows the true state of the first referral: a failed one stays failed and no further attempt is made; the referral rows are not touched', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    let calls = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { calls++; throw new Error('down'); } }));
    const j1 = parse(await post(form(), 'kaspchem.com')); assert.equal(j1.referral.status, 'failed'); assert.equal(calls, 2);
    const row = (await ledger(w))[0].v;
    const j2 = parse(await post(form(), 'kaspchem.com')); assert.equal(j2.duplicate, true); assert.equal(j2.ref, j1.ref); assert.equal(j2.referral.status, 'failed'); assert.equal(calls, 2, 'no attempt was made for the duplicate');
    assert.deepEqual((await ledger(w))[0].v, row, 'the ledger row is exactly as it was'); assert.equal(await w.count('treatment_requests'), 1);
  });
  await w.pg.close();
});

test('F2: a claim whose request is gone (removed by hand) is freed: the family is asked to try again, never told "received" for a request that does not exist, and the next try is accepted', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const j1 = parse(await post(form())); await w.owner('DELETE FROM treatment_requests WHERE id = $1', [j1.ref]);
    const r = await post(form()); assert.equal(r.statusCode, 409); assert.equal(parse(r).error, 'try_again'); assert.equal(await w.count('treatment_requests'), 0);
    const j3 = parse(await post(form())); assert.equal(j3.ok, true); assert.equal(j3.duplicate, undefined); assert.equal(await w.count('treatment_requests'), 1);
  });
  await w.pg.close();
});

test('F2: a request WITHOUT a chosen service behaves exactly as before: every one is stored, no claim row, no ledger row, no message, the old answer shape', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const old = () => form({ pricingId: undefined, consentTransfer: undefined });
    const out = []; for (let i = 0; i < 3; i++) out.push(parse(await post(old())));
    assert.equal(new Set(out.map((j) => j.ref)).size, 3, 'three separate requests, as before'); assert.ok(out.every((j) => JSON.stringify(Object.keys(j).sort()) === JSON.stringify(['ok', 'ref'])));
    const par = await Promise.all([1, 2, 3].map(() => post(old()))); assert.ok(par.every((r) => r.statusCode === 200)); assert.equal(await w.count('treatment_requests'), 6);
    assert.equal((await guards(w)).length, 0); assert.equal((await ledger(w)).length, 0); assert.equal(mailer.sinkMessages().length, 0);
    assert.equal(newRequestAlerts(w), 6, 'each is announced, as before');
    // a request WITH a service from the same applicant is unaffected by the older ones (they have no service)
    assert.equal(parse(await post(form())).duplicate, undefined);
  });
  await w.pg.close();
});

test('F2 SAFETY: the stop switch, a missing consent and every other refusal still come first (a duplicate does not bypass them), and a refused request leaves no claim', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); const j1 = parse(await post(form()));
    await w.setSetting('private.referral_email_enabled', false); let r = await post(form()); assert.equal(r.statusCode, 409); assert.equal(parse(r).error, 'offer_unavailable', 'with the stop on the family is told the service is unavailable, not "received"');
    await w.setSetting('private.referral_email_enabled', true);
    r = await post(form({ consentTransfer: false })); assert.equal(r.statusCode, 400); r = await post(form({ consentContact: false })); assert.equal(r.statusCode, 400);
    assert.equal(parse(await post(form())).ref, j1.ref); assert.deepEqual(await counts(w), { applicants: 1, requests: 1, consents: 1, ledger: 1 });
  });
  await w.pg.close();
});

// ---- F3: a retry never sends someone else's details -----------------------------------------------------------------------------------------------------------------------------------------------------
const PII = (p) => [p.name, p.phone, p.email];
const sha32 = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);

test('F3: the ledger holds a fingerprint of the confirmed contact tuple and never the details: no name, phone or e-mail in any ledger row, claim row or journal row; the fingerprint is salted and is not shown by the administration', async () => {
  const w = await world({ guard003: true }); await offered(w, { second: true });
  await withEnv({ KASPCHEM_HASH_SALT: 'test-salt-1' }, async () => {
    mailer.setSink({});
    const a = parse(await post(form())); const b = parse(await post(form({ pricingId: 17 }))); const c = parse(await post(form(OTHER_FAMILY)));
    const L = await ledger(w); assert.equal(L.length, 3);
    for (const x of L) {
      assert.match(x.v.contact_hash, /^[0-9a-f]{32}$/, 'a 128-bit hex fingerprint'); const flat = JSON.stringify(x.v);
      for (const p of [FAMILY, OTHER_FAMILY]) for (const pii of PII(p)) assert.ok(!flat.includes(pii), 'the ledger row holds no ' + pii);
      assert.ok(!flat.includes('0501234567') && !flat.includes('501234567') && !/example\.test/.test(flat.replace(PROVIDER_EMAIL, '')), 'nothing that looks like a family detail');
    }
    assert.equal(L[0].v.contact_hash, L[1].v.contact_hash, 'the same tuple gives the same fingerprint, whatever the service'); assert.notEqual(L[0].v.contact_hash, L[2].v.contact_hash, 'another family another fingerprint');
    assert.equal(L[0].v.contact_hash, sha32('test-salt-1|contact|' + JSON.stringify([FAMILY.name, '0501234567', FAMILY.email])), 'the documented method: the salt of the IP hash, a label, the normalised name, phone digits and e-mail');
    assert.notEqual(referral.contactHash(FAMILY), (() => { const saved = process.env.KASPCHEM_HASH_SALT; process.env.KASPCHEM_HASH_SALT = 'another-salt'; try { return referral.contactHash(FAMILY); } finally { process.env.KASPCHEM_HASH_SALT = saved; } })(), 'the salt matters');
    // normalisation: spacing, upper case in the e-mail and the way the phone is written do not change it; another name, e-mail or phone does
    const base = referral.contactHash(FAMILY);
    assert.equal(referral.contactHash({ name: '  דנה   לוי ', phone: '050-123-4567', email: ' FAMILY@Example.test ' }), base);
    for (const diff of [{ name: 'דנה כהן' }, { email: 'other@example.test' }, { phone: '0501234568' }, { email: '' }]) assert.notEqual(referral.contactHash(Object.assign({}, FAMILY, diff)), base, JSON.stringify(diff));
    assert.notEqual(referral.contactHash({ name: 'a|b', phone: '0501234567', email: 'c@example.test' }), referral.contactHash({ name: 'a', phone: '0501234567', email: 'b|c@example.test' }), 'the tuple is encoded without ambiguity');
    // nowhere else: the claim rows, the journal, the administration's views and the applicant export
    assert.ok(!JSON.stringify(await guards(w)).includes('contact_hash')); assert.ok(!JSON.stringify(await w.audits()).includes(L[0].v.contact_hash));
    const adm = await w.call('GET', '/referrals', YOSI); assert.equal(adm.status, 200); assert.ok(!JSON.stringify(adm.body).includes('contact_hash') && !JSON.stringify(adm.body).includes(L[0].v.contact_hash), 'the fingerprint is not shown');
    for (const pii of PII(FAMILY)) assert.ok(!JSON.stringify(adm.body).includes(pii), 'and the administration list still shows no family detail');
    assert.ok(a.ref && b.ref && c.ref);
  });
  await w.pg.close();
});

test('F3 THE AUDIT CASE: the same phone with another name and e-mail, for ANOTHER service: the first message carries what the second person typed; a retry from the applicant row (which still holds the first person) is held as contact_changed, sends nothing and uses no attempt', async () => {
  const w = await world({ guard003: true }); await offered(w, { second: true });
  await withEnv({}, async () => {
    mailer.setSink({});
    const first = parse(await post(form())); assert.equal(first.referral.status, 'sunk'); assert.equal(mailer.sinkMessages().length, 1);
    // the second person's own request is accepted; with no mailbox ready it is held at once (nothing built, nothing sent), which is what makes a retry necessary
    mailer.setSink(null);
    const second = parse(await post(form(Object.assign({ pricingId: 17 }, SAME_PHONE_OTHER_PERSON)))); assert.equal(second.duplicate, undefined); assert.equal(second.referral.status, 'held');
    const [ap] = await w.owner('SELECT name, email FROM applicants WHERE phone = $1', [FAMILY.phone]); assert.deepEqual([ap.name, ap.email], [FAMILY.name, FAMILY.email], 'the applicant row keeps the FIRST details (the cause of the audit finding)');
    const row = async () => (await ledger(w)).find((x) => x.key === 'private.referral.' + second.ref + '.15').v; const before = await row(); assert.equal(before.attempts, 0);
    mailer.setSink({});   // the mailbox is ready now: this is exactly the moment the administrator presses retry
    await assert.rejects(() => referral.retry(second.ref, 15, YOSI, { headers: { host: 'localhost' } }), (e) => e.status === 409 && e.code === 'contact_changed' && /ההפניה לא נשלחה/.test(e.userMessage) && /שונים מהפרטים שהפונה אישר/.test(e.userMessage));
    assert.equal(mailer.sinkMessages().length, 0, 'nothing was sent (this sink is new: the first message went to the earlier one)');
    const after = await row(); assert.deepEqual([after.status, after.last_error, after.attempts], ['held', 'contact_changed', 0], 'held with the reason; no attempt used');
    const aud = await w.audits("action = 'referral.retry_refused'"); assert.equal(aud.length, 1); assert.deepEqual([aud[0].detail.reason, aud[0].detail.by], ['contact_changed', YOSI]); assert.equal((await w.audits("action = 'referral.retry'")).length, 0, 'no retry was recorded as done');
    for (const pii of [...PII(FAMILY), ...PII(SAME_PHONE_OTHER_PERSON)]) assert.ok(!JSON.stringify(aud).includes(pii) && !JSON.stringify(after).includes(pii), 'no personal detail in the journal or the ledger');
    // through the administration's own route: a clear refusal in Hebrew, and the list says why the row is held
    let r = await w.call('POST', '/referrals/' + second.ref + '/15/retry', YOSI, { body: {} }); assert.deepEqual([r.status, r.body.error], [409, 'contact_changed']); assert.equal(mailer.sinkMessages().length, 0);
    r = await w.call('GET', '/referrals', YOSI); assert.equal(r.body.referrals.find((x) => x.request_id === second.ref).last_error, 'contact_changed'); assert.equal(r.body.counts.held, 1);
    // and as many times as the administrator presses: still refused, still nothing sent
    await assert.rejects(() => referral.retry(second.ref, 15, YOSI, { headers: { host: 'localhost' } }), (e) => e.code === 'contact_changed'); assert.equal(mailer.sinkMessages().length, 0); assert.equal((await row()).attempts, 0);
  });
  await w.pg.close();
});

test('F3 on a FAILED referral (live path, a fake SMTP): the second person\'s request fails at submit time, the retry is refused with contact_changed, and neither the first person\'s name nor e-mail reaches the provider', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production', second: true });
  await withEnv(LIVE, async () => {
    const sent = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { sent.push(m); return { messageId: '<m>' }; } }));
    const first = parse(await post(form(), 'kaspchem.com')); assert.equal(first.referral.status, 'sent'); assert.equal(sent.length, 1); assert.equal(sent[0].replyTo, FAMILY.email);
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw new Error('down'); } }));
    const second = parse(await post(form(Object.assign({ pricingId: 17 }, SAME_PHONE_OTHER_PERSON)), 'kaspchem.com')); assert.equal(second.referral.status, 'failed');
    const sent2 = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { sent2.push(m); return { messageId: '<m2>' }; } }));
    await assert.rejects(() => referral.retry(second.ref, 15, YOSI, EV), (e) => e.status === 409 && e.code === 'contact_changed');
    assert.equal(sent2.length, 0, 'nothing went to the provider');
    const row = (await ledger(w)).find((x) => x.key === 'private.referral.' + second.ref + '.15').v; assert.deepEqual([row.status, row.last_error, row.attempts], ['held', 'contact_changed', 2], 'held; the two automatic attempts stay counted, none added');
  });
  await w.pg.close();
});

test('F3: a NORMAL retry still works: the same person (also when typed with other spacing or case on the second request), the details sent are the confirmed ones, and the row is sent once', async () => {
  const w = await world({ guard003: true }); await offered(w, { second: true });
  await withEnv({}, async () => {
    // the plain case: held because no mailbox was ready, then retried
    mailer.setSink(null); const j = parse(await post(form())); assert.equal(j.referral.status, 'held');
    mailer.setSink({}); const out = await referral.retry(j.ref, 11, YOSI, { headers: { host: 'localhost' } }); assert.deepEqual([out.status, out.attempts], ['sunk', 1]);
    let box = mailer.sinkMessages(); assert.equal(box.length, 1); assert.equal(box[0].replyTo, FAMILY.email); for (const part of [FAMILY.name, FAMILY.phone, FAMILY.email]) assert.ok(box[0].text.includes(part));
    await assert.rejects(() => referral.retry(j.ref, 11, YOSI, { headers: { host: 'localhost' } }), (e) => e.code === 'already_sent');
    // the same person asks for another service, typing the same details with other spacing and case: the applicant row is the same tuple, so the retry is not mistaken for a stranger
    mailer.setSink(null); const j2 = parse(await post(form({ pricingId: 17, name: '  דנה   לוי ', email: 'Family@EXAMPLE.test', phone: '050-123-4567' }))); assert.equal(j2.referral.status, 'held'); assert.equal(await w.count('applicants'), 1);
    mailer.setSink({}); const out2 = await referral.retry(j2.ref, 15, YOSI, { headers: { host: 'localhost' } }); assert.equal(out2.status, 'sunk');
    box = mailer.sinkMessages(); assert.equal(box.length, 1, 'one message in the new sink'); assert.equal(box[0].replyTo, FAMILY.email); assert.ok(box[0].text.includes(FAMILY.name) && box[0].text.includes(FAMILY.email));
    assert.deepEqual((await w.audits("action LIKE 'referral.retry%'")).map((a) => a.action), ['referral.retry', 'referral.retry']);
  });
  await w.pg.close();
});

test('F3: a ledger row WITHOUT a fingerprint (written before this check) cannot be verified and is held as contact_unverified: nothing sent; a changed salt does the same, safely', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({ KASPCHEM_HASH_SALT: 'salt-a' }, async () => {
    mailer.setSink(null); const j = parse(await post(form())); assert.equal(j.referral.status, 'held'); mailer.setSink({});
    // a changed salt: the fingerprint of the applicant row no longer matches the stored one
    process.env.KASPCHEM_HASH_SALT = 'salt-b';
    await assert.rejects(() => referral.retry(j.ref, 11, YOSI, { headers: { host: 'localhost' } }), (e) => e.status === 409 && e.code === 'contact_changed'); assert.equal(mailer.sinkMessages().length, 0);
    process.env.KASPCHEM_HASH_SALT = 'salt-a';
    // the fingerprint removed, as in a row from an older version
    await w.owner("UPDATE settings SET value = value - 'contact_hash' WHERE key LIKE 'private.referral.%'");
    await assert.rejects(() => referral.retry(j.ref, 11, YOSI, { headers: { host: 'localhost' } }), (e) => e.status === 409 && e.code === 'contact_unverified' && /אי אפשר לאמת/.test(e.userMessage));
    const row = (await ledger(w))[0].v; assert.deepEqual([row.status, row.last_error, row.attempts], ['held', 'contact_unverified', 0]); assert.equal(mailer.sinkMessages().length, 0, 'nothing was sent');
    assert.equal((await w.audits("action = 'referral.retry_refused'")).map((a) => a.detail.reason).join(), 'contact_changed,contact_unverified');
  });
  await w.pg.close();
});

test('F3: the guard changes nothing else about retry: a changed price is still refused as offer_changed, a stopped switch still answers stopped, and an attempt in progress is still left alone', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw new Error('down'); } })); const j = parse(await post(form(), 'kaspchem.com')); assert.equal(j.referral.status, 'failed');
    const sent = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { sent.push(m); return { messageId: '<m>' }; } }));
    await w.setSetting('private.referral_email_enabled', false); await assert.rejects(() => referral.retry(j.ref, 11, YOSI, EV), (e) => e.code === 'stopped'); await w.setSetting('private.referral_email_enabled', true);
    await w.owner("UPDATE settings SET value = jsonb_set(jsonb_set(value, '{status}', '\"sending\"'), '{last_attempt_at}', to_jsonb(now()::text)) WHERE key LIKE 'private.referral.%'");
    assert.equal((await referral.retry(j.ref, 11, YOSI, EV)).status, 'sending'); await w.owner("UPDATE settings SET value = jsonb_set(value, '{status}', '\"failed\"') WHERE key LIKE 'private.referral.%'");
    await w.owner('UPDATE pricing SET price = price + 30 WHERE id = 7'); await assert.rejects(() => referral.retry(j.ref, 11, YOSI, EV), (e) => e.code === 'offer_changed'); assert.equal(sent.length, 0);
    assert.equal((await ledger(w))[0].v.last_error, 'offer_changed:price_changed');
  });
  await w.pg.close();
});

test('the administration labels the new hold reasons in Hebrew and offers no retry button for them; the page code of the family knows the duplicate answer', () => {
  const fs = require('fs'); const path = require('path'); const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const admin = read('admin/kaspchem/admin.js');
  for (const code of ['contact_changed', 'contact_unverified']) assert.ok(new RegExp(code + ": '[^']*[\\u05d0-\\u05ea]").test(admin), 'a Hebrew label for ' + code);
  assert.match(admin, /var can = [^;]*&& !REF_CONTACT\[x\.last_error\];/, 'no retry button for a hold that a retry would always refuse');
  assert.match(admin, /REF_CONTACT\[code\] \? 'לא נשלחה: ' \+ REF_CONTACT\[code\]/, 'the reason column uses the label');
  const wiz = read('kaspchem/assets/wizard.js'); assert.match(wiz, /if \(res\.duplicate\) line = '<p>הפנייה הזו כבר התקבלה אצלנו/); assert.ok(!/(תוך|בתוך|בקרוב|מיד|עוד היום)/.test(wiz.slice(wiz.indexOf('if (res.duplicate)'), wiz.indexOf('if (res.duplicate)') + 400)), 'the duplicate message promises no time');
  assert.equal(guard.GUARD_PREFIX.startsWith(referral.PREFIX), false, 'the claim rows never match the ledger prefix');
});

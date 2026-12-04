'use strict';
// Two audit findings of the pilot route (docs/research/raw/KASPCHEM-PILOT-ROUTE-AUDIT-2026-12-03.md), proved on the real tables, grants and triggers (in-memory Postgres), mail SINK only, invented families, example.test addresses:
//  F2  the SAME PERSON (name, phone and e-mail as typed) asking for the same service again within 24 hours creates nothing: no second request, ledger row, consent row, alert or message; in sequence and in parallel. The answer
//      says only that it is a repeat: no request number, no state, no provider. Another person on the SAME PHONE, another service, or the same person after 24 hours is accepted.
//  PHONE  a shared phone: the details each requester confirmed stay with their request (a system note), the administration marks it and prepares no hand-off from the record;
//  SALT   in front of the production database a missing salt closes the automatic route; a rotated salt holds a retry and says why;
//  F3  a retry never sends someone else's name or e-mail, and never to an address that was not there when the family confirmed: the ledger keeps a salted fingerprint of the contact tuple the family confirmed (never the details); a retry from the applicant row that differs, or a ledger row with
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
require('./fake-dns');   // no test asks the real DNS about an address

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
const LIVE = { KASPCHEM_PROVIDER_MAIL_MODE: 'live', GMAIL_USER: 'sender@example.test', GMAIL_APP_PASSWORD: 'x', KASPCHEM_HASH_SALT: 'a-real-salt-for-tests' };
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
const form = (over) => Object.assign({ topic: 'tax-refunds', answers: ANSWERS, website: '', consentContact: true, pricingId: 7, consentTransfer: true, consentVersion: 'single-2026-12-v1' }, FAMILY, over || {});
const parse = (r) => JSON.parse(r.body);
const ledger = async (w) => (await w.owner("SELECT key, value FROM settings WHERE key LIKE 'private.referral.%' ORDER BY key")).map((r) => ({ key: r.key, v: r.value }));
const guards = async (w) => w.owner("SELECT key, value FROM settings WHERE key LIKE 'private.referral_dedupe.%' ORDER BY key");
const counts = async (w) => ({ applicants: await w.count('applicants'), requests: await w.count('treatment_requests'), consents: await w.count('consents'), ledger: (await ledger(w)).length });
const newRequestAlerts = (w) => w.alerts.filter((a) => /התקבלה פנייה חדשה/.test(a.subject)).length;
const REPEAT = { ok: true, duplicate: true };   // everything a repeat is told
const contactNotes = async (w) => w.owner("SELECT request_id, body FROM request_notes WHERE author = 'system:contact' ORDER BY id");
const hoursAgo = (hours) => "now() - interval '" + hours + " hours'";
// pretend that everything the first request left behind happened `hours` ago (its request row and its claim)
async function age(w, hours) {
  await w.owner('UPDATE treatment_requests SET created_at = ' + hoursAgo(hours));
  await w.owner("UPDATE settings SET value = jsonb_set(value, '{at}', to_jsonb((" + hoursAgo(hours) + ")::text)) WHERE key LIKE 'private.referral_dedupe.%'");
}

// ---- F2: the same person, the same service ------------------------------------------------------------------------------------------------------------------------------------------------------------
test('F2 SEQUENTIAL: the same person asking for the same service twice creates one request, one ledger row, one consent, one alert and one message; the repeat is told only that it is a repeat', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const j1 = parse(await post(form())); assert.equal(j1.ok, true); assert.equal(j1.duplicate, undefined, 'the first answer has the shape it always had'); assert.deepEqual(Object.keys(j1).sort(), ['ok', 'ref', 'referral']);
    const before = await counts(w); assert.deepEqual(before, { applicants: 1, requests: 1, consents: 1, ledger: 1 });
    const r2 = await post(form()); assert.equal(r2.statusCode, 200); assert.deepEqual(parse(r2), REPEAT, 'no request number, no state, no provider, no address');
    assert.deepEqual(await counts(w), before, 'nothing new was stored'); assert.equal(mailer.sinkMessages().length, 1, 'one message to the provider, not two');
    assert.equal(newRequestAlerts(w), 1, 'the repeat is not announced as a new request');
    assert.deepEqual((await w.audits("entity = 'request' AND entity_id = '" + j1.ref + "'")).map((a) => a.action), ['referral.created', 'referral.sunk', 'referral.duplicate']);
    const gs = await guards(w); assert.equal(gs.length, 1); assert.equal(gs[0].key, 'private.referral_dedupe.' + referral.contactHash(FAMILY) + '.11'); assert.equal(Number(gs[0].value.request_id), j1.ref);
    assert.deepEqual(Object.keys(gs[0].value).sort(), ['at', 'request_id']); assert.ok(!JSON.stringify(gs).match(/example\.test|0501234567|דנה/), 'the claim holds a fingerprint, a time and the request number only');
    // a third and fourth time, also with other spacing and case: still the same person
    for (const again of [form(), form({ name: '  דנה   לוי ', email: 'Family@EXAMPLE.test', phone: '050-123-4567' })]) assert.deepEqual(parse(await post(again)), REPEAT);
    assert.deepEqual(await counts(w), before); assert.equal(mailer.sinkMessages().length, 1);
    // the claim rows are invisible to the ledger: its list, counts and the applicant export count exactly one referral
    assert.equal((await referral.list(50)).length, 1); assert.equal(Object.values(await referral.counts()).reduce((a, b) => a + b, 0), 1);
    assert.equal((await contactNotes(w)).length, 0, 'the same details: no note');
  });
  await w.pg.close();
});

test('F2 PARALLEL: five identical submissions at once (two tabs, an impatient family) create one request, one ledger row and one message; one caller gets the request, the others only "repeat"', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const out = (await Promise.all([1, 2, 3, 4, 5].map(() => post(form())))).map((r) => { assert.equal(r.statusCode, 200); return parse(r); });
    const made = out.filter((j) => !j.duplicate); assert.equal(made.length, 1, 'exactly one of them created it'); assert.equal(made[0].referral.status, 'sunk');
    for (const j of out.filter((x) => x !== made[0])) assert.deepEqual(j, REPEAT);
    assert.deepEqual(await counts(w), { applicants: 1, requests: 1, consents: 1, ledger: 1 }); assert.equal(mailer.sinkMessages().length, 1); assert.equal(newRequestAlerts(w), 1);
  });
  await w.pg.close();
});

test('F2: another service from the same person is accepted; another family for the same service is accepted; each gets its own request, ledger row and message', async () => {
  const w = await world({ guard003: true }); await offered(w, { second: true });
  await withEnv({}, async () => {
    mailer.setSink({});
    const a = parse(await post(form())); assert.equal(a.duplicate, undefined);
    const other = parse(await post(form({ pricingId: 17 }))); assert.equal(other.duplicate, undefined, 'a different service is not a duplicate'); assert.notEqual(other.ref, a.ref);
    const fam = parse(await post(form(OTHER_FAMILY))); assert.equal(fam.duplicate, undefined, 'a different family is not a duplicate'); assert.notEqual(fam.ref, a.ref);
    assert.deepEqual(parse(await post(form({ pricingId: 17 }))), REPEAT, 'but the second service asked for twice is one');
    assert.deepEqual(await counts(w), { applicants: 2, requests: 3, consents: 3, ledger: 3 }); assert.equal(mailer.sinkMessages().length, 3);
    assert.deepEqual((await ledger(w)).map((x) => x.key), ['private.referral.' + a.ref + '.11', 'private.referral.' + other.ref + '.15', 'private.referral.' + fam.ref + '.11']);
    assert.equal((await guards(w)).length, 3);
  });
  await w.pg.close();
});

test('F2 THE WINDOW: after 24 hours the same person may ask again (a new request, ledger row and message); within 24 hours may not', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const first = parse(await post(form()));
    await age(w, 23); assert.deepEqual(parse(await post(form())), REPEAT, '23 hours later: still a repeat'); assert.equal(await w.count('treatment_requests'), 1);
    await age(w, 25); const later = parse(await post(form())); assert.equal(later.duplicate, undefined, '25 hours later: a new request'); assert.notEqual(later.ref, first.ref);
    assert.deepEqual(await counts(w), { applicants: 1, requests: 2, consents: 2, ledger: 2 }); assert.equal(mailer.sinkMessages().length, 2);
    const gs = await guards(w); assert.equal(gs.length, 1, 'the old claim was taken over, not duplicated'); assert.equal(Number(gs[0].value.request_id), later.ref, 'and it now stands for the new request');
  });
  await w.pg.close();
});

test('F2: a repeat learns nothing about the first referral (a failed one stays failed, no further attempt, the ledger row untouched)', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    let calls = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { calls++; throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }); } }));
    const j1 = parse(await post(form(), 'kaspchem.com')); assert.equal(j1.referral.status, 'failed'); assert.equal(calls, 2);
    const row = (await ledger(w))[0].v;
    assert.deepEqual(parse(await post(form(), 'kaspchem.com')), REPEAT); assert.equal(calls, 2, 'no attempt was made for the repeat');
    assert.deepEqual((await ledger(w))[0].v, row, 'the ledger row is exactly as it was'); assert.equal(await w.count('treatment_requests'), 1);
  });
  await w.pg.close();
});

test('F2: a claim whose request is gone (removed by hand) is freed: the person is asked to try again, never told "received" for a request that does not exist, and the next try is accepted', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const j1 = parse(await post(form())); await w.owner('DELETE FROM treatment_requests WHERE id = $1', [j1.ref]);
    const r = await post(form()); assert.equal(r.statusCode, 409); assert.equal(parse(r).error, 'try_again'); assert.equal(await w.count('treatment_requests'), 0);
    const j3 = parse(await post(form())); assert.equal(j3.ok, true); assert.equal(j3.duplicate, undefined); assert.equal(await w.count('treatment_requests'), 1);
  });
  await w.pg.close();
});

test('F2: a request WITHOUT a chosen service is stored every time, as before: no claim row, no ledger row, no message, the old answer shape', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const old = () => form({ pricingId: undefined, consentTransfer: undefined });
    const out = []; for (let i = 0; i < 3; i++) out.push(parse(await post(old())));
    assert.equal(new Set(out.map((j) => j.ref)).size, 3, 'three separate requests, as before'); assert.ok(out.every((j) => JSON.stringify(Object.keys(j).sort()) === JSON.stringify(['ok', 'ref'])));
    const par = await Promise.all([1, 2, 3].map(() => post(old()))); assert.ok(par.every((r) => r.statusCode === 200)); assert.equal(await w.count('treatment_requests'), 6);
    assert.equal((await guards(w)).length, 0); assert.equal((await ledger(w)).length, 0); assert.equal(mailer.sinkMessages().length, 0);
    assert.equal(newRequestAlerts(w), 6, 'each is announced, as before'); assert.equal((await contactNotes(w)).length, 0);
    // a request WITH a service from the same person is unaffected by the older ones (they have no service)
    assert.equal(parse(await post(form())).duplicate, undefined);
  });
  await w.pg.close();
});

test('F2 SAFETY: the stop switch, a missing consent and every other refusal still come first (a repeat does not bypass them), and a refused request leaves no claim', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({}); await post(form());
    await w.setSetting('private.referral_email_enabled', false); let r = await post(form()); assert.equal(r.statusCode, 409); assert.equal(parse(r).error, 'offer_unavailable', 'with the stop on the family is told the service is unavailable, not "received"');
    await w.setSetting('private.referral_email_enabled', true);
    r = await post(form({ consentTransfer: false })); assert.equal(r.statusCode, 400); r = await post(form({ consentContact: false })); assert.equal(r.statusCode, 400);
    assert.deepEqual(parse(await post(form())), REPEAT); assert.deepEqual(await counts(w), { applicants: 1, requests: 1, consents: 1, ledger: 1 }); assert.equal((await guards(w)).length, 1);
  });
  await w.pg.close();
});

// ---- PHONE: a phone shared by several people ------------------------------------------------------------------------------------------------------------------------------------------------------------
test('PHONE: another person on the same phone asking for the SAME service is not a repeat: own request, own consent, own message with their own details, nothing about the first person in the answer', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const first = parse(await post(form()));
    const r = await post(form(SAME_PHONE_OTHER_PERSON)); const second = parse(r); assert.equal(second.duplicate, undefined); assert.notEqual(second.ref, first.ref); assert.equal(second.referral.status, 'sunk');
    for (const pii of [FAMILY.name, FAMILY.email]) assert.ok(!r.body.includes(pii), 'the answer carries nothing of the first person');
    assert.deepEqual(await counts(w), { applicants: 1, requests: 2, consents: 2, ledger: 2 });
    const box = mailer.sinkMessages(); assert.equal(box.length, 2); assert.equal(box[1].replyTo, SAME_PHONE_OTHER_PERSON.email); assert.ok(box[1].text.includes(SAME_PHONE_OTHER_PERSON.name) && box[1].text.includes(SAME_PHONE_OTHER_PERSON.email));
    assert.ok(!box[1].text.includes(FAMILY.name) && !box[1].text.includes(FAMILY.email), 'the second message carries nothing of the first person');
    const [ap] = await w.owner('SELECT name, email FROM applicants WHERE phone = $1', [FAMILY.phone]); assert.deepEqual([ap.name, ap.email], [FAMILY.name, FAMILY.email], 'the record keeps the first details');
    const notes = await contactNotes(w); assert.equal(notes.length, 1); assert.equal(Number(notes[0].request_id), second.ref, 'the note is on the second request only');
    assert.ok(notes[0].body.includes(SAME_PHONE_OTHER_PERSON.name) && notes[0].body.includes(SAME_PHONE_OTHER_PERSON.email) && !notes[0].body.includes(FAMILY.name));
    // each of the two repeating is a repeat of their own request only
    for (const p of [FAMILY, SAME_PHONE_OTHER_PERSON]) assert.deepEqual(parse(await post(form(p))), REPEAT);
    assert.equal(mailer.sinkMessages().length, 2); assert.equal(await w.count('treatment_requests'), 2);
  });
  await w.pg.close();
});

test('PHONE: a shared e-mail with another name, or the same name with another e-mail, is also another request; one person\'s e-mail is never added to another person\'s record', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const a = parse(await post(form()));
    const couple = parse(await post(form({ name: 'משה לוי' }))); assert.equal(couple.duplicate, undefined, 'same phone and e-mail, another name');
    const otherMail = parse(await post(form({ email: 'second@example.test' }))); assert.equal(otherMail.duplicate, undefined, 'same phone and name, another e-mail');
    assert.equal(new Set([a.ref, couple.ref, otherMail.ref]).size, 3); assert.equal(mailer.sinkMessages().length, 3);
    assert.deepEqual((await contactNotes(w)).map((n) => Number(n.request_id)), [couple.ref, otherMail.ref]);
    // a record without an e-mail (an older request) is not filled with another person's address
    await w.owner("INSERT INTO applicants (name, phone, email) VALUES ('רשומה ישנה', '0541112222', NULL)");
    const j = parse(await post(form({ name: 'אדם אחר', phone: '0541112222', email: 'other.person@example.test' }))); assert.equal(j.duplicate, undefined);
    const [old] = await w.owner("SELECT name, email FROM applicants WHERE phone = '0541112222'"); assert.deepEqual([old.name, old.email], ['רשומה ישנה', null]);
    assert.ok((await contactNotes(w)).some((n) => Number(n.request_id) === j.ref && n.body.includes('other.person@example.test')), 'and the address is kept on the request itself');
  });
  await w.pg.close();
});

test('PHONE PARALLEL: two people on one phone submitting at once, twice each, make exactly two requests and two messages, each with its own details', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const out = (await Promise.all([form(), form(SAME_PHONE_OTHER_PERSON), form(), form(SAME_PHONE_OTHER_PERSON)].map((f) => post(f)))).map(parse);
    assert.equal(out.filter((j) => !j.duplicate).length, 2); assert.equal(out.filter((j) => j.duplicate).length, 2);
    assert.deepEqual(await counts(w), { applicants: 1, requests: 2, consents: 2, ledger: 2 });
    assert.deepEqual(mailer.sinkMessages().map((m) => m.replyTo).sort(), [FAMILY.email, SAME_PHONE_OTHER_PERSON.email].sort());
    for (const m of mailer.sinkMessages()) { const mine = m.replyTo === FAMILY.email ? FAMILY : SAME_PHONE_OTHER_PERSON, notMine = mine === FAMILY ? SAME_PHONE_OTHER_PERSON : FAMILY; assert.ok(m.text.includes(mine.name) && !m.text.includes(notMine.name)); }
    assert.equal((await contactNotes(w)).length, 1);
  });
  await w.pg.close();
});

test('PHONE in the administration: the request with other details is marked and warned about, found by its own name, gets no hand-off message built from the record, and the export warns', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const first = parse(await post(form())); const second = parse(await post(form(SAME_PHONE_OTHER_PERSON)));
    const list = (await w.call('GET', '/requests', YOSI)).body.requests; const by = (id) => list.find((x) => Number(x.id) === id);
    assert.equal(by(first.ref).other_contact, false); assert.equal(by(second.ref).other_contact, true);
    const d = (await w.call('GET', '/requests/' + second.ref, YOSI)).body; assert.equal(d.request.other_contact, true); assert.match(d.request.contact_warning, /לא בהכרח למי שהגיש/);
    assert.ok(d.notes.some((n) => n.author === 'system:contact' && n.body.includes(SAME_PHONE_OTHER_PERSON.email)));
    assert.equal((await w.call('GET', '/requests/' + first.ref, YOSI)).body.request.contact_warning, null);
    const found = (await w.call('GET', '/requests?q=' + encodeURIComponent('רונית'), YOSI)).body.requests; assert.deepEqual(found.map((x) => Number(x.id)), [second.ref], 'found by the name that was typed on the request');
    const ready = (await w.call('GET', '/requests/' + second.ref + '/handoff', YOSI)).body; assert.equal(ready.ready, false); assert.ok(ready.missing.some((m) => m.code === 'contact_mismatch'));
    assert.ok(!(await w.call('GET', '/requests/' + first.ref + '/handoff', YOSI)).body.missing.some((m) => m.code === 'contact_mismatch'));
    const [r] = await w.owner('SELECT service_id, professional_id FROM treatment_requests WHERE id = $1', [second.ref]);
    const h = await w.call('POST', '/requests/' + second.ref + '/handoff', YOSI, { body: { consent_confirmed: true, service_id: Number(r.service_id), professional_id: Number(r.professional_id) } });
    assert.deepEqual([h.status, h.body.error], [409, 'handoff_not_ready']); assert.ok(!JSON.stringify(h.body).includes(FAMILY.email), 'no message is built');
    const [ap] = await w.owner('SELECT id FROM applicants WHERE phone = $1', [FAMILY.phone]);
    const exp = (await w.call('GET', '/applicants/' + ap.id + '/export', YOSI)).body; assert.equal(exp.warnings.length, 1); assert.ok(exp.warnings[0].includes(String(second.ref)) && !exp.warnings[0].includes(SAME_PHONE_OTHER_PERSON.name));
  });
  await w.pg.close();
});

test('PHONE without a chosen service: the details typed by another person on a known number are kept on their request, and it is marked', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({}, async () => {
    mailer.setSink({});
    const plain = (p) => form(Object.assign({ pricingId: undefined, consentTransfer: undefined }, p));
    const a = parse(await post(plain(FAMILY))); const b = parse(await post(plain(SAME_PHONE_OTHER_PERSON)));
    assert.deepEqual((await contactNotes(w)).map((n) => Number(n.request_id)), [b.ref]); assert.notEqual(a.ref, b.ref);
    const list = (await w.call('GET', '/requests', YOSI)).body.requests; assert.equal(list.find((x) => Number(x.id) === b.ref).other_contact, true);
  });
  await w.pg.close();
});

// ---- SALT -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
test('SALT missing in front of the production database: a chosen service is refused with nothing saved and the administrators are told; the same with the public development value; a request without a service is unaffected', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  for (const salt of [undefined, '', 'dev-salt']) {
    await withEnv(Object.assign({}, LIVE, { KASPCHEM_HASH_SALT: salt }), async () => {
      let calls = 0; mailer.setLiveTransportFactory(() => ({ sendMail: async () => { calls++; return { messageId: '<m>' }; } }));
      const r = await post(form(), 'kaspchem.com'); assert.equal(r.statusCode, 409, String(salt)); assert.equal(parse(r).error, 'offer_unavailable'); assert.equal(calls, 0);
      assert.deepEqual(await counts(w), { applicants: 0, requests: 0, consents: 0, ledger: 0 }); assert.equal((await guards(w)).length, 0);
    });
  }
  assert.ok(w.alerts.some((a) => /מפתח הגיבוב חסר/.test(a.subject)));
  await withEnv(Object.assign({}, LIVE, { KASPCHEM_HASH_SALT: undefined }), async () => { assert.equal(parse(await post(form({ pricingId: undefined, consentTransfer: undefined }), 'kaspchem.com')).ok, true); });
  await w.pg.close();
});

test('SALT lost or rotated after a request: a retry is held (salt_missing / salt_changed), nothing is sent, no attempt is used; one repeat can pass after a rotation, because the earlier claim was made under the old salt', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }); } })); const j = parse(await post(form(), 'kaspchem.com')); assert.equal(j.referral.status, 'failed');
    const sent = []; mailer.setLiveTransportFactory(() => ({ sendMail: async (m) => { sent.push(m); return { messageId: '<m>' }; } }));
    delete process.env.KASPCHEM_HASH_SALT;
    await assert.rejects(() => referral.retry(j.ref, 11, YOSI, EV), (e) => e.status === 409 && e.code === 'salt_missing');
    process.env.KASPCHEM_HASH_SALT = 'a-new-salt';
    await assert.rejects(() => referral.retry(j.ref, 11, YOSI, EV), (e) => e.status === 409 && e.code === 'salt_changed' && /הוחלף/.test(e.userMessage));
    assert.equal(sent.length, 0); const row = (await ledger(w))[0].v; assert.deepEqual([row.status, row.last_error, row.attempts], ['held', 'salt_changed', 2]);
    // back on the original salt the first referral can be retried
    process.env.KASPCHEM_HASH_SALT = LIVE.KASPCHEM_HASH_SALT; assert.equal((await referral.retry(j.ref, 11, YOSI, EV)).status, 'sent'); assert.equal(sent.length, 1);
    // the documented effect of a rotation within the 24 hours: one repeat passes as new; from then on repeats are caught again
    process.env.KASPCHEM_HASH_SALT = 'a-new-salt';
    const again = parse(await post(form(), 'kaspchem.com')); assert.equal(again.duplicate, undefined); assert.deepEqual(parse(await post(form(), 'kaspchem.com')), REPEAT);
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
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }); } }));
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

test('F3: a ledger row WITHOUT a fingerprint (written before this check) cannot be verified and is held as contact_unverified: nothing sent; a changed salt is reported as such, safely', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withEnv({ KASPCHEM_HASH_SALT: 'salt-a' }, async () => {
    mailer.setSink(null); const j = parse(await post(form())); assert.equal(j.referral.status, 'held'); mailer.setSink({});
    // a changed salt: the stored fingerprint can no longer be compared
    process.env.KASPCHEM_HASH_SALT = 'salt-b';
    await assert.rejects(() => referral.retry(j.ref, 11, YOSI, { headers: { host: 'localhost' } }), (e) => e.status === 409 && e.code === 'salt_changed'); assert.equal(mailer.sinkMessages().length, 0);
    process.env.KASPCHEM_HASH_SALT = 'salt-a';
    // the fingerprint removed, as in a row from an older version
    await w.owner("UPDATE settings SET value = value - 'contact_hash' WHERE key LIKE 'private.referral.%'");
    await assert.rejects(() => referral.retry(j.ref, 11, YOSI, { headers: { host: 'localhost' } }), (e) => e.status === 409 && e.code === 'contact_unverified' && /אי אפשר לאמת/.test(e.userMessage));
    const row = (await ledger(w))[0].v; assert.deepEqual([row.status, row.last_error, row.attempts], ['held', 'contact_unverified', 0]); assert.equal(mailer.sinkMessages().length, 0, 'nothing was sent');
    assert.equal((await w.audits("action = 'referral.retry_refused'")).map((a) => a.detail.reason).join(), 'salt_changed,contact_unverified');
  });
  await w.pg.close();
});

test('F3: the guard changes nothing else about retry: a changed price is still refused as offer_changed, a stopped switch still answers stopped, and an attempt in progress is still left alone', async () => {
  const w = await world({ guard003: true }); await offered(w, { dbEnv: 'production' });
  await withEnv(LIVE, async () => {
    mailer.setLiveTransportFactory(() => ({ sendMail: async () => { throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' }); } })); const j = parse(await post(form(), 'kaspchem.com')); assert.equal(j.referral.status, 'failed');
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
  for (const code of ['contact_changed', 'contact_unverified', 'salt_missing', 'salt_changed', 'recipient_changed']) assert.ok(new RegExp(code + ": '[^']*[\\u05d0-\\u05ea]").test(admin), 'a Hebrew label for ' + code);
  assert.match(admin, /var can = [^;]*&& !REF_CONTACT\[x\.last_error\];/, 'no retry button for a hold that a retry would always refuse');
  assert.match(admin, /REF_CONTACT\[code\] \? 'לא נשלחה: ' \+ REF_CONTACT\[code\]/, 'the reason column uses the label');
  assert.match(admin, /x\.other_contact \? ' <span/, 'the list marks a request with other details'); assert.match(admin, /r\.contact_warning \?/, 'and the drawer warns above the record');
  const wiz = read('kaspchem/assets/wizard.js'); const at = wiz.indexOf('if (res && res.duplicate) return'); assert.ok(at > 0 && at < wiz.indexOf('res.ref ?'), 'the repeat answer is handled before anything reads a number or a state');
  const msg = wiz.slice(at, wiz.indexOf('\n', at)); assert.match(msg, /כבר התקבלה לאחרונה/); assert.ok(!/(תוך|בתוך|בקרוב|מיד|עוד היום|esc\()/.test(msg), 'it promises no time and shows nothing from the server');
  assert.equal(guard.GUARD_PREFIX.startsWith(referral.PREFIX), false, 'the claim rows never match the ledger prefix');
});

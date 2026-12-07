'use strict';
// 1.1 item 16: several services in one submission. One request, consent record, duplicate guard and referral per service; each provider learns only about its own service; closed by default.
// On the real tables, grants and triggers (the catalog world, in memory). No network and no real address: every message goes to the mail sink.
const test = require('node:test');
const assert = require('node:assert/strict');
const { world, closeAll } = require('./fixtures/catalog-world.js');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const referral = require('../netlify/functions/_kaspchem/referral');
const lead = require('../netlify/functions/kaspchem-lead.js');
require('./fake-dns');

const nm = require('nodemailer'); const realCreate = nm.createTransport; const created = [];
nm.createTransport = (o) => { created.push(o); return realCreate.call(nm, o); };
test.after(() => { nm.createTransport = realCreate; closeAll(); });
test.after(() => assert.ok(created.every((o) => o && o.jsonTransport === true), 'no SMTP transport was created'));

const ENV = ['KASPCHEM_PROVIDER_MAIL_MODE', 'NODE_ENV', 'NETLIFY_DEV', 'CONTEXT', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'KASPCHEM_MAIL_SINK_DIR', 'KASPCHEM_RATE_MAX', 'KASPCHEM_RATE_GLOBAL', 'KASPCHEM_HASH_SALT'];
async function withSink(fn) {
  const saved = {}; for (const k of ENV) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.KASPCHEM_RATE_MAX = '1000'; process.env.KASPCHEM_RATE_GLOBAL = '100000';
  try { mailer.setSink({}); return await fn(); } finally { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } mailer.setSink(null); }
}

const ANSWERS = { work: 'part', multi: 'yes', filed: 'no', family: 'no', deposits: 'no' };   // tax refunds: raises the "several employers" finding
const FAMILY = { name: 'דנה לוי', phone: '0501234567', email: 'family@example.test' };
const TAX = 'provider-tax@example.test', MORT = 'provider-mortgage@example.test';

// two offered services of two providers: 11 (tax-refunds, price 7, provider 21) and 12 (mortgage, price 8, provider 22)
async function offered(w, o) {
  await w.owner('UPDATE pricing SET public = true WHERE id = 7');
  await w.owner("UPDATE pricing SET approved = true, approved_by = 'yosi@example.test', approved_at = now(), public = true WHERE id = 8");
  await w.owner("UPDATE services SET topic = 'tax-refunds' WHERE id = 11");
  await w.owner("UPDATE services SET topic = 'mortgage' WHERE id = 12");
  await w.owner("INSERT INTO service_settings (service_id, code, finding_tags, topics, legal_cleared, legal_cleared_by, legal_cleared_at, legal_note) VALUES (12, 'mortgage-advice', '{t2}', '{}', true, 'yosi@example.test', now(), 'אושר') ON CONFLICT (service_id) DO UPDATE SET legal_cleared = true");
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', activation = 'active' WHERE professional_id = 21 AND service_id = 11");
  await w.owner("UPDATE provider_services SET agreement_state = 'signed', contact_state = 'active', pricing_model = 'fixed', pricing_id = 8, activation = 'active' WHERE professional_id = 22 AND service_id = 12");
  await w.owner("INSERT INTO provider_profiles (professional_id, contact_email) VALUES (21, '" + TAX + "') ON CONFLICT (professional_id) DO UPDATE SET contact_email = EXCLUDED.contact_email");
  await w.owner("INSERT INTO provider_profiles (professional_id, contact_email) VALUES (22, '" + MORT + "') ON CONFLICT (professional_id) DO UPDATE SET contact_email = EXCLUDED.contact_email");
  await w.setSetting('private.catalog_activation_enabled', true);
  await w.setSetting('public.legal_approved', true);
  await w.setSetting('private.referral_email_enabled', true);
  if (!o || o.multi !== false) await w.setSetting('public.multi_service_enabled', true);
}
const post = (b) => lead.handler({ httpMethod: 'POST', headers: { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify(b) });
const form = (over) => Object.assign({ topic: 'tax-refunds', answers: ANSWERS, website: '', consentContact: true, consentTransfer: true, consentVersion: referral.MULTI_CONSENT_VERSION,
  items: [{ pricingId: 7, consent: true }, { pricingId: 8, consent: true }] }, FAMILY, over || {});
const parse = (r) => JSON.parse(r.body);
const ledger = async (w) => (await w.owner("SELECT key, value FROM settings WHERE key LIKE 'private.referral.%' ORDER BY key")).map((r) => ({ key: r.key, v: r.value }));
const counts = async (w) => ({ applicants: await w.count('applicants'), requests: await w.count('treatment_requests'), ledger: (await ledger(w)).length });

test('two services: two requests under one family, one consent record, one referral and one message each; no message tells about the other service', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withSink(async () => {
    const r = await post(form()); assert.equal(r.statusCode, 200, r.body); const j = parse(r);
    assert.equal(j.ok, true); assert.equal(j.multi.length, 2);
    assert.ok(!JSON.stringify(j).includes('@'), 'no address in the answer');
    assert.deepEqual(j.multi.map((x) => x.status), ['sunk', 'sunk']);
    const reqs = await w.owner('SELECT id, applicant_id, topic, service_id, professional_id FROM treatment_requests ORDER BY id');
    assert.deepEqual(reqs.map((x) => [x.topic, x.service_id, x.professional_id]), [['tax-refunds', 11, 21], ['tax-refunds', 12, 22]]);
    assert.equal(new Set(reqs.map((x) => x.applicant_id)).size, 1, 'the same family');
    assert.deepEqual(j.multi.map((x) => x.ref), reqs.map((x) => Number(x.id)));
    const consents = await w.owner('SELECT request_id, text_version FROM consents ORDER BY request_id');
    assert.deepEqual(consents.map((c) => c.text_version), [referral.MULTI_CONSENT_VERSION, referral.MULTI_CONSENT_VERSION]);
    const L = await ledger(w); assert.equal(L.length, 2);
    assert.deepEqual(L.map((x) => [x.v.service_topic, x.v.recipient, x.v.consent_version]), [['tax-refunds', TAX, referral.MULTI_CONSENT_VERSION], ['mortgage', MORT, referral.MULTI_CONSENT_VERSION]]);

    const box = mailer.sinkMessages(); assert.equal(box.length, 2);
    const tax = box.find((m) => m.intended_to === TAX), mort = box.find((m) => m.intended_to === MORT);
    const names = await w.owner('SELECT s.id, s.name AS service, p.name AS provider FROM services s JOIN professionals p ON p.id = (CASE s.id WHEN 11 THEN 21 ELSE 22 END) WHERE s.id IN (11, 12) ORDER BY s.id');
    for (const [mine, other, msg] of [[names[0], names[1], tax], [names[1], names[0], mort]]) {
      assert.ok(msg.text.includes(mine.service));
      assert.ok(!msg.text.includes(other.service) && !msg.text.includes(other.provider), 'nothing about the other service or its provider');
    }
    assert.ok(tax.text.includes('עבודה חלקית או אצל כמה מעסיקים'), 'the finding of its own topic');
    assert.ok(!mort.text.includes('עבודה חלקית') && mort.text.includes('נושאים שעלו בבדיקה: לא צוינו.'), 'no finding of another topic');
    const notes = await w.owner("SELECT request_id, body FROM request_notes WHERE author = 'system:referral' AND body LIKE '%כמה בקשות יחד%' ORDER BY request_id");
    assert.equal(notes.length, 2); reqs.forEach((x) => assert.ok(notes[0].body.includes(String(x.id))));
    assert.equal(w.alerts.filter((a) => /התקבלה פנייה חדשה/.test(a.subject)).length, 1, 'one alert for the submission');
  });
  await w.pg.close();
});

test('sending the same services again creates nothing and sends nothing; a new service next to a repeated one is handled on its own', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withSink(async () => {
    assert.equal((await post(form({ items: [{ pricingId: 7, consent: true }] }))).statusCode, 200);
    const j = parse(await post(form()));
    assert.equal(j.multi[0].duplicate, true); assert.deepEqual(Object.keys(j.multi[0]).sort(), ['duplicate', 'provider', 'service']);
    assert.equal(j.multi[1].status, 'sunk');
    assert.deepEqual(await counts(w), { applicants: 1, requests: 2, ledger: 2 });
    assert.equal(mailer.sinkMessages().length, 2);
    const again = parse(await post(form()));
    assert.deepEqual(again.multi.map((x) => x.duplicate), [true, true]);
    assert.deepEqual(await counts(w), { applicants: 1, requests: 2, ledger: 2 });
  });
  await w.pg.close();
});

test('one sending fails and the other succeeds: both requests are kept, each state is told separately, and only the failed one can be sent again', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withSink(async () => {
    const send = mailer.send; let tried = 0;
    // the mail service refuses one of the two addresses (a definite "not sent"); the other goes to the sink as usual
    mailer.send = async (m, ctx) => { if (m.to === MORT) { tried++; throw Object.assign(new Error('refused'), { code: 'mail_failed', delivery: 'not_sent' }); } return send(m, ctx); };
    try {
      const j = parse(await post(form()));
      assert.equal(j.multi[0].status, 'sunk');
      assert.equal(j.multi[1].status, 'failed');
      assert.ok(tried >= 1);
    } finally { mailer.send = send; }
    const L = await ledger(w);
    assert.equal(L[0].v.status, 'sunk'); assert.equal(L[1].v.status, 'failed');
    assert.equal((await w.count('treatment_requests')), 2, 'the request of the failed sending is kept');
    assert.deepEqual(mailer.sinkMessages().map((m) => m.intended_to), [TAX]);
    // the retry from the administration: judged by the field of ITS service (not of the check), and still without the findings of the other field
    const rid = L[1].v.request_id;
    const again = await referral.retry(rid, 12, 'yosi@example.test', { headers: { host: 'localhost' } }, {});
    assert.equal(again.status, 'sunk', JSON.stringify(again));
    const sent = mailer.sinkMessages(); assert.deepEqual(sent.map((m) => m.intended_to), [TAX, MORT]);
    assert.ok(sent[1].text.includes('נושאים שעלו בבדיקה: לא צוינו.') && !sent[1].text.includes('עבודה חלקית'));
    await assert.rejects(() => referral.retry(rid, 12, 'yosi@example.test', { headers: { host: 'localhost' } }, {}), (e) => e.code === 'already_sent');
  });
  await w.pg.close();
});

test('REFUSED with nothing stored and nothing sent: switch off, a missing consent, an old wording, no service, too many, twice the same, a service that is not offered, the single and the several together', async () => {
  const w = await world({ guard003: true }); await offered(w, { multi: false });
  await withSink(async () => {
    const before = await counts(w);
    const refuse = async (over, status, code, label) => { const r = await post(form(over)); assert.equal(r.statusCode, status, label + ' ' + r.body); assert.equal(parse(r).error, code, label); assert.deepEqual(await counts(w), before, label); assert.equal(mailer.sinkMessages().length, 0, label); };
    await refuse({}, 409, 'offer_unavailable', 'the switch is off');
    await w.setSetting('public.multi_service_enabled', 'true');
    await refuse({}, 409, 'offer_unavailable', 'only the boolean true opens it');
    await w.setSetting('public.multi_service_enabled', true);
    await refuse({ items: [{ pricingId: 7, consent: true }, { pricingId: 8 }] }, 400, 'transfer_consent_required', 'one service not confirmed');
    await refuse({ consentTransfer: false }, 400, 'transfer_consent_required', 'the common box');
    await refuse({ consentVersion: 'single-2026-12-v1' }, 409, 'consent_outdated', 'the wording of the single route');
    await refuse({ items: [] }, 400, 'bad_service', 'nothing chosen');
    await refuse({ items: 'x' }, 400, 'bad_service', 'not a list');
    await refuse({ items: Array.from({ length: 7 }, () => ({ pricingId: 7, consent: true })) }, 400, 'bad_service', 'too many');
    await refuse({ items: [{ pricingId: 7, consent: true }, { pricingId: 7, consent: true }] }, 400, 'duplicate_service', 'twice the same');
    await refuse({ items: [{ pricingId: 7, consent: true }, { pricingId: 9, consent: true }] }, 409, 'offer_unavailable', 'one that is not offered refuses all');
    await refuse({ pricingId: 7 }, 400, 'bad_service', 'both forms at once');
    await w.setSetting('private.referral_email_enabled', false);
    await refuse({}, 409, 'offer_unavailable', 'the stop switch');
    await w.setSetting('private.referral_email_enabled', true);
    await w.setSetting('public.legal_approved', false);
    await refuse({}, 403, 'not_open', 'the request gate');
  });
  await w.pg.close();
});

test('with the switch off a single service behaves exactly as before', async () => {
  const w = await world({ guard003: true }); await offered(w, { multi: false });
  await withSink(async () => {
    const r = await post(form({ items: undefined, pricingId: 7, consentVersion: referral.CONSENT_VERSION })); assert.equal(r.statusCode, 200, r.body);
    const j = parse(r); assert.deepEqual(Object.keys(j).sort(), ['ok', 'ref', 'referral']);
    const L = await ledger(w); assert.equal(L.length, 1); assert.ok(!('service_topic' in L[0].v));
  });
  await w.pg.close();
});

test('after the quick check several services can be chosen, and no finding goes with them (the quick check only points at topics)', async () => {
  const w = await world({ guard003: true }); await offered(w);
  await withSink(async () => {
    const quick = require('../netlify/functions/_kaspchem/content').seedTopic('quick'), engine = require('../kaspchem/assets/engine.js');
    const answers = {};
    for (let q = engine.nextQuestion(quick, answers); q; q = engine.nextQuestion(quick, answers)) answers[q.id] = q.multi ? [q.options[0].id] : q.options[0].id;
    const r = await post(form({ topic: 'quick', answers })); assert.equal(r.statusCode, 200, r.body);
    const box = mailer.sinkMessages(); assert.equal(box.length, 2);
    box.forEach((m) => assert.ok(m.text.includes('נושאים שעלו בבדיקה: לא צוינו.')));
  });
  await w.pg.close();
});

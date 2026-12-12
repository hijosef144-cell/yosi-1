'use strict';
// 1.1 item 2: the acknowledgement of a request. Off by default; sink only; once a day per address; carries nothing the visitor typed; never fails the intake.
const test = require('node:test');
const assert = require('node:assert/strict');
const { world, closeAll } = require('./fixtures/catalog-world.js');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const ack = require('../netlify/functions/_kaspchem/ack-mail');
const lead = require('../netlify/functions/kaspchem-lead.js');
require('./fake-dns');

const nm = require('nodemailer'); const realCreate = nm.createTransport; const created = [];
nm.createTransport = (o) => { created.push(o); return realCreate.call(nm, o); };
test.after(() => { nm.createTransport = realCreate; closeAll(); });
test.after(() => assert.ok(created.every((o) => o && o.jsonTransport === true), 'no SMTP transport was created'));

const ENV = ['KASPCHEM_PROVIDER_MAIL_MODE', 'NODE_ENV', 'NETLIFY_DEV', 'CONTEXT', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'KASPCHEM_MAIL_SINK_DIR', 'KASPCHEM_RATE_MAX', 'KASPCHEM_RATE_GLOBAL', 'KASPCHEM_HASH_SALT', 'KASPCHEM_NOTIFY_EMAILS'];
async function withSink(fn) {
  const saved = {}; for (const k of ENV) { saved[k] = process.env[k]; delete process.env[k]; }
  process.env.KASPCHEM_RATE_MAX = '1000'; process.env.KASPCHEM_RATE_GLOBAL = '100000';
  try { mailer.setSink({}); return await fn(); } finally { for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } mailer.setSink(null); }
}
const ANSWERS = { work: 'part', multi: 'yes', filed: 'no', family: 'no', deposits: 'no' };
const FAMILY = { name: 'דנה לוי', phone: '0501234567', email: 'family@example.test' };
const post = (b, headers) => lead.handler({ httpMethod: 'POST', headers: Object.assign({ host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }, headers), body: JSON.stringify(b) });
const form = (over) => Object.assign({ topic: 'tax-refunds', answers: ANSWERS, website: '', consentContact: true }, FAMILY, over || {});

test('the message holds the request number and the approved words, and nothing anyone typed', () => {
  const m = ack.message([41]);
  assert.equal(m.subject, 'קיבלנו את פנייתכם · כספכם (מספר 41)');
  assert.match(m.text, /מספר הפנייה: 41\./); assert.match(m.text, /בתוך שני ימי עסקים/); assert.match(m.text, /אל תוותרו על שלכם\./);
  assert.match(m.html, /dir="rtl"/);
  assert.match(ack.message([41, 42]).subject, /מספרים 41, 42/);
});

test('off by default: a request is stored and nothing is sent or marked', async () => {
  const w = await world(); await w.setSetting('public.legal_approved', true);
  await withSink(async () => {
    const r = await post(form()); assert.equal(r.statusCode, 200, r.body);
    assert.equal(mailer.sinkMessages().length, 0);
    assert.equal((await w.owner("SELECT * FROM rate_limits WHERE bucket = 'ack'")).length, 0);
  });
});

test('switched on: one message to the address of the form, once a day for that address, with nothing typed in it', async () => {
  const w = await world(); await w.setSetting('public.legal_approved', true); await w.setSetting(ack.SWITCH_KEY, true);
  await withSink(async () => {
    const first = await post(form()); assert.equal(first.statusCode, 200, first.body);
    const box = mailer.sinkMessages(); assert.equal(box.length, 1);
    assert.equal(box[0].intended_to, FAMILY.email);
    assert.match(box[0].subject, new RegExp('מספר ' + JSON.parse(first.body).ref + '\\)'));
    for (const typed of [FAMILY.name, FAMILY.phone, FAMILY.email]) assert.ok(!box[0].text.includes(typed) && !box[0].subject.includes(typed));
    const mark = await w.owner("SELECT ip_hash FROM rate_limits WHERE bucket = 'ack'"); assert.equal(mark.length, 1); assert.ok(!mark[0].ip_hash.includes('@'));
    assert.equal((await post(form())).statusCode, 200);
    assert.equal(mailer.sinkMessages().length, 1, 'the second request of the day gets no second message');
  });
});

test('a send that cannot happen never fails the request', async () => {
  const w = await world(); await w.setSetting('public.legal_approved', true); await w.setSetting(ack.SWITCH_KEY, true);
  await withSink(async () => {
    mailer.setSink(null);   // no sink and not production: the mailer refuses
    const r = await post(form()); assert.equal(r.statusCode, 200, r.body);
    assert.equal(await w.count('treatment_requests'), 1);
  });
});

test('a production database reached from a non-production host sends nothing', async () => {
  const w = await world(); await w.setSetting(ack.SWITCH_KEY, true); await w.setSetting('meta.environment', 'production');
  await withSink(async () => {
    const out = await ack.acknowledge({ headers: { host: 'deploy-preview-1--x.netlify.app' } }, FAMILY.email, [1]);
    assert.deepEqual([out.sent, out.reason], [false, 'mail_blocked']);
    assert.equal(mailer.sinkMessages().length, 0);
  });
});

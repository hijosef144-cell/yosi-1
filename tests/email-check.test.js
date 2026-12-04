'use strict';
// The address check of the request form (the lawyer's answer to question 17): the form of the address and whether its domain takes mail, without sending anything and without the real DNS here.
const test = require('node:test');
const assert = require('node:assert/strict');
const { install, resolver } = require('./fake-dns');
const check = require('../netlify/functions/_kaspchem/email-check');

test('the form of the address: what is accepted and what is refused before any question is asked', () => {
  for (const ok of ['family@example.test', 'a.b+c@mail.example.co.il', "o'neil@x.org", 'x@xn--4dbrk0ce.xn--4dbrk0ce']) assert.ok(check.domainOf(ok), ok);
  for (const bad of ['', 'x', '@example.test', 'a@', 'a@example', 'a..b@example.test', '.a@example.test', 'a.@example.test', 'a b@example.test', 'a@exa mple.test', 'a@-x.test', 'a@x-.test', 'a@x..test', 'a@x.test.', 'a@x.t', 'a@192.168.0.1', 'a<b>@x.test', 'a,b@x.test', 'a'.repeat(65) + '@x.test']) assert.equal(check.domainOf(bad), null, JSON.stringify(bad));
  assert.match(check.domainOf('a@דוגמה.ישראל'), /^xn--[a-z0-9-]+\.xn--[a-z0-9-]+$/);
});

test('the domain: mail record, address without mail record, null mail record, no domain, no answer', async () => {
  install();
  const r = async (a) => { const x = await check.check(a); return x.ok ? 'ok' : x.reason; };
  assert.equal(await r('f@example.test'), 'ok');
  assert.equal(await r('f@aonly.test'), 'ok');
  assert.equal(await r('f@nullmx.test'), 'domain');
  assert.equal(await r('f@nomail.test'), 'domain');
  assert.equal(await r('f@nodomain.test'), 'domain');
  assert.equal(await r('f@dnsdown.test'), 'unverified');
  assert.equal(await r('broken'), 'form');
  assert.deepEqual(resolver.asked, ['example.test', 'aonly.test', 'nullmx.test', 'nomail.test', 'nodomain.test', 'dnsdown.test'], 'only the domain is asked about, never the whole address, and a broken address asks nothing');
});

test('an answer that never comes is "cannot be verified", within the time limit; an address lookup that fails is not reported as "no mail"', async () => {
  const saved = process.env.KASPCHEM_EMAIL_DNS_TIMEOUT_MS; process.env.KASPCHEM_EMAIL_DNS_TIMEOUT_MS = '50';
  try {
    check.setResolver({ resolveMx: () => new Promise(() => {}) });
    assert.equal((await check.check('f@slow.test')).reason, 'unverified');
    check.setResolver({ resolveMx: () => Promise.reject(Object.assign(new Error('x'), { code: 'ENODATA' })), resolve4: () => Promise.reject(Object.assign(new Error('x'), { code: 'ESERVFAIL' })), resolve6: () => Promise.reject(Object.assign(new Error('x'), { code: 'ENODATA' })) });
    assert.equal((await check.check('f@half.test')).reason, 'unverified');
  } finally { if (saved === undefined) delete process.env.KASPCHEM_EMAIL_DNS_TIMEOUT_MS; else process.env.KASPCHEM_EMAIL_DNS_TIMEOUT_MS = saved; install(); }
});

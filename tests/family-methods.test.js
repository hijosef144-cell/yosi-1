'use strict';
// Ways into an account (007; s-17): add a way proved by its own code; one active way, one account; a merge only when asked for and proved; a fresh proof after 15 minutes; never the last way;
// every change told to every e-mail of the accounts; the merged account closed and signed out everywhere. In-memory Postgres, mail to the sink only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, ip = 0;
before(async () => { if (skip) return; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-meth-')) }); base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); });
async function call(method, path, body, headers) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.5.0.' + (++ip % 250) }, headers), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json(), cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
}
const api = (m, p, b, h) => call(m, '/api/kaspchem/family' + p, b, h);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const sinkTo = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
const uniq = (x) => x + '-' + crypto.randomUUID().slice(0, 6) + '@example.test';
async function code(email, purpose) { const a = await api('POST', '/code', { role: 'family', email, purpose }); assert.equal(a.s, 200); return { ticket: a.j.ticket, code: /\d{6}/.exec(sinkTo(email).pop().text)[0] }; }
async function enter(email) { const c = await code(email); const r = await api('POST', '/enter', { role: 'family', email, code: c.code, ticket: c.ticket }); assert.equal(r.s, 200); return { cookie: r.cookie }; }
const accountOf = async (email) => Number((await sql("SELECT m.account_id FROM account_methods m WHERE m.value = $1 AND m.removed_at IS NULL", [email]))[0].account_id);

test('a new way in, proved by its own code: attached, told to every e-mail of the account, and it opens the same account', { skip }, async () => {
  const a = uniq('meth-a'), c = uniq('meth-c'), A = await enter(a);
  const l = await code(c, 'link'); const r = await api('POST', '/my/methods', { kind: 'email', value: c, code: l.code, ticket: l.ticket }, A); assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(r.j.methods.length, 2); assert.ok(r.j.methods.every((m) => !m.shown.includes(c.split('@')[0].slice(1))), 'shown masked');
  assert.ok(sinkTo(a).some((m) => /שינוי בדרכי הכניסה/.test(m.subject)), 'the first address is told');
  await enter(c); assert.equal(await accountOf(c), await accountOf(a), 'the new address opens the same account');
  assert.equal((await api('POST', '/enter', { role: 'family', email: c, code: '000000', ticket: 'x' })).s, 400);
});

test('never the last way; a removal is told; after 15 minutes a fresh code to a way the account has is needed first', { skip }, async () => {
  const a = uniq('meth-last'), A = await enter(a), mine = (await api('GET', '/my/methods', null, A)).j.methods;
  assert.equal(mine.length, 1); assert.equal((await api('POST', '/my/methods/' + mine[0].id + '/remove', {}, A)).j.error, 'last_method');
  const c = uniq('meth-two'), l = await code(c, 'link'); await api('POST', '/my/methods', { kind: 'email', value: c, code: l.code, ticket: l.ticket }, A);
  await sql("UPDATE account_events SET created_at = now() - interval '20 minutes' WHERE account_id = $1", [await accountOf(a)]);
  const two = (await api('GET', '/my/methods', null, A)).j.methods, gone = two.find((m) => m.id !== mine[0].id);
  assert.equal((await api('POST', '/my/methods/' + gone.id + '/remove', {}, A)).j.error, 'reauth_required');
  const re = await code(a, 'link'); assert.equal((await api('POST', '/my/reauth', { kind: 'email', value: a, code: re.code, ticket: re.ticket }, A)).s, 200);
  const other = uniq('meth-other'), o = await code(other, 'link'); assert.equal((await api('POST', '/my/reauth', { kind: 'email', value: other, code: o.code, ticket: o.ticket }, A)).j.error, 'not_yours');
  assert.equal((await api('POST', '/my/methods/' + gone.id + '/remove', {}, A)).s, 200);
  assert.equal((await api('GET', '/my/methods', null, A)).j.methods.length, 1);
});

test('a way that belongs to another account: a merge is offered, done only when asked for; drafts and requests move, the other account is closed and signed out; both e-mails are told', { skip }, async () => {
  const a = uniq('merge-a'), b = uniq('merge-b'), A = await enter(a), B = await enter(b), v = (await api('GET', '/content')).j.content.version;
  const draft = (await api('POST', '/my/drafts', { entry: 'family', answers: { spouse: 'no' }, off: [], intake: {}, stage: 'q', step: 1, contentVersion: v }, B)).j.draft;
  const l1 = await code(b, 'link'), offer = await api('POST', '/my/methods', { kind: 'email', value: b, code: l1.code, ticket: l1.ticket }, A);
  assert.equal(offer.j.merge_offer, true); assert.equal(await accountOf(b) === await accountOf(a), false, 'nothing merged before it was asked for');
  const l2 = await code(b, 'link'), done = await api('POST', '/my/methods', { kind: 'email', value: b, code: l2.code, ticket: l2.ticket, merge: true }, A); assert.equal(done.j.merged, true, JSON.stringify(done.j));
  assert.equal((await api('GET', '/my/drafts', null, B)).s, 401, 'the other account is signed out everywhere');
  assert.ok((await api('GET', '/my/drafts', null, A)).j.drafts.some((x) => x.id === draft.id), 'its drafts are here now');
  assert.equal(await accountOf(b), await accountOf(a)); await enter(b);   // b now opens the merged account
  assert.ok(sinkTo(a).some((m) => /שינוי בדרכי הכניסה/.test(m.subject)) && sinkTo(b).some((m) => /שינוי בדרכי הכניסה/.test(m.subject)));
  assert.deepEqual((await api('GET', '/my/security', null, A)).j.events.map((e) => e.kind).includes('merged'), true);
});

test('asking for a code tells nothing about whether an address is in use', { skip }, async () => {
  const a = uniq('quiet-a'); await enter(a);
  const used = await api('POST', '/code', { role: 'family', email: a, purpose: 'link' }), fresh = await api('POST', '/code', { role: 'family', email: uniq('quiet-new'), purpose: 'link' });
  assert.equal(used.j.message, fresh.j.message); assert.equal(used.s, fresh.s);
});

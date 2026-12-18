'use strict';
// Identity details given once per person for every service that needs them (decision 12), and the work grant quick check behind its switch (10, z-1 D, t-5 to t-7; t-6: consent inside the general box).
// The plan itself (identity-spec.js, the same file the page runs), then the real route on an in-memory Postgres, mail to the sink only. The route tests are skipped where the private folder is not here.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const S = require('../kaspchem/assets/identity-spec.js');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const F = require('../kaspchem/assets/family-engine.js');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

const on = { on: { grant: true }, offerOf: (k) => ({ identity: k === '23' }) }, off = { on: { grant: false }, offerOf: (k) => ({ identity: k === '23' }) };
const full = (person, more) => Object.assign({ person, id: '000000018', issued: '2020-05-04', born: '1985-03-02', passport: true, abroad3: false }, more);

test('the plan: 23 alone is exactly as before; 13 asks nothing while its switch is off', () => {
  const p = S.plan([{ key: '23', persons: [] }], true, off);
  assert.deepEqual(p.blocks.map((b) => [b.person, b.fields]), [['husband', ['id', 'issued', 'born']], ['wife', ['id', 'issued', 'born']]]); assert.equal(p.ask, false);
  assert.deepEqual(S.check(p, [{ person: 'wife', id: '1', issued: 'x', born: 'y' }]), [], 'one of the couple is enough');
  assert.equal(S.check(p, []).length, 1); assert.equal(S.check(p, [{ person: 'wife', id: '1' }])[0].code, 'identity_partial');
  assert.deepEqual(S.plan([{ key: '13', persons: ['me'] }], false, off).blocks, []);
});
test('the plan with the grant on: all four details, for every person it is for; one block per person with the union; the question of z-1 only where needed', () => {
  let p = S.plan([{ key: '13', persons: ['me', 'sp'] }], false, on);
  assert.deepEqual(p.blocks.map((b) => [b.person, b.label, b.fields]), [['me', 'את/ה', ['id', 'issued', 'passport', 'abroad3']], ['sp', 'בן/בת הזוג', ['id', 'issued', 'passport', 'abroad3']]]);
  assert.equal(S.check(p, [full('me')]).some((x) => x.code === 'identity_required'), true, 'every person of 13 is required');
  assert.deepEqual(S.check(p, [full('me'), full('sp', { passport: false })]), []);
  p = S.plan([{ key: '23', persons: [] }, { key: '13', persons: ['me'] }], false, on);   // not married: one person, typed once, both services
  assert.deepEqual(p.blocks.map((b) => [b.person, b.fields, b.services]), [['me', ['id', 'issued', 'born', 'passport', 'abroad3'], ['23', '13']]]);
  p = S.plan([{ key: '23', persons: [] }, { key: '13', persons: ['sp'] }], true, on);   // married, 23, and 13 for one of them: who is that is not known
  assert.equal(p.ask, true); assert.equal(S.check(p, [full('husband')])[0].code, 'grant_who');
  p = S.plan([{ key: '23', persons: [] }, { key: '13', persons: ['sp'] }], true, Object.assign({ who: 'wife' }, on));
  assert.equal(p.ask, false); assert.deepEqual(p.blocks.map((b) => [b.person, b.fields]), [['husband', ['id', 'issued', 'born']], ['wife', ['id', 'issued', 'born', 'passport', 'abroad3']]]);
  p = S.plan([{ key: '23', persons: [] }, { key: '13', persons: ['me', 'sp'] }], true, on);   // for both: no question
  assert.equal(p.ask, false); assert.ok(p.blocks.every((b) => b.fields.length === 5))   // the union: four of 13 and the date of birth of 23 (17.12);
  p = S.plan([{ key: '13', persons: ['sp'] }], true, on);   // without 23 there is nothing to match: no question
  assert.equal(p.ask, false); assert.deepEqual(p.blocks.map((b) => b.person), ['sp']);
});
test('what each service keeps: only its own fields, for its own persons (the insurance agency never gets passport or travel answers)', () => {
  const p = S.plan([{ key: '23', persons: [] }, { key: '13', persons: ['me'] }], false, on), parts = S.split(p, [full('me')]);
  assert.deepEqual(Object.keys(parts['23'][0]).sort(), ['born', 'id', 'issued', 'person']); assert.deepEqual(Object.keys(parts['13'][0]).sort(), ['abroad3', 'id', 'issued', 'passport', 'person']);
  assert.deepEqual(S.QUESTION, { id: 'מהו מספר תעודת הזהות?', issued: 'מהו תאריך הנפקת תעודת הזהות?', born: 'מהו תאריך הלידה?', passport: 'האם יש לך דרכון ישראלי בתוקף?', abroad3: 'האם יצאת לחו״ל במהלך שלוש השנים האחרונות?' }, 'the four questions as the owner approved them, word for word (t-5)');
});

let d, base, ip = 0;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin' }, CONSENT = require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION;
before(async () => { if (skip) return; process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-gid-')) }); base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); });
async function call(method, path, body, headers) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.2.0.' + (++ip % 250) }, headers), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json(), cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
}
const api = (m, p, b, h) => call(m, '/api/kaspchem/family' + p, b, h);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const grant = (v) => sql("INSERT INTO settings (key, value, updated_by) VALUES ('private.grant_identity_enabled', $1::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(v)]);
const content = async () => (await api('GET', '/content')).j.content;
const live = async (a) => { const c = await content(); return F.prune(c, a, { available: Object.fromEntries(c.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])) }); };
let n = 0;
async function send(who, chosen, more) {
  n++; const c = await content();
  const b = Object.assign({ submission: crypto.randomUUID(), entry: 'family', consent: true, consentVersion: CONSENT, intake: {}, seen: Object.fromEntries(c.offers.map((o) => [o.key, o.seen])), answers: await live(JSON.parse(JSON.stringify(d.demo.families.find((f) => f.id === who).answers))), chosen, name: 'משפחת מענק ' + n, phone: '0532' + String(100000 + n), email: 'grant' + n + '@example.test' }, more);
  return api('POST', '/submit', b);
}
const sinkTo = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
async function enter(role, email) {
  const { ticket } = (await api('POST', '/code', { role, email })).j; const code = /\d{6}/.exec(sinkTo(email).filter((m) => /קוד/.test(m.subject)).pop().text)[0];
  const r = await api('POST', '/enter', { role, email, code, ticket }); assert.equal(r.s, 200); return { cookie: r.cookie };
}

test('switch off (as it stays until the approvals): 13 is sent as before, asks for nothing, and refuses details it was given; the page is told it is off', { skip }, async () => {
  await grant(false); assert.equal((await content()).grantIdentity, false);
  const r = await send('single', ['13']); assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal((await sql('SELECT count(*)::int n FROM grant_identity g JOIN case_items ci ON ci.request_id = g.request_id WHERE ci.case_id = $1', [r.j.case]))[0].n, 0);
  const x = await send('single', ['13'], { identity: [full('me')], consentVersion: CONSENT + '+grant-1' }); assert.equal(x.s, 400); assert.equal(x.j.error, 'identity_not_here');
});

test('switch on: 13 requires all four details; they are stored encrypted, the consent version carries the clause, the grant provider alone sees them, and nobody else (mail, insurance agency)', { skip }, async () => {
  await grant(true); assert.equal((await content()).grantIdentity, true);
  assert.equal((await send('single', ['13'])).j.error, 'identity_required');
  assert.equal((await send('single', ['13'], { identity: [{ person: 'me', id: '000000018', issued: '2020-05-04', passport: true }], consentVersion: CONSENT + '+grant-1' })).j.error, 'identity_partial');
  assert.equal((await send('single', ['13'], { identity: [full('me')] })).j.error, 'consent_outdated', 'the box must be the one with the grant clause');
  const before = mailer.sinkMessages().length;
  const r = await send('single', ['13', '23'], { identity: [full('me')], consentVersion: CONSENT + '+identity-3+grant-1' }); assert.equal(r.s, 200, JSON.stringify(r.j));
  const g = await sql("SELECT g.request_id, g.person, g.payload, g.consent_version FROM grant_identity g JOIN case_items ci ON ci.request_id = g.request_id WHERE ci.case_id = $1", [r.j.case]);
  assert.equal(g.length, 1); assert.equal(g[0].person, 'me'); assert.ok(!/000000018/.test(g[0].payload)); assert.equal(g[0].consent_version, CONSENT + '+identity-3+grant-1');
  const ins = await sql("SELECT i.payload FROM item_identity i JOIN case_items ci ON ci.request_id = i.request_id WHERE ci.case_id = $1 AND i.payload IS NOT NULL", [r.j.case]); assert.equal(ins.length, 1, 'typed once, kept for 23 too');
  const sent = mailer.sinkMessages().slice(before);   // the owner, 18.12: the insurance agency's own referral carries the identity of 23; the grant's details (passport, travel) never travel by e-mail, and nobody else gets the number
  assert.ok(!sent.filter((m) => m.intended_to !== 'provider5@example.test').some((m) => /000000018/.test(m.text + m.html)), 'no identity number in any other mail');
  assert.ok(!sent.some((m) => /דרכון|יציאה לחו/.test(m.text)), 'the grant\'s passport and travel answers are in no mail');
  // the grant provider (2) sees the four details; the insurance agency (5) sees its item only, without passport or travel answers
  const provider2 = await enter('provider', 'provider2@example.test'), item13 = Number(g[0].request_id);
  const seen = (await api('GET', '/provider/items/' + item13, null, { cookie: provider2.cookie })).j.identity;
  assert.equal(seen.kind, 'grant'); assert.deepEqual(seen.values.map((v) => [v.person, v.id, v.passport, v.abroad3]), [['me', '000000018', true, false]]);
  const [i23] = await sql("SELECT request_id FROM case_items WHERE case_id = $1 AND offer_key = '23'", [r.j.case]);
  const agency = await enter('provider', 'provider5@example.test'), v23 = (await api('GET', '/provider/items/' + i23.request_id, null, { cookie: agency.cookie })).j.identity.values[0];
  assert.equal(v23.id, '000000018'); assert.equal(v23.passport, undefined); assert.equal(v23.abroad3, undefined);
  assert.equal((await api('GET', '/provider/items/' + item13, null, { cookie: agency.cookie })).s, 404, 'the insurance agency cannot open the grant item');
  // the administration sees complete / missing only, and can erase on the family's request
  const view = (await api('GET', '/admin/cases/' + r.j.case, null, ADMIN)).j.items.find((x) => x.id === item13);
  assert.equal(view.identity.kind, 'grant'); assert.ok(!JSON.stringify(view).includes('000000018'));
  assert.equal((await api('POST', '/admin/items/' + item13 + '/identity/erase', {}, ADMIN)).s, 200);
  assert.equal((await sql('SELECT count(*)::int n FROM grant_identity WHERE request_id = $1 AND payload IS NOT NULL', [item13]))[0].n, 0);
  await grant(false);
});

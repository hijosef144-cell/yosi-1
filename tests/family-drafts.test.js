'use strict';
// Saved questionnaires (migration 006; the owner's decisions s-1 to s-14): sign in with any address, a draft per account behind ownership, the server's version wins, no personal or identity detail ever kept,
// a configurable limit with no silent overwrite, "sign out everywhere", sending from a draft closes it, and the administration reads drafts with every look recorded. In-memory Postgres, mail to the sink only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const M = require('../scripts/kaspchem-migrate.js');
const F = require('../kaspchem/assets/family-engine.js');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

test('006 is additive, accepted by the runner, applied after 005, and rolled back cleanly', async () => {
  const all = M.loadMigrations(); assert.deepEqual(all.problems, []);
  const m6 = all.migrations.find((m) => m.id === '006-drafts'); assert.deepEqual(m6.tables, ['family_drafts', 'account_consents', 'draft_contacts', 'result_mails', 'code_purposes']);
  const { PGlite } = require('@electric-sql/pglite'), pg = new PGlite(), q = async (t, p) => (await pg.query(t, p || [])).rows, read = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  try {
    assert.equal((await M.apply(q, { migrations: all.migrations.filter((m) => m.id < '006'), expectEnv: 'test', allowEmpty: true })).refused, false);
    const upTo6 = all.migrations.filter((m) => m.id < '007'), r = await M.apply(q, { migrations: upTo6, expectEnv: 'test' }); assert.equal(r.refused, false, JSON.stringify(r.problems)); assert.deepEqual(r.applied, ['006-drafts']);
    await pg.exec('BEGIN;' + read('db/rollback/006-drafts.rollback.sql') + 'COMMIT;');
    assert.equal((await q("SELECT count(*)::int n FROM pg_tables WHERE tablename = ANY($1)", [m6.tables]))[0].n, 0); assert.equal((await q("SELECT count(*)::int n FROM pg_tables WHERE tablename = 'item_holds'"))[0].n, 1);
    assert.deepEqual((await M.apply(q, { migrations: upTo6, expectEnv: 'test' })).applied, ['006-drafts']);
  } finally { await pg.close(); }
});

let d, base, ip = 0;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin' }, CONSENT = require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION;
before(async () => { if (skip) return; process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-drafts-')) }); base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); });
async function call(method, path, body, headers) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.3.0.' + (++ip % 250) }, headers), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json(), cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
}
const api = (m, p, b, h) => call(m, '/api/kaspchem/family' + p, b, h);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const sinkTo = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
async function enter(email) {
  const asked = await api('POST', '/code', { role: 'family', email }); assert.equal(asked.s, 200);
  const code = /\d{6}/.exec(sinkTo(email).filter((m) => /קוד/.test(m.subject)).pop().text)[0];
  const r = await api('POST', '/enter', { role: 'family', email, code, ticket: asked.j.ticket }); assert.equal(r.s, 200); return { cookie: r.cookie, setCookie: r };
}
const version = async () => (await api('GET', '/content')).j.content.version;
const draftOf = async (answers) => ({ entry: 'family', answers: answers || { spouse: 'yes' }, off: [], intake: {}, stage: 'q', step: 3, contentVersion: await version() });

test('a family signs in with an address that has no request yet; the account is made only when the code is right; the session lasts 7 days', { skip }, async () => {
  const email = 'new-family-' + crypto.randomUUID().slice(0, 8) + '@example.test';
  const asked = await api('POST', '/code', { role: 'family', email }); assert.equal(asked.s, 200); assert.match(asked.j.message, /שלחנו קוד כניסה/);
  assert.equal((await sql('SELECT count(*)::int n FROM portal_accounts WHERE email = $1', [email]))[0].n, 0, 'no account before the code is verified');
  const code = /\d{6}/.exec(sinkTo(email).pop().text)[0];
  assert.equal((await api('POST', '/enter', { role: 'family', email, code: code === '000000' ? '111111' : '000000', ticket: asked.j.ticket })).s, 400);
  const r = await call('POST', '/api/kaspchem/family/enter', { role: 'family', email, code, ticket: asked.j.ticket });
  assert.equal(r.s, 200); assert.equal((await sql('SELECT count(*)::int n FROM portal_accounts WHERE email = $1', [email]))[0].n, 1);
  const [s] = await sql('SELECT extract(epoch FROM expires_at - now())::int AS left FROM portal_sessions s JOIN portal_accounts a ON a.id = s.account_id WHERE a.email = $1', [email]);
  assert.ok(s.left > 6.9 * 86400 && s.left <= 7 * 86400, 'seven days (s-13)');
  assert.equal((await api('GET', '/my', null, { cookie: r.cookie })).j.items.length, 0);
});

test('drafts: create, read, update with the version, the newer version wins, nothing personal is kept, and nobody else can see or change them', { skip }, async () => {
  const a = await enter('drafts-a@example.test'), b = await enter('drafts-b@example.test');
  const made = await api('POST', '/my/drafts', await draftOf(), { cookie: a.cookie }); assert.equal(made.s, 200, JSON.stringify(made.j));
  const id = made.j.draft.id; assert.equal(made.j.draft.rev, 1);
  assert.equal((await api('GET', '/my/drafts/' + id, null, { cookie: b.cookie })).s, 404, 'another account: not found');
  assert.equal((await api('PUT', '/my/drafts/' + id, Object.assign(await draftOf(), { rev: 1 }), { cookie: b.cookie })).s, 404);
  const v2 = await api('PUT', '/my/drafts/' + id, Object.assign(await draftOf({ spouse: 'no' }), { rev: 1 }), { cookie: a.cookie }); assert.equal(v2.j.draft.rev, 2);
  const stale = await api('PUT', '/my/drafts/' + id, Object.assign(await draftOf({ spouse: 'yes' }), { rev: 1 }), { cookie: a.cookie });   // another device, based on the old version
  assert.equal(stale.s, 409); assert.equal(stale.j.error, 'draft_conflict'); assert.equal(stale.j.draft.rev, 2); assert.deepEqual(stale.j.draft.answers, { spouse: 'no' }, 'the server answer carries the newer version');
  for (const bad of [{ name: 'x' }, { phone: '0521234567' }, { identity: [] }, { email: 'a@b.c' }]) assert.equal((await api('PUT', '/my/drafts/' + id, Object.assign(await draftOf(Object.assign({ spouse: 'no' }, bad)), { rev: 2 }), { cookie: a.cookie })).j.error, 'not_in_draft');
  assert.equal((await api('POST', '/my/drafts', Object.assign(await draftOf(), { answers: { big: 'x'.repeat(17000) } }), { cookie: a.cookie })).s, 413);
  assert.deepEqual((await api('GET', '/my/drafts', null, { cookie: a.cookie })).j.drafts.map((x) => x.id), [id]);
  assert.equal((await api('GET', '/my/drafts')).s, 401, 'signed out: nothing');
});

test('the limit comes from the dashboard setting (default 10); at the limit nothing is overwritten; discarding frees a place', { skip }, async () => {
  const a = await enter('drafts-limit@example.test');
  await sql("INSERT INTO settings (key, value, updated_by) VALUES ('private.family_draft_limit', '2'::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value");
  const one = await api('POST', '/my/drafts', await draftOf(), { cookie: a.cookie }), two = await api('POST', '/my/drafts', await draftOf(), { cookie: a.cookie });
  const three = await api('POST', '/my/drafts', await draftOf(), { cookie: a.cookie }); assert.equal(three.s, 409); assert.equal(three.j.error, 'draft_limit');
  assert.equal((await api('GET', '/my/drafts', null, { cookie: a.cookie })).j.drafts.length, 2);
  assert.equal((await api('POST', '/my/drafts/' + one.j.draft.id + '/discard', {}, { cookie: a.cookie })).s, 200);
  assert.equal((await api('POST', '/my/drafts', await draftOf(), { cookie: a.cookie })).s, 200);
  assert.equal((await sql("SELECT status FROM family_drafts WHERE id = $1", [one.j.draft.id]))[0].status, 'discarded', 'discarded, not deleted');
  assert.ok(two.j.draft.id);
  await sql("DELETE FROM settings WHERE key = 'private.family_draft_limit'");
});

test('sending from a draft closes that draft and links it to the case; sending without a session still works', { skip }, async () => {
  const email = 'drafts-send@example.test', a = await enter(email), c = (await api('GET', '/content')).j.content;
  const answers = F.prune(c, JSON.parse(JSON.stringify(d.demo.families.find((f) => f.id === 'single').answers)), { available: Object.fromEntries(c.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])) });
  const draft = (await api('POST', '/my/drafts', await draftOf(answers), { cookie: a.cookie })).j.draft;
  const body = { submission: crypto.randomUUID(), entry: 'family', consent: true, consentVersion: CONSENT, intake: {}, seen: Object.fromEntries(c.offers.map((o) => [o.key, o.seen])), answers, chosen: ['2'], name: 'משפחת טיוטה', phone: '0533000001', email, draft: draft.id };
  const r = await api('POST', '/submit', body, { cookie: a.cookie }); assert.equal(r.s, 200, JSON.stringify(r.j));
  const [row] = await sql('SELECT status, case_id FROM family_drafts WHERE id = $1', [draft.id]); assert.equal(row.status, 'submitted'); assert.equal(Number(row.case_id), r.j.case);
  const other = await enter('drafts-other@example.test'), theirs = (await api('POST', '/my/drafts', await draftOf(answers), { cookie: other.cookie })).j.draft;
  const r2 = await api('POST', '/submit', Object.assign({}, body, { submission: crypto.randomUUID(), draft: theirs.id }), { cookie: a.cookie }); assert.equal(r2.s, 200);
  assert.equal((await sql('SELECT status FROM family_drafts WHERE id = $1', [theirs.id]))[0].status, 'open', "someone else's draft is never closed");
  assert.equal((await api('POST', '/submit', Object.assign({}, body, { submission: crypto.randomUUID(), draft: 999999 }))).s, 200, 'no session: the request is sent all the same');
});

test('"sign out everywhere" ends every session of the account and keeps the drafts; the administration reads drafts, every look recorded; a provider has no way to them', { skip }, async () => {
  const email = 'drafts-everywhere@example.test', one = await enter(email), two = await enter(email);
  const draft = (await api('POST', '/my/drafts', await draftOf(), { cookie: one.cookie })).j.draft;
  const out = await api('POST', '/my/leave-all', {}, { cookie: one.cookie }); assert.equal(out.s, 200); assert.equal(out.j.ended, 2);
  assert.equal((await api('GET', '/my/drafts', null, { cookie: two.cookie })).s, 401, 'the other device is signed out too');
  assert.equal((await sql("SELECT status FROM family_drafts WHERE id = $1", [draft.id]))[0].status, 'open', 'the saved questionnaire stays');
  assert.equal((await api('GET', '/admin/drafts')).s, 401);
  const list = await api('GET', '/admin/drafts', null, ADMIN); assert.ok(list.j.drafts.some((x) => x.id === draft.id));
  const one1 = await api('GET', '/admin/drafts/' + draft.id, null, ADMIN); assert.equal(one1.j.draft.who, email);
  assert.equal((await sql("SELECT count(*)::int n FROM audit_log WHERE action = 'family.draft.view' AND entity_id = $1", [String(draft.id)]))[0].n, 1);
  const prov = await api('GET', '/provider/drafts', null, {}); assert.notEqual(prov.s, 200);
});

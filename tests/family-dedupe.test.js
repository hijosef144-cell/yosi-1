'use strict';
// A suspected duplicate (migration 005; the owner's decisions 2, 14, t-1 to t-4, 15-16.12.2026): held, never refused; not the provider's until an administrator releases it; the family sees no special state and is never told
// it went to the provider while it did not; a cancellation tells the family once. The real function code on an in-memory Postgres, mail to the sink only. Skipped where the private folder is not here.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const M = require('../scripts/kaspchem-migrate.js');
const F = require('../kaspchem/assets/family-engine.js');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, ip = 0;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin' }, CONSENT = require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION;
before(async () => { if (skip) return; process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-dup-')) }); base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); });

async function call(method, path, body, headers) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.1.0.' + (++ip % 250) }, headers), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json(), cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
}
const api = (m, p, b, h) => call(m, '/api/kaspchem/family' + p, b, h);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const family = (id) => JSON.parse(JSON.stringify(d.demo.families.find((f) => f.id === id).answers));
const live = async (a) => { const c = (await api('GET', '/content')).j.content; return F.prune(c, a, { available: Object.fromEntries(c.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])) }); };
const marks = async () => Object.fromEntries((await api('GET', '/content')).j.content.offers.map((o) => [o.key, o.seen]));
let n = 0;
async function send(who, chosen, contact) {
  n++; const c = Object.assign({ name: 'משפחת כפילות ' + n, phone: '0531' + String(100000 + n), email: 'dup' + n + '@example.test' }, contact);
  const b = { submission: crypto.randomUUID(), entry: 'family', consent: true, consentVersion: CONSENT, intake: {}, seen: await marks(), answers: await live(family(who)), chosen, name: c.name, phone: c.phone, email: c.email };
  const r = await api('POST', '/submit', b); assert.equal(r.s, 200, JSON.stringify(r.j)); return Object.assign(r.j, { contact: c, b });
}
const itemOf = async (caseId, key) => (await sql('SELECT ci.request_id, ci.status, ci.persons, h.state AS hold FROM case_items ci LEFT JOIN item_holds h ON h.request_id = ci.request_id WHERE ci.case_id = $1 AND ci.offer_key = $2', [caseId, key]))[0];
const referrals = async (caseId) => sql("SELECT dedupe_key, professional_id, state FROM case_outbox WHERE case_id = $1 AND kind = 'provider_referral' ORDER BY id", [caseId]);
const sinkTo = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
async function enter(role, email) {
  const { ticket } = (await api('POST', '/code', { role, email })).j; const code = /\d{6}/.exec(sinkTo(email).filter((m) => /קוד/.test(m.subject)).pop().text)[0];
  const r = await api('POST', '/enter', { role, email, code, ticket }); assert.equal(r.s, 200); return { cookie: r.cookie };
}

test('005 is additive, accepted by the runner, and its rollback names everything it creates', () => {
  const all = M.loadMigrations(); assert.deepEqual(all.problems, []);
  const m5 = all.migrations.find((m) => m.id === '005-dedupe-identity'); assert.ok(m5); assert.deepEqual(m5.tables, ['item_holds', 'grant_identity']);
  const roll = require('fs').readFileSync(require('path').join(__dirname, '..', 'db/rollback/005-dedupe-identity.rollback.sql'), 'utf8');
  for (const x of ['item_holds', 'grant_identity', 'case_items_offer_idx', 'family_cases_email_idx', 'family_cases_phone_idx', "'005-dedupe-identity'"]) assert.ok(roll.includes(x), x);
});

test('the runner: 005 after 004 on a database in use, twice, and back without touching anything of 004', async () => {
  const { PGlite } = require('@electric-sql/pglite'), pg = new PGlite(), q = async (t, p) => (await pg.query(t, p || [])).rows, all = M.loadMigrations().migrations, read = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  try {
    assert.equal((await M.apply(q, { migrations: all.filter((m) => m.id < '005'), expectEnv: 'test', allowEmpty: true })).refused, false);
    const upTo5 = all.filter((m) => m.id < '006'), r = await M.apply(q, { migrations: upTo5, expectEnv: 'test' }); assert.equal(r.refused, false, JSON.stringify(r.problems)); assert.deepEqual(r.applied, ['005-dedupe-identity']);
    assert.deepEqual((await M.apply(q, { migrations: upTo5, expectEnv: 'test' })).applied, []);
    await pg.exec('BEGIN;' + read('db/rollback/005-dedupe-identity.rollback.sql') + 'COMMIT;');
    assert.equal((await q("SELECT count(*)::int n FROM pg_tables WHERE tablename = 'item_holds'"))[0].n, 0); assert.equal((await q("SELECT count(*)::int n FROM pg_tables WHERE tablename = 'case_items'"))[0].n, 1);
    assert.deepEqual((await M.apply(q, { migrations: upTo5, expectEnv: 'test' })).applied, ['005-dedupe-identity']);
  } finally { await pg.close(); }
});

test('the same service for the same person from the same phone (another e-mail) is held: stored, not sent, invisible to the provider, and not "sent" for the family', { skip }, async () => {
  const first = await send('mixed', ['1']);
  const again = await send('mixed', ['1'], { phone: first.contact.phone });
  const it = await itemOf(again.case, '1'); assert.equal(it.hold, 'held'); assert.equal(it.status, 'new');
  assert.deepEqual(await referrals(again.case), [], 'no message to the provider for a case whose only item is held');
  const [h] = await sql('SELECT reason FROM item_holds WHERE request_id = $1', [it.request_id]); assert.deepEqual(h.reason, { cases: [first.case], phone: true, email: false });
  assert.notEqual(again.items[0].state, 'sent'); assert.equal(again.duplicate, undefined); assert.equal(again.duplicates, undefined);
  // the provider's area: not in the list, not openable, not in the figures
  const office = await enter('provider', 'provider1@example.test'), home = (await api('GET', '/provider', null, { cookie: office.cookie })).j;
  assert.ok(!home.items.some((x) => x.id === Number(it.request_id))); assert.equal((await api('GET', '/provider/items/' + it.request_id, null, { cookie: office.cookie })).s, 404);
  // the family's area: the ordinary words of an item that has not gone out yet
  const fam = await enter('family', again.contact.email), mine = (await api('GET', '/my', null, { cookie: fam.cookie })).j.items.find((x) => x.id === Number(it.request_id));
  assert.equal(mine.label, 'הפנייה נשמרה. נטפל בהעברה לנותן השירות');
});

test('the same e-mail with another phone is held too; the spouse, a closed earlier item, or one older than 90 days is not', { skip }, async () => {
  const first = await send('mixed', ['1']);
  const byMail = await send('mixed', ['1'], { email: first.contact.email }); assert.equal((await itemOf(byMail.case, '1')).hold, 'held');
  const meOnly = await send('single', ['1']), spouse = await send('kollel', ['1'], { phone: meOnly.contact.phone });   const sp = await itemOf(spouse.case, '1');   // h3: the first request of this test is for both of them, so the spouse's own check starts from a request for one person
  assert.deepEqual(sp.persons, ['sp']); assert.equal(sp.hold, null, 'the service for the spouse is not the same request');
  const closed = await send('single', ['1']); await sql("UPDATE case_items SET status = 'completed' WHERE case_id = $1", [closed.case]);
  assert.equal((await itemOf((await send('single', ['1'], { phone: closed.contact.phone })).case, '1')).hold, null, 'a finished request is no duplicate');
  const old = await send('single', ['1']); await sql("UPDATE family_cases SET created_at = now() - interval '91 days' WHERE id = $1", [old.case]);
  assert.equal((await itemOf((await send('single', ['1'], { phone: old.contact.phone })).case, '1')).hold, null, 'older than 90 days');
  const recent = await send('single', ['1']); await sql("UPDATE family_cases SET created_at = now() - interval '89 days' WHERE id = $1", [recent.case]);
  assert.equal((await itemOf((await send('single', ['1'], { phone: recent.contact.phone })).case, '1')).hold, 'held', 'inside 90 days');
});

test('a mixed case: the other provider gets its message at once; the same provider gets only what is not held; release sends one message for that item alone', { skip }, async () => {
  const first = await send('mixed', ['1']);
  const mixed = await send('mixed', ['1', '5', '8'], { phone: first.contact.phone });
  const one = await itemOf(mixed.case, '1'), five = await itemOf(mixed.case, '5'), eight = await itemOf(mixed.case, '8');
  assert.equal(one.hold, 'held'); assert.equal(five.hold, null); assert.equal(eight.hold, null);
  const refs = await referrals(mixed.case); assert.deepEqual(refs.map((r) => r.dedupe_key).sort(), ['ref:' + mixed.case + ':1', 'ref:' + mixed.case + ':2'].sort());
  const toOffice = sinkTo('provider1@example.test').filter((m) => m.headers && String(m.headers['X-Kaspchem-Case']) === String(mixed.case));
  assert.equal(toOffice.length, 1); assert.ok(!toOffice[0].text.includes(d.content.offers.find((o) => o.key === '1').title), 'the held service is not in the first message');
  // the family: the other item of the same provider was sent; the held one is still "saved", never "sent"
  const fam = await enter('family', mixed.contact.email); let mine = (await api('GET', '/my', null, { cookie: fam.cookie })).j.items;
  assert.equal(mine.find((x) => x.id === Number(five.request_id)).label, 'הפנייה נשלחה לנותן השירות');
  assert.equal(mine.find((x) => x.id === Number(one.request_id)).label, 'הפנייה נשמרה. נטפל בהעברה לנותן השירות');
  // release: only by an administrator, once
  assert.equal((await api('POST', '/admin/items/' + one.request_id + '/release', {})).s, 401);
  const r = await api('POST', '/admin/items/' + one.request_id + '/release', {}, ADMIN); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.state, 'sent');
  assert.equal((await api('POST', '/admin/items/' + one.request_id + '/release', {}, ADMIN)).s, 409);
  const after = await referrals(mixed.case); assert.equal(after.length, 3); assert.ok(after.some((x) => x.dedupe_key === 'ref:' + mixed.case + ':1:r1' && x.state === 'sent'));
  const second = sinkTo('provider1@example.test').filter((m) => String(m.headers['X-Kaspchem-Case']) === String(mixed.case)); assert.equal(second.length, 2);
  // two messages to one provider for one case: the family's area still reads (one row per item), and now says sent
  mine = (await api('GET', '/my', null, { cookie: fam.cookie })); assert.equal(mine.s, 200);
  assert.equal(mine.j.items.find((x) => x.id === Number(one.request_id)).label, 'הפנייה נשלחה לנותן השירות');
  const office = await enter('provider', 'provider1@example.test'), home = (await api('GET', '/provider', null, { cookie: office.cookie })).j;
  assert.ok(home.items.some((x) => x.id === Number(one.request_id)));
});

test('cancel as a duplicate: the item is cancelled, the provider never sees it, the family gets one notice (personal area and mail) that names no earlier request; no mail to administrators', { skip }, async () => {
  const first = await send('single', ['1']);
  const again = await send('single', ['1', '2'], { phone: first.contact.phone });
  const it = await itemOf(again.case, '1'); assert.equal(it.hold, 'held');
  const before = mailer.sinkMessages().length;
  const r = await api('POST', '/admin/items/' + it.request_id + '/duplicate', {}, ADMIN); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.notice, 'sent');
  assert.equal((await api('POST', '/admin/items/' + it.request_id + '/duplicate', {}, ADMIN)).s, 409, 'a second click changes nothing');
  assert.equal((await api('POST', '/admin/items/' + it.request_id + '/release', {}, ADMIN)).s, 409);
  const now = await itemOf(again.case, '1'); assert.equal(now.status, 'cancelled'); assert.equal(now.hold, 'cancelled');
  const out = mailer.sinkMessages().slice(before);
  assert.equal(out.length, 1); assert.equal(out[0].intended_to, again.contact.email); assert.match(out[0].subject, /עדכון על הפנייה שלכם/);
  assert.ok(!new RegExp('(^|\\D)' + first.case + '(\\D|$)').test(out[0].text.replace(/https?:\/\/\S+/g, '')), 'the earlier request is not named');   // the link of the test server carries a port number: links aside assert.match(out[0].text, /שאר השירותים בפנייה שלכם ממשיכים כרגיל/);
  assert.ok(!out.some((m) => /כפילות/.test(m.subject + m.text) && m.intended_to !== again.contact.email), 'no mail about it to anyone else');
  const fam = await enter('family', again.contact.email), mine = (await api('GET', '/my', null, { cookie: fam.cookie })).j.items.find((x) => x.id === Number(it.request_id));
  assert.match(mine.update, /לא העברנו שוב/);
  const office = await enter('provider', 'provider1@example.test'), home = (await api('GET', '/provider', null, { cookie: office.cookie })).j;
  assert.ok(!home.items.some((x) => x.id === Number(it.request_id)));
  // the administration: a flag and a count in the dashboard, the journal keeps who decided
  const list = (await api('GET', '/admin/cases', null, ADMIN)).j; assert.equal(typeof list.held, 'number');
  const view = (await api('GET', '/admin/cases/' + again.case, null, ADMIN)).j.items.find((x) => x.id === Number(it.request_id));
  assert.equal(view.hold.state, 'cancelled'); assert.deepEqual(view.hold.earlier, [first.case]); assert.equal(view.hold.decided_by, 'admin:yosi@example.test');
  assert.equal((await sql("SELECT count(*)::int n FROM audit_log WHERE action = 'family.item.duplicate' AND entity_id = $1", [String(it.request_id)]))[0].n, 1);
});

test('the same submission sent twice is one case, whatever the window', { skip }, async () => {
  const first = await send('single', ['2']);
  const r = await api('POST', '/submit', first.b); assert.equal(r.s, 200); assert.equal(r.j.case, first.case); assert.equal(r.j.repeat, true);
  assert.equal((await sql('SELECT count(*)::int n FROM family_cases WHERE submission_id = $1', [first.b.submission]))[0].n, 1);
});

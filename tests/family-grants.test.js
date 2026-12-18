'use strict';
// Migration 004 and its permissions: the runner applies it on a database like the one in use, a second run does nothing, the rollback leaves everything that was there before, and the whole family route works as kaspchem_app with
// exactly the grants in db/grants/family-app-grants.sql. In-memory databases only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { PGlite } = require('@electric-sql/pglite');
const M = require('../scripts/kaspchem-migrate.js'), G = require('../scripts/kaspchem-grants.js');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ALL = M.loadMigrations(), BEFORE = ALL.migrations.filter((m) => m.id < '004'), UPTO4 = ALL.migrations.filter((m) => m.id < '005'), M4 = ALL.migrations.find((m) => m.id === '004-family-cases');
const HOLDS = read('db/grants/family-holds-grants.sql') + read('db/grants/family-drafts-grants.sql') + read('db/grants/family-methods-grants.sql'), GRANTS = read('db/grants/family-app-grants.sql'), BACK = read('db/grants/family-app-grants.rollback.sql'), M1 = read('db/grants/m1-app-grants.sql');

test('the files: 004 is accepted by the runner, its rollback names every table it creates, and the grants are narrow with an exact opposite', () => {
  assert.deepEqual(ALL.problems, []); assert.equal(M4.tables.length, 11);
  const roll = read('db/rollback/004-family-cases.rollback.sql'); for (const t of M4.tables) assert.match(roll, new RegExp('\\b' + t + '\\b'), t);
  const say = (s) => s.replace(/^\s*--.*$/gm, '').split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean), g = say(GRANTS);
  assert.deepEqual(say(BACK), g.slice().reverse().map((x) => x.replace(/^GRANT/, 'REVOKE').replace(/ TO kaspchem_app$/, ' FROM kaspchem_app')));
  for (const s of g) { assert.match(s, / TO kaspchem_app$/); assert.doesNotMatch(s, /TRUNCATE|REFERENCES|TRIGGER|ALL |PUBLIC|GRANT OPTION/); } assert.equal(g.filter((s) => /DELETE/.test(s)).length, 1);
  // only the reviewed text of the two triggers passes; the same trigger with anything else in it does not
  const sql = read('db/migrations/004-family-cases.sql'); assert.ok(M.lintStatements(sql.replace("SET status = CASE NEW.status", "SET note = 'x', status = CASE NEW.status")).problems.length);
});
test('the runner: 004 on a database that is in use, twice, and back', async () => {
  const pg = new PGlite(), q = async (t, p) => (await pg.query(t, p || [])).rows;
  try {
    assert.equal((await M.apply(q, { migrations: BEFORE, expectEnv: 'test', allowEmpty: true })).refused, false);
    await pg.exec("INSERT INTO professionals (name) VALUES ('א'); INSERT INTO services (name, topic) VALUES ('ב', 'tax'); INSERT INTO pricing (service_id, label, price, commission) VALUES (1, 'ג', 100, 10); INSERT INTO applicants (name, phone) VALUES ('ד', '0500000000'); INSERT INTO treatment_requests (applicant_id, topic, answers, outcome, consent_contact) VALUES (1, 'tax', '{}', 'found', true)");
    const state = async () => JSON.stringify([await q('SELECT * FROM pricing'), await q('SELECT * FROM applicants'), await q('SELECT * FROM treatment_requests'), await q('SELECT key, value FROM settings ORDER BY key')]), was = await state();
    const r = await M.apply(q, { migrations: UPTO4, expectEnv: 'test' }); assert.equal(r.refused, false, JSON.stringify(r.problems)); assert.deepEqual(r.applied, ['004-family-cases']); assert.equal(await state(), was);
    assert.deepEqual((await M.apply(q, { migrations: UPTO4, expectEnv: 'test' })).applied, []);
    await pg.exec("UPDATE treatment_requests SET status = 'contacted' WHERE id = 1"); await pg.exec("UPDATE treatment_requests SET status = 'new' WHERE id = 1");   // an older request is not touched by the new triggers
    await pg.exec('BEGIN;' + read('db/rollback/004-family-cases.rollback.sql') + 'COMMIT;'); assert.equal((await q("SELECT count(*)::int n FROM pg_tables WHERE tablename = ANY($1)", [M4.tables]))[0].n, 0);
    assert.deepEqual((await q('SELECT count(*)::int n FROM pg_trigger WHERE tgname IN (\'kc_request_of_item\', \'kc_item_to_request\')'))[0].n, 0);
    assert.deepEqual((await M.apply(q, { migrations: UPTO4, expectEnv: 'test' })).applied, ['004-family-cases']);
  } finally { await pg.close(); }
});
test('the whole route as kaspchem_app, with exactly these permissions', { skip: privateDir() ? false : 'the private wording is not in this checkout' }, async () => {
  process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0';
  const d = await startFamilyDemo(0, { notesDir: fs.mkdtempSync(path.join(os.tmpdir(), 'fam-role-')) }), base = 'http://localhost:' + d.server.address().port; let n = 0;
  const call = async (m, p, b, h) => { const r = await fetch(base + '/api/kaspchem/family' + p, { method: m, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.1.0.' + (++n) }, h), body: b ? JSON.stringify(b) : undefined }); const j = await r.json(); assert.equal(r.status, 200, m + ' ' + p + ' ' + JSON.stringify(j)); return { j, cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] }; };
  const A = { 'x-test-user': 'yosi@example.test|admin' }, sink = (to, w) => mailer.sinkMessages().filter((m) => m.intended_to === to && w.test(m.subject)).pop();
  const enter = async (role, email) => { const t = (await call('POST', '/code', { role, email })).j.ticket; return { cookie: (await call('POST', '/enter', { role, email, ticket: t, code: /\d{6}/.exec(sink(email, /קוד/).text)[0] })).cookie }; };
  try {
    await d.pg.exec('CREATE ROLE kaspchem_app NOLOGIN'); await d.pg.exec(Object.entries(G.BASE_TODAY).map(([t, p]) => `GRANT ${p} ON ${t} TO kaspchem_app;`).join('') + `GRANT USAGE ON SEQUENCE ${G.BASE_SEQUENCES.join(', ')} TO kaspchem_app;` + M1 + GRANTS + HOLDS);
    await d.pg.exec('SET ROLE kaspchem_app');
    const c = (await call('GET', '/content')).j.content, f = d.demo.families.find((x) => x.id === 'owner').answers, keys = ['refi', '23', '10', '1'], C = require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION;
    const s = (await call('POST', '/submit', { submission: crypto.randomUUID(), entry: 'family', name: 'משפחת דוגמה', phone: '0520009999', email: 'role@example.test', consent: true, consentVersion: C + '+identity-3', intake: { credit: 'no' }, answers: f, chosen: keys, identity: [{ person: 'husband', id: '000000018', issued: '2020-05-04', born: '1985-03-02' }], seen: Object.fromEntries(c.offers.map((o) => [o.key, o.seen])) })).j;
    assert.equal(s.items.length, 4);
    const fam = await enter('family', 'role@example.test'); const home = (await call('GET', '/my', null, fam)).j; assert.equal(home.items.length, 4); assert.ok(home.items.every((i) => i.price));
    await call('POST', '/my/help', { item: home.items[0].id, text: 'אפשר עזרה?' }, fam);
    const ag = await enter('provider', 'provider5@example.test'), it = (await call('GET', '/provider', null, ag)).j.items[0]; await call('GET', '/provider/items/' + it.id, null, ag);
    await call('POST', '/provider/items/' + it.id + '/authorization', { person: 'husband', state: 'link_sent' }, ag); await call('POST', '/provider/items/' + it.id + '/status', { status: 'contacted' }, ag);
    for (const p of ['/admin/cases', '/admin/cases/' + s.case, '/admin/offers', '/admin/prices', '/admin/providers']) await call('GET', p, null, A);
    const p = (await call('GET', '/admin/prices', null, A)).j.prices.find((x) => x.key === 's10-p2'); await call('PUT', '/admin/prices/s10-p2', Object.assign({}, p.price, { shown: true }), A); await call('PUT', '/admin/offers/10', { route_state: 'open' }, A);
    await call('POST', '/admin/reminders', {}, A); await call('POST', '/admin/items/' + it.id + '/note', { body: 'הערה', family: true }, A); await call('POST', '/admin/providers', { email: 'new@example.test', professional_id: 5 }, A).catch((e) => { if (!/not_found|404/.test(e.message)) throw e; });
    await call('POST', '/leave', { role: 'family' }, fam);
    await assert.rejects(() => d.pg.query('DELETE FROM family_cases'), /permission denied/); await assert.rejects(() => d.pg.query('DELETE FROM price_list'), /permission denied/);
  } finally { await d.pg.exec('RESET ROLE').catch(() => {}); await d.close(); }
});

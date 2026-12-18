'use strict';
// Phase A of the administration (the owner, 17.12.2026): the control centre's tasks, the families grouped for the eye only, one family's file, and one search.
// Grouping: the same phone AND the same e-mail only; the same phone alone is "may be related" and groups nothing. Nothing is written by reading; views are audited, a search keeps no words.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const { seed } = require('./family-my-seed');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, S;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin' };
before(async () => { if (skip) return; process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-board-')) }); base = 'http://localhost:' + d.server.address().port; S = await seed(base); });
after(async () => { if (d) await d.close(); });
async function get(path, headers) { const r = await fetch(base + '/api/kaspchem/family/admin' + path, { headers: Object.assign({ 'x-kaspchem': '1' }, headers || ADMIN) }); return { s: r.status, j: await r.json() }; }
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const count = async () => (await sql('SELECT (SELECT count(*) FROM family_cases)::int AS c, (SELECT count(*) FROM case_items)::int AS i, (SELECT count(*) FROM case_links)::int AS l'))[0];

test('families: one row per family (same phone and e-mail); the 15 services of several requests are one family; nothing is written', { skip }, async () => {
  const before = await count(), r = await get('/families'); assert.equal(r.s, 200);
  const many = r.j.families.filter((f) => f.email === S.many.email); assert.equal(many.length, 1); assert.equal(many[0].services, 15); assert.ok(many[0].cases > 1);
  assert.equal(r.j.families.filter((f) => f.email === S.one.email).length, 1);
  assert.deepEqual(await count(), before);
  assert.ok((await sql("SELECT 1 FROM audit_log WHERE action = 'family.family.list'")).length);
});

test('uncertain identity: the same phone with another e-mail is NOT grouped, only marked "may be related", both ways', { skip }, async () => {
  const content = (await (await fetch(base + '/api/kaspchem/family/content')).json()).content, F = require('../kaspchem/assets/family-engine.js');
  const available = Object.fromEntries(content.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])), demo = (await (await fetch(base + '/__demo/content')).json()).demo;
  const a = F.prune(content, JSON.parse(JSON.stringify(demo.families.find((f) => f.id === 'owner').answers)), { available }), key = F.evaluate(content, a, { available }).offers.map((o) => o.key).find((k) => k !== '23');
  const body = { submission: crypto.randomUUID(), entry: 'family', consent: true, consentVersion: require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION, intake: {}, seen: Object.fromEntries(content.offers.map((o) => [o.key, o.seen])), answers: a, chosen: [key], name: S.many.name, phone: '0527000015', email: 'other-family@example.test' };
  const F2 = F.intake(content, a, [{ key }]); body.intake = Object.fromEntries(F2.map((x) => [x.kind, content.intake.find((q) => q.id === x.kind).options[1].id]));
  const r = await fetch(base + '/api/kaspchem/family/submit', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.9.9.9' }, body: JSON.stringify(body) }); assert.equal(r.status, 200, await r.text());
  const list = (await get('/families')).j.families, other = list.find((f) => f.email === 'other-family@example.test'), many = list.find((f) => f.email === S.many.email);
  assert.ok(other && many && other.handle !== many.handle); assert.equal(many.services, 15); assert.equal(other.related, 1); assert.equal(many.related, 1);
  const file = (await get('/families/' + many.handle)).j; assert.equal(file.family.related.length, 1); assert.equal(file.family.related[0].how, 'phone'); assert.ok(file.cases.every((c) => c.case.contact_email === S.many.email));
});

test('the family file: every case with its services, messages and history; the saved questionnaire; one audit row for the file', { skip }, async () => {
  const views = async () => (await sql("SELECT count(*)::int n FROM audit_log WHERE action = 'family.file.view'"))[0].n, was = await views();
  const many = (await get('/families')).j.families.find((f) => f.email === S.many.email), r = await get('/families/' + many.handle); assert.equal(r.s, 200);
  assert.equal(r.j.cases.reduce((n, c) => n + c.items.length, 0), 15); assert.equal(r.j.family.basis, 'phone_and_email'); assert.equal(r.j.family.account, true);
  assert.ok(r.j.drafts.length >= 1); assert.ok(r.j.cases.every((c) => Array.isArray(c.outbox)));
  assert.ok(!JSON.stringify(r.j).includes('000000018'));   // never an identity value
  assert.equal(await views(), was + 1);
  assert.equal((await get('/families/999999')).s, 404);
});

test('the control centre: tasks from what the system keeps (waiting for the family is not a task before a week), figures, no test cases counted', { skip }, async () => {
  const r = await get('/board'); assert.equal(r.s, 200);
  const kinds = new Set(r.j.tasks.map((t) => t.kind)); assert.ok(kinds.has('identity'), JSON.stringify([...kinds]));
  for (const t of r.j.tasks.filter((x) => x.case)) assert.ok(t.handle && t.family, 'every task names its family and opens its file');
  assert.equal(typeof r.j.figures.open, 'number'); assert.ok(r.j.figures.open >= 12);
  // the family asks for help: a task until someone answers on that service
  const many = (await get('/families')).j.families.find((f) => f.email === S.many.email), file = (await get('/families/' + many.handle)).j, item = file.cases[0].items[0].id;
  await d.pg.query("INSERT INTO case_item_events (request_id, actor, actor_role, kind, body, visibility) VALUES ($1, 'family', 'family', 'help', 'שאלה', 'family')", [item]);
  assert.ok((await get('/board')).j.tasks.some((t) => t.kind === 'help' && t.item === item));
  await d.pg.query("INSERT INTO case_item_events (request_id, actor, actor_role, kind, body, visibility) VALUES ($1, 'yosi@example.test', 'admin', 'note', 'חזרנו', 'internal')", [item]);
  assert.ok(!(await get('/board')).j.tasks.some((t) => t.kind === 'help' && t.item === item));
});

test('search: by name, phone digits, e-mail, case number; providers by name; the words typed are never logged; too short finds nothing', { skip }, async () => {
  const many = (await get('/families')).j.families.find((f) => f.email === S.many.email);
  for (const q of ['ישראל', '0527000015', '7000015', 'my-many@', String(many.handle)]) { const r = await get('/search?q=' + encodeURIComponent(q)); assert.ok(r.j.families.some((f) => f.handle === many.handle), q); }
  assert.ok((await get('/search?q=' + encodeURIComponent(d.demo.providers[0].name.split(' ').pop()))).j.providers.length >= 1);   // a provider's surname, from the private demo data
  { const e = (await get('/search?q=a')).j; assert.deepEqual([e.families, e.providers], [[], []]); }
  const logged = await sql("SELECT detail::text AS t FROM audit_log WHERE action = 'family.search'"); assert.ok(logged.length); assert.ok(logged.every((x) => !x.t.includes('ישראל') && !x.t.includes('0527')));
});

test('only administrators: without the admin sign-in every new route is refused', { skip }, async () => {
  for (const p of ['/board', '/families', '/families/1', '/search?q=ישראל']) assert.ok([401, 403].includes((await get(p, {})).s), p);
});

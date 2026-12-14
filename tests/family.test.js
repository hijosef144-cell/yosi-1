'use strict';
// The family route against the acceptance conditions A01-A14 of the handoff, on the real function code and an in-memory Postgres. The wording is private, so the file is skipped where the private folder is not here.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const F = require('../kaspchem/assets/family-engine.js');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, ip = 0;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin' }, CONSENT = require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION;
before(async () => { if (skip) return; process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-unit-')) }); base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); });

async function call(method, path, body, headers) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.0.0.' + (++ip % 250) }, headers), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json(), cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
}
const api = (m, p, b, h) => call(m, '/api/kaspchem/family' + p, b, h);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const family = (id) => JSON.parse(JSON.stringify(d.demo.families.find((f) => f.id === id).answers));
const view = () => ({ available: Object.fromEntries(d.content.offers.map((o) => [o.key, true])) });
const named = (id) => d.demo.providers.find((p) => p.id === id).name;   // the names themselves stay in the private folder
let n = 0;
function form(over) { n++; return Object.assign({ submission: crypto.randomUUID(), entry: 'family', name: 'משפחת דוגמה ' + n, phone: '052000' + String(1000 + n), email: 'family' + n + '@example.test', consent: true, consentVersion: CONSENT, intake: {} }, over); }
const marks = async () => Object.fromEntries((await api('GET', '/content')).j.content.offers.map((o) => [o.key, o.seen]));   // what the form said about every offer, as the page sends it back
const send = async (over) => { const b = form(Object.assign({ seen: await marks() }, over)), r = await api('POST', '/submit', b); return Object.assign(r, { b }); };
const sink = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
async function enter(role, email) {
  const { ticket } = (await api('POST', '/code', { role, email })).j; const code = /\d{6}/.exec(sink(email).filter((m) => /קוד/.test(m.subject)).pop().text)[0];
  const r = await api('POST', '/enter', { role, email, code, ticket }); assert.equal(r.s, 200); return { cookie: r.cookie };
}

test('the content is sound and every walk through it ends', { skip }, () => {
  assert.deepEqual(F.lint(d.content), []);
  for (const f of d.demo.families) assert.equal(F.validate(d.content, f.answers, view()), true, f.id);
  // 400 random walks: every one ends, validates, and never shows a lone "no"
  let seed = 7; const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
  for (let w = 0; w < 400; w++) {
    const v = view(); d.content.offers.forEach((o) => { if (rnd(4) === 0) delete v.available[o.key]; });
    let a = {}, steps = 0, q;
    while ((q = F.next(d.content, a, v)) && steps++ < 60) { assert.ok(q.options.length >= 2, q.id); const o = q.options[rnd(q.options.length)]; a[q.id] = q.multi ? [o.id] : o.id; a = F.prune(d.content, a, v); }
    assert.equal(F.next(d.content, a, v), null); assert.equal(F.validate(d.content, a, v), true);
    F.evaluate(d.content, a, v).offers.forEach((o) => assert.ok(v.available[o.key]));
  }
});
test('A01: each service goes to its own provider, and the neighbours of the field are not offered', { skip }, async () => {
  const offers = d.content.offers, of = (k) => offers.find((o) => o.key === k);
  assert.ok(!offers.some((o) => o.catalogIds.includes(4) || o.catalogIds.includes(21)));
  assert.deepEqual([of('8').providerId, of('14').providerId, of('23').providerId, of('refi').catalogIds], [2, 2, 5, [19, 20]]);
  const r = await send({ answers: family('mixed'), chosen: ['8', '14'], intake: { who: { 8: ['sp'], 14: ['me'] } } });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.ok(r.j.items.every((i) => i.provider === named(2)));
  assert.equal((await sql("SELECT count(*)::int n FROM case_outbox WHERE case_id = $1 AND kind = 'provider_referral'", [r.j.case]))[0].n, 1);
});
test('A02: financing alone is one request to its provider, with no service number and no price', { skip }, async () => {
  const a = family('owner'); Object.assign(a, { refi: 'no' });
  const r = await send({ answers: a, chosen: ['financing'], intake: { credit: 'no' } });
  assert.equal(r.s, 200); assert.equal(r.j.items.length, 1); assert.equal(r.j.items[0].provider, named(3));
  const [t] = await sql('SELECT tr.service_id, tr.professional_id, ci.price_shown FROM treatment_requests tr JOIN case_items ci ON ci.request_id = tr.id WHERE ci.case_id = $1', [r.j.case]);
  assert.deepEqual([t.service_id, Number(t.professional_id), t.price_shown], [null, 3, null]);
});
test('A03: the kind of income is judged per person', { skip }, async () => {
  const a = family('mixed'), up = F.evaluate(d.content, a, view()).offers, one = up.find((o) => o.key === '1'), five = up.find((o) => o.key === '5');
  assert.deepEqual(one.persons, ['me']); assert.deepEqual(five.persons, ['sp']);   // he stays an employee although she has a business
  const both = family('owner'); both.histMe = ['self'];
  const u2 = F.evaluate(d.content, both, view()).offers; assert.deepEqual(u2.find((o) => o.key === '1').persons, ['sp']); assert.deepEqual(u2.find((o) => o.key === '5').persons, ['me']);
  const chosen = [u2.find((o) => o.key === '5')];
  assert.deepEqual(F.intake(d.content, both, chosen), [{ kind: 'refundIncome', person: 'me' }]);
  const go = (v) => F.items(d.content, both, chosen, { 'refundIncome.me': v }, view()).map((i) => i.key);
  assert.deepEqual([go('employee'), go('business'), go('unsure')], [['1'], ['5'], ['5']]);
});
test('A04: identity details reach the assigned agency only, and a lead is full only when everyone signed', { skip }, async () => {
  const ID = '000000018', r = await send({ answers: family('owner'), chosen: ['23', '10'], intake: { who: { 23: ['me', 'sp'] } }, identity: [{ person: 'me', id: ID, issued: '2020-05-04' }], identityConsent: 'identity-draft-1' });
  assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.items.find((i) => i.identity).identity, 'missing');
  const [it] = await sql("SELECT request_id FROM case_items WHERE case_id = $1 AND offer_key = '23'", [r.j.case]), item = Number(it.request_id);
  for (const t of ['family_cases', 'case_items', 'case_item_events', 'case_outbox', 'treatment_requests', 'request_notes', 'audit_log', 'item_identity']) assert.ok(!JSON.stringify(await sql('SELECT * FROM ' + t)).includes(ID), t);
  assert.ok(!JSON.stringify(mailer.sinkMessages()).includes(ID));
  const agency = await enter('provider', 'provider5@example.test'), other = await enter('provider', 'provider2@example.test'), fam = await enter('family', r.b.email);
  assert.equal((await api('POST', '/provider/items/' + item + '/identity', {}, other)).s, 404);
  assert.equal((await api('POST', '/provider/items/' + item + '/identity', {}, fam)).s, 401);
  const seen = await api('POST', '/provider/items/' + item + '/identity', {}, agency); assert.deepEqual(seen.j.persons.map((p) => [p.person, p.id, p.issued]), [['me', ID, '2020-05-04']]);
  await api('POST', '/my/link', { case: r.j.case, last4: r.b.phone.slice(-4) }, fam);
  const home = await api('GET', '/my', null, fam); assert.ok(!JSON.stringify(home.j).includes(ID)); assert.ok(home.j.items.find((i) => i.identity).todo.includes('להשלים פרטי זיהוי'));
  assert.equal((await api('POST', '/my/identity', { item, consent: 'identity-draft-1', persons: [{ person: 'sp', id: '123456789', issued: '2020-01-01' }] }, fam)).j.error, 'bad_identity');
  assert.equal((await api('POST', '/my/identity', { item, consent: 'identity-draft-1', persons: [{ person: 'sp', id: '000000026', issued: '2020-01-01' }] }, fam)).s, 200);
  const state = async () => (await api('GET', '/provider/items/' + item, null, agency)).j.identity;
  assert.equal((await state()).qualified, false);
  await api('POST', '/provider/items/' + item + '/authorization', { person: 'me', state: 'signed' }, agency); assert.equal((await state()).qualified, false);
  await api('POST', '/provider/items/' + item + '/authorization', { person: 'sp', state: 'signed' }, agency); assert.equal((await state()).qualified, true);
  assert.equal((await api('POST', '/provider/items/' + item + '/identity/done', { seen: seen.j.persons }, agency)).s, 200);   // the first person only: the other's details came after the agency looked
  assert.deepEqual((await state()).persons.map((p) => [p.person, p.waiting_here, p.handed_over]), [['me', false, true], ['sp', true, false]]);
  const second = await api('POST', '/provider/items/' + item + '/identity', {}, agency); assert.equal(second.j.persons.length, 1);
  assert.equal((await api('POST', '/provider/items/' + item + '/identity/done', { seen: second.j.persons }, agency)).s, 200); assert.equal((await state()).qualified, true);
  assert.equal((await sql('SELECT count(*)::int n FROM item_identity WHERE payload IS NOT NULL AND request_id = $1', [item]))[0].n, 0);
  const late = await send({ answers: family('owner'), chosen: ['23'], intake: { who: { 23: ['me'] } }, identity: [{ person: 'me', id: ID, issued: '2020-05-04' }], identityConsent: 'identity-draft-1' });
  const li = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [late.j.case]))[0].request_id); await sql("UPDATE item_identity SET purge_after = now() - interval '1 minute' WHERE request_id = $1", [li]);
  assert.equal((await api('POST', '/provider/items/' + li + '/identity', {}, agency)).s, 404); await api('GET', '/provider', null, agency); assert.equal((await sql('SELECT payload FROM item_identity WHERE request_id = $1', [li]))[0].payload, null);
  await api('POST', '/provider/items/' + li + '/authorization', { person: 'me', state: 'signed' }, agency); assert.equal((await api('GET', '/provider/items/' + li, null, agency)).j.identity.qualified, false);   // signed, but the details are gone: not a full lead
  const lf = await enter('family', late.b.email); await api('POST', '/my/link', { case: late.j.case, last4: late.b.phone.slice(-4) }, lf); assert.equal((await api('POST', '/my/identity', { item: li, consent: 'identity-draft-1', persons: [{ person: 'me', id: ID, issued: '2020-05-04' }] }, lf)).s, 200);
  assert.equal((await send({ answers: family('owner'), station: true, chosen: ['23'], intake: { who: { 23: ['me'] } }, identity: [{ person: 'me', id: ID, issued: '2020-05-04' }], identityConsent: 'identity-draft-1' })).j.error, 'identity_not_here');
});
test('A05: an offer opens only with a confirmed preparation list, and only a confirmed list is written to the family', { skip }, async () => {
  const save = (key, b) => api('PUT', '/admin/offers/' + key, b, ADMIN);
  assert.equal((await save('15', { route_state: 'open' })).j.error, 'prep_not_confirmed');
  await assert.rejects(sql("UPDATE offer_settings SET prep_confirmed_on = NULL WHERE offer_key = '15'"));   // the database refuses it as well
  assert.equal((await save('15', { route_state: 'open', prep_text: 'רשימה מאושרת לבדיקה', prep_source: 'מייל', prep_confirmed_on: '2026-12-14', prep_version: 'בדיקה-1' })).s, 200);
  const r = await send({ answers: family('kollel'), chosen: ['15'], intake: { who: { 15: ['sp'] } } });
  assert.match(sink(r.b.email)[0].text, /מה להכין: רשימה מאושרת לבדיקה/); assert.match(sink(r.b.email)[0].text, /אין לשלוח מסמכים בתגובה/);
  await d.preset('all');
});
test('A06: the paid credit report is said once, and only for a chosen financing service with returned payments', { skip }, async () => {
  const count = (m) => (m.text.match(/CofaceBdi/g) || []).length;
  const two = await send({ answers: family('owner'), chosen: ['refi', 'financing'], intake: { credit: 'yes' } }); assert.equal(count(sink(two.b.email)[0]), 1);
  const no = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'no' } }); assert.equal(count(sink(no.b.email)[0]), 0);
  const unk = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'unk' } }); assert.equal(count(sink(unk.b.email)[0]), 0);
  const other = await send({ answers: family('owner'), chosen: ['10'] }); assert.equal(count(sink(other.b.email)[0]), 0);
  assert.equal((await send({ answers: family('owner'), chosen: ['refi'] })).j.error, 'intake_missing');
  await sql("UPDATE offer_settings SET credit_prep_confirmed = false");
  const off = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'yes' } }); assert.equal(count(sink(off.b.email)[0]), 0);
  await d.preset('all');
});
test('A07: an e-mail is required, nobody reads what is not theirs, and a number in an address opens nothing', { skip }, async () => {
  assert.equal((await send({ answers: family('owner'), chosen: ['10'], email: '' })).j.error, 'bad_email');
  const a = await send({ answers: family('owner'), chosen: ['10'] }), b = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'no' } });
  const id = async (r) => Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [r.j.case]))[0].request_id);
  const fa = await enter('family', a.b.email), askal = await enter('provider', 'provider2@example.test'), ib = await id(b), ia = await id(a);
  assert.deepEqual((await api('GET', '/my', null, fa)).j.unlinked.map((x) => x.case), [a.j.case]);
  assert.equal((await api('POST', '/my/link', { case: b.j.case, last4: b.b.phone.slice(-4) }, fa)).s, 400);
  assert.equal((await api('POST', '/my/link', { case: a.j.case, last4: '0000' }, fa)).s, 400);
  assert.equal((await api('POST', '/my/link', { case: a.j.case, last4: a.b.phone.slice(-4) }, fa)).s, 200);
  assert.deepEqual((await api('GET', '/my', null, fa)).j.items.map((x) => x.id), [ia]);
  assert.equal((await api('POST', '/my/help', { item: ib, text: 'שלום' }, fa)).s, 404);
  assert.equal((await api('GET', '/provider/items/' + ib, null, askal)).s, 404); assert.equal((await api('POST', '/provider/items/' + ib + '/status', { status: 'received' }, askal)).s, 404);
  assert.equal((await api('POST', '/provider/items/' + ia + '/status', { status: 'received', also: [ib] }, askal)).s, 404);
  assert.equal((await sql('SELECT status FROM case_items WHERE request_id = $1', [ia]))[0].status, 'new');   // all of them, or none
  for (const p of ['/my', '/provider', '/provider/items/' + ia]) assert.equal((await api('GET', p)).s, 401);
  for (const p of ['/admin/cases', '/admin/offers', '/admin/providers', '/admin/cases/1']) { assert.equal((await api('GET', p)).s, 401); assert.equal((await api('GET', p, null, askal)).s, 401); assert.equal((await api('GET', p, null, { 'x-test-user': 'other@example.test|admin' })).s, 403); }
  const unknown = await api('POST', '/code', { role: 'provider', email: 'stranger@example.test' }), known = await api('POST', '/code', { role: 'provider', email: 'provider1@example.test' });
  assert.deepEqual(Object.keys(unknown.j), Object.keys(known.j)); assert.equal(unknown.j.message, known.j.message); assert.equal(unknown.j.ticket.length, known.j.ticket.length); assert.equal(sink('stranger@example.test').length, 0);
  const real = /\d{6}/.exec(sink('provider1@example.test').pop().text)[0], tryIt = (ticket, code) => api('POST', '/enter', { role: 'provider', email: 'provider1@example.test', code, ticket });
  for (let i = 0; i < 6; i++) assert.equal((await tryIt(unknown.j.ticket, real)).s, 400);   // another window: neither enters nor uses up the tries
  assert.equal((await tryIt(known.j.ticket, real)).s, 200); assert.equal((await tryIt(known.j.ticket, real)).s, 400);   // once
  const dead = (await api('POST', '/code', { role: 'provider', email: 'provider1@example.test' })).j.ticket, code2 = /\d{6}/.exec(sink('provider1@example.test').pop().text)[0];
  for (let i = 0; i < 5; i++) await tryIt(dead, code2 === '000000' ? '000001' : '000000'); assert.equal((await tryIt(dead, code2)).s, 400);   // five tries and the code is dead
  const pid = (await api('GET', '/admin/providers', null, ADMIN)).j.providers.find((p) => p.id === 2).accounts[0].id;
  await api('POST', '/admin/providers/accounts/' + pid + '/revoke', {}, ADMIN); assert.equal((await api('GET', '/provider', null, askal)).s, 401);
  await api('POST', '/admin/providers/invite', { professional_id: 2, email: 'provider2@example.test' }, ADMIN);
  assert.equal((await api('POST', '/admin/providers/invite', { professional_id: 3, email: 'provider2@example.test' }, ADMIN)).s, 409);
  assert.equal((await api('POST', '/submit', {}, { 'x-kaspchem': '' })).s, 403);
});
test('A08: one message per provider, one case for a repeated send, and one state everywhere', { skip }, async () => {
  const r = await send({ answers: family('kollel'), chosen: ['15', '10', '13', '1'], intake: { who: { 15: ['sp'] } } });
  assert.deepEqual((await sql("SELECT kind, count(*)::int n FROM case_outbox WHERE case_id = $1 GROUP BY kind ORDER BY kind", [r.j.case])), [{ kind: 'family_summary', n: 1 }, { kind: 'provider_referral', n: 2 }]);
  const mail = sink('provider2@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' ')); assert.equal(mail.length, 1); assert.match(mail[0].subject, /3 שירותים/);
  assert.ok(!mail[0].text.includes('החזר מס')); assert.equal(sink(r.b.email).length, 1);   // nothing about the other provider's service
  const before = mailer.sinkMessages().length, again = await api('POST', '/submit', r.b); assert.equal(again.j.case, r.j.case); assert.equal(again.j.repeat, true); assert.equal(mailer.sinkMessages().length, before);
  assert.equal((await api('POST', '/submit', Object.assign({}, r.b, { phone: '0521112222' }))).s, 409);
  const dup = await api('POST', '/submit', Object.assign({}, r.b, { submission: crypto.randomUUID() })); assert.equal(dup.j.duplicate, true); assert.equal(mailer.sinkMessages().length, before);
  const askal = await enter('provider', 'provider2@example.test'), fam = await enter('family', r.b.email); await api('POST', '/my/link', { case: r.j.case, last4: r.b.phone.slice(-4) }, fam);
  const item = Number((await sql("SELECT request_id FROM case_items WHERE case_id = $1 AND offer_key = '15'", [r.j.case]))[0].request_id), st = (b) => api('POST', '/provider/items/' + item + '/status', b, askal);
  assert.match((await api('GET', '/my', null, fam)).j.items.find((i) => i.id === item).label, /נשלחה/);
  assert.equal((await st({ status: 'completed' })).j.error, 'bad_step'); assert.equal((await st({ status: 'waiting_for_family' })).j.error, 'next_action_required');
  assert.equal((await st({ status: 'waiting_for_family', next_action: 'להעביר תלושים 123456789' })).j.error, 'no_numbers');
  assert.equal((await st({ status: 'waiting_for_family', next_action: 'להעביר לנותן השירות תלושי שכר', internal_note: 'הערה סודית' })).s, 200);
  const home = (await api('GET', '/my', null, fam)).j; assert.ok(home.items.find((i) => i.id === item).todo.includes('להעביר לנותן השירות תלושי שכר')); assert.ok(!JSON.stringify(home).includes('הערה סודית'));
  const adm = (await api('GET', '/admin/cases/' + r.j.case, null, ADMIN)).j; assert.equal(adm.items.find((i) => i.id === item).status, 'waiting_for_family'); assert.ok(JSON.stringify(adm).includes('הערה סודית'));
  assert.equal((await sql('SELECT status FROM treatment_requests WHERE id = $1', [item]))[0].status, 'awaiting_client');
  await assert.rejects(sql("UPDATE treatment_requests SET status = 'done' WHERE id = $1", [item]), /managed_in_case/);
  await api('POST', '/admin/items/' + item + '/note', { body: 'הערת ניהול' }, ADMIN); assert.ok(!JSON.stringify((await api('GET', '/provider/items/' + item, null, askal)).j).includes('הערת ניהול'));
});
test('the answer to "send me a code" takes the same time for a known and an unknown address, however slow the mail is', { skip }, async () => {
  const { run } = require('../netlify/functions/_kaspchem/family/index.js'), real = mailer.send, later = []; process.env.KASPCHEM_CODE_ANSWER_MS = '150';
  mailer.send = async (...a) => { await new Promise((r) => setTimeout(r, 1200)); return real(...a); };
  const time = async (email) => { const t = Date.now(); await run(new Request(base + '/api/kaspchem/family/code', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1', host: 'localhost' }, body: JSON.stringify({ role: 'provider', email }) }), undefined, (w) => later.push(w)); return Date.now() - t; };
  try { const a = await time('provider4@example.test'), b = await time('nobody@example.test'); assert.ok(Math.abs(a - b) < 100 && a < 600, a + ' / ' + b); await Promise.all(later); assert.equal(sink('provider4@example.test').length, 1); }
  finally { mailer.send = real; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; }
});
test('what the form said is what is stored: a service that changed while the page was open is refused', { skip }, async () => {
  const old = await marks(); await sql("UPDATE offer_settings SET share_fields = '{work}' WHERE offer_key = '13'");
  const before = mailer.sinkMessages().length, r = await send({ answers: family('kollel'), chosen: ['13'], seen: old }); assert.equal(r.s, 409); assert.equal(r.j.error, 'offer_changed'); assert.equal(mailer.sinkMessages().length, before);
  assert.equal((await send({ answers: family('kollel'), chosen: ['13'], seen: undefined })).j.error, 'offer_changed'); assert.equal((await send({ answers: family('kollel'), chosen: ['13'] })).s, 200);
  await d.preset('all');
});
test('A08: sending later asks again what made the first sending right', { skip }, async () => {
  const off = (v) => sql("UPDATE settings SET value = $1::jsonb WHERE key = 'private.family_mail_enabled'", [JSON.stringify(v)]); await off(false);
  const r = await send({ answers: family('kollel'), chosen: ['10', '13'] }); await off(true);
  const [o] = await sql("SELECT id FROM case_outbox WHERE case_id = $1 AND kind = 'provider_referral'", [r.j.case]), again = (b) => api('POST', '/admin/outbox/' + o.id + '/retry', b || {}, ADMIN);
  await sql("UPDATE family_cases SET consent_at = now() - interval '15 days' WHERE id = $1", [r.j.case]); assert.equal((await again()).j.error, 'family_contact_required');
  await sql("UPDATE provider_profiles SET contact_email = 'provider2-new@example.test' WHERE professional_id = 2"); assert.equal((await again({ family_asked: true })).j.error, 'recipient_changed');
  await sql("UPDATE provider_profiles SET contact_email = 'provider2@example.test', archived_at = now() WHERE professional_id = 2"); assert.equal((await again({ family_asked: true })).j.error, 'offer_changed'); await sql('UPDATE provider_profiles SET archived_at = NULL WHERE professional_id = 2');
  const item = async (k) => Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1 AND offer_key = $2', [r.j.case, k]))[0].request_id), close = async (k) => api('POST', '/admin/items/' + (await item(k)) + '/status', { status: 'cancelled', reason: 'המשפחה ביטלה' }, ADMIN);
  await close('10'); assert.equal((await again({ family_asked: true })).j.state, 'sent');
  const t = sink('provider2@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' ')); assert.equal(t.length, 1); assert.ok(!t[0].text.includes('הכפלת חיסכון')); assert.match(t[0].text, /מענק עבודה/);
});
test('A08: the older request screen cannot name another state or another provider', { skip }, async () => {
  const r = await send({ answers: family('kollel'), chosen: ['10'] }), id = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [r.j.case]))[0].request_id);
  for (const b of [{ status: 'contacted' }, { professional_id: 3 }]) { const x = await call('PATCH', '/api/kaspchem/admin/requests/' + id, b, ADMIN); assert.equal(x.s, 409); assert.equal(x.j.error, 'managed_in_case'); assert.match(x.j.message, /תיק משפחה/); }
  assert.equal((await call('PATCH', '/api/kaspchem/admin/requests/' + id, { assignee: 'יוסי' }, ADMIN)).s, 200);
});
test('several items at once: all of them or none; dates are not mistaken for identity numbers; odd keys are refused', { skip }, async () => {
  const r = await send({ answers: family('kollel'), chosen: ['10', '11'] }), ids = (await sql('SELECT request_id FROM case_items WHERE case_id = $1 ORDER BY request_id', [r.j.case])).map((x) => Number(x.request_id)), askal = await enter('provider', 'provider2@example.test');
  const st = (id, b) => api('POST', '/provider/items/' + id + '/status', b, askal); assert.equal((await st(ids[0], { status: 'contacted', family_update: 'נפגשים ב־12-12-2026 או 3.1.2027' })).s, 200);
  assert.equal((await st(ids[0], { status: 'completed', also: [ids[1]] })).s, 409); assert.equal((await sql('SELECT status FROM case_items WHERE request_id = $1', [ids[0]]))[0].status, 'contacted');
  const odd = family('owner'); odd.constructor = 'x'; assert.equal((await send({ answers: odd, chosen: ['10'] })).s, 409);
});
test('A08: a message that failed is tried again without a second one, and is never called received', { skip }, async () => {
  await sql("UPDATE settings SET value = 'false' WHERE key = 'private.family_mail_enabled'");
  const r = await send({ answers: family('owner'), chosen: ['10'] }); assert.equal(r.j.items[0].state, 'blocked'); assert.equal(sink(r.b.email).length, 0);
  await sql("UPDATE settings SET value = 'true' WHERE key = 'private.family_mail_enabled'");
  await sql('UPDATE case_outbox SET created_at = created_at - interval \'3 days\' WHERE case_id = $1', [r.j.case]); assert.equal((await api('POST', '/admin/reminders', {}, ADMIN)).j.due, 0);
  const box = (await api('GET', '/admin/cases/' + r.j.case, null, ADMIN)).j.outbox;
  for (const x of box) assert.equal((await api('POST', '/admin/outbox/' + x.id + '/retry', {}, ADMIN)).j.state, 'sent');
  for (const x of box) assert.equal((await api('POST', '/admin/outbox/' + x.id + '/retry', {}, ADMIN)).j.error, 'already_sent');
  assert.equal(sink(r.b.email).length, 1);
});
test('A09: what was not collected is said to be missing, and a person is asked for only after the choice', { skip }, async () => {
  const a = family('single'), up = F.evaluate(d.content, a, view()).offers; assert.ok(up.some((o) => o.key === '12'));   // no children under 18, and still a way on
  assert.deepEqual(F.intake(d.content, a, up.filter((o) => ['16', '23', '12'].includes(o.key))), []);   // not married: nobody to ask about
  const r = await send({ answers: a, chosen: ['12', '16'] }); const t = sink('provider2@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' '))[0].text;
  assert.match(t, /גיל הילד לא נאסף/); assert.ok(!/מספר ילדים/.test(t));
  const k = F.evaluate(d.content, family('kollel'), view()).offers.filter((o) => o.key === '15'); assert.deepEqual(F.intake(d.content, family('kollel'), k), [{ kind: 'who', offers: ['15'] }]);
  assert.equal((await send({ answers: family('kollel'), chosen: ['15'] })).j.error, 'intake_missing');
});
test('A10: facts are passed on only when the owner allowed them, and only about the right person', { skip }, async () => {
  const off = await send({ answers: family('kollel'), chosen: ['13'] }), find = (r) => sink('provider2@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' '))[0].text; assert.ok(!/מצב תעסוקתי/.test(find(off)));
  await sql("UPDATE offer_settings SET share_fields = '{work,spwork}' WHERE offer_key = '13'");
  assert.deepEqual((await api('GET', '/content')).j.content.offers.find((o) => o.key === '13').shares.length, 2);   // and the form says so
  const on = find(await send({ answers: family('kollel'), chosen: ['13'] })); assert.match(on, /מצב תעסוקתי \(הבעל או האישה\): שכיר/); assert.ok(!/אברך כולל/.test(on));
  await d.preset('all');
  for (const q of [...d.content.questions, ...d.content.intake]) assert.ok(q.review && q.review.serves, q.id + ' says what it serves');
});
test('A11: "none" stands alone and a changed answer leaves nothing behind it', { skip }, () => {
  const a = family('owner'); assert.equal(F.validate(d.content, Object.assign({}, a, { ins: ['pension', 'none'] }), view()), false);
  const b = F.prune(d.content, Object.assign({}, a, { home: 'rent' }), view()); for (const k of ['mortgage', 'refi', 'repair', 'debt']) assert.ok(!(k in b), k);
  const c = F.prune(d.content, Object.assign({}, a, { spouse: 'no' }), view()); assert.ok(!('spwork' in c) && !('refund' in c));   // "for both of us" no longer exists
  for (const q of d.content.questions) for (const o of q.options) assert.ok(!/דלג/.test(o.label) && !('checked' in o));
});
test('A12: three entrances, one bank of facts and the same rules; the route is closed until it is opened', { skip }, async () => {
  const full = family('owner'), quick = { available: view().available, questions: d.content.entries.quick.questions }, focus = { available: view().available, modules: ['mort'] };
  const q = F.prune(d.content, full, quick), f = F.prune(d.content, full, focus);
  assert.ok(Object.keys(q).length < Object.keys(full).length); assert.deepEqual(Object.keys(f).sort(), ['buy', 'debt', 'home', 'mortgage', 'refi', 'repair']);
  assert.equal((await send({ entry: 'quick', answers: q, chosen: ['refi'], intake: { credit: 'no' } })).s, 200);
  assert.equal((await send({ entry: 'focus', areas: ['mort'], answers: f, chosen: ['refi'], intake: { credit: 'no' } })).s, 200);
  assert.equal((await send({ entry: 'focus', areas: ['mort'], answers: f, chosen: ['refi'], intake: { credit: 'no' }, email: 'x' })).j.error, 'bad_email');
  const pub = (await api('GET', '/content')).j; for (const w of ['"serves"', '"review":{', '"prep"', '"factLabel"', '"providerId"', 'example.test', '"removed"', 'להחלטתך']) assert.ok(!JSON.stringify(pub).includes(w), w);
  await sql("UPDATE settings SET value = 'false' WHERE key = 'public.family_enabled'");
  for (const p of ['/content', '/my', '/admin/cases']) assert.equal((await api('GET', p, null, ADMIN)).s, 404);
  await sql("UPDATE settings SET value = 'true' WHERE key = 'public.family_enabled'");
});
test('A13: a provider that is not open is not offered, its question is not asked, and the internal way is called internal', { skip }, async () => {
  await d.preset('waiting');
  const c = (await api('GET', '/content')).j.content, v = { available: Object.fromEntries(c.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])) }, shown = F.visible(c, { spouse: 'no', work: 'emp', home: 'rent' }, v);
  assert.ok(!shown.some((q) => q.id === 'rentaid')); assert.ok(!shown.find((q) => q.id === 'areas').options.some((o) => o.id === 'gov'));
  assert.ok(c.offers.every((o) => o.price === null)); assert.ok(c.offers.filter((o) => o.state !== 'open').every((o) => o.provider === null));
  assert.notEqual((await send({ answers: family('mixed'), chosen: ['22'] })).s, 200);
  await d.preset('today'); assert.ok((await api('GET', '/content')).j.content.offers.every((o) => o.state === 'off'));
  await d.preset('all'); await sql("UPDATE offer_settings SET route_state = 'internal' WHERE offer_key = '22'");
  const r = await send({ answers: family('kollel'), chosen: ['22'] }); assert.deepEqual([r.j.items[0].state, r.j.items[0].provider], ['internal', null]);
  assert.match(sink(r.b.email)[0].text, /עדיין לא הועברה/); assert.equal((await sql("SELECT count(*)::int n FROM case_outbox WHERE case_id = $1 AND kind = 'provider_referral'", [r.j.case]))[0].n, 0);
  await d.preset('all');
});
test('A14: one reminder after 24 hours without an update, never for a closed item, and no score', { skip }, async () => {
  await sql("UPDATE case_items SET status = 'cancelled' WHERE status NOT IN ('completed','cancelled','not_relevant')");
  const a = await send({ answers: family('owner'), chosen: ['10'] }), b = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'no' } }), run = async () => (await api('POST', '/admin/reminders', {}, ADMIN)).j;
  assert.equal((await run()).due, 0);
  const askal = await enter('provider', 'provider2@example.test'), ia = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [a.j.case]))[0].request_id), st = (x) => api('POST', '/provider/items/' + ia + '/status', x, askal);
  assert.equal((await st({ status: 'not_started' })).j.error, 'reason_required'); assert.equal((await st({ status: 'not_started', reason: 'עומס' })).j.error, 'start_required');
  assert.equal((await st({ status: 'not_started', reason: 'עומס', expected_start_on: '2099-01-01' })).s, 200);
  await sql("UPDATE case_outbox SET sent_at = sent_at - interval '25 hours'");
  assert.deepEqual(await run().then((r) => [r.due, r.sent]), [1, 1]); assert.equal((await run()).due, 0);   // only the one without an update, and only once
  assert.equal(sink('provider3@example.test').filter((m) => /תזכורת/.test(m.subject) && m.subject.includes('מס׳ ' + b.j.case + ' ')).length, 1);
  // while sending is closed a reminder is not used up; an action that is not a status counts as an update
  const c = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'no' } }), e = await send({ answers: family('owner'), chosen: ['23'], intake: { who: { 23: ['me'] } } });
  await sql("UPDATE case_outbox SET sent_at = sent_at - interval '25 hours' WHERE kind = 'provider_referral'"); await sql("UPDATE settings SET value = 'false' WHERE key = 'private.family_mail_enabled'");
  assert.deepEqual(await run().then((r) => [r.due, r.stopped]), [0, true]); await sql("UPDATE settings SET value = 'true' WHERE key = 'private.family_mail_enabled'");
  const agency = await enter('provider', 'provider5@example.test'), ie = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [e.j.case]))[0].request_id); await api('POST', '/provider/items/' + ie + '/authorization', { person: 'me', state: 'link_sent' }, agency);
  assert.deepEqual(await run().then((r) => [r.due, r.sent]), [1, 1]); assert.equal(sink('provider3@example.test').filter((m) => /תזכורת/.test(m.subject) && m.subject.includes('מס׳ ' + c.j.case + ' ')).length, 1); assert.equal(sink('provider5@example.test').filter((m) => /תזכורת/.test(m.subject)).length, 0);
  const home = (await api('GET', '/provider', null, askal)).j; assert.ok(!('score' in home.figures)); assert.equal(typeof home.figures.open, 'number');
});
test('the consent box is word for word the one that was approved, and the pages pass the request guard', () => {
  const fs = require('fs'), read = (f) => fs.readFileSync(require('path').join(__dirname, '..', 'kaspchem', 'assets', f), 'utf8'), approved = /function consentText\(\) \{ return '([^\n]+)'; \}/.exec(read('wizard.js'))[1];
  assert.ok(read('family.js').includes("var CONSENT = '" + approved + "';")); assert.ok(read('family.js').includes("SHOWN_CONSENT = '" + CONSENT + "'"));
});
test('nothing of this route can leave by a live mail connection from here', { skip }, () => { assert.ok(mailer.sinkMessages().every((m) => m.mode === 'sink' && /@example\.test$/.test(m.intended_to))); });

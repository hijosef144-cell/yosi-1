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
const named = (id) => d.content.providerLabels[id], full = (id) => d.demo.providers.find((p) => p.id === id).name;   // what a family reads, and the full name; both stay in the private folder
let n = 0;
function form(over) { n++; return Object.assign({ submission: crypto.randomUUID(), entry: 'family', name: 'משפחת דוגמה ' + n, phone: '052000' + String(1000 + n), email: 'family' + n + '@example.test', consent: true, consentVersion: CONSENT, intake: {} }, over); }
const marks = async () => Object.fromEntries((await api('GET', '/content')).j.content.offers.map((o) => [o.key, o.seen]));   // what the form said about every offer, as the page sends it back
const ID = { me: '000000018', husband: '000000018', wife: '000000026' }, ident = (...who) => who.map((p) => ({ person: p, id: ID[p], issued: '2020-05-04', born: '1985-03-02' })), WITH_ID = CONSENT + '+identity-3';
// the answers as the page would send them: a question of a service that is closed now (22, until its agreement) is not asked, so its answer is not sent
const live = async (a) => { const c = (await api('GET', '/content')).j.content; return a ? F.prune(c, a, { available: Object.fromEntries(c.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])) }) : a; };
const send = async (over) => { const b = form(Object.assign({ seen: await marks() }, over && over.identity && !over.consentVersion ? { consentVersion: WITH_ID } : {}, over)); if (!(over && over.raw)) b.answers = await live(b.answers); delete b.raw; const r = await api('POST', '/submit', b); return Object.assign(r, { b }); };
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
    while ((q = F.next(d.content, a, v)) && steps++ < 60) { assert.ok(q.options.length >= 2, q.id); const o = q.options[rnd(q.options.length)]; a[q.id] = q.type === 'count' ? F.countValue(q, { minor: rnd(4), adult: rnd(3) }) : q.multi ? [o.id] : o.id; a = F.prune(d.content, a, v); }
    assert.equal(F.next(d.content, a, v), null); assert.equal(F.validate(d.content, a, v), true);
    F.evaluate(d.content, a, v).offers.forEach((o) => assert.ok(v.available[o.key]));
  }
});
test('A01: each service goes to its own provider, and the neighbours of the field are not offered', { skip }, async () => {
  const offers = d.content.offers, of = (k) => offers.find((o) => o.key === k);
  assert.ok(!offers.some((o) => o.catalogIds.includes(4) || o.catalogIds.includes(21)));
  assert.deepEqual([of('8').providerId, of('23').providerId, of('refi').catalogIds], [2, 5, [19, 20]]);
  assert.ok(!of('14')); const fees = F.evaluate(d.content, family('mixed'), view()).offers.find((o) => o.key === '23'); assert.deepEqual(fees.subtypes.map((s) => s.id), ['fees']);   // the owners, 14.12: management fees too belong to the insurance agency
  const r = await send({ answers: family('mixed'), chosen: ['8', '9'] });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.ok(r.j.items.every((i) => i.provider === named(2)));
  assert.equal((await sql("SELECT count(*)::int n FROM case_outbox WHERE case_id = $1 AND kind = 'provider_referral'", [r.j.case]))[0].n, 1);
});
test('A02: financing alone is one request to its provider, with no service number, and its price is the approved words, not a number', { skip }, async () => {
  const a = family('owner'); Object.assign(a, { refi: 'no' });
  const r = await send({ answers: a, chosen: ['financing'], intake: { credit: 'no' } });
  assert.equal(r.s, 200); assert.equal(r.j.items.length, 1); assert.equal(r.j.items[0].provider, named(3));
  const [t] = await sql('SELECT tr.service_id, tr.professional_id, ci.price_shown FROM treatment_requests tr JOIN case_items ci ON ci.request_id = tr.id WHERE ci.case_id = $1', [r.j.case]);
  assert.deepEqual([t.service_id, Number(t.professional_id), t.price_shown.map((p) => p.kind)], [null, 3, ['quote']]); assert.ok(!/\d/.test(t.price_shown[0].main));
});
test('A03: the kind of income is judged per person', { skip }, async () => {
  const a = family('mixed'), up = F.evaluate(d.content, a, view()).offers, one = up.find((o) => o.key === '1'), five = up.find((o) => o.key === '5');
  // h3 (the owner, 15.12): an employee gets 1 also when self-employed too, and then 5 as well; per person, never per family
  assert.deepEqual(one.persons, ['me', 'sp']); assert.deepEqual(five.persons, ['sp']);
  const both = family('owner'); both.histMe = ['self'];
  const u2 = F.evaluate(d.content, both, view()).offers; assert.deepEqual(u2.find((o) => o.key === '1').persons, ['me', 'sp']); assert.deepEqual(u2.find((o) => o.key === '5').persons, ['me']);
  const chosen = [u2.find((o) => o.key === '5')]; assert.deepEqual(F.intake(d.content, both, chosen), []);   // nothing is asked after the choice any more: the accountant decides
  assert.deepEqual(F.items(d.content, both, chosen, {}).map((i) => [i.key, i.persons]), [['5', ['me']]]);
});
test('A04: identity details reach the assigned agency only, and a lead is full only when everyone signed', { skip }, async () => {
  const ID = '000000018', r = await send({ answers: family('owner'), chosen: ['23', '10'], identity: ident('husband') });
  assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.items.find((i) => i.identity).identity, 'missing');
  const [it] = await sql("SELECT request_id FROM case_items WHERE case_id = $1 AND offer_key = '23'", [r.j.case]), item = Number(it.request_id);
  for (const t of ['family_cases', 'case_items', 'case_item_events', 'case_outbox', 'treatment_requests', 'request_notes', 'audit_log', 'item_identity']) assert.ok(!JSON.stringify(await sql('SELECT * FROM ' + t)).includes(ID), t);
  assert.ok(!JSON.stringify(mailer.sinkMessages().filter((m) => m.intended_to !== 'provider5@example.test')).includes(ID), 'only the agency\'s own referral carries it (the owner, 18.12)');
  const agency = await enter('provider', 'provider5@example.test'), other = await enter('provider', 'provider2@example.test'), fam = await enter('family', r.b.email);
  assert.equal((await api('GET', '/provider/items/' + item, null, other)).s, 404); assert.equal((await api('GET', '/provider/items/' + item, null, fam)).s, 401);
  const views = async () => (await sql("SELECT count(*)::int n FROM case_item_events WHERE request_id = $1 AND kind = 'identity' AND body LIKE 'פרטי הזיהוי הוצגו%'", [item]))[0].n;
  const seen = await api('GET', '/provider/items/' + item, null, agency); assert.deepEqual(seen.j.identity.values.map((p) => [p.person, p.id, p.issued]), [['husband', ID, '2020-05-04']]);   // shown on opening (the owner, 15.12)
  assert.equal(await views(), 1, 'the opening is recorded as a view'); assert.equal((await sql('SELECT count(*)::int n FROM item_identity WHERE handed_over_at IS NOT NULL')).at(0).n, 0, 'a view is not a receipt in another system');
  await api('POST', '/my/link', { case: r.j.case, last4: r.b.phone.slice(-4) }, fam);
  const home = await api('GET', '/my', null, fam); assert.ok(!JSON.stringify(home.j).includes(ID)); const ins = home.j.items.find((i) => i.identity); assert.match(ins.identity.advice, /פרטי האישה/); assert.ok(ins.todo.some((t) => /Surense/.test(t)) && !ins.todo.includes('להשלים פרטי זיהוי'));   // one of the couple is enough; the other is recommended
  assert.equal((await api('POST', '/my/identity', { item, consent: 'identity-draft-1', persons: [{ person: 'wife', id: '123456789', issued: '2020-01-01', born: '1987-07-07' }] }, fam)).j.error, 'bad_identity');
  assert.equal((await api('POST', '/my/identity', { item, consent: 'identity-draft-1', persons: [{ person: 'wife', id: '000000026', issued: '2020-01-01', born: '1987-07-07' }] }, fam)).s, 200);
  const state = async () => (await api('GET', '/provider/items/' + item, null, agency)).j.identity;
  assert.equal((await state()).qualified, false);
  await api('POST', '/provider/items/' + item + '/authorization', { person: 'husband', state: 'signed' }, agency); assert.equal((await state()).qualified, false);
  await api('POST', '/provider/items/' + item + '/authorization', { person: 'wife', state: 'signed' }, agency); assert.equal((await state()).qualified, true);
  assert.deepEqual((await state()).values.map((p) => p.person), ['husband', 'wife']); assert.ok(await views() >= 2, 'every opening that shows them is recorded');
  for (const old of ['/identity', '/identity/done']) assert.equal((await api('POST', '/provider/items/' + item + old, {}, agency)).s, 404, 'the separate buttons are gone: ' + old);
  assert.equal((await sql('SELECT count(*)::int n FROM item_identity WHERE payload IS NOT NULL AND request_id = $1', [item]))[0].n, 2);
  assert.equal((await api('POST', '/admin/items/' + item + '/identity/erase', {})).s, 401); assert.equal((await api('POST', '/admin/items/' + item + '/identity/erase', {}, ADMIN)).s, 200);   // the family asked: an administrator erases, the journal keeps who and when
  assert.equal((await sql('SELECT count(*)::int n FROM item_identity WHERE payload IS NOT NULL AND request_id = $1', [item]))[0].n, 0); assert.equal((await api('POST', '/admin/items/' + item + '/identity/erase', {}, ADMIN)).s, 404);
  assert.ok(!JSON.stringify(await sql("SELECT detail FROM audit_log WHERE action = 'family.identity.erase'")).includes('0000000'));
  const late = await send({ answers: family('single'), chosen: ['23'], identity: ident('me') });   // not married: one person
  const li = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [late.j.case]))[0].request_id); await sql("UPDATE item_identity SET provided_at = now() - interval '400 days' WHERE request_id = $1", [li]); await api('GET', '/provider', null, agency);
  assert.notEqual((await sql('SELECT payload FROM item_identity WHERE request_id = $1', [li]))[0].payload, null);   // no deletion by age
  await api('POST', '/admin/items/' + li + '/identity/erase', {}, ADMIN); assert.deepEqual((await api('GET', '/provider/items/' + li, null, agency)).j.identity.values, []);
  await api('POST', '/provider/items/' + li + '/authorization', { person: 'me', state: 'signed' }, agency); assert.equal((await api('GET', '/provider/items/' + li, null, agency)).j.identity.qualified, false);   // signed, but the details were erased before anyone received them: not a full lead
  const lf = await enter('family', late.b.email); await api('POST', '/my/link', { case: late.j.case, last4: late.b.phone.slice(-4) }, lf); assert.equal((await api('POST', '/my/identity', { item: li, consent: 'identity-draft-1', persons: [{ person: 'me', id: ID, issued: '2020-05-04', born: '1985-03-02' }] }, lf)).s, 200);
  // the stand is the same as home (the owner, 15.12): identity details are given there too, and are required there too
  const st = await send({ answers: family('owner'), station: true, chosen: ['23'], identity: ident('husband', 'wife') }); assert.equal(st.s, 200); assert.equal(st.j.items[0].identity, 'provided');
  assert.equal((await sql('SELECT station FROM family_cases WHERE id = $1', [st.j.case]))[0].station, true);
  // who must give what: a couple at least one of the two, in full; anyone else one person; a family that did not choose this service nobody
  assert.equal((await send({ answers: family('owner'), chosen: ['23'] })).j.error, 'identity_required'); assert.equal((await send({ answers: family('single'), chosen: ['23'] })).j.error, 'identity_required');
  assert.equal((await send({ answers: family('owner'), chosen: ['23'], identity: [{ person: 'husband', id: ID, issued: '', born: '1985-03-02' }] })).j.error, 'bad_issue_date'); assert.equal((await send({ answers: family('owner'), chosen: ['23'], identity: [{ person: 'husband', id: ID, issued: '2020-05-04', born: '1899-12-31' }] })).j.error, 'bad_birth_date', 'a date of birth is checked too (17.12)'); assert.equal((await send({ answers: family('owner'), chosen: ['23'], identity: ident('me') })).j.error, 'bad_person');
  assert.equal((await send({ answers: family('owner'), chosen: ['10'], identity: ident('husband') })).j.error, 'identity_not_here'); assert.equal((await send({ answers: family('owner'), chosen: ['23'], identity: ident('husband', 'wife') })).j.items[0].identity, 'provided');
  assert.equal((await send({ answers: family('owner'), station: true, chosen: ['23'] })).j.error, 'identity_required');   // not put off to the personal area any more
  // one box: with identity details only the wording that names them is accepted, and without them only the general one
  assert.equal((await send({ answers: family('owner'), chosen: ['23'], identity: ident('husband'), consentVersion: CONSENT })).j.error, 'consent_outdated'); assert.equal((await send({ answers: family('owner'), chosen: ['10'], consentVersion: WITH_ID })).j.error, 'consent_outdated');
  assert.equal((await sql('SELECT consent_version FROM family_cases WHERE id = $1', [r.j.case]))[0].consent_version, WITH_ID);
});
test('A05 and A06: only two instructions exist, each for the right family, after the sending; the owner can write, change and empty them', { skip }, async () => {
  const mail = (r) => sink(r.b.email)[0].text, count = (t, w) => t.split(w).length - 1, plain = /להכין|CofaceBDI|Surense|אין לשלוח/;
  assert.deepEqual(Object.keys(d.content.prep).sort(), ['17', '18', '23', 'financing', 'refi']);
  const two = mail(await send({ answers: family('owner'), chosen: ['refi', 'financing'], intake: { credit: 'yes' } })); assert.equal(count(two, 'https://www.bdicoface.co.il/'), 1); assert.match(two, /בתשלום/); assert.match(two, /זה לא הדוח החינמי של בנק ישראל/); assert.match(two, /ישירות לנותן השירות. אין לשלוח אותם לכספכם או בתשובה למייל/); assert.ok(!/Surense/.test(two));
  for (const credit of ['no', 'unk']) assert.doesNotMatch(mail(await send({ answers: family('owner'), chosen: ['refi'], intake: { credit } })), plain);
  const ins = mail(await send({ answers: family('owner'), chosen: ['23'], identity: ident('husband') })); assert.match(ins, /Surense \(שורנס\)/); assert.match(ins, /אין לשלוח אותם לכספכם/); assert.ok(!/CofaceBDI/.test(ins)); assert.match(ins, /מומלץ להשלים.*פרטי האישה/);
  assert.doesNotMatch(mail(await send({ answers: family('kollel'), chosen: ['15', '10', '13', '1', '24'] })), plain);   // every other service: nothing to prepare (22 is closed until its agreement)
  assert.equal((await send({ answers: family('owner'), chosen: ['refi'] })).j.error, 'intake_missing');
  assert.ok(!/CofaceBDI|Surense/.test(JSON.stringify((await api('GET', '/content')).j)), 'nothing about documents is shown before the sending');
  const save = (key, b) => api('PUT', '/admin/offers/' + key, b, ADMIN), shown = async (key) => (await api('GET', '/admin/offers', null, ADMIN)).j.offers.find((o) => o.key === key).prep_text;
  assert.match(await shown('23'), /Surense/); assert.equal((await save('15', { route_state: 'open', prep_text: 'הנחיה לבדיקה', prep_url: 'http://x.test' })).j.error, 'bad_url');
  await save('15', { route_state: 'open', prep_text: 'הנחיה לבדיקה', prep_url: 'https://example.test/a' }); assert.match(mail(await send({ answers: family('kollel'), chosen: ['15'] })), /הנחיה לבדיקה[\s\S]*https:\/\/example\.test\/a/);
  await save('23', { route_state: 'open', prep_text: '' }); assert.equal(await shown('23'), null); assert.ok(!/Surense/.test(mail(await send({ answers: family('owner'), chosen: ['23'], identity: ident('wife') }))));
  await d.preset('all');
});
test('the adviser alone learns about returned payments, in his area and never by e-mail; "remind me another time" waits in a place of its own', { skip }, async () => {
  const froy = await enter('provider', 'provider3@example.test'), item = async (r) => Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1 ORDER BY request_id', [r.j.case]))[0].request_id);
  const r = await send({ answers: family('owner'), chosen: ['refi', '10'], intake: { credit: 'yes' } }); assert.match((await api('GET', '/provider/items/' + (await item(r)), null, froy)).j.item.returns, /חזרו תשלומים/);
  assert.ok(mailer.sinkMessages().filter((m) => /provider/.test(m.intended_to)).every((m) => !/חזרו תשלומים|החזרות/.test(m.text))); const provider2 = await enter('provider', 'provider2@example.test'); assert.ok(!JSON.stringify((await api('GET', '/provider', null, provider2)).j).includes('חזרו'));
  const later = await send({ answers: Object.assign(family('owner'), { refi: 'later' }), chosen: ['refi'], intake: { credit: 'no' } }), list = (await api('GET', '/provider', null, froy)).j.items.find((i) => i.case === later.j.case); assert.equal(list.later, true);
  assert.match(sink('provider3@example.test').filter((m) => m.subject.includes('מס׳ ' + later.j.case + ' '))[0].text, /תזכורת לפעם אחרת, לא עכשיו/);
  await sql("UPDATE case_outbox SET sent_at = sent_at - interval '25 hours' WHERE case_id = $1", [later.j.case]); await api('POST', '/admin/reminders', {}, ADMIN); assert.equal((await sql("SELECT count(*)::int n FROM case_outbox WHERE case_id = $1 AND kind = 'provider_reminder'", [later.j.case]))[0].n, 0);
});
test('children are counted, the sum decides nothing, and a crooked number is refused', { skip }, async () => {
  const q = d.content.questions.find((x) => x.id === 'kids'); assert.deepEqual(F.countValue(q, { minor: 3, adult: 2 }), ['yes', 'minor:3', 'adult:2']); assert.equal(F.say(q, ['yes', 'minor:3', 'adult:2']), '3 מתחת לגיל 18 · 2 מגיל 18 ומעלה'); assert.equal(F.say(q, F.countValue(q, {})), 'אין ילדים');
  for (const bad of ['yes', ['yes'], ['no', 'minor:3', 'adult:0'], ['yes', 'minor:99', 'adult:0'], ['yes', 'minor:3', 'adult:0', 'x:1'], ['yes', 'minor:03', 'adult:0']]) assert.equal(F.validate(d.content, Object.assign(family('owner'), { kids: bad }), view()), false, JSON.stringify(bad));
  const grown = F.prune(d.content, Object.assign(family('owner'), { kids: ['no', 'minor:0', 'adult:4'] }), view()); assert.ok(!('childsave' in grown));
  assert.deepEqual(d.content.questions.slice(0, 5).map((x) => x.id), ['spouse', 'work', 'histMe', 'spwork', 'histSp']);
});
test('the certificate: the areas alone, to the address of the case, once, and only for the window that sent it', { skip }, async () => {
  const r = await send({ answers: family('owner'), chosen: ['refi', '23'], intake: { credit: 'yes' }, identity: ident('husband') }), cert = () => sink(r.b.email).filter((m) => /התעודה/.test(m.subject)); assert.equal(cert().length, 0, 'never by itself');
  assert.equal((await api('POST', '/certificate', { submission: crypto.randomUUID() })).s, 404); assert.equal((await api('POST', '/certificate', { submission: 'x' })).s, 404); assert.equal((await api('POST', '/certificate', { submission: r.b.submission, email: 'other@example.test' })).s, 200);
  assert.equal((await api('POST', '/certificate', { submission: r.b.submission })).s, 200); assert.equal(cert().length, 1); assert.equal(sink('other@example.test').length, 0);
  const m = cert()[0], all = m.text + m.html; for (const t of ['וזאת לתעודה', 'התורה חסה על ממונם של ישראל', 'ארבעה תחומים', 'משכנתאות ומימון', 'ביטוחים ופנסיה', 'מיסוי ועסקים', 'חיסכון והשקעות', 'kaspchem.com', 'העבירו להם']) assert.ok(all.includes(t), t);
  for (const t of [r.b.name, r.b.phone, r.b.email, '000000018', '₪', String('מס׳ ' + r.j.case)].concat(d.demo.providers.map((p) => p.name), Object.values(d.content.providerLabels))) assert.ok(!all.includes(t), 'must not say: ' + t);
  // the real design in the body, and the same as a one-page A4 PDF
  const [pdf, pic] = m.attachments; assert.deepEqual([pdf.filename, pdf.type, pic.cid], ['תעודת כספכם.pdf', 'application/pdf', 'certificate@kaspchem']); assert.ok(m.html.includes('src="cid:certificate@kaspchem"'));
  const doc = Buffer.from(pdf.content, 'base64'), raw = doc.toString('latin1'); assert.ok(raw.startsWith('%PDF-1.5') && raw.trimEnd().endsWith('%%EOF')); assert.match(raw, /\/Count 1 /); assert.match(raw, /\/MediaBox \[0 0 595\.28 841\.89\]/); assert.match(raw, /\/URI \(https:\/\/kaspchem\.com\)/); assert.equal(Number(/startxref\n(\d+)/.exec(raw)[1]), raw.indexOf('xref\n0 8')); assert.ok(pdf.size + pic.size < 3e6, 'light enough for every mailbox');
  const PNG = require('../netlify/functions/_kaspchem/family/png'), make = require('../netlify/functions/_kaspchem/family/certificate').make, mods = d.content.modules.filter((x) => x.id !== 'profile' && !x.focus), one = PNG.decode(Buffer.from(pic.content, 'base64')); assert.deepEqual([one.w, one.h], [1240, 1754]);
  for (const list of [mods.slice(0, 1), [mods[3], mods[5]], mods]) assert.ok(make(list), 'every area of the questionnaire has its picture'); assert.equal(make([{ id: 'new', name: 'תחום חדש' }]), null, 'an unknown area: the simpler drawing');
  assert.ok(!/<script|data:image/.test(m.html)); const W = require('../kaspchem/assets/certificate.js'); assert.match(W.words([{}]).body, /נמצא עבורכם תחום אחד שבו/); assert.match(W.words(Array(7).fill({})).body, /שבעה תחומים שבהם/);
});
test('entering by a phone call: refused while nothing is connected; with the stand-in, the same limits and the other detail of the case', { skip }, async () => {
  const voice = require('../netlify/functions/_kaspchem/family/voice'), r = await send({ answers: family('owner'), chosen: ['10'] }), ask = (b) => api('POST', '/code', Object.assign({ role: 'family', way: 'voice', phone: r.b.phone }, b));
  voice.setSink(false); assert.equal((await api('GET', '/ways')).j.voice, false); assert.equal((await ask()).j.error, 'voice_not_ready'); voice.setSink(true); assert.equal((await api('GET', '/ways')).j.voice, true); assert.equal((await api('GET', '/ways')).j.demo, true, 'the local box: said to be a demonstration');
  await sql("UPDATE settings SET value = 'false' WHERE key = 'private.family_voice_enabled'"); assert.equal((await ask()).j.error, 'voice_not_ready'); await sql("UPDATE settings SET value = 'true' WHERE key = 'private.family_voice_enabled'");
  assert.equal((await ask({ role: 'provider' })).s, 400); assert.equal((await ask({ phone: '12' })).j.error, 'bad_phone'); const before = voice.calls().length, no = await ask({ phone: '0529999999' }); assert.equal(no.s, 200); assert.equal(voice.calls().length, before + 1, 'a new number may sign up by a call (the owner, H-5), with the same answer'); assert.equal(voice.calls()[voice.calls().length - 1].purpose, 'signup');
  const t = (await ask()).j, call = voice.calls()[voice.calls().length - 1]; assert.equal(call.to, r.b.phone); const code = /הוא ((?:\d, ){5}\d)\./.exec(call.text)[1].replace(/\D/g, ''); assert.equal(call.text.split(code.split('').join(', ')).length, 2, 'once in the template, digit by digit: the platform plays the whole template twice (the owner, b5, 16.12)');
  const into = await api('POST', '/enter', { role: 'family', way: 'voice', phone: r.b.phone, code, ticket: t.ticket }); assert.equal(into.s, 200); const me = { cookie: into.cookie }, home = (await api('GET', '/my', null, me)).j; assert.deepEqual([home.by, home.items.length, home.unlinked.map((c) => c.case)], ['phone', 0, [r.j.case]]);
  assert.equal((await api('POST', '/my/link', { case: r.j.case, email: 'wrong@example.test' }, me)).s, 400); assert.equal((await api('POST', '/my/link', { case: r.j.case, last4: r.b.phone.slice(-4) }, me)).s, 400); assert.equal((await api('POST', '/my/link', { case: r.j.case, email: r.b.email }, me)).s, 200); assert.equal((await api('GET', '/my', null, me)).j.items.length, 1);
});
test('a family reads professional names only, a provider its own; the mail to a provider says nothing about versions and consents', { skip }, async () => {
  const r = await send({ answers: family('owner'), chosen: ['refi', '23', '10', '1'], intake: { credit: 'no' }, identity: ident('husband') }), fam = await enter('family', r.b.email); await api('POST', '/my/link', { case: r.j.case, last4: r.b.phone.slice(-4) }, fam);
  const seen = [JSON.stringify(r.j), JSON.stringify((await api('GET', '/content')).j), JSON.stringify((await api('GET', '/my', null, fam)).j)].concat(sink(r.b.email).map((m) => m.text + m.html));
  for (const p of d.demo.providers) { for (const s of seen) assert.ok(!s.includes(p.name), p.name); } assert.ok(seen[0].includes(named(5)) && seen[2].includes(named(3)) && seen[3].includes(named(2)));
  const mail = sink('provider5@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' '))[0].text; assert.ok(mail.includes(full(5))); assert.doesNotMatch(mail, /נוסח הסכמה|הסכמה:|לא נמסרו בהודעה|multi-2026/);
  assert.equal((await sql('SELECT consent_version FROM family_cases WHERE id = $1', [r.j.case]))[0].consent_version, WITH_ID, 'kept with the case');
});
test('A07: an e-mail is required, nobody reads what is not theirs, and a number in an address opens nothing', { skip }, async () => {
  assert.equal((await send({ answers: family('owner'), chosen: ['10'], email: '' })).j.error, 'bad_email');
  const a = await send({ answers: family('owner'), chosen: ['10'] }), b = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'no' } });
  const id = async (r) => Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [r.j.case]))[0].request_id);
  const fa = await enter('family', a.b.email), provider2 = await enter('provider', 'provider2@example.test'), ib = await id(b), ia = await id(a);
  const own = (await api('GET', '/my', null, fa)).j; assert.deepEqual([own.unlinked, own.items.map((x) => x.id)], [[], [ia]]);   // the code proved the address: its requests are shown at once, and only they (the owner, 15.12: no last four digits)
  assert.equal((await api('POST', '/my/link', { case: b.j.case, last4: b.b.phone.slice(-4) }, fa)).s, 400); assert.deepEqual((await api('GET', '/my', null, fa)).j.items.map((x) => x.id), [ia]);
  assert.equal((await api('POST', '/my/help', { item: ib, text: 'שלום' }, fa)).s, 404);
  assert.equal((await api('GET', '/provider/items/' + ib, null, provider2)).s, 404); assert.equal((await api('POST', '/provider/items/' + ib + '/status', { status: 'received' }, provider2)).s, 404);
  assert.equal((await api('POST', '/provider/items/' + ia + '/status', { status: 'received', also: [ib] }, provider2)).s, 404);
  assert.equal((await sql('SELECT status FROM case_items WHERE request_id = $1', [ia]))[0].status, 'new');   // all of them, or none
  for (const p of ['/my', '/provider', '/provider/items/' + ia]) assert.equal((await api('GET', p)).s, 401);
  for (const p of ['/admin/cases', '/admin/offers', '/admin/providers', '/admin/cases/1']) { assert.equal((await api('GET', p)).s, 401); assert.equal((await api('GET', p, null, provider2)).s, 401); assert.equal((await api('GET', p, null, { 'x-test-user': 'other@example.test|admin' })).s, 403); }
  const unknown = await api('POST', '/code', { role: 'provider', email: 'stranger@example.test' }), known = await api('POST', '/code', { role: 'provider', email: 'provider1@example.test' });
  assert.deepEqual(Object.keys(unknown.j), Object.keys(known.j)); assert.equal(unknown.j.message, known.j.message); assert.equal(unknown.j.ticket.length, known.j.ticket.length); assert.equal(sink('stranger@example.test').length, 0);
  const real = /\d{6}/.exec(sink('provider1@example.test').pop().text)[0], tryIt = (ticket, code) => api('POST', '/enter', { role: 'provider', email: 'provider1@example.test', code, ticket });
  for (let i = 0; i < 6; i++) assert.equal((await tryIt(unknown.j.ticket, real)).s, 400);   // another window: neither enters nor uses up the tries
  assert.equal((await tryIt(known.j.ticket, real)).s, 200); assert.equal((await tryIt(known.j.ticket, real)).s, 400);   // once
  const dead = (await api('POST', '/code', { role: 'provider', email: 'provider1@example.test' })).j.ticket, code2 = /\d{6}/.exec(sink('provider1@example.test').pop().text)[0];
  for (let i = 0; i < 5; i++) await tryIt(dead, code2 === '000000' ? '000001' : '000000'); assert.equal((await tryIt(dead, code2)).s, 400);   // five tries and the code is dead
  const pid = (await api('GET', '/admin/providers', null, ADMIN)).j.providers.find((p) => p.id === 2).accounts[0].id;
  await api('POST', '/admin/providers/accounts/' + pid + '/revoke', {}, ADMIN); assert.equal((await api('GET', '/provider', null, provider2)).s, 401);
  await api('POST', '/admin/providers/invite', { professional_id: 2, email: 'provider2@example.test' }, ADMIN);
  assert.equal((await api('POST', '/admin/providers/invite', { professional_id: 3, email: 'provider2@example.test' }, ADMIN)).s, 409);
  assert.equal((await api('POST', '/submit', {}, { 'x-kaspchem': '' })).s, 403);
});
test('A08: one message per provider, one case for a repeated send, and one state everywhere', { skip }, async () => {
  const r = await send({ answers: family('kollel'), chosen: ['15', '10', '13', '1'] });
  assert.deepEqual((await sql("SELECT kind, count(*)::int n FROM case_outbox WHERE case_id = $1 GROUP BY kind ORDER BY kind", [r.j.case])), [{ kind: 'family_summary', n: 1 }, { kind: 'provider_referral', n: 2 }]);
  const mail = sink('provider2@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' ')); assert.equal(mail.length, 1); assert.match(mail[0].subject, /3 שירותים/);
  assert.ok(!mail[0].text.includes('החזר מס')); assert.equal(sink(r.b.email).length, 1);   // nothing about the other provider's service
  const before = mailer.sinkMessages().length, again = await api('POST', '/submit', r.b); assert.equal(again.j.case, r.j.case); assert.equal(again.j.repeat, true); assert.equal(mailer.sinkMessages().length, before);
  assert.equal((await api('POST', '/submit', Object.assign({}, r.b, { phone: '0521112222' }))).s, 409);
  // the same request again as a NEW submission (the owner, 2, 14 and t-1, 15-16.12): stored, every item held for an administrator, nothing to any provider; only the family's own summary goes out
  const dup = await api('POST', '/submit', Object.assign({}, r.b, { submission: crypto.randomUUID() })); assert.equal(dup.s, 200); assert.notEqual(dup.j.case, r.j.case); assert.equal(dup.j.duplicate, undefined);
  assert.equal((await sql("SELECT count(*)::int n FROM item_holds h JOIN case_items ci ON ci.request_id = h.request_id WHERE ci.case_id = $1 AND h.state = 'held'", [dup.j.case]))[0].n, 4);
  assert.equal((await sql("SELECT count(*)::int n FROM case_outbox WHERE case_id = $1 AND kind = 'provider_referral'", [dup.j.case]))[0].n, 0);
  assert.deepEqual(mailer.sinkMessages().slice(before).map((m) => m.intended_to), [r.b.email]);
  const provider2 = await enter('provider', 'provider2@example.test'), fam = await enter('family', r.b.email); await api('POST', '/my/link', { case: r.j.case, last4: r.b.phone.slice(-4) }, fam);
  const item = Number((await sql("SELECT request_id FROM case_items WHERE case_id = $1 AND offer_key = '15'", [r.j.case]))[0].request_id), st = (b) => api('POST', '/provider/items/' + item + '/status', b, provider2);
  assert.match((await api('GET', '/my', null, fam)).j.items.find((i) => i.id === item).label, /נשלחה/);
  assert.equal((await st({ status: 'completed' })).j.error, 'bad_step'); assert.equal((await st({ status: 'waiting_for_family' })).j.error, 'next_action_required');
  assert.equal((await st({ status: 'waiting_for_family', next_action: 'להעביר תלושים 123456789' })).j.error, 'no_numbers');
  assert.equal((await st({ status: 'waiting_for_family', next_action: 'להעביר לנותן השירות תלושי שכר', internal_note: 'הערה סודית' })).s, 200);
  const home = (await api('GET', '/my', null, fam)).j; assert.ok(home.items.find((i) => i.id === item).todo.includes('להעביר לנותן השירות תלושי שכר')); assert.ok(!JSON.stringify(home).includes('הערה סודית'));
  const adm = (await api('GET', '/admin/cases/' + r.j.case, null, ADMIN)).j; assert.equal(adm.items.find((i) => i.id === item).status, 'waiting_for_family'); assert.ok(JSON.stringify(adm).includes('הערה סודית'));
  assert.equal((await sql('SELECT status FROM treatment_requests WHERE id = $1', [item]))[0].status, 'awaiting_client');
  await assert.rejects(sql("UPDATE treatment_requests SET status = 'done' WHERE id = $1", [item]), /managed_in_case/);
  await api('POST', '/admin/items/' + item + '/note', { body: 'הערת ניהול' }, ADMIN); assert.ok(!JSON.stringify((await api('GET', '/provider/items/' + item, null, provider2)).j).includes('הערת ניהול'));
});
test('the answer to "send me a code" takes the same time for a known and an unknown address, however slow the mail is', { skip }, async () => {
  const { run } = require('../netlify/functions/_kaspchem/family/index.js'), real = mailer.send, later = []; process.env.KASPCHEM_CODE_ANSWER_MS = '150';
  mailer.send = async (...a) => { await new Promise((r) => setTimeout(r, 1200)); return real(...a); };
  const time = async (email) => { const t = Date.now(); await run(new Request(base + '/api/kaspchem/family/code', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1', host: 'localhost' }, body: JSON.stringify({ role: 'provider', email }) }), undefined, (w) => later.push(w)); return Date.now() - t; };
  try { const a = await time('provider4@example.test'), b = await time('nobody@example.test'); assert.ok(Math.abs(a - b) < 100 && a < 600, a + ' / ' + b); await Promise.all(later); assert.equal(sink('provider4@example.test').filter((m) => /קוד/.test(m.subject)).length, 1); }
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
  const r = await send({ answers: family('kollel'), chosen: ['10', '11'] }), ids = (await sql('SELECT request_id FROM case_items WHERE case_id = $1 ORDER BY request_id', [r.j.case])).map((x) => Number(x.request_id)), provider2 = await enter('provider', 'provider2@example.test');
  const st = (id, b) => api('POST', '/provider/items/' + id + '/status', b, provider2); assert.equal((await st(ids[0], { status: 'contacted', family_update: 'נפגשים ב־12-12-2026 או 3.1.2027' })).s, 200);
  assert.equal((await st(ids[0], { status: 'completed', also: [ids[1]] })).s, 409); assert.equal((await sql('SELECT status FROM case_items WHERE request_id = $1', [ids[0]]))[0].status, 'contacted');
  const odd = family('owner'); odd.constructor = 'x'; assert.equal((await send({ answers: odd, chosen: ['10'], raw: true })).s, 409);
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
test('A09: what was not collected is said to be missing, and nobody is asked "for whom"', { skip }, async () => {
  const a = family('single'), up = F.evaluate(d.content, a, view()).offers; assert.ok(up.some((o) => o.key === '12'));   // no children under 18, and still a way on
  assert.deepEqual(d.content.intake.map((q) => q.id), ['credit']); assert.deepEqual(F.intake(d.content, a, up.filter((o) => ['16', '23', '12'].includes(o.key))), []);
  const r = await send({ answers: a, chosen: ['12', '16'] }); const t = sink('provider2@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' '))[0].text;
  assert.match(t, /גיל הילד לא נאסף/); assert.ok(!/מספר ילדים/.test(t));
  assert.equal((await send({ answers: family('kollel'), chosen: ['15'] })).s, 200);
});
test('A10: facts are passed on only when the owner allowed them, and only about the right person', { skip }, async () => {
  const off = await send({ answers: family('kollel'), chosen: ['13'] }), find = (r) => sink('provider2@example.test').filter((m) => m.subject.includes('מס׳ ' + r.j.case + ' '))[0].text; assert.ok(!/מצב תעסוקתי/.test(find(off)));
  await sql("UPDATE offer_settings SET share_fields = '{work,spwork}' WHERE offer_key = '13'");
  assert.deepEqual((await api('GET', '/content')).j.content.offers.find((o) => o.key === '13').shares.length, 2);   // and the form says so
  const on = find(await send({ answers: family('kollel'), chosen: ['13'] })); assert.match(on, /מצב תעסוקתי \(בן\/בת הזוג\): שכיר/); assert.ok(!/אברך כולל/.test(on));
  await d.preset('all');
  for (const q of [...d.content.questions, ...d.content.intake]) assert.ok(q.review && q.review.serves, q.id + ' says what it serves');
});
test('A11: "none" stands alone and a changed answer leaves nothing behind it', { skip }, () => {
  const a = family('owner'); assert.equal(F.validate(d.content, Object.assign({}, a, { ins: ['pension', 'none'] }), view()), false);
  const b = F.prune(d.content, Object.assign({}, a, { home: 'rent' }), view()); for (const k of ['mortgage', 'refi', 'repair', 'debt']) assert.ok(!(k in b), k);
  const c = F.prune(d.content, Object.assign({}, a, { spouse: 'no' }), view()); assert.ok(!('spwork' in c) && !('refund' in c));   // "for both of us" no longer exists
  for (const q of d.content.questions) for (const o of q.options) assert.ok(!/דלג/.test(o.label) && !('checked' in o));
});
test('A12: two entrances (the quick one is off), one bank of facts and the same rules; the route is closed until it is opened', { skip }, async () => {
  const full = family('owner'), focus = { available: view().available, modules: ['mort'] };
  const f = F.prune(d.content, full, focus);
  assert.deepEqual(Object.keys(f).sort(), ['buy', 'debt', 'home', 'mortgage', 'refi', 'repair']);
  assert.equal((await send({ entry: 'quick', answers: full, chosen: ['refi'], intake: { credit: 'no' } })).j.error, 'bad_entry'); assert.deepEqual(Object.keys((await api('GET', '/content')).j.content.entries).sort(), ['family', 'focus']);
  assert.equal((await send({ entry: 'focus', areas: ['mort'], answers: f, chosen: ['refi'], intake: { credit: 'no' } })).s, 200);
  assert.equal((await send({ entry: 'focus', areas: ['mort'], answers: f, chosen: ['refi'], intake: { credit: 'no' }, email: 'x' })).j.error, 'bad_email');
  const pub = (await api('GET', '/content')).j; for (const w of ['"serves"', '"review":{', '"prep"', '"factLabel"', '"providerId"', 'example.test', '"removed"', 'להחלטתך']) assert.ok(!JSON.stringify(pub).includes(w), w);
  await sql("UPDATE settings SET value = 'false' WHERE key = 'public.family_enabled'");
  for (const p of ['/content', '/my', '/provider']) assert.equal((await api('GET', p, null, ADMIN)).s, 404);
  assert.equal((await api('GET', '/admin/prices', null, ADMIN)).s, 200); assert.equal((await api('GET', '/admin/prices')).s, 401);   // the owner prepares the prices while it is still closed
  await sql("UPDATE settings SET value = '\"admins\"' WHERE key = 'public.family_enabled'");   // the test window: a signed-in administrator only
  assert.equal((await api('GET', '/content')).s, 404); assert.equal((await api('POST', '/submit', form({ answers: {}, chosen: [] }))).s, 404); assert.equal((await api('GET', '/content', null, ADMIN)).s, 200); assert.equal((await api('GET', '/admin/prices', null, ADMIN)).s, 200);
  await sql("UPDATE settings SET value = 'false' WHERE key = 'public.family_enabled'");
  await sql("UPDATE settings SET key = 'x' WHERE key = 'public.family_enabled'"); assert.equal((await api('GET', '/admin/prices', null, ADMIN)).s, 404); await sql("UPDATE settings SET key = 'public.family_enabled' WHERE key = 'x'");
  await sql("UPDATE settings SET value = 'true' WHERE key = 'public.family_enabled'");
});
test('A13: a provider that is not open is not offered, its question is not asked, and the internal way is called internal', { skip }, async () => {
  await d.preset('waiting');
  const c = (await api('GET', '/content')).j.content, v = { available: Object.fromEntries(c.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])) }, shown = F.visible(c, { spouse: 'no', work: 'emp', home: 'rent' }, v);
  assert.ok(!shown.some((q) => q.id === 'rentaid')); assert.ok(!shown.find((q) => q.id === 'areas').options.some((o) => o.id === 'gov'));
  assert.ok(c.offers.every((o) => (o.state === 'open') === !!(o.price && o.price.length))); assert.ok(c.offers.filter((o) => o.state !== 'open').every((o) => o.provider === null));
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
  const provider2 = await enter('provider', 'provider2@example.test'), ia = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [a.j.case]))[0].request_id), st = (x) => api('POST', '/provider/items/' + ia + '/status', x, provider2);
  assert.equal((await st({ status: 'not_started' })).j.error, 'reason_required'); assert.equal((await st({ status: 'not_started', reason: 'עומס' })).j.error, 'start_required');
  assert.equal((await st({ status: 'not_started', reason: 'עומס', expected_start_on: '2099-01-01' })).s, 200);
  await sql("UPDATE case_outbox SET sent_at = sent_at - interval '25 hours'");
  assert.deepEqual(await run().then((r) => [r.due, r.sent]), [1, 1]); assert.equal((await run()).due, 0);   // only the one without an update, and only once
  assert.equal(sink('provider3@example.test').filter((m) => /תזכורת/.test(m.subject) && m.subject.includes('מס׳ ' + b.j.case + ' ')).length, 1);
  // while sending is closed a reminder is not used up; an action that is not a status counts as an update
  const c = await send({ answers: family('owner'), chosen: ['refi'], intake: { credit: 'no' } }), e = await send({ answers: family('owner'), chosen: ['23'], identity: ident('husband') });
  await sql("UPDATE case_outbox SET sent_at = sent_at - interval '25 hours' WHERE kind = 'provider_referral'"); await sql("UPDATE settings SET value = 'false' WHERE key = 'private.family_mail_enabled'");
  assert.deepEqual(await run().then((r) => [r.due, r.stopped]), [0, true]); await sql("UPDATE settings SET value = 'true' WHERE key = 'private.family_mail_enabled'");
  const agency = await enter('provider', 'provider5@example.test'), ie = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [e.j.case]))[0].request_id); await api('POST', '/provider/items/' + ie + '/authorization', { person: 'husband', state: 'link_sent' }, agency);
  assert.deepEqual(await run().then((r) => [r.due, r.sent]), [1, 1]); assert.equal(sink('provider3@example.test').filter((m) => /תזכורת/.test(m.subject) && m.subject.includes('מס׳ ' + c.j.case + ' ')).length, 1); assert.equal(sink('provider5@example.test').filter((m) => /תזכורת/.test(m.subject)).length, 0);
  const home = (await api('GET', '/provider', null, provider2)).j; assert.ok(!('score' in home.figures)); assert.equal(typeof home.figures.open, 'number');
});
test('a price in words: only what its row says, and nothing made up', () => {
  const T0 = require('../kaspchem/assets/price-text.js'); assert.equal(T0.line(T0.say({ model: 'percent_or', percent_low: 1, minimum_amount: 8000, basis_text: 'מהסכום' })), '1% מהסכום או 8,000 ₪, הגבוה מביניהם'); assert.equal(T0.line(T0.say({ model: 'free' })), 'בחינם'); assert.equal(T0.say({ model: 'percent_or', percent_low: 1 }), null);
  const T = require('../kaspchem/assets/price-text.js'), w = (p) => { const s = T.say(p); return s && T.line(s); };
  assert.equal(w({ model: 'fixed', price: 1234 }), '1,234 ₪'); assert.equal(w({ model: 'percent', percent_low: 7 }), '7%'); assert.equal(w({ model: 'percent', percent_low: 7, basis_text: 'מהסכום' }), '7% מהסכום');
  assert.equal(w({ model: 'percent_min', percent_low: 3, minimum_amount: 500, basis_text: 'מההחזר' }), '3% מההחזר, מינימום 500 ₪'); assert.equal(w({ model: 'percent_min', percent_low: 3, minimum_amount: 500 }), '3% או 500 ₪, הגבוה מביניהם');
  assert.equal(w({ model: 'range', percent_low: 3, percent_high: 4.5, terms_text: 'תנאי' }), '3%–4.5%. תנאי'); assert.equal(w({ model: 'quote', headline: 'לפי התיק' }), 'לפי התיק');
  for (const p of [null, {}, { model: 'fixed' }, { model: 'quote' }, { model: 'range', percent_low: 2 }, { model: 'x', price: 1 }]) assert.equal(T.say(p), null);
});
test('the price list: one source, changed by the owner, shown the same everywhere, and never in a request that was already sent', { skip }, async () => {
  await d.preset('all'); const list = async () => (await api('GET', '/admin/prices', null, ADMIN)).j.prices, at = async (k) => (await list()).find((p) => p.key === k), put = (k, b, h) => api('PUT', '/admin/prices/' + k, b, h || ADMIN);
  const was = await at('s10-p2'), all = await list(); assert.equal(all.filter((p) => p.service_id).length, 24);
  const content = JSON.stringify((await api('GET', '/content')).j); for (const w of ['commission', 'עמל', 'cost', 'open_question', 'ההסכם החתום']) assert.ok(!content.includes(w), w);
  const a = await send({ answers: family('owner'), chosen: ['10'] }), old = was.says.main; assert.equal(a.s, 200); assert.ok(sink(a.b.email)[0].text.includes(old)); assert.ok(sink('provider2@example.test').pop().text.includes(old)); assert.match(sink(a.b.email)[0].text, /הבדיקה וההדרכה של כספכם בחינם/);
  const before = await marks();
  for (const [b, e] of [[{ model: 'fixed', price: '' }, 'bad_number'], [{ model: 'fixed', price: -5 }, 'bad_number'], [{ model: 'range', percent_low: 5, percent_high: 4 }, 'bad_range'], [{ model: 'quote' }, 'headline_required'], [{ model: 'gift' }, 'bad_model']]) assert.equal((await put('s10-p2', b)).j.error, e);
  assert.equal((await put('s10-p2', { model: 'fixed', price: 1 }, {})).s, 401); assert.equal((await put('s99-p2', { model: 'fixed', price: 1 })).s, 404);
  assert.equal((await put('s10-p2', { model: 'fixed', price: '1,234', terms_text: 'תנאי חדש', shown: true })).s, 200);
  assert.equal((await send({ answers: family('owner'), chosen: ['10'], seen: before })).s, 409);   // the family confirmed another price
  const b = await send({ answers: family('owner'), chosen: ['10'] }); assert.equal(b.s, 200); assert.ok(sink(b.b.email)[0].text.includes('1,234 ₪. תנאי חדש'));
  const shown = async (c) => (await sql('SELECT price_shown FROM case_items WHERE case_id = $1', [c]))[0].price_shown[0].main; assert.deepEqual([await shown(a.j.case), await shown(b.j.case)], [old, '1,234 ₪']);
  const fam = await enter('family', a.b.email); await api('POST', '/my/link', { case: a.j.case, last4: a.b.phone.slice(-4) }, fam); assert.ok(JSON.stringify((await api('GET', '/my', null, fam)).j).includes(old));
  const [log] = await sql("SELECT detail FROM audit_log WHERE action = 'family.price.save' AND entity_id = 's10-p2' ORDER BY id DESC LIMIT 1"); assert.equal(log.detail.after.price, 1234);
  await put('s10-p2', { model: 'fixed', price: 1234, shown: false }); const c = (await api('GET', '/content')).j.content.offers.find((o) => o.key === '10'); assert.deepEqual([c.state, c.price], ['off', null]);   // without an approved price it is not offered
  await assert.rejects(() => sql("UPDATE price_list SET price = NULL WHERE item_key = 's10-p2'")); assert.ok(!(await sql("SELECT column_name FROM information_schema.columns WHERE table_name = 'price_list'")).some((c) => /commission|cost|market/.test(c.column_name)));
  await put('s10-p2', Object.assign({}, was.price, { shown: true, label: was.label, source: was.source })); assert.equal((await at('s10-p2')).says.main, old);
});
test('the consent box is word for word the one that was approved, and the pages pass the request guard', () => {
  const fs = require('fs'), read = (f) => fs.readFileSync(require('path').join(__dirname, '..', 'kaspchem', 'assets', f), 'utf8'), approved = /function consentText\(\) \{ return '([^\n]+)'; \}/.exec(read('wizard.js'))[1];
  assert.ok(read('family.js').includes("var CONSENT = '" + approved + "';")); assert.ok(read('family.js').includes("SHOWN_CONSENT = '" + CONSENT + "'"));
  assert.ok(read('family.js').includes("ID_CONSENT = SHOWN_CONSENT + '+identity-3'") && approved.includes('שהוצגו לי, בהתאם') && approved.includes('אנחנו לא שולחים מיילים שיווקיים כלל!'));   // the clause about identity details is added to the same sentence
});
test('nothing of this route can leave by a live mail connection from here', { skip }, () => { assert.ok(mailer.sinkMessages().every((m) => m.mode === 'sink' && /@example\.test$/.test(m.intended_to))); });
test('a request marked as test data (owner, 15.12.2026) is kept and shown with its mark, and counts nowhere: not in the figures, the revenues, the impact counter or a provider\'s performance', { skip }, async () => {
  const TM = require('../netlify/functions/_kaspchem/test-marks.js'), impact = require('../netlify/functions/_kaspchem/impact.js');
  const r = await send({ answers: family('owner'), chosen: ['10'] }); assert.equal(r.s, 200); const rid = Number((await sql('SELECT request_id FROM case_items WHERE case_id = $1', [r.j.case]))[0].request_id);
  const count = async () => (await sql('SELECT count(*)::int n FROM treatment_requests r WHERE ' + TM.NOT_TEST('r.id')))[0].n, before = await count();
  await sql("UPDATE case_items SET status = 'completed' WHERE request_id = $1", [rid]); assert.ok((await impact.loadDoneRequests()).some((x) => Number(x.id) === rid));
  const provider2 = await enter('provider', 'provider2@example.test'), done = async () => (await api('GET', '/provider', null, provider2)).j.figures.completed, d0 = await done();
  assert.equal((await api('POST', '/admin/cases/' + r.j.case + '/test', { test: true })).s, 401);
  assert.deepEqual((await api('POST', '/admin/cases/' + r.j.case + '/test', { test: true }, ADMIN)).j, { ok: true, test: true });
  assert.equal(await count(), before - 1, 'out of the figures'); assert.ok(!(await impact.loadDoneRequests()).some((x) => Number(x.id) === rid), 'out of the impact counter'); assert.equal(await done(), d0 - 1, 'out of the provider\'s figures');
  assert.equal((await api('GET', '/admin/cases/' + r.j.case, null, ADMIN)).j.case.test, true); assert.ok((await api('GET', '/admin/cases', null, ADMIN)).j.cases.find((c) => c.id === r.j.case).test, 'kept, with its mark');
  await api('POST', '/admin/cases/' + r.j.case + '/test', { test: false }, ADMIN); assert.equal(await count(), before, 'the mark can be taken off'); assert.equal(await done(), d0);
  assert.equal((await sql("SELECT count(*)::int n FROM audit_log WHERE action IN ('family.case.test', 'family.case.untest')"))[0].n, 2);
});

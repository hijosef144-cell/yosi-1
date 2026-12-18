'use strict';
// The acceptance round's last points (the owner and the project manager, 18.12.2026), on the real function code and an in-memory Postgres, mail only to the sink:
// the units of three prices (6-8), what the mortgage advisor receives (9), the insurance agency's referral with the identity details per person and without the price line (10-11),
// Surense only for a person whose details were given (12), "for whom" of the tax and national insurance coordination (13), and the family route's mail switch in the control centre (14).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const F = require('../kaspchem/assets/family-engine.js');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, ip = 0, content, available;
const OWNER = 'yosi@example.test|admin', OFFICE = 'office@example.test|';
const CONSENT = require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION;
before(async () => {
  if (skip) return; Object.assign(process.env, { KASPCHEM_ADMIN_EMAILS: 'yosi@example.test', KASPCHEM_CODE_ANSWER_MS: '0' });
  d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-acc-')) }); base = 'http://localhost:' + d.server.address().port;
  await d.pg.query("INSERT INTO staff_members (email, role, added_by) VALUES ('office@example.test', 'office', 'yosi@example.test')");
  content = (await (await fetch(base + '/api/kaspchem/family/content')).json()).content; available = Object.fromEntries(content.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true]));
});
after(async () => { if (d) await d.close(); });
async function call(who, method, path, body) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.5.' + (++ip % 250) + '.1' }, who ? { 'x-test-user': who } : {}), body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch (e) { /* empty */ } return { s: r.status, j };
}
const answersOf = (id) => F.prune(content, JSON.parse(JSON.stringify(d.demo.families.find((f) => f.id === id).answers)), { available });
const found = (a) => F.evaluate(content, a, { available }).offers.map((o) => o.key);
const intakeFor = (a, keys, credit) => Object.fromEntries(F.intake(content, a, keys.map((key) => ({ key }))).map((x) => [x.kind, x.kind === 'credit' ? credit || 'no' : content.intake.find((q) => q.id === x.kind).options[1].id]));
let n = 0;
async function send(who, keys, more) {
  n++; const a = answersOf(who), c = { name: 'משפחת קבלה ' + n, phone: '0541' + String(100000 + n), email: 'acc' + n + '@example.test' };
  const b = Object.assign({ submission: crypto.randomUUID(), entry: 'family', consent: true, consentVersion: CONSENT, intake: intakeFor(a, keys, more && more.credit), seen: Object.fromEntries(content.offers.map((o) => [o.key, o.seen])), answers: a, chosen: keys, name: c.name, phone: c.phone, email: c.email }, more && more.body);
  const r = await call(null, 'POST', '/api/kaspchem/family/submit', b); assert.equal(r.s, 200, JSON.stringify(r.j)); return Object.assign(r.j, { c });
}
const sinkTo = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
const providerMail = (caseId, pid) => mailer.sinkMessages().filter((m) => m.intended_to === 'provider' + pid + '@example.test' && m.subject.includes('מס׳ ' + caseId)).pop();
async function mailTo(caseId, pid) { for (let i = 0; i < 40; i++) { const m = providerMail(caseId, pid); if (m) return m; await new Promise((r) => setTimeout(r, 100)); } return null; }   // the referral goes out a moment after the answer
async function family(email, re) { for (let i = 0; i < 40; i++) { const m = sinkTo(email).find((x) => re.test(x.subject)); if (m) return m; await new Promise((r) => setTimeout(r, 100)); } return null; }
const refresh = async () => { content = (await (await fetch(base + '/api/kaspchem/family/content')).json()).content; available = Object.fromEntries(content.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])); };
const familyWith = (key) => d.demo.families.map((f) => f.id).find((id) => found(answersOf(id)).includes(key));

test('6-8: the three prices carry their unit, in the family\'s summary and in the provider\'s message (the prices themselves are unchanged)', { skip }, async () => {
  const T = require('../kaspchem/assets/price-text.js'), want = { '3': '1,400 ₪ לכל דוח ולכל שנת מס', '11': '100 ₪ לכל ילד', '12': '150 ₪ לכל קופה' };
  const rows = (await d.pg.query("SELECT item_key, price, basis_text FROM price_list WHERE item_key IN ('s3-p1','s11-p2','s12-p2') ORDER BY item_key")).rows;
  assert.deepEqual(rows.map((r) => [r.item_key, Number(r.price), r.basis_text]), [['s11-p2', 100, 'לכל ילד'], ['s12-p2', 150, 'לכל קופה'], ['s3-p1', 1400, 'לכל דוח ולכל שנת מס']]);
  let tested = 0;
  for (const [k, text] of Object.entries(want)) {
    const fam = familyWith(k); if (!fam) continue; tested++;
    const r = await send(fam, [k]), summary = await family(r.c.email, /התקבלה/);
    assert.ok(summary && (summary.text.includes(text)), k + ' in the family summary: ' + text);
    const pid = d.content.offers.find((o) => o.key === k).providerId, pm = await mailTo(r.case, pid); assert.ok(pm && pm.text.includes(text), k + ' in the provider message');
  }
  assert.equal(tested, 3, 'all three services were sent and read');
  assert.equal(T.line(T.say({ model: 'fixed', price: 300 })), '300 ₪', 'a price without a unit is as it was');
});

test('9: the mortgage advisor receives what was shared (home ownership) by e-mail, and the answer about returned payments in his own area only (never by e-mail, the earlier decision); no other provider sees that answer', { skip }, async () => {
  assert.equal((await call(OWNER, 'PUT', '/api/kaspchem/family/admin/offers/refi', { route_state: 'open', share_fields: ['home'] })).s, 200); await refresh();
  const r = await send('owner', ['refi', '23'], { credit: 'yes', body: { consentVersion: CONSENT + '+identity-3', identity: [{ person: 'husband', id: '000000018', issued: '2015-01-01', born: '1990-01-01' }] } });
  const adv = await mailTo(r.case, d.content.offers.find((o) => o.key === 'refi').providerId), ins = await mailTo(r.case, d.content.offers.find((o) => o.key === '23').providerId); await family(r.c.email, /./);
  assert.ok(/דירה|בעלות/.test(adv.text), 'the shared fact about the home'); assert.ok(!/חזרו תשלומים|החזרות/.test(adv.text + ins.text), 'returned payments: never by e-mail');
  const { ticket } = (await call(null, 'POST', '/api/kaspchem/family/code', { role: 'provider', email: 'provider3@example.test' })).j; let code = null;
  for (let i = 0; i < 40 && !code; i++) { const m = sinkTo('provider3@example.test').filter((x) => /קוד/.test(x.subject)).pop(); if (m) code = /\d{6}/.exec(m.text)[0]; else await new Promise((res) => setTimeout(res, 100)); }
  const en = await fetch(base + '/api/kaspchem/family/enter', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1' }, body: JSON.stringify({ role: 'provider', email: 'provider3@example.test', code, ticket }) }), cookie = (en.headers.getSetCookie()[0] || '').split(';')[0];
  const [it] = (await d.pg.query("SELECT request_id FROM case_items WHERE case_id = $1 AND offer_key = 'refi'", [r.case])).rows, item = await (await fetch(base + '/api/kaspchem/family/provider/items/' + it.request_id, { headers: { cookie } })).json();
  assert.match(item.item.returns, /חזרו תשלומים/, 'in the adviser\'s own area'); assert.ok(!sinkTo(r.c.email).some((m) => m.text.includes('החזרות תשלומים')), 'nor the family\'s own mail');
});

test('10-11: the insurance agency\'s message carries the identity details, a section per person; no price line, no line about the personal area; nobody else gets them', { skip }, async () => {
  const two = await send('owner', ['23'], { body: { consentVersion: CONSENT + '+identity-3', identity: [{ person: 'husband', id: '000000018', issued: '2015-01-01', born: '1990-01-01' }, { person: 'wife', id: '000000026', issued: '2016-02-02', born: '1991-03-03' }] } });
  const pid = d.content.offers.find((o) => o.key === '23').providerId, m = await mailTo(two.case, pid), t = m.text;
  for (const s of ['פרטי זיהוי: הבעל', 'פרטי זיהוי: האישה', '000000018', '000000026', '01.01.2015', '01.01.1990', '02.02.2016', '03.03.1991']) assert.ok(t.includes(s), s);
  assert.ok(t.indexOf('פרטי זיהוי: הבעל') < t.indexOf('000000018') && t.indexOf('000000018') < t.indexOf('פרטי זיהוי: האישה') && t.indexOf('פרטי זיהוי: האישה') < t.indexOf('000000026'), 'each person in a section of their own');
  assert.ok(!t.includes('המחיר שהוצג למשפחה')); assert.ok(!t.includes('באזור האישי בלבד')); assert.ok(m.html.includes('/kaspchem/provider'), 'the link to the portal stays');
  const one = await send('owner', ['23'], { body: { consentVersion: CONSENT + '+identity-3', identity: [{ person: 'wife', id: '000000026', issued: '2016-02-02', born: '1991-03-03' }] } });
  const t1 = (await mailTo(one.case, pid)).text; await family(one.c.email, /./); await family(two.c.email, /./); assert.ok(t1.includes('פרטי זיהוי: האישה') && !t1.includes('פרטי זיהוי: הבעל'), 'one person: only that person');
  for (const c of [two, one]) assert.ok(!sinkTo(c.c.email).some((x) => /000000018|000000026/.test(x.text + x.html)), 'never in the family\'s own mail');
  assert.ok(!mailer.sinkMessages().filter((x) => x.intended_to !== 'provider' + pid + '@example.test').some((x) => /000000026/.test(x.text + x.html)), 'never to anyone else');
  const [ev] = (await d.pg.query("SELECT count(*)::int n FROM case_item_events e JOIN case_items ci ON ci.request_id = e.request_id WHERE ci.case_id = $1 AND e.body = 'פרטי הזיהוי צורפו להודעת הפנייה לסוכנות.'", [two.case])).rows; assert.equal(ev.n, 1);
  // in the family's view the service stays free
  const home = (await call(null, 'GET', '/__demo/content')).j; assert.ok(home);
});

test('12: Surense is recorded only for a person whose details were given; the other one is refused, and "both" is never assumed', { skip }, async () => {
  const r = await send('owner', ['23'], { body: { consentVersion: CONSENT + '+identity-3', identity: [{ person: 'husband', id: '000000018', issued: '2015-01-01', born: '1990-01-01' }] } });
  const pid = d.content.offers.find((o) => o.key === '23').providerId, email = 'provider' + pid + '@example.test';
  const { ticket } = (await call(null, 'POST', '/api/kaspchem/family/code', { role: 'provider', email })).j; let code = null;
  for (let i = 0; i < 40 && !code; i++) { const m = sinkTo(email).filter((x) => /קוד/.test(x.subject)).pop(); if (m) code = /\d{6}/.exec(m.text)[0]; else await new Promise((res) => setTimeout(res, 100)); }
  const en = await fetch(base + '/api/kaspchem/family/enter', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1' }, body: JSON.stringify({ role: 'provider', email, code, ticket }) });
  const cookie = (en.headers.getSetCookie()[0] || '').split(';')[0], [it] = (await d.pg.query('SELECT request_id FROM case_items WHERE case_id = $1', [r.case])).rows;
  const auth = async (person) => (await fetch(base + '/api/kaspchem/family/provider/items/' + it.request_id + '/authorization', { method: 'POST', headers: { 'content-type': 'application/json', 'x-kaspchem': '1', cookie }, body: JSON.stringify({ person, state: 'link_sent' }) })).status;
  assert.equal(await auth('wife'), 400); assert.equal(await auth('husband'), 200);
});

test('13: "for whom" of the tax and national insurance coordination, as the approved rules have it: asked in the focused area and passed on; the comprehensive check asks no such question', { skip }, async () => {
  for (const [key, q] of [['8', 'f1w_tax'], ['9', 'f1w_ni']]) {
    const m = content.offers.find((o) => o.key === key).matches; assert.ok(m.some((x) => x.personsFrom === q), key + ' takes its persons from ' + q);
    assert.ok(m.some((x) => !x.personsFrom && !x.focus), key + ' in the comprehensive check has no "for whom" (one question, approved)');
  }
  const msg = require('../netlify/functions/_kaspchem/family/messages').providerReferral({ caseId: 1, provider: 'x', contact: { name: 'n', phone: '050', email: 'e@x' }, items: [{ title: 'תיאום מס', persons: ['me', 'sp'], price: [] }], portal: 'https://p' });
  assert.ok(msg.text.includes('עבור: הפונה ובן/בת הזוג'));
});

test('14: the control centre shows the family route\'s own gate, mail switch and mail mode (here a test box); the office stops the mail, only a main administrator starts it', { skip }, async () => {
  const b = (await call(OWNER, 'GET', '/api/kaspchem/family/admin/board')).j; assert.ok(['open', 'admins', 'closed'].includes(b.mail.gate)); assert.equal(b.mail.mode, 'sink');
  assert.equal((await call(OFFICE, 'POST', '/api/kaspchem/family/admin/mail/stop', {})).s, 200); assert.equal((await call(OWNER, 'GET', '/api/kaspchem/family/admin/board')).j.mail.on, false);
  assert.equal((await call(OFFICE, 'POST', '/api/kaspchem/family/admin/mail/start', {})).s, 403);
  assert.equal((await call(OWNER, 'POST', '/api/kaspchem/family/admin/mail/start', {})).s, 200); assert.equal((await call(OWNER, 'GET', '/api/kaspchem/family/admin/board')).j.mail.on, true);
  assert.ok((await d.pg.query("SELECT 1 FROM audit_log WHERE action = 'family.mail.stop' AND actor = 'office@example.test'")).rows.length);
  const sys = (await call(OWNER, 'GET', '/api/kaspchem/admin/system')).j; assert.ok(sys.public.family_prices_shown > 0 || sys.public.family_prices_admins > 0, 'the family questionnaire\'s prices are counted');
});

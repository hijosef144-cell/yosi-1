'use strict';
// "Send me the results only" (s-9, s-9a, s-10, s-11): a code of its own purpose proves the address; the mail holds areas and services, preliminary, no price, provider or answer; nothing else happens:
// no case, no item, no account, no draft touched; a signed-in family needs no code and keeps its draft. In-memory Postgres, mail to the sink only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const F = require('../kaspchem/assets/family-engine.js');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, ip = 0;
before(async () => { if (skip) return; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-res-')) }); base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); });
async function call(method, path, body, headers) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.4.0.' + (++ip % 250) }, headers), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json(), cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
}
const api = (m, p, b, h) => call(m, '/api/kaspchem/family' + p, b, h);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const sinkTo = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
const counts = async () => JSON.stringify(await sql('SELECT (SELECT count(*) FROM family_cases) c, (SELECT count(*) FROM case_items) i, (SELECT count(*) FROM case_outbox) o, (SELECT count(*) FROM portal_accounts) a'));
async function answers(who) { const c = (await api('GET', '/content')).j.content; return F.prune(c, JSON.parse(JSON.stringify(d.demo.families.find((f) => f.id === who).answers)), { available: Object.fromEntries(c.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])) }); }
async function codeFor(email, purpose) { const asked = await api('POST', '/code', { role: 'family', email, purpose }); assert.equal(asked.s, 200); return { ticket: asked.j.ticket, code: /\d{6}/.exec(sinkTo(email).pop().text)[0] }; }

test('not signed in: a results code proves the address; the summary arrives; no case, item, message, account or draft is made', { skip }, async () => {
  const email = 'results-' + crypto.randomUUID().slice(0, 8) + '@example.test', a = await answers('mixed'), was = await counts();
  assert.equal((await api('POST', '/results', { entry: 'family', answers: a, off: [], email, ticket: 'x', code: '123456' })).s, 400, 'no proved address, nothing is sent');
  const { ticket, code } = await codeFor(email, 'results'); assert.match(sinkTo(email).pop().subject, /קוד לאימות הכתובת/);
  const r = await api('POST', '/results', { entry: 'family', answers: a, off: ['17'], email, ticket, code }); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.sent, true); assert.equal(r.j.signedIn, false);
  const m = sinkTo(email).pop(); assert.match(m.subject, /סיכום הבדיקה שלכם/); assert.match(m.text, /בדיקה ראשונית/); assert.match(m.text, /לא נשלחה פנייה לאף נותן שירות/); assert.match(m.text, /כספכם — אל תוותרו על שלכם/);
  const c = (await api('GET', '/content')).j.content; for (const o of c.offers) { if (o.provider) assert.ok(!m.text.includes(o.provider), 'no provider name'); }
  assert.ok(!/₪/.test(m.text), 'no price'); assert.ok(!m.text.includes(c.offers.find((o) => o.key === '17').title), 'a service taken out is not in the summary');
  // the summary PDF (s-9a): attached, a real PDF, and nothing in it but areas, services and the fixed words (it is a picture: its words are checked in tests/family-results-pdf.test.js)
  const pdf = (m.attachments || []).find((x) => x.type === 'application/pdf'); assert.ok(pdf, 'the PDF is attached'); assert.match(pdf.filename, /סיכום הבדיקה/);
  const bytes = Buffer.from(pdf.content, 'base64'); assert.equal(bytes.subarray(0, 5).toString(), '%PDF-'); assert.ok(!bytes.toString('latin1').includes(email), 'the address is not in the PDF');
  assert.match(m.text, / – /, 'the body has the same lines about the services');
  assert.ok(!/השאלון שלכם שמור/.test(m.text), 'not signed in and nothing saved: the usual words');
  assert.equal(await counts(), was, 'nothing else was made');
  assert.equal((await api('POST', '/results', { entry: 'family', answers: a, off: [], email, ticket, code })).s, 400, 'the code works once');
  assert.equal((await sql("SELECT count(*)::int n FROM result_mails WHERE state = 'sent'"))[0].n >= 1, true);
});

test('a results code never signs in, and a sign-in code never sends results', { skip }, async () => {
  const email = 'purpose-' + crypto.randomUUID().slice(0, 8) + '@example.test', a = await answers('single');
  const r1 = await codeFor(email, 'results'); assert.equal((await api('POST', '/enter', { role: 'family', email, code: r1.code, ticket: r1.ticket })).s, 400);
  const r2 = await codeFor(email, undefined); assert.equal((await api('POST', '/results', { entry: 'family', answers: a, off: [], email, ticket: r2.ticket, code: r2.code })).s, 400);
  assert.equal((await api('POST', '/code', { role: 'provider', email, purpose: 'results' })).s, 400);
});

test('signed in: no code, to the address of the account, and the saved questionnaire stays (s-11)', { skip }, async () => {
  const email = 'results-signed@example.test', s = await codeFor(email, undefined), r = await api('POST', '/enter', { role: 'family', email, code: s.code, ticket: s.ticket }), cookie = r.cookie, a = await answers('single');
  const draft = (await api('POST', '/my/drafts', { entry: 'family', answers: a, off: [], intake: {}, stage: 'form', step: 0, contentVersion: (await api('GET', '/content')).j.content.version }, { cookie })).j.draft;
  const out = await api('POST', '/results', { entry: 'family', answers: a, off: [] }, { cookie }); assert.equal(out.s, 200, JSON.stringify(out.j)); assert.equal(out.j.signedIn, true); assert.equal(out.j.to, email);
  assert.equal((await sql('SELECT status FROM family_drafts WHERE id = $1', [draft.id]))[0].status, 'open');
  // the owner, 17.12: a family with a saved questionnaire is never told to start over, in the mail or in the PDF
  const m = sinkTo(email).pop(); assert.match(m.text, /השאלון שלכם שמור באזור האישי/); assert.match(m.text, /\/kaspchem\/my/); assert.ok(!/בצעו את הבדיקה מחדש/.test(m.text));
  const pdf = Buffer.from(m.attachments.find((x) => x.type === 'application/pdf').content, 'base64').toString('latin1'); assert.match(pdf, /\/URI \(https?:\/\/[^)]*\/kaspchem\/my\)/);
});

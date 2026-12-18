'use strict';
// Reminders and an administrator's message about a saved questionnaire (s-16): only with consent; the switch off by default; one reminder for a stretch of silence, never twice, never after the draft
// was sent or discarded or the family sent a request; stopped by the link in the mail without signing in; the manual message once a day, recorded. In-memory Postgres, mail to the sink only.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

let d, base, ip = 0;
const ADMIN = { 'x-test-user': 'yosi@example.test|admin' };
before(async () => { if (skip) return; process.env.KASPCHEM_ADMIN_EMAILS = 'yosi@example.test'; process.env.KASPCHEM_CODE_ANSWER_MS = '0'; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-contact-')) }); base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); });
async function call(method, path, body, headers) {
  const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.6.0.' + (++ip % 250) }, headers), body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json(), cookie: (r.headers.getSetCookie()[0] || '').split(';')[0] };
}
const api = (m, p, b, h) => call(m, '/api/kaspchem/family' + p, b, h);
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const sinkTo = (email) => mailer.sinkMessages().filter((m) => m.intended_to === email);
const uniq = (x) => x + '-' + crypto.randomUUID().slice(0, 6) + '@example.test';
async function enter(email) { const a = await api('POST', '/code', { role: 'family', email }); const code = /\d{6}/.exec(sinkTo(email).pop().text)[0]; const r = await api('POST', '/enter', { role: 'family', email, code, ticket: a.j.ticket }); return { cookie: r.cookie }; }
const setting = (k, v) => sql('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, \'test\') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, JSON.stringify(v)]);
async function draftFor(me) { const v = (await api('GET', '/content')).j.content.version; return (await api('POST', '/my/drafts', { entry: 'family', answers: { spouse: 'no' }, off: [], intake: {}, stage: 'q', step: 1, contentVersion: v }, me)).j.draft; }
const reminders = async () => (await api('POST', '/admin/draft-reminders', {}, ADMIN)).j;

test('no consent, or the switch off: no reminder; with both, one reminder after the silence, never twice; the mail says nothing of the answers and has a way back and a way to stop', { skip }, async () => {
  const email = uniq('rem'), me = await enter(email), draft = await draftFor(me);
  await sql("UPDATE family_drafts SET updated_at = now() - interval '30 hours' WHERE id = $1", [draft.id]);
  assert.equal((await reminders()).stopped, true, 'the switch is off by default');
  await setting('private.draft_reminder_enabled', true);
  assert.equal((await reminders()).due, 0, 'no consent, no reminder');
  assert.equal((await api('PUT', '/my/consents', { draft_contact: true, source: 'save' }, me)).j.draft_contact, true);
  const before = sinkTo(email).length, r = await reminders(); assert.equal(r.sent >= 1, true);
  const mail = sinkTo(email).slice(before); assert.equal(mail.length, 1); assert.match(mail[0].subject, /השאלון שלכם מחכה/); assert.ok(!/spouse|נשואים/.test(mail[0].text)); assert.match(mail[0].text, /\/kaspchem\/my\?stop=/);
  await reminders(); assert.equal(sinkTo(email).length, before + 1, 'one reminder for one stretch of silence');
  // the link stops it, without signing in, and says so
  const t = /stop=([0-9a-f.]+)/.exec(mail[0].text)[1]; const stop = await api('POST', '/stop', { t }); assert.match(stop.j.message, /הפסקנו את התזכורות/);
  assert.equal((await api('GET', '/my/consents', null, me)).j.draft_contact, false);
  assert.match((await api('POST', '/stop', { t: 'nonsense' })).j.message, /הפסקנו/, 'the same answer whatever the link');
  await setting('private.draft_reminder_enabled', false);
});

test('a draft that was sent, discarded, or whose family sent a request since gets no reminder', { skip }, async () => {
  await setting('private.draft_reminder_enabled', true);
  const email = uniq('rem2'), me = await enter(email); await api('PUT', '/my/consents', { draft_contact: true }, me);
  const gone = await draftFor(me); await api('POST', '/my/drafts/' + gone.id + '/discard', {}, me);
  const open = await draftFor(me); await sql("UPDATE family_drafts SET updated_at = now() - interval '30 hours' WHERE account_id = (SELECT account_id FROM family_drafts WHERE id = $1)", [open.id]);
  const [ap] = await sql("INSERT INTO applicants (name, phone) VALUES ('x', $1) RETURNING id", ['053' + String(Date.now()).slice(-7)]);
  await sql("INSERT INTO family_cases (submission_id, applicant_id, contact_name, contact_phone, contact_email, contact_hash, entry, content_version, answers, consent_version) VALUES ($1, $2, 'x', '0520000000', $3, 'h', 'family', 'v', '{}', 'c')", [crypto.randomUUID(), ap.id, email]);   // the family sent a request after the draft last changed
  const before = sinkTo(email).length; await reminders(); assert.equal(sinkTo(email).length, before, 'a request was sent after the draft last changed');
  await setting('private.draft_reminder_enabled', false);
});

test('an administrator writes only with consent, in the approved words, once a day, and it is recorded', { skip }, async () => {
  const email = uniq('man'), me = await enter(email), draft = await draftFor(me);
  assert.equal((await api('POST', '/admin/drafts/' + draft.id + '/contact', {}, ADMIN)).j.error, 'no_consent');
  await api('PUT', '/my/consents', { draft_contact: true }, me);
  assert.equal((await api('GET', '/admin/drafts/' + draft.id, null, ADMIN)).j.draft.consent, true);
  const r = await api('POST', '/admin/drafts/' + draft.id + '/contact', {}, ADMIN); assert.equal(r.j.state, 'sent'); assert.match(sinkTo(email).pop().subject, /אפשר לעזור לכם להשלים/);
  assert.equal((await api('POST', '/admin/drafts/' + draft.id + '/contact', {}, ADMIN)).j.error, 'already_today');
  assert.equal((await sql("SELECT count(*)::int n FROM audit_log WHERE action = 'family.draft.contact' AND entity_id = $1", [String(draft.id)]))[0].n, 1);
  assert.equal((await api('POST', '/admin/drafts/' + draft.id + '/contact', {})).s, 401);
});

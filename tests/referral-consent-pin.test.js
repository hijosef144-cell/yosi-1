'use strict';
// The wording of the transfer consent (what a family agrees to when it sends the form on the automatic route) is a legal text: it is pinned here together with its version label.
// Change a word on purpose and this test fails until the version in netlify/functions/_kaspchem/referral.js (CONSENT_VERSION) and the pin below are changed in the same reviewed commit,
// so that every referral records exactly the wording the family saw. The wording itself still waits for the lawyer's approval before the public route is switched on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const referral = require('../netlify/functions/_kaspchem/referral');

const WORDING = fs.readFileSync(path.join(__dirname, '..', 'kaspchem', 'assets', 'wizard.js'), 'utf8').replace(/\r\n/g, '\n');
const a = WORDING.indexOf('/* CONSENT-TRANSFER-BEGIN'), b = WORDING.indexOf('/* CONSENT-TRANSFER-END */');
const block = WORDING.slice(a, b + '/* CONSENT-TRANSFER-END */'.length);
const PINNED = { version: 'transfer-2026-12-v2', sha256_16: 'baebb608d2da2d52' };   // v2 (3.12, the short form): a draft for the lawyer, like v1 before it; v1 is in git history (ee29959) and in legal file 15

test('the transfer consent wording is exactly the pinned one, and its version label is the one the referrals record', () => {
  assert.ok(a > 0 && b > a, 'the wording block is in wizard.js');
  assert.equal(crypto.createHash('sha256').update(block).digest('hex').slice(0, 16), PINNED.sha256_16, 'the wording changed: new version in referral.js and a new pin here, in the same commit, and the lawyer approves the new wording');
  assert.equal(referral.CONSENT_VERSION, PINNED.version);
});

test('the wording says what the message carries, to whom, what is not carried, who sets the price, the right to correction and removal, and storage abroad; and the message carries only that', () => {
  const must = ['אוטומטית, בדוא״ל', 'נותן שירות עצמאי', 'שם, טלפון, דוא״ל', 'כותרות הממצאים מהבדיקה בלבד', 'בנושא השירות הזה בלבד', 'לא יועברו מספר זהות, מסמכים או התשובות המלאות שלי', 'המחיר המוסכם לשירות הזה', 'התשלום הוא ישירות לנותן השירות ולא דרך כספכם', 'תיקון או מחיקה', 'ונודיע על כך לנותן השירות', '/kaspchem/privacy',
    'יישמר ויעובד גם מחוץ לישראל (אירופה וארצות הברית)'];
  for (const m of must) assert.ok(block.includes(m), 'the wording contains: ' + m);
  // what the wording promises is what the message builder passes on: name, phone, e-mail, service, price, finding titles, request number, consent version: nothing else
  assert.deepEqual(referral.FIELDS_SENT, ['name', 'phone', 'email', 'service', 'price', 'finding_titles', 'request_number', 'consent_version']);
  const msg = referral.buildMessage({ request_id: 5, service_name: 'שירות', price: 100, provider_name: 'ספק', consent_at: '2026-12-03T10:00:00Z', consent_version: referral.CONSENT_VERSION }, { name: 'ש', phone: '0501234567', email: 'a@example.test' }, ['כותרת']);
  for (const bad of ['תעודת זהות:', 'ת.ז.:', 'מסמך:', 'תשובות:']) assert.ok(!msg.text.includes(bad), 'the message does not carry: ' + bad);
});

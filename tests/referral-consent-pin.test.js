'use strict';
// The wording of the transfer consent (what a family agrees to when it sends the form on the automatic route) is a legal text: it is pinned here together with its version label.
// Change a word on purpose and this test fails until the version in netlify/functions/_kaspchem/referral.js (CONSENT_VERSION) and the pin below are changed in the same reviewed commit,
// so that every referral records exactly the wording the family saw.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const referral = require('../netlify/functions/_kaspchem/referral');

const WORDING = fs.readFileSync(path.join(__dirname, '..', 'kaspchem', 'assets', 'wizard.js'), 'utf8').replace(/\r\n/g, '\n');
const a = WORDING.indexOf('/* CONSENT-TRANSFER-BEGIN'), b = WORDING.indexOf('/* CONSENT-TRANSFER-END */');
const block = WORDING.slice(a, b + '/* CONSENT-TRANSFER-END */'.length);
const PINNED = { version: 'single-2026-12-v1', sha256_16: '121db3150d3c3e5d' };   // 4.12: the one box, the lawyer's own text (answers and edits of 04.12.2026). The two-box drafts v1 and v2 are in git history.

test('the transfer consent wording is exactly the pinned one, and its version label is the one the referrals record', () => {
  assert.ok(a > 0 && b > a, 'the wording block is in wizard.js');
  assert.equal(crypto.createHash('sha256').update(block).digest('hex').slice(0, 16), PINNED.sha256_16, 'the wording changed: new version in referral.js and a new pin here, in the same commit, and the lawyer approves the new wording');
  assert.equal(referral.CONSENT_VERSION, PINNED.version);
});

// 1.1 item 16: several services at once. Owner, 7.12: ONE box (the lawyer's own text) covers every chosen service and provider, and the wording is legally approved. The switch public.multi_service_enabled is still off.
test('the several-services wording is exactly the pinned one, its version is the one recorded, and the lawyer box stays word for word', () => {
  const x = WORDING.indexOf('/* CONSENT-MULTI-BEGIN'), y = WORDING.indexOf('/* CONSENT-MULTI-END */');
  assert.ok(x > 0 && y > x, 'the wording block is in wizard.js');
  const multi = WORDING.slice(x, y + '/* CONSENT-MULTI-END */'.length);
  assert.equal(crypto.createHash('sha256').update(multi).digest('hex').slice(0, 16), '511f3ed5b05efc94', 'the wording changed: new version in referral.js and a new pin here, in the same commit, and the lawyer approves the new wording');
  assert.equal(referral.MULTI_CONSENT_VERSION, 'multi-2026-12-v3');
  assert.ok(multi.includes("var SHOWN_MULTI = '" + referral.MULTI_CONSENT_VERSION + "';"), 'the page sends the version the server records');
  assert.ok(multi.includes('+ consentText() +'), 'the box of the lawyer, as it is');
  assert.equal(multi.split('type="checkbox"').length - 1, 1, 'one box, and no box per service');
  const picker = fs.readFileSync(path.join(__dirname, '..', 'kaspchem', 'assets', 'service-picker.js'), 'utf8');
  for (const m of ['נותן השירות: ', 'לכל נותן שירות שבחרתם יועברו: שם, טלפון, דוא״ל, השירות שבחרתם אצלו וכותרות הממצאים בתחום שלו.']) assert.ok(picker.includes(m), 'the selection screen says: ' + m);
});

test('the one box is the wording of the lawyer with the no-marketing sentence in bold, the line beside the choice names what is passed on, and the message carries only that', () => {
  const must = ['אני מאשר/ת שכספכם או נותן השירות מטעמם הפועל כעצמאי, ייצור איתי קשר בנושאים שהוצגו לי, בהתאם ל', '/kaspchem/privacy', 'מדיניות הפרטיות</a>', '<b class="no-mkt">אנחנו לא שולחים מיילים שיווקיים כלל!</b>',
    'יועברו לנותן השירות: שם, טלפון, דוא״ל, השירות שבחרתם וכותרות הממצאים מהבדיקה.', "var SHOWN_CONSENT = 'single-2026-12-v1';"];
  for (const m of must) assert.ok(block.includes(m), 'the wording contains: ' + m);
  assert.ok(block.includes("var SHOWN_CONSENT = '" + referral.CONSENT_VERSION + "';"), 'the page sends the version the server records');
  assert.ok(!WORDING.includes('c-transfer'), 'there is no second box');
  // what the wording promises is what the message builder passes on: name, phone, e-mail, service, price, finding titles, request number, consent version: nothing else
  assert.deepEqual(referral.FIELDS_SENT, ['name', 'phone', 'email', 'service', 'price', 'finding_titles', 'request_number', 'consent_version']);
  const msg = referral.buildMessage({ request_id: 5, service_name: 'שירות', price: 100, provider_name: 'ספק', consent_at: '2026-12-03T10:00:00Z', consent_version: referral.CONSENT_VERSION }, { name: 'ש', phone: '0501234567', email: 'a@example.test' }, ['כותרת']);
  for (const bad of ['תעודת זהות:', 'ת.ז.:', 'מסמך:', 'תשובות:']) assert.ok(!msg.text.includes(bad), 'the message does not carry: ' + bad);
});

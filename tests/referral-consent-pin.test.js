'use strict';
// The wording of the consent (what a family agrees to when it sends the form on the automatic route) is a legal text: it is pinned here together with its version label.
// Change a word on purpose and this test fails until the version in netlify/functions/_kaspchem/referral.js (SINGLE_CONSENT_VERSION) and the pin below are changed in the same reviewed commit,
// so that every referral records exactly the wording the family saw. DRAFT: the wording of ONE tick (docs/research/legal/23) still waits for the lawyer's approval before the public route is switched on.
// The two-box wording of the automatic route (version transfer-2026-12-v2) is gone from the page, but its label stays recognised by the server: a family whose browser still holds the older page
// (cached) sends no consentMode, and its request is recorded with the version of the wording that page showed. That wording is in git history (main 533919b) and in legal file 15, section 9.2א.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const referral = require('../netlify/functions/_kaspchem/referral');
const lead = require('../netlify/functions/kaspchem-lead.js');

const WORDING = fs.readFileSync(path.join(__dirname, '..', 'kaspchem', 'assets', 'wizard.js'), 'utf8').replace(/\r\n/g, '\n');
const a = WORDING.indexOf('/* CONSENT-TRANSFER-BEGIN'), b = WORDING.indexOf('/* CONSENT-TRANSFER-END */');
const block = WORDING.slice(a, b + '/* CONSENT-TRANSFER-END */'.length);
const PINNED = { version: 'single-2026-12-v1', sha256_16: '86ae15e824ec71b7' };

test('the single-tick wording is exactly the pinned one, and its version label is the one the lead function and the referrals record', () => {
  assert.ok(a > 0 && b > a, 'the wording block is in wizard.js');
  assert.equal(crypto.createHash('sha256').update(block).digest('hex').slice(0, 16), PINNED.sha256_16, 'the wording changed: new version in referral.js and a new pin here, in the same commit, and the lawyer approves the new wording');
  assert.equal(referral.SINGLE_CONSENT_VERSION, PINNED.version); assert.equal(lead.SINGLE_CONSENT_VERSION, PINNED.version);
  assert.equal(referral.CONSENT_VERSION, 'transfer-2026-12-v2', 'the older wording keeps its label for requests of an older cached page'); assert.equal(lead.CONSENT_VERSION, 'consent-2026-12-v2');
});

test('the wording keeps the details and passes them to the named provider for the chosen service, says what is and is not sent, who sets the price, the right to correction and removal, and storage abroad; and the message carries only that', () => {
  const must = ['ישמרו את הפרטים שלי ויעבירו אותם אוטומטית, בדוא״ל, אל', '(נותן שירות עצמאי)', 'כדי שייצור איתי קשר בנושא', 'בלבד, בהתאם ל', 'יועברו: שם, טלפון, דוא״ל, השירות שבחרתי וכותרות הממצאים מהבדיקה בלבד', 'לא יועברו מספר זהות, מסמכים או התשובות המלאות שלי',
    'המחיר המוסכם לשירות הזה', 'התשלום הוא ישירות לנותן השירות ולא דרך כספכם', 'תיקון או מחיקה', 'ונודיע על כך לנותן השירות', '/kaspchem/privacy', 'יישמר ויעובד גם מחוץ לישראל (אירופה וארצות הברית)', 'כדי שנוכל להעביר את הפנייה לנותן השירות, יש לאשר את תיבת ההסכמה.'];
  for (const m of must) assert.ok(block.includes(m), 'the wording contains: ' + m);
  assert.ok(!block.includes('function transferText') && !block.includes('יחזרו אליי'), 'the two-box wording is not in the block any more');
  // what the wording promises is what the message builder passes on: name, phone, e-mail, service, price, finding titles, request number, consent version: nothing else
  assert.deepEqual(referral.FIELDS_SENT, ['name', 'phone', 'email', 'service', 'price', 'finding_titles', 'request_number', 'consent_version']);
  const base = { request_id: 5, service_name: 'שירות', price: 100, provider_name: 'ספק', consent_at: '2026-12-03T10:00:00Z' };
  const single = referral.buildMessage(Object.assign({ consent_version: referral.SINGLE_CONSENT_VERSION, consent_mode: 'single' }, base), { name: 'ש', phone: '0501234567', email: 'a@example.test' }, ['כותרת']);
  const old = referral.buildMessage(Object.assign({ consent_version: referral.CONSENT_VERSION }, base), { name: 'ש', phone: '0501234567', email: 'a@example.test' }, ['כותרת']);
  for (const msg of [single, old]) for (const bad of ['תעודת זהות:', 'ת.ז.:', 'מסמך:', 'תשובות:']) assert.ok(!msg.text.includes(bad), 'the message does not carry: ' + bad);
  // the consent line follows the way the consent was given
  assert.match(single.text, /בתיבת הסכמה אחת, ב־.* בשעה .* \(נוסח הסכמה single-2026-12-v1\), לשמירת פרטיו ולהעברתם אליך לצורך יצירת קשר בנושא השירות הזה בלבד\./); assert.match(single.html, /בתיבת הסכמה אחת/);
  assert.match(old.text, /\(נוסח הסכמה transfer-2026-12-v2\), להעביר אליך את הפרטים האלה לצורך יצירת קשר בנושא השירות הזה בלבד\./); assert.ok(!old.text.includes('בתיבת הסכמה אחת'));
});

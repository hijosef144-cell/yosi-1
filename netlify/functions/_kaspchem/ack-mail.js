'use strict';
// 1.1 item 2: the acknowledgement a family gets after leaving a request in the form. BUILT OFF: nothing happens until private.ack_email_enabled is true, and turning it on is not part of 1.1
// (it needs a sentence in the privacy policy, the sending mailbox matched to the one the policy names, and the owner's approval).
// It leaves through the one mailer (provider-mailer.js), so a test, a Deploy Preview or a local server can only put it in a sink.
// It carries NOTHING the visitor typed (the form must not be a way to send text to strangers): the request numbers only.
// At most one per address per day, and it never fails the request that triggered it.
const crypto = require('crypto');
const db = require('./db');
const mailer = require('./provider-mailer');
const referral = require('./referral');
const { logError } = require('./http');

const SWITCH_KEY = 'private.ack_email_enabled';
const BUCKET = 'ack';   // rate_limits rows are removed after a day by the intake, which is exactly the life this mark needs
const WAIT_MS = () => Number(process.env.KASPCHEM_ACK_TIMEOUT_MS) || 3000;
const addressMark = (email) => crypto.createHash('sha256').update((process.env.KASPCHEM_HASH_SALT || 'dev-salt') + '|ack|' + String(email).toLowerCase()).digest('hex').slice(0, 32);

function message(refs) {
  const several = refs.length > 1, list = refs.map(Number).join(', ');
  const lines = ['שלום וברכה,',
    'פנייתכם מהאתר התקבלה במערכת כספכם.',
    (several ? 'מספרי הפנייה: ' : 'מספר הפנייה: ') + list + '.',
    'נשתדל לחזור אליכם בתוך שני ימי עסקים.',
    'אם לא השארתם פנייה, אפשר להתעלם מההודעה או לכתוב אלינו.',
    'בברכה,\nצוות כספכם\nאל תוותרו על שלכם.'];
  return {
    subject: 'קיבלנו את פנייתכם · כספכם (' + (several ? 'מספרים ' : 'מספר ') + list + ')',
    text: lines.join('\n\n'),
    html: '<div dir="rtl" lang="he">' + lines.map((l) => '<p>' + l.replace(/\n/g, '<br>') + '</p>').join('') + '</div>'
  };
}

// event: the intake request; email: the verified address of the form; refs: the request numbers just stored. Never throws.
async function acknowledge(event, email, refs) {
  try {
    if (!refs || !refs.length) return { sent: false, reason: 'nothing_stored' };
    const rows = await db.query("SELECT key, value FROM settings WHERE key IN ('meta.environment', $1)", [SWITCH_KEY]);
    const set = {}; rows.forEach((r) => { set[r.key] = r.value; });
    if (set[SWITCH_KEY] !== true) return { sent: false, reason: 'off' };
    const claim = await db.query("INSERT INTO rate_limits (bucket, ip_hash) SELECT $1::text, $2::text WHERE NOT EXISTS (SELECT 1 FROM rate_limits WHERE bucket = $1 AND ip_hash = $2 AND hit_at > now() - interval '1 day') RETURNING 1 AS ok", [BUCKET, addressMark(email)]);
    if (!claim.length) return { sent: false, reason: 'already_today' };
    const ctx = { host: referral.hostOf(event), dbEnv: typeof set['meta.environment'] === 'string' ? set['meta.environment'] : undefined, switchOpen: true };
    let timer;
    const done = await Promise.race([
      mailer.send(Object.assign({ to: email }, message(refs)), ctx),
      new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('ack timed out'), { code: 'ETIMEDOUT' })), WAIT_MS()); })
    ]).finally(() => clearTimeout(timer));
    return { sent: true, mode: done.mode };
  } catch (e) {
    logError('ack-mail', { code: (e && e.code) || 'ack_failed' });   // the code only: a mail error's text may carry the address
    return { sent: false, reason: (e && e.code) || 'failed' };
  }
}

module.exports = { acknowledge, message, SWITCH_KEY };

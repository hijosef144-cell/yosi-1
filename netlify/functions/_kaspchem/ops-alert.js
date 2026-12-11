'use strict';
// Operational and security alerts by email to everyone in KASPCHEM_NOTIFY_EMAILS (both owners).
// Rules: short, never any personal data about applicants or visitors; a failure to send never breaks the request that triggered it.
// Tests inject a recorder with setSender().
const { logError } = require('./http');
const { withLogo } = require('./mail-logo');

let sender = null;
function setSender(fn) { sender = fn; }

// 1.1 item 5: the link leads to the address where the administrators' sign-in works (KASPCHEM_ADMIN_ORIGIN), not to a fixed domain.
function dashboard() {
  try { const u = new URL(String(process.env.KASPCHEM_ADMIN_ORIGIN || '').trim()); if (u.protocol === 'https:') return u.origin + '/admin/kaspchem/'; } catch (e) { /* not set */ }
  return 'https://matzpenkalkali.com/admin/kaspchem/';
}

// The same words as the plain text, escaped, with the dashboard address clickable and the logo underneath.
function alertHtml(text) {
  const safe = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return withLogo('<div dir="rtl" lang="he"><p>' + safe.replace(/https:\/\/[^\s<]+/g, '<a href="$&">$&</a>').replace(/\n/g, '<br>') + '</p></div>');
}

async function deliver(subject, text) {
  if (sender) return sender({ subject, text });
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD || !process.env.KASPCHEM_NOTIFY_EMAILS) return;
  const nodemailer = require('nodemailer');
  const t = nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }, connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 5000 });
  await t.sendMail({ from: process.env.GMAIL_USER, to: process.env.KASPCHEM_NOTIFY_EMAILS, subject, text, html: alertHtml(text) });
}

// An alert may take at most a few seconds: a stuck mail server must not hold up the visitor or the admin whose request triggered it (the lead is already saved by then).
async function opsAlert(subject, text) {
  const limit = Number(process.env.KASPCHEM_ALERT_TIMEOUT_MS) || 4000; let timer;
  try {
    await Promise.race([
      deliver('כספכם: ' + subject, String(text || '') + '\n\nדשבורד: ' + dashboard()),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('alert timed out')), limit); }),
    ]);
  } catch (e) { logError('opsAlert', e); } finally { clearTimeout(timer); }
}

module.exports = { opsAlert, setSender, alertHtml };

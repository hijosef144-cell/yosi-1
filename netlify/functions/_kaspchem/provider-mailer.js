'use strict';
// The ONLY place from which an e-mail to a provider can leave this system (owner decision of 3.12.2026: the family's request is e-mailed to the provider automatically after the family agreed).
// The owner's safety rule is absolute: NO test message may ever reach a real provider (above all the first one, Elchanan Askal). So this file decides, for every single message, one of three things:
//
//   live     a real SMTP delivery. Possible only when EVERY one of these holds, each of which fails closed:
//              1. KASPCHEM_PROVIDER_MAIL_MODE is exactly "live" (an environment variable that exists only where the owner sets it for production);
//              2. the request arrived on a production host (kaspchem.com, www.kaspchem.com, matzpenkalkali.com, www.matzpenkalkali.com): not localhost, not a Deploy Preview, not a branch deploy;
//              3. the database says it is the production database (settings meta.environment = "production"): a Deploy Preview or a test server that is pointed at it still never sends;
//              4. the stop switch private.referral_email_enabled is open (true);
//              5. nothing says "test or development" (NODE_ENV test, NETLIFY_DEV, CONTEXT deploy-preview / branch-deploy / dev);
//              6. the SMTP account is configured (GMAIL_USER and GMAIL_APP_PASSWORD).
//   sink     development, tests and demonstrations: the message is built exactly as for delivery (nodemailer, same headers and encodings) with the "json" transport, which has no network at all,
//            and is put in a MAIL SINK: an in-memory box (and, for the local servers, a folder). A sink must be configured on purpose (setSink or KASPCHEM_MAIL_SINK_DIR); a sink never
//            holds a message that was delivered, and no SMTP connection is ever created in this mode, whatever address the provider has in the database or in code.
//   blocked  anything else (production without everything above, an unknown mode, no sink configured, a database that says production reached from a non-production host):
//            nothing is built, nothing is sent; the caller records the referral as "held".
// The mode is decided here, not by the caller, and every caller goes through send(). Tests replace the live transport (setLiveTransportFactory) and read the sink; no other file may create a transport.
const { logError } = require('./http');
const { withLogo } = require('./mail-logo');

const PRODUCTION_HOSTS = ['kaspchem.com', 'www.kaspchem.com', 'matzpenkalkali.com', 'www.matzpenkalkali.com'];
const NON_LIVE_CONTEXTS = ['deploy-preview', 'branch-deploy', 'dev'];
const SEND_TIMEOUT_MS = () => Number(process.env.KASPCHEM_PROVIDER_MAIL_TIMEOUT_MS) || 7000;

let liveFactory = null;   // tests only: returns an object with sendMail(), standing in for the SMTP connection
let sink = null;          // { box: [], dir: string|null }
const hostName = (h) => String(h || '').toLowerCase().replace(/:\d+$/, '').trim();

function setLiveTransportFactory(fn) { liveFactory = fn || null; }
function setSink(opts) { sink = opts === null ? null : { box: [], dir: (opts && opts.dir) || null }; return sink; }
function sinkConfigured() { return !!sink || !!process.env.KASPCHEM_MAIL_SINK_DIR; }
function ensureSink() { if (!sink && process.env.KASPCHEM_MAIL_SINK_DIR) sink = { box: [], dir: process.env.KASPCHEM_MAIL_SINK_DIR }; return sink; }
function sinkMessages() { const s = ensureSink(); return s ? s.box.slice() : []; }
function clearSink() { const s = ensureSink(); if (s) s.box.length = 0; }

// The decision. Pure: everything it needs is passed in (the tests call it with every combination).
//   ctx = { host, dbEnv, switchOpen }       host: the Host header of the request; dbEnv: settings meta.environment; switchOpen: private.referral_email_enabled === true
function decide(ctx) {
  const c = ctx || {}; const host = hostName(c.host); const env = process.env;
  const mode = String(env.KASPCHEM_PROVIDER_MAIL_MODE || '').trim().toLowerCase();
  if (mode && mode !== 'live' && mode !== 'sink') return { mode: 'blocked', reason: 'unknown_mail_mode' };
  const nonLive = env.NODE_ENV === 'test' || !!env.NETLIFY_DEV || NON_LIVE_CONTEXTS.includes(String(env.CONTEXT || '').toLowerCase());
  const prodHost = PRODUCTION_HOSTS.includes(host);
  const prodDb = c.dbEnv === 'production';
  if (prodDb && !prodHost) return { mode: 'blocked', reason: 'production_database_from_non_production_host' };
  if (prodHost && prodDb) {
    if (nonLive) return { mode: 'blocked', reason: 'test_context_on_production' };
    if (mode !== 'live') return { mode: 'blocked', reason: 'live_mode_not_enabled' };
    if (c.switchOpen !== true) return { mode: 'blocked', reason: 'stop_switch_closed' };
    if (!liveFactory && (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD)) return { mode: 'blocked', reason: 'smtp_not_configured' };
    return { mode: 'live', reason: 'all_conditions_met' };
  }
  if (prodHost && !prodDb) return { mode: 'blocked', reason: 'production_host_without_production_database' };   // a production address in front of a test database: unexpected, nothing is sent
  if (!sinkConfigured()) return { mode: 'blocked', reason: 'no_sink_configured' };
  return { mode: 'sink', reason: 'non_production' };
}

const withTimeout = (p, ms) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('mail timed out'), { code: 'ETIMEDOUT' })), ms); })]).finally(() => clearTimeout(t)); };

// What is known after a failed send. 'not_sent' only where SMTP itself guarantees that the mail service did not take the message: it could not be reached, the login or an address was refused, or the server
// answered with a refusal (4xx / 5xx). Everything else (a timeout, a connection that dropped, anything unrecognised) is 'unknown': the message may have been accepted and only the answer lost.
function delivery(e) {
  const code = String((e && e.code) || ''), reply = Number(e && e.responseCode) || 0, call = String((e && e.syscall) || '');
  if (['EAUTH', 'EDNS', 'EENVELOPE', 'EMESSAGE', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'not_sent';
  if (reply >= 400 && reply <= 599) return 'not_sent';
  if (call === 'connect' || call === 'getaddrinfo') return 'not_sent';
  return 'unknown';
}

// One message. Returns { mode, messageId } or throws an Error with .code: 'mail_blocked' (nothing happened, .reason says why) or the transport's own failure ('mail_failed' with .cause and .delivery, see above).
async function send(msg, ctx) {
  const d = decide(ctx);
  if (d.mode === 'blocked') throw Object.assign(new Error('mail blocked: ' + d.reason), { code: 'mail_blocked', reason: d.reason });
  const m = msg || {};
  if (!m.to || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(String(m.to))) throw Object.assign(new Error('bad recipient'), { code: 'mail_bad_recipient', delivery: 'not_sent' });   // exactly one address
  const html = m.html ? withLogo(m.html) : m.html;   // every message that leaves here ends with the logo
  if (d.mode === 'sink') {
    const nodemailer = require('nodemailer');
    const t = nodemailer.createTransport({ jsonTransport: true });   // builds the full message, has no network
    const info = await t.sendMail({ from: 'כספכם (תיבת בדיקות) <sink@kaspchem.invalid>', to: m.to, replyTo: m.replyTo, subject: m.subject, text: m.text, html, headers: m.headers, attachments: m.attachments });
    const parsed = JSON.parse(info.message); const s = ensureSink();
    const rec = { id: s.box.length + 1, at: new Date().toISOString(), mode: 'sink', intended_to: m.to, replyTo: m.replyTo || null, subject: m.subject, text: m.text, html, from: parsed.from || null, headers: parsed.headers || null, messageId: info.messageId || (parsed.messageId || null) };
    if (m.attachments) rec.attachments = m.attachments.map((a) => ({ filename: a.filename, type: a.contentType, cid: a.cid || null, size: a.content.length, content: a.content.toString('base64') }));
    s.box.push(rec);
    if (s.dir) { try { const fs = require('fs'), path = require('path'); fs.mkdirSync(s.dir, { recursive: true }); fs.writeFileSync(path.join(s.dir, String(rec.id).padStart(4, '0') + '.json'), JSON.stringify(rec, null, 1)); } catch (e) { logError('mail-sink', e); } }
    return { mode: 'sink', messageId: rec.messageId || ('sink-' + rec.id) };
  }
  // live: all six conditions held a moment ago
  let transport;
  try { transport = liveFactory ? liveFactory() : require('nodemailer').createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }, connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 5000 }); }
  catch (e) { throw Object.assign(new Error('mail transport failed'), { code: 'mail_failed', cause: e, delivery: 'not_sent' }); }
  try {
    const info = await withTimeout(transport.sendMail({ from: { name: 'כספכם', address: process.env.GMAIL_USER }, to: m.to, replyTo: m.replyTo, subject: m.subject, text: m.text, html, headers: m.headers, attachments: m.attachments }), SEND_TIMEOUT_MS());   // attachments: only the certificate of the family route has them (the picture and its PDF, made here)
    return { mode: 'live', messageId: (info && info.messageId) || null };
  } catch (e) { throw Object.assign(new Error('mail failed'), { code: 'mail_failed', cause: e, delivery: delivery(e) }); }
}

module.exports = { send, decide, delivery, setSink, sinkMessages, clearSink, sinkConfigured, setLiveTransportFactory, PRODUCTION_HOSTS };

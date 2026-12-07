'use strict';
// Automatic referral of a family's request to the provider of the service the family chose (owner decision of 3.12.2026): the family picks one service, confirms in the form (one box, the lawyer's
// wording of 04.12.2026, with the privacy policy that describes the transfer), and the request is e-mailed to the provider with no administrator in between. The administration is for follow-up, supervision and faults.
//
// Order of events (each step is recorded before the next one happens):
//   1. precheck       the chosen price is offered right now (every catalog condition + the stop switch) and has exactly one active provider with an address; the environment is sane;
//   2. the lead       the family's request is stored (existing code), with the chosen service and provider on the request;
//   3. the ledger     a row private.referral.<request>.<service> is created as "pending": its unique key is what makes a second send of the same request impossible;
//   4. the send       claimed ("sending", attempts + 1) by one atomic update, mailed through provider-mailer.send (live only in production, a sink everywhere else, blocked otherwise), then finished:
//                     sent / sunk (delivered only to a test mailbox) / failed (the mail service certainly did not take it) / unconfirmed (it may have taken it: no answer, a dropped connection, a record
//                     that could not be saved) / held (not attempted: mail blocked or stopped). Only "failed" is ever re-sent by itself. A retry from the administration is capped at 3 attempts, and where
//                     the earlier message may have arrived it needs the administrator's explicit confirmation that it is not in the sent mail.
// The ledger lives in the settings table (key private.referral.*): it needs no new table and no new permission, its primary key gives the atomic claim, and it holds NO personal details of the
// family (those stay in applicants and treatment_requests): only ids, the consent record, the field names passed on, the provider's address at that moment, a salted fingerprint of the contact details that were confirmed (never the details), and the state.
// Nothing here creates a mail transport: it sends only through provider-mailer.send, which alone decides live / sink / blocked.
const crypto = require('crypto');
const db = require('./db');
const mailer = require('./provider-mailer');
const engagement = require('./catalog-engagement-check');
const { HttpError, header, logError } = require('./http');
const { opsAlert } = require('./ops-alert');

const SWITCH_KEY = 'private.referral_email_enabled';
const PREFIX = 'private.referral.';
const CONSENT_VERSION = 'single-2026-12-v1';     // the one box of the automatic route; bump whenever its wording in kaspchem/assets/wizard.js changes (a test pins that wording and the version)
const MULTI_CONSENT_VERSION = 'multi-2026-12-v2';   // several services at once (1.1 item 16, multi-service.js): the one box of the lawyer, under a list naming every chosen service and its provider (owner, 7.12); bump with the CONSENT-MULTI block of wizard.js
const FAMILY_FIRST_DAYS = 14;                    // the lawyer's approval of 04.12.2026: later than this after the consent, the family is asked first and only then is anything sent again
const MAX_ATTEMPTS = 3;                          // in all: the automatic ones at submit time plus the retries from the administration
const AUTO_ATTEMPTS = 2;                         // at submit time: one immediate second try, only after a failure that certainly sent nothing
const STALE_MS = 5 * 60 * 1000;                  // a "sending" row older than this is a crashed attempt: the administration may retry it knowingly
const subjectOf = (v) => 'פנייה חדשה מכספכם (מספר ' + v.request_id + '): ' + v.service_name;   // also what an administrator looks for in the sent mail
const MAX_TITLES = 8;
const FIELDS_SENT = ['name', 'phone', 'email', 'service', 'price', 'finding_titles', 'request_number', 'consent_version'];   // exactly what the message carries: no ID number, no document, no raw answer

const keyOf = (rid, sid) => PREFIX + Number(rid) + '.' + Number(sid);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shekel = (n) => (n == null ? '' : Number(n).toLocaleString('he-IL', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₪');
const LRI = String.fromCharCode(0x2066), PDI = String.fromCharCode(0x2069);   // a phone number and an address keep their own direction inside right-to-left text (the plain-text part of the message)
const ltr = (x) => LRI + x + PDI;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The Host of the request, cross-checked with the address it was made to. Anything unclear is "" (never a production host).
function hostOf(event) {
  const h = String(header(event, 'host') || '').toLowerCase().replace(/:\d+$/, '').trim();
  let r = ''; try { if (event && event.rawUrl) r = new URL(event.rawUrl).hostname.toLowerCase(); } catch (e) { r = ''; }
  if (h && r && h !== r) return '';
  return h || r;
}
async function readEnv() {
  const rows = await db.query("SELECT key, value FROM settings WHERE key IN ('meta.environment', $1)", [SWITCH_KEY]);
  const m = {}; rows.forEach((x) => { m[x.key] = x.value; });
  return { dbEnv: typeof m['meta.environment'] === 'string' ? m['meta.environment'] : undefined, switchOpen: m[SWITCH_KEY] === true };
}
async function mailContext(event) { const e = await readEnv(); return { host: hostOf(event), dbEnv: e.dbEnv, switchOpen: e.switchOpen }; }

// 1. Before anything is stored. Throws HttpError (nothing was written) or returns { offer, ctx }.
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
async function precheck(event, pricingId, topic, opts) {
  const ctx = await mailContext(event);
  const unavailable = () => new HttpError(409, 'offer_unavailable', 'השירות הזה כרגע אינו זמין. אפשר לנסות שוב מאוחר יותר.');
  if (ctx.dbEnv === 'production' && !mailer.PRODUCTION_HOSTS.includes(ctx.host)) throw unavailable();   // a Deploy Preview or a local server in front of the production database never creates a referral
  if (!ctx.switchOpen) throw unavailable();
  if (ctx.dbEnv === 'production' && !saltReady()) { await opsAlert('מפתח הגיבוב חסר', 'בחירת שירות נדחתה כי KASPCHEM_HASH_SALT אינו מוגדר. עד שיוגדר, ההפניה האוטומטית אינה פועלת.'); throw unavailable(); }
  const r = await engagement.offeredService(pricingId);
  if (r.ambiguous) { await opsAlert('שירות עם יותר מנותן שירות פעיל אחד', 'בחירת שירות נדחתה כי למחיר מקושרים כמה נותני שירות פעילים. יש להשאיר אחד.'); throw unavailable(); }
  if (!r.offer) throw unavailable();
  const o = r.offer;
  // one service after a topic check must belong to that check; among several, each service has a field of its own (and one without a field is never offered)
  if ((opts && opts.anyTopic) ? !o.topic : (!topic || o.topic !== topic.id)) throw new HttpError(400, 'bad_service', 'השירות שנבחר אינו שייך לבדיקה הזו.');
  if (!o.provider_email || !EMAIL_RE.test(o.provider_email)) { await opsAlert('לנותן שירות פעיל אין כתובת דוא״ל תקינה', 'בחירת שירות נדחתה כי לנותן השירות של "' + o.service_name + '" אין כתובת דוא״ל תקינה בפרופיל.'); throw unavailable(); }
  return { offer: o, ctx };
}

const titlesOf = (topic, ids) => (ids || []).map((fid) => { const rule = (topic.rules || []).find((x) => x.id === fid); const t = (((rule || {}).finding) || {}).title; return t || null; }).filter(Boolean).slice(0, MAX_TITLES);

// Several providers at once: the titles that may go to ONE of them are those of its own field only. A topic check gives them to a service of that topic; the deep check gives its likely ("high")
// findings of the service's topic; the quick check gives none (it only points at topics and establishes nothing).
async function titlesForService(requestTopic, findingIds, serviceTopic) {
  if (!requestTopic || !serviceTopic) return [];
  const content = require('./content');
  const topic = await content.loadTopic(requestTopic);
  if (!topic || topic.kind === 'router') return [];
  if (topic.kind !== 'deep') return requestTopic === serviceTopic ? titlesOf(topic, findingIds) : [];
  const cfg = await content.loadDeepConfig({ ignoreRequires: true });
  if (!cfg) return [];
  const ids = (findingIds || []).map(String).filter((x) => x.startsWith('high:')).map((x) => x.slice(5)).filter((id) => (cfg.rules.find((r) => r.id === id) || {}).topicId === serviceTopic);
  return Array.from(new Set(titlesOf(cfg, ids)));
}

// The message the provider receives. The contact details and the topics found, the service and the price shown, the consent in one line, and what was NOT passed on.
function buildMessage(v, applicant, titles) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(v.consent_at)).reduce((o, x) => { o[x.type] = x.value; return o; }, {});
  const dateS = parts.day + '.' + parts.month + '.' + parts.year, timeS = parts.hour + ':' + parts.minute;
  const when = ltr(dateS) + ' בשעה ' + ltr(timeS), whenHtml = '<span dir="ltr">' + dateS + '</span> בשעה <span dir="ltr">' + timeS + '</span>';
  const subject = subjectOf(v);
  const lines = [
    'שלום ' + v.provider_name + ',',
    'התקבלה פנייה חדשה דרך כספכם (מספר פנייה ' + v.request_id + ').',
    '',
    'שירות שנבחר: ' + v.service_name + (v.price != null ? ' (המחיר שהוצג למשפחה: ' + shekel(v.price) + ', המחיר המוסכם לשירות זה.)' : ''),
    'השירות נבחר על ידי הפונה. הבדיקה באתר היא כללית ואינה קובעת צורך או זכאות.',
    '',
    'פרטי הפונה:',
    'שם: ' + applicant.name, 'טלפון: ' + ltr(applicant.phone), 'דוא״ל: ' + ltr(applicant.email),
    '',
    titles.length ? 'נושאים שעלו בבדיקה (כותרות בלבד):\n' + titles.map((t) => '• ' + t).join('\n') : 'נושאים שעלו בבדיקה: לא צוינו.',
    '',
    'הסכמה: הפונה סימן/ה בטופס באתר, ב־' + when + ' (נוסח הסכמה ' + v.consent_version + '), את ההסכמה לכך שכספכם או נותן השירות מטעמם ייצרו קשר בנושאים שהוצגו, בהתאם למדיניות הפרטיות. הפרטים מועברים אליך לצורך יצירת קשר בנושא השירות הזה בלבד.',
    'לא נמסרו: מספר זהות, מסמכים ותשובות הבדיקה המלאות. אם תזדקק להם, יש לאסוף אותם ישירות מהפונה בערוץ מאובטח שלך ובאישורו.',
    '',
    'בבקשה: ליצור קשר עם הפונה בהקדם; להשתמש בפרטים רק למטרה הזו; אם הפונה מבקש תיקון או מחיקה של פרטיו, ליישם זאת ולהודיע לכספכם.',
    'אפשר להשיב להודעה הזו: התשובה תגיע ישירות לפונה.',
    '',
    'כספכם: ארגון חסד הפועל בשיתוף מצפן כלכלי'
  ];
  const text = lines.join('\n');
  const li = (t) => '<li>' + esc(t) + '</li>';
  const html = '<div dir="rtl" style="font-family:Arial,Helvetica,sans-serif;line-height:1.6;color:#1a2433;max-width:560px">' +
    '<p>שלום ' + esc(v.provider_name) + ',</p><p>התקבלה פנייה חדשה דרך כספכם (מספר פנייה <b>' + esc(v.request_id) + '</b>).</p>' +
    '<p><b>שירות שנבחר:</b> ' + esc(v.service_name) + (v.price != null ? '<br>המחיר שהוצג למשפחה: ' + esc(shekel(v.price)) + ', המחיר המוסכם לשירות זה.' : '') + '<br>השירות נבחר על ידי הפונה. הבדיקה באתר היא כללית ואינה קובעת צורך או זכאות.</p>' +
    '<p><b>פרטי הפונה</b><br>שם: ' + esc(applicant.name) + '<br>טלפון: <span dir="ltr">' + esc(applicant.phone) + '</span><br>דוא״ל: <span dir="ltr">' + esc(applicant.email) + '</span></p>' +
    '<p><b>נושאים שעלו בבדיקה (כותרות בלבד)</b></p>' + (titles.length ? '<ul>' + titles.map(li).join('') + '</ul>' : '<p>לא צוינו.</p>') +
    '<p style="background:#f6f1e4;padding:10px 12px;border-right:4px solid #c9a24b"><b>הסכמה:</b> הפונה סימן/ה בטופס באתר, ב־' + whenHtml + ' (נוסח הסכמה ' + esc(v.consent_version) + '), את ההסכמה לכך שכספכם או נותן השירות מטעמם ייצרו קשר בנושאים שהוצגו, בהתאם למדיניות הפרטיות. הפרטים מועברים אליך לצורך יצירת קשר בנושא השירות הזה בלבד.</p>' +
    '<p><b>לא נמסרו:</b> מספר זהות, מסמכים ותשובות הבדיקה המלאות. אם תזדקק להם, יש לאסוף אותם ישירות מהפונה בערוץ מאובטח שלך ובאישורו.</p>' +
    '<p>בבקשה: ליצור קשר עם הפונה בהקדם; להשתמש בפרטים רק למטרה הזו; אם הפונה מבקש תיקון או מחיקה של פרטיו, ליישם זאת ולהודיע לכספכם.<br>אפשר להשיב להודעה הזו: התשובה תגיע ישירות לפונה.</p>' +
    '<p style="color:#667">כספכם: ארגון חסד הפועל בשיתוף מצפן כלכלי</p></div>';
  return { subject, text, html };
}

// ---- the ledger ------------------------------------------------------------------------------------------------------------------------------------------
async function audit(action, rid, detail) {
  try { await db.query("INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ('system:referral', $1, 'request', $2, $3::jsonb)", [action, String(rid), JSON.stringify(detail || {})]); } catch (e) { logError('referral-audit', e); }
}
async function note(rid, body) {
  try { await db.query("WITH u AS (UPDATE treatment_requests SET status = CASE WHEN status = 'new' THEN 'in_progress' ELSE status END, updated_at = now() WHERE id = $1 RETURNING id) INSERT INTO request_notes (request_id, author, body) SELECT $1, 'system:referral', $2 FROM u", [rid, body]); } catch (e) { logError('referral-note', e); }
}
async function create(v) {
  const rows = await db.query("INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, 'system:referral') ON CONFLICT (key) DO NOTHING RETURNING key", [keyOf(v.request_id, v.service_id), JSON.stringify(v)]);
  return rows.length === 1;   // false: this request and service already have a referral: nothing is created or sent a second time
}
async function read(rid, sid) { const r = await db.query('SELECT value FROM settings WHERE key = $1', [keyOf(rid, sid)]); return r.length ? r[0].value : null; }
// The claim: ONE statement that moves pending / failed / held to "sending" and counts the attempt, only while attempts remain (or a stale "sending" is knowingly reclaimed). Two callers at once: one wins.
// A row whose earlier message may have arrived (unconfirmed, a crashed "sending", or the mark maybe_delivered) is claimed only with the administrator's confirmation, and keeps the mark.
async function claim(rid, sid, allowStale, confirmed) {
  const rows = await db.query(
    `UPDATE settings SET value = jsonb_set(jsonb_set(jsonb_set(value || CASE WHEN value->>'status' IN ('sending','unconfirmed') THEN '{"maybe_delivered":true}'::jsonb ELSE '{}'::jsonb END, '{status}', '"sending"'), '{attempts}', to_jsonb((value->>'attempts')::int + 1)), '{last_attempt_at}', to_jsonb(now()::text)), updated_at = now(), updated_by = 'system:referral'
     WHERE key = $1 AND (value->>'attempts')::int < $2 AND (
       (value->>'status' IN ('pending','failed','held') AND ($5::boolean OR value->>'maybe_delivered' IS DISTINCT FROM 'true'))
       OR ($5::boolean AND value->>'status' = 'unconfirmed')
       OR ($3::boolean AND $5::boolean AND value->>'status' = 'sending' AND (value->>'last_attempt_at')::timestamptz < now() - ($4 || ' milliseconds')::interval))
     RETURNING value`, [keyOf(rid, sid), MAX_ATTEMPTS, !!allowStale, String(STALE_MS), !!confirmed]);
  return rows.length ? rows[0].value : null;
}
async function finish(rid, sid, patch, from) {
  const rows = await db.query("UPDATE settings SET value = value || $2::jsonb, updated_at = now() WHERE key = $1 AND value->>'status' = $3 RETURNING value", [keyOf(rid, sid), JSON.stringify(patch), from || 'sending']);
  return rows.length ? rows[0].value : null;
}

const doubt = (v) => (v.status === 'sending' || v.status === 'unconfirmed' ? { maybe_delivered: true } : {});   // a hold must not forget that a message may already have arrived
// The mail service may have taken the message although the system cannot say so. Nothing here sends again; the administrators are told where to look.
async function unconfirmed(v, why, accepted) {
  const rid = v.request_id, sid = v.service_id; const patch = { status: 'unconfirmed', maybe_delivered: true, last_error: String(why).slice(0, 200) };
  let row = null;
  try { row = await finish(rid, sid, patch); } catch (e) { logError('referral-unconfirmed', e); }   // the row then stays "sending": that too asks for the confirmation before anything is sent again
  await audit('referral.unconfirmed', rid, { service_id: sid, professional_id: v.professional_id, attempts: v.attempts, error: patch.last_error });
  const what = accepted ? 'ההודעה אל ' + v.provider_name + ' נמסרה לשירות הדואר, אבל רישום המצב נכשל. אין לשלוח שוב.' : 'לא התקבל אישור שההודעה אל ' + v.provider_name + ' נמסרה (קוד: ' + patch.last_error + '). ייתכן שנמסרה.';
  const look = ' לפני כל שליחה נוספת בדקו בתיבת "נשלחו" של חשבון הדואר את הנושא "' + subjectOf(v) + '".';
  await note(rid, what + look);
  await opsAlert(accepted ? 'פנייה נשלחה לספק אך לא נרשמה' : 'ייתכן שפנייה נמסרה לספק: נדרשת בדיקה', 'פנייה מספר ' + rid + ': ' + what + look);
  return row || Object.assign({}, v, patch);
}

// One delivery attempt of a ledger row. `applicant` and `titles` are what the message carries. Returns the row as it ended.
async function attempt(v, applicant, titles, ctx, opts) {
  const rid = v.request_id, sid = v.service_id; const o = opts || {};
  const d = mailer.decide(ctx);
  if (d.mode === 'blocked') {   // nothing is claimed and nothing is built: the row waits as "held" (a stop, or a mail setup that is not ready) until the administration retries it
    const held = await finish(rid, sid, Object.assign({ status: 'held', last_error: ('mail_blocked:' + d.reason).slice(0, 200) }, doubt(v)), v.status === 'held' ? 'held' : v.status);
    await audit('referral.held', rid, { service_id: sid, professional_id: v.professional_id, reason: d.reason });
    await opsAlert('הפניה לספק נשמרה ולא נשלחה', 'הפנייה (מספר ' + rid + ') נשמרה אך לא נשלחה אל נותן השירות (סיבה: ' + d.reason + '). אפשר לשלוח מחדש מלשונית "הפניות לספקים" אחרי שהסיבה נפתרה.');
    return held || Object.assign({}, v, { status: 'held', last_error: 'mail_blocked:' + d.reason });
  }
  const claimed = await claim(rid, sid, o.allowStale, o.confirmed);
  if (!claimed) return await read(rid, sid);   // someone else holds it, it was already sent, or no attempts remain
  if ((await readEnv()).switchOpen !== true) {   // the stop was pressed after the decision above and before the message is built: the attempt is given back, nothing is sent
    const stopped = await finish(rid, sid, { status: 'held', last_error: 'mail_blocked:stop_switch_closed', attempts: Math.max(0, Number(claimed.attempts) - 1) });
    await audit('referral.held', rid, { service_id: sid, professional_id: claimed.professional_id, reason: 'stop_switch_closed' });
    return stopped || Object.assign({}, claimed, { status: 'held', last_error: 'mail_blocked:stop_switch_closed' });
  }
  const msg = buildMessage(claimed, applicant, titles);
  let r;
  try {
    r = await mailer.send({ to: claimed.recipient, replyTo: applicant.email, subject: msg.subject, text: msg.text, html: msg.html, headers: { 'X-Kaspchem-Referral': String(rid) + '-' + String(sid) } }, ctx);
  } catch (e) {
    const code = String((e && e.code) || 'unknown').slice(0, 60); const cause = e && e.cause && (e.cause.code || e.cause.name) ? ':' + String(e.cause.code || e.cause.name).slice(0, 40) : '';
    if (e && e.code === 'mail_blocked') { const held = await finish(rid, sid, { status: 'held', last_error: ('mail_blocked:' + e.reason).slice(0, 200), attempts: Math.max(0, Number(claimed.attempts) - 1) }); await audit('referral.held', rid, { service_id: sid, reason: e.reason }); return held; }
    if (!e || e.delivery !== 'not_sent') return unconfirmed(claimed, code + cause, false);
    const failed = await finish(rid, sid, { status: 'failed', last_error: (code + cause).slice(0, 200) });
    await audit('referral.failed', rid, { service_id: sid, professional_id: claimed.professional_id, attempts: claimed.attempts, error: code + cause });
    await note(rid, 'ההעברה האוטומטית אל ' + claimed.provider_name + ' נכשלה (קוד: ' + (code + cause) + ', ניסיון ' + claimed.attempts + ' מתוך ' + MAX_ATTEMPTS + '). אפשר לנסות שוב בלשונית "הפניות לספקים".');
    await opsAlert('העברת פנייה לספק נכשלה', 'ההעברה של פנייה מספר ' + rid + ' אל נותן השירות נכשלה (קוד: ' + (code + cause) + '). הפנייה שמורה בדשבורד.');
    return failed;
  }
  // The mail service took the message. From here on nothing may call it failed or send it again, whatever happens to the record.
  const patch = { status: r.mode === 'sink' ? 'sunk' : 'sent', mail_mode: r.mode, sent_at: new Date().toISOString(), message_id: String(r.messageId || '').slice(0, 300), last_error: null };
  try {
    const done = await finish(rid, sid, patch);
    await audit('referral.' + patch.status, rid, { service_id: sid, professional_id: claimed.professional_id, attempts: claimed.attempts, mail_mode: r.mode });
    await note(rid, 'הפנייה הועברה אוטומטית אל ' + claimed.provider_name + ' (שירות: ' + claimed.service_name + ') בהסכמת הפונה בטופס (נוסח ' + claimed.consent_version + '). ' + (r.mode === 'sink' ? 'מצב בדיקה: ההודעה נשמרה בתיבת בדיקות בלבד.' : 'ההודעה נמסרה לשירות הדואר.'));
    return done || Object.assign({}, claimed, patch);
  } catch (e) {
    logError('referral-record', e);
    await unconfirmed(claimed, 'record_failed_after_send', true);
    return Object.assign({}, claimed, patch);   // what happened: the message was handed to the mail service
  }
}

// 2-4 together, called by the lead function right after the request was stored. Never throws: the family's request is already safe.
async function refer(p) {
  const { rid, applicantId, offer, applicant, topic, findingIds, ipHash, ctx, serviceTopic } = p;
  const titles = p.titles || titlesOf(topic, findingIds);
  const v = { v: 1, request_id: Number(rid), applicant_id: Number(applicantId), service_id: offer.service_id, service_name: offer.service_name, pricing_id: offer.pricing_id, price: offer.price, price_label: offer.label,
    professional_id: offer.professional_id, provider_name: offer.provider_name, recipient: offer.provider_email, consent_version: p.consentVersion || CONSENT_VERSION, consent_at: new Date().toISOString(), consent_ip_hash: ipHash || null,
    fields_sent: FIELDS_SENT, finding_ids: findingIds || [], status: 'pending', attempts: 0, last_error: null, last_attempt_at: null, sent_at: null, mail_mode: null, message_id: null, created_at: new Date().toISOString() };
  if (serviceTopic) v.service_topic = serviceTopic;   // several services at once: the field of THIS service, which may differ from the field of the check the family made
  v.contact_hash = contactHash(applicant);   // F3: a fingerprint of the tuple the first message carries (see contactCheck); no name, phone or e-mail in the ledger
  v.contact_key = saltId();
  let row;
  try {
    const created = await create(v);
    if (!created) return summary(await read(rid, offer.service_id) || v);   // already there: never send twice
    await audit('referral.created', rid, { service_id: v.service_id, professional_id: v.professional_id, pricing_id: v.pricing_id, consent_version: v.consent_version, fields: FIELDS_SENT });
    row = v;
    for (let i = 0; i < AUTO_ATTEMPTS; i++) {
      row = await attempt(row, applicant, titles, ctx);
      if (!row || row.status !== 'failed') break;
      await wait(250);
    }
  } catch (e) {
    logError('referral', e);
    await opsAlert('תקלה בהעברת פנייה לספק', 'אירעה שגיאה בהעברת פנייה מספר ' + rid + ' לנותן השירות (קוד: ' + String((e && (e.code || e.name)) || 'unknown').slice(0, 40) + '). הפנייה שמורה.');
    row = Object.assign({}, v, { status: 'held', last_error: 'referral_error' });
  }
  return summary(row);
}
// What the family's browser may learn: the state in words, the names it already saw, whether this was a test mailbox. Never an address.
const summary = (v) => ({ status: v.status, provider: v.provider_name, service: v.service_name, mail_mode: v.mail_mode || null });

// ---- for the administration ------------------------------------------------------------------------------------------------------------------------------
async function list(limit) {
  const rows = await db.query("SELECT value, updated_at FROM settings WHERE key LIKE $1 ORDER BY updated_at DESC LIMIT $2", [PREFIX + '%', Math.min(Number(limit) || 200, 500)]);
  return rows.map((r) => Object.assign(view(r.value, r.updated_at), { recipient: r.value.recipient || null }));
}
async function forRequest(rid) {
  const rows = await db.query("SELECT value, updated_at FROM settings WHERE key LIKE $1 ORDER BY key", [PREFIX + Number(rid) + '.%']);
  return rows.map((r) => Object.assign(view(r.value, r.updated_at), { recipient: r.value.recipient || null }));
}
// The referrals of one applicant (the export of the right of access): the ledger rows carry the applicant's id; the provider's address is not part of the view.
async function forApplicant(aid) {
  const rows = await db.query("SELECT value, updated_at FROM settings WHERE key LIKE $1 AND value->>'applicant_id' = $2 ORDER BY key", [PREFIX + '%', String(Number(aid))]);
  return rows.map((r) => view(r.value, r.updated_at));
}
const view = (v, updatedAt) => ({ request_id: v.request_id, service_id: v.service_id, service: v.service_name, provider: v.provider_name, professional_id: v.professional_id, price: v.price, status: v.status, attempts: v.attempts, max_attempts: MAX_ATTEMPTS,
  last_error: v.last_error || null, created_at: v.created_at, last_attempt_at: v.last_attempt_at || null, sent_at: v.sent_at || null, mail_mode: v.mail_mode || null, consent_version: v.consent_version, consent_at: v.consent_at, fields_sent: v.fields_sent || [],
  stale: v.status === 'sending' && v.last_attempt_at ? Date.now() - Date.parse(v.last_attempt_at) > STALE_MS : false, needs_family: v.status !== 'sent' && v.status !== 'sunk' && consentIsOld(v), maybe_delivered: v.maybe_delivered === true, needs_confirm: v.status !== 'sent' && v.status !== 'sunk' && (v.status === 'unconfirmed' || v.status === 'sending' || v.maybe_delivered === true), subject: subjectOf(v), updated_at: updatedAt });
async function counts() { const rows = await db.query("SELECT value->>'status' AS status, count(*)::int AS n FROM settings WHERE key LIKE $1 GROUP BY 1", [PREFIX + '%']); const o = { pending: 0, sending: 0, sent: 0, sunk: 0, failed: 0, unconfirmed: 0, held: 0 }; rows.forEach((r) => { o[r.status] = r.n; }); return o; }
async function setSwitch(enabled, actor) {
  await db.query("INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()", [SWITCH_KEY, JSON.stringify(enabled === true), actor]);
  await db.query("INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ($1, 'referral.switch', 'setting', $2, $3::jsonb)", [actor, SWITCH_KEY, JSON.stringify({ enabled: enabled === true })]);
}
// A retry from the administration is a NEW decision to send, so what made the first send lawful is checked again now, against the catalog as it is today: the stop switch is open, the service and the price are
// still offered (approved, public, cleared) on the same engagement, the SAME provider is still the one active provider, the price is the one the family saw, the request still belongs to the topic, and the provider's
// address is still the one that stood behind the request: a message never goes to an address, or about a person, that was not there when the family confirmed. When any of this fails nothing is claimed and nothing is
// sent: the referral is held with the reason and handled by hand.
const OFFER_REASONS = { offer_unavailable: 'השירות או המחיר כבר אינם מוצעים, או שההתקשרות אינה פעילה', offer_ambiguous: 'למחיר מקושר יותר מנותן שירות פעיל אחד', provider_changed: 'נותן השירות או ההתקשרות השתנו מאז שהמשפחה אישרה',
  service_changed: 'השירות או המחיר המקושר השתנו מאז שהמשפחה אישרה', price_changed: 'המחיר השתנה מאז שהמשפחה אישרה', topic_changed: 'תחום השירות השתנה', bad_recipient: 'אין לנותן השירות כתובת דוא״ל תקינה', recipient_changed: 'כתובת הדוא״ל של נותן השירות השתנתה מאז שהפנייה התקבלה' };
// F3 (audit 3.12): the applicant row keeps the FIRST details of a phone number (ON CONFLICT (phone) in kaspchem-lead.js), so a retry that rebuilt the message from that row could send one person's name and
// e-mail (and make it the Reply-To) for another person's request. The ledger therefore keeps a fingerprint of the exact contact tuple the family typed and confirmed for THIS request: a salted hash (the
// salt and the method of the IP hash in kaspchem-lead.js, plus a label so the two can never be mixed), never the details. A retry hashes the applicant row the same way and sends only when it is the same
// tuple. Name and e-mail are compared as the intake stores them (whitespace collapsed, e-mail lower-case); the phone as digits. Anything else holds the referral (no attempt used) for manual handling.
// A ledger row that has no fingerprint (written before this check existed) cannot be verified, so it is held as well: the pilot has no such rows, and sending to an unverified person is the worse error.
const normText = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
// The salt of the fingerprints. In front of the PRODUCTION database a real one is required: without it the automatic route is refused and nothing is retried (a fingerprint of a name and a phone number
// made with a public default is guessable). Elsewhere a fixed development value keeps tests and local runs working. The ledger also keeps an id of the salt that made its fingerprint, so a rotated salt is
// reported as what it is ("cannot verify any more") and never as "another person".
const saltValue = () => String(process.env.KASPCHEM_HASH_SALT || '');
const saltReady = () => saltValue() !== '' && saltValue() !== 'dev-salt';
const saltMaterial = () => saltValue() || 'dev-salt';
const saltId = () => crypto.createHash('sha256').update('kaspchem-salt-id|' + saltMaterial()).digest('hex').slice(0, 12);
const contactHash = (a) => crypto.createHash('sha256').update(saltMaterial() + '|contact|' + JSON.stringify([normText(a.name), String(a.phone == null ? '' : a.phone).replace(/\D/g, ''), normText(a.email).toLowerCase()])).digest('hex').slice(0, 32);
const CONTACT_REASONS = { contact_changed: 'פרטי הפונה ברשומה (שם או דוא״ל) שונים מהפרטים שהפונה אישר להעברה בפנייה הזו. נדרש טיפול ידני', contact_unverified: 'אי אפשר לאמת שפרטי הפונה ברשומה הם אלה שאושרו להעברה (להפניה אין טביעת אצבע של הפרטים). נדרש טיפול ידני',
  salt_missing: 'מפתח הגיבוב (KASPCHEM_HASH_SALT) אינו מוגדר, ולכן אי אפשר לאמת את פרטי הפונה', salt_changed: 'מפתח הגיבוב הוחלף מאז שהפנייה התקבלה, ולכן אי אפשר עוד לאמת את פרטי הפונה. נדרש טיפול ידני' };
const contactCheck = (v, applicant, dbEnv) => {
  if (dbEnv === 'production' && !saltReady()) return 'salt_missing';
  if (!v.contact_hash) return 'contact_unverified';
  if (v.contact_key && v.contact_key !== saltId()) return 'salt_changed';
  return v.contact_hash === contactHash(applicant) ? null : 'contact_changed';
};
async function stillOffered(v, requestTopic) {
  const r = await engagement.offeredService(v.pricing_id);
  if (r.ambiguous) return { ok: false, reason: 'offer_ambiguous' };
  if (!r.offer) return { ok: false, reason: 'offer_unavailable' };
  const o = r.offer;
  if (Number(o.professional_id) !== Number(v.professional_id)) return { ok: false, reason: 'provider_changed' };
  if (Number(o.service_id) !== Number(v.service_id) || Number(o.pricing_id) !== Number(v.pricing_id)) return { ok: false, reason: 'service_changed' };
  if ((o.price == null ? null : Number(o.price)) !== (v.price == null ? null : Number(v.price))) return { ok: false, reason: 'price_changed' };
  const field = v.service_topic || requestTopic;   // set only on a referral that was one of several
  if (!field || o.topic !== field) return { ok: false, reason: 'topic_changed' };
  if (!o.provider_email || !EMAIL_RE.test(o.provider_email)) return { ok: false, reason: 'bad_recipient' };
  if (String(o.provider_email).toLowerCase() !== String(v.recipient || '').toLowerCase()) return { ok: false, reason: 'recipient_changed' };
  return { ok: true };
}
const consentIsOld = (v) => !(Date.now() - Date.parse(v.consent_at) <= FAMILY_FIRST_DAYS * 24 * 60 * 60 * 1000);   // an unreadable date counts as old
async function retry(rid, sid, actor, event, opts) {
  const allowStale = !!(opts && opts.allowStale), confirmed = !!(opts && opts.confirmResend), familyAsked = !!(opts && opts.familyContacted);
  const v = await read(rid, sid); if (!v) throw new HttpError(404, 'not_found');
  if (v.status === 'sent' || v.status === 'sunk') throw new HttpError(409, 'already_sent', 'ההפניה כבר נשלחה. שליחה נוספת אינה מתבצעת.');
  if (Number(v.attempts) >= MAX_ATTEMPTS) throw new HttpError(409, 'attempts_exhausted', 'הגיעו למספר הניסיונות המרבי (' + MAX_ATTEMPTS + '). יש לטפל ידנית.');
  const ctx = await mailContext(event);
  if (!ctx.switchOpen) throw new HttpError(409, 'stopped', 'השליחה האוטומטית עצורה. יש להפעיל אותה מחדש לפני ניסיון נוסף.');
  const [r] = await db.query('SELECT r.id, r.topic, r.findings, a.name, a.phone, a.email FROM treatment_requests r JOIN applicants a ON a.id = r.applicant_id WHERE r.id = $1', [rid]);
  if (!r) throw new HttpError(404, 'not_found');
  if (v.status === 'sending' && !allowStale) { await audit('referral.retry_ignored', rid, { service_id: sid, by: actor, reason: 'attempt_in_progress' }); return view(v, new Date().toISOString()); }   // an attempt is running: it is left alone
  if (!confirmed && (v.status === 'unconfirmed' || v.status === 'sending' || v.maybe_delivered === true)) {   // the earlier message may have arrived: a second one goes out only after a person looked
    await audit('referral.retry_needs_confirm', rid, { service_id: sid, by: actor });
    throw new HttpError(409, 'confirm_required', 'לא ידוע אם ההודעה הקודמת נמסרה. לפני שליחה נוספת בדקו בתיבת "נשלחו" של חשבון הדואר שאין הודעה עם הנושא "' + subjectOf(v) + '", ואז אשרו את השליחה.');
  }
  if (consentIsOld(v) && !familyAsked) {   // more than FAMILY_FIRST_DAYS since the consent: nothing is claimed or sent until a person states that the family was asked
    await audit('referral.retry_needs_family', rid, { service_id: sid, by: actor });
    throw new HttpError(409, 'family_contact_required', 'עברו יותר מ־' + FAMILY_FIRST_DAYS + ' ימים מההסכמה. לפני שליחה פונים קודם למשפחה. אם פניתם והמשפחה עדיין מעוניינת, אשרו את השליחה.');
  }
  const applicant = { name: r.name, phone: r.phone, email: r.email || '' };   // exactly this object is checked below and, if it passes, is what the message is built from
  const contactIssue = contactCheck(v, applicant, ctx.dbEnv);
  if (contactIssue) {   // F3: not the details the family confirmed for this request: held (no attempt used), nothing sent, the administrators are told why
    await finish(rid, sid, Object.assign({ status: 'held', last_error: contactIssue }, doubt(v)), v.status);
    await audit('referral.retry_refused', rid, { service_id: sid, professional_id: v.professional_id, reason: contactIssue, by: actor });
    throw new HttpError(409, contactIssue, 'ההפניה לא נשלחה: ' + CONTACT_REASONS[contactIssue] + '.');
  }
  const check = await stillOffered(v, r.topic);
  if (!check.ok) {
    await finish(rid, sid, Object.assign({ status: 'held', last_error: 'offer_changed:' + check.reason }, doubt(v)), v.status);
    await audit('referral.retry_refused', rid, { service_id: sid, professional_id: v.professional_id, reason: check.reason, by: actor });
    throw new HttpError(409, 'offer_changed', 'ההפניה לא נשלחה: ' + OFFER_REASONS[check.reason] + '.');
  }
  let titles;
  if (v.service_topic) titles = await titlesForService(r.topic, r.findings, v.service_topic);
  else { const topic = await require('./content').loadTopic(r.topic); titles = topic ? titlesOf(topic, r.findings) : []; }
  await audit('referral.retry', rid, Object.assign({ service_id: sid, by: actor }, consentIsOld(v) ? { family_contacted: true } : {}));
  const out = await attempt(v, applicant, titles, ctx, { allowStale, confirmed });
  return view(out || v, new Date().toISOString());
}

module.exports = { precheck, refer, mailContext, hostOf, list, forRequest, forApplicant, counts, setSwitch, retry, summary, titlesOf, titlesForService, buildMessage, keyOf, contactHash, saltId, saltReady, CONSENT_VERSION, MULTI_CONSENT_VERSION, FAMILY_FIRST_DAYS, SWITCH_KEY, PREFIX, MAX_ATTEMPTS, FIELDS_SENT };

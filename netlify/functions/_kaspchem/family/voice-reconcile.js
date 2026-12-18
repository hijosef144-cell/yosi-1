'use strict';
// The daily comparison of voice calls (the lab's analysis and the owner's H-6, 17.12.2026). Our calls are campaigns on the platform (makeCall returns a campaignId); campaignsHistory lists every campaign of the
// system, with no phone numbers, and is not limited by address. Every campaign there that is not in voice_calls, or one of ours with more than one phone, means the key was used by someone else:
// voice calls are stopped at once (a row in voice_counters that dial() reads; no setting is written from here) and the administrators are alerted. Nothing of an answer is kept beyond the ids.
const db = require('../db');
const { logError } = require('../http');
const { opsAlert } = require('../ops-alert');

const URL_CAMPAIGNS = 'https://api.tlivr.com/campaignApi.php', URL_IVR = 'https://api.tlivr.com/ivrFilesApi.php', TIMEOUT_MS = 10000;
const day = (d) => d.toISOString().slice(0, 10);

async function campaigns(fromDate, toDate) {   // both dates always sent: the documented defaults look reversed
  const key = process.env.TECHNOLINE_VOICE_KEY; if (!key) throw Object.assign(new Error('no key'), { code: 'voice_not_configured' });
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(URL_CAMPAIGNS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'campaignsHistory', apiKey: key, fromDate, toDate }), signal: ctl.signal, redirect: 'error' });
    const j = JSON.parse(await r.text());
    if (!Array.isArray(j)) throw Object.assign(new Error('shape'), { code: 'voice_reconcile_shape' });
    return j.map((c) => ({ id: String(c.id), phones: Number(c.total_phones) }));   // only what the comparison needs; a count still "waiting for data" reads as NaN and is not judged
  } finally { clearTimeout(timer); }
}
// pure: which campaigns nobody here asked for, and which of ours reached more than one phone
function judge(ours, theirs) {
  const known = new Set(ours.map((r) => String(r.campaign_id)).filter((x) => x && x !== 'null'));
  return { strangers: theirs.filter((c) => !known.has(c.id)).map((c) => c.id), crowded: theirs.filter((c) => known.has(c.id) && c.phones > 1).map((c) => c.id) };
}
async function stop(reason) { await db.query("INSERT INTO voice_counters (key, period, n) VALUES ('kill', 'on', 1) ON CONFLICT (key, period) DO NOTHING"); await opsAlert('כניסה קולית נעצרה אוטומטית', reason + ' נדרשת בדיקה, ואז החלפת מפתח בטכנוליין. ההפעלה מחדש: מחיקת השורה kill/on בטבלה voice_counters.'); }
// Calls from a SIP extension (outboundCalls, source=extension): Kaspchem uses none, so any row is a sign of a leaked key. Only the count is read; no number, target or recording is kept.
async function extensionCalls(fromDate, toDate) {
  const key = process.env.TECHNOLINE_VOICE_KEY; if (!key) throw Object.assign(new Error('no key'), { code: 'voice_not_configured' });
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(URL_IVR, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'outboundCalls', apiKey: key, from: fromDate, to: toDate, source: 'extension', limit: '100' }).toString(), signal: ctl.signal, redirect: 'error' });
    const j = JSON.parse(await r.text()), rows = Array.isArray(j) ? j : Array.isArray(j.calls) ? j.calls : Array.isArray(j.data) ? j.data : null;
    if (!rows) throw Object.assign(new Error('shape'), { code: 'voice_reconcile_shape' });
    return rows.filter((x) => String(x.source || 'extension') === 'extension').length;
  } finally { clearTimeout(timer); }
}
async function run(now) {
  if (!process.env.TECHNOLINE_VOICE_KEY || process.env.CONTEXT !== 'production') return { skipped: true };
  const to = now || new Date(), from = new Date(to.getTime() - 2 * 86400000), out = { campaigns: 'unverified' };
  // campaignsHistory answers 500 today (the lab, 16.12): tried, and when it fails it fails quietly, without stopping anything and without logging what came back
  try {
    const theirs = await campaigns(day(from), day(to)), ours = await db.query("SELECT campaign_id FROM voice_calls WHERE created_at > $1::date - interval '1 day' AND campaign_id IS NOT NULL", [day(from)]), v = judge(ours, theirs);
    out.campaigns = theirs.length; out.strangers = v.strangers.length; out.crowded = v.crowded.length;
    if (v.strangers.length || v.crowded.length) await stop('נמצאו ' + v.strangers.length + ' קמפיינים שלא יזמנו ו־' + v.crowded.length + ' קמפיינים שלנו עם יותר ממספר אחד.');
  } catch (e) { logError('voice-reconcile', { code: 'campaigns_unavailable' }); }
  try { out.extension = await extensionCalls(day(from), day(to)); if (out.extension > 0) await stop('נמצאו ' + out.extension + ' שיחות יוצאות משלוחת SIP, שכספכם לא משתמשת בה.'); }
  catch (e) { logError('voice-reconcile', { code: 'outbound_unavailable' }); out.extension = 'unverified'; }
  out.playback = await playbackSweep();
  return out;
}
// P1 (the owner, 17.12: every campaign, not only the ones that failed): the replay of EVERY campaign of ours of the last two days is read again on the platform, also one confirmed off before.
// One that is not off is switched off again (set and read only, never a call), up to three times with a short wait; still not off: the administrators are alerted. Only ids and counts are logged.
async function playbackSweep() {
  const voice = require('./voice'), out = { checked: 0, off: 0, fixed: 0, failed: 0 };
  const rows = await db.query(`SELECT DISTINCT campaign_id FROM voice_calls WHERE outcome = 'queued' AND campaign_id IS NOT NULL AND created_at > now() - interval '2 days'`);
  for (const r of rows) {
    out.checked++;
    if ((await voice.playbackNow(r.campaign_id, TIMEOUT_MS)).ok) { out.off++; await db.query("INSERT INTO voice_playback (campaign_id, state, tries) VALUES ($1, 'off', 0) ON CONFLICT (campaign_id) DO UPDATE SET state = 'off', updated_at = now()", [r.campaign_id]); continue; }
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) { if (i) await new Promise((res) => setTimeout(res, 1500)); ok = (await voice.settle(r.campaign_id, TIMEOUT_MS)).ok; }
    if (ok) { out.fixed++; await db.query("INSERT INTO voice_playback (campaign_id, state, tries) VALUES ($1, 'off', 1) ON CONFLICT (campaign_id) DO UPDATE SET state = 'off', updated_at = now()", [r.campaign_id]); }
    else { out.failed++; logError('voice-reconcile', { code: 'playback_not_off', campaignId: String(r.campaign_id).slice(0, 40) }); await db.query("INSERT INTO voice_playback (campaign_id, state, tries) VALUES ($1, 'failed', 0) ON CONFLICT (campaign_id) DO UPDATE SET state = 'failed', updated_at = now()", [r.campaign_id]); }
  }
  if (out.failed) await opsAlert('השמעה חוזרת לא בוטלה', 'בהשוואה היומית נמצאו ' + out.failed + ' קמפיינים שבהם לא אושר ביטול ההשמעה החוזרת, גם אחרי ניסיון חוזר. נדרשת בדיקה בממשק טכנוליין.');
  return out;
}
module.exports = { run, playbackSweep, judge, campaigns, extensionCalls, URL_CAMPAIGNS, URL_IVR };

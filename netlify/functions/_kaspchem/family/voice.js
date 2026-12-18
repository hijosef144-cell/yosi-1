'use strict';
// The second way into the family's personal area: a voice call that reads the one-time code aloud (the owner, 14.12.2026; b5 and b6, 16.12; budget 0 and a flexible adapter, 17.12).
// dial() keeps one shape; HOW it calls is configuration: VOICE_TRANSPORT = 'direct' (Technoline makeCall, voice-technoline.js) or 'relay' (voice-relay.js). Unset: no call at all.
// It calls ONLY when every one of these holds: a transport is configured, the Netlify context is production, VOICE_OTP_ENABLED is '1', the owner's switch private.family_voice_enabled is on,
// the number is on private.voice_only_numbers unless private.voice_open_to_all is true (the test window, 18.12),
// and the atomic caps allow it (per number per hour and per day, and per day for everyone). Nothing is retried; nothing of the number, the code or the answer is logged.
// Local servers and tests use a box instead (setSink), exactly as before.
const crypto = require('crypto');
const db = require('../db');
const offers = require('./offers');
const mailer = require('../provider-mailer');
const { header, logError } = require('../http');
const { opsAlert } = require('../ops-alert');

const SWITCH = 'private.family_voice_enabled';
// The approved words (the owner, H-6, 16-17.12.2026, as the telephony lab relayed them): the code ONCE, because the platform plays the whole template twice (b5); ten minutes (b6); the slogan at the end.
// One template for signing in and for signing up. Fixed here: nothing a request carries can change it.
const TEMPLATE = 'שלום, כאן כספכם. קוד הכניסה שלכם לאזור האישי הוא {code}. הקוד תקף עשר דקות. אם לא ביקשתם קוד, אפשר לנתק. כספכם — אל תוותרו על שלכם.';
// Where a call may go (S1): an Israeli mobile, and a landline only once its own test call passed (VOICE_ALLOW_LANDLINE=1; the owner allowed landlines subject to that test). Never 1-700/800/900 or other 1XXX,
// short codes, abroad, 070, 01, or Kaspchem's own number.
const OWN_NUMBER = '0765674070';
function destination(raw) {
  let p = String(raw || '').replace(/[\s-]/g, '');
  if (/^\+972/.test(p)) p = '0' + p.slice(4); else if (/^00972/.test(p)) p = '0' + p.slice(5);
  if (p === OWN_NUMBER) return null;
  if (/^05\d{8}$/.test(p)) return p;
  if (process.env.VOICE_ALLOW_LANDLINE === '1' && /^(?:0[23489]\d{7}|07[2-9]\d{7})$/.test(p)) return p;
  return null;
}
const CAPS = () => ({ perHour: Number(process.env.VOICE_CAP_NUMBER_HOUR) || 3, perDay: Number(process.env.VOICE_CAP_NUMBER_DAY) || 10, allDay: Number(process.env.VOICE_CAP_ALL_DAY) || 200,
  // signing up with a number nobody verified yet is stricter (S3 to S5): 3 calls a day per number, 3 different numbers a day per address, and a daily total of its own that stops sign-up alone
  newPerDay: Number(process.env.VOICE_CAP_NEW_NUMBER_DAY) || 3, ipNumbersDay: Number(process.env.VOICE_CAP_IP_NUMBERS_DAY) || 3, signupDay: Number(process.env.VOICE_CAP_SIGNUP_DAY) || 50 });
let sink = null, sinkPlayback = 'off', sinkN = 0;   // local servers and tests only; sinkPlayback: what the box answers about replay ('off' or 'fail')
const setSink = (on, o) => { sink = on ? [] : null; sinkPlayback = (o && o.playback) || 'off'; };
// true only while calls go to the local box (local servers, tests): the page then says that no real call is made
const demo = () => sink !== null;
const calls = () => (sink || []).slice();

function transport() {
  const t = process.env.VOICE_TRANSPORT;
  return t === 'direct' ? require('./voice-technoline') : t === 'relay' ? require('./voice-relay') : null;
}
async function allowed() {
  if (!transport() || process.env.CONTEXT !== 'production' || process.env.VOICE_OTP_ENABLED !== '1') return false;
  const s = await offers.settings([SWITCH]); return s[SWITCH] === true;
}
const killed = async () => (await db.query("SELECT 1 AS x FROM voice_counters WHERE key = 'kill' AND period = 'on'")).length > 0;
async function ready(event) {
  if (await killed()) return false;   // stopped by the daily comparison or by three failed replay switches in a row: the way is not offered at all
  if (!sink) return allowed();
  const s = await offers.settings(['meta.environment', SWITCH]), host = String(header(event, 'host') || '').toLowerCase().replace(/:\d+$/, '');
  return s[SWITCH] === true && s['meta.environment'] !== 'production' && !mailer.PRODUCTION_HOSTS.includes(host);
}
// each digit on its own, as the platform reads them
const spoken = (code) => TEMPLATE.replace('{code}', code.split('').join(', '));
const salt = () => process.env.KASPCHEM_HASH_SALT || 'dev-salt';
const numberKey = (phone) => crypto.createHash('sha256').update(salt() + '|voice|' + phone).digest('hex').slice(0, 24);
// one statement per cap: the row is locked by the update, so two calls at once cannot both pass the last place
async function take(key, period, cap) {
  const r = await db.query('INSERT INTO voice_counters (key, period, n) VALUES ($1, $2, 1) ON CONFLICT (key, period) DO UPDATE SET n = voice_counters.n + 1 WHERE voice_counters.n < $3 RETURNING n', [key, period, cap]);
  return r.length > 0;
}
const fail = (code) => Object.assign(new Error(code), { code });
async function record(k, purpose, outcome, r) { await db.query('INSERT INTO voice_calls (number_hash, purpose, call_id, campaign_id, outcome) VALUES ($1, $2, $3, $4, $5)', [k, purpose, r && r.callId ? r.callId : null, r && r.campaignId ? r.campaignId : null, outcome]); }
// o: { purpose: 'signin' | 'signup' | 'link', from: the hashed address of the request }. Throws on any refusal; the caller answers the family the same way whatever happened (S6).
async function dial(phone, code, o) {
  const opts = o || {};
  if (sink) { sink.push({ to: phone, text: spoken(code), at: new Date().toISOString(), purpose: opts.purpose || 'signin' }); const campaignId = 'sink-' + (++sinkN); return { queued: true, campaignId, playback: await firstPlayback(campaignId) }; }
  if (!(await allowed())) throw fail('voice_not_connected');
  if ((await db.query("SELECT 1 AS x FROM voice_counters WHERE key = 'kill' AND period = 'on'")).length) throw fail('voice_stopped');   // stopped by the daily comparison
  const to = destination(phone);
  if (!to || !/^\d{6}$/.test(code) || TEMPLATE.length > 200) throw fail('voice_bad_request');
  const blocked = (await offers.settings(['private.voice_blocklist']))['private.voice_blocklist'];   // S8: numbers that asked not to be called, or were reported
  const k = numberKey(to);
  if (Array.isArray(blocked) && blocked.includes(k)) throw fail('voice_blocked');
  // test window (the owner, 18.12): closed by default. Until a main administrator opens calls to everyone (private.voice_open_to_all = true, launch day),
  // a call goes only to a number on private.voice_only_numbers. Checked before any cap is taken and before anything leaves; refused like a blocked number.
  const scope = await offers.settings(['private.voice_open_to_all', 'private.voice_only_numbers']);
  if (scope['private.voice_open_to_all'] !== true) {
    const only = Array.isArray(scope['private.voice_only_numbers']) ? scope['private.voice_only_numbers'].map(destination).filter(Boolean) : [];
    if (!only.includes(to)) { logError('family-voice', { code: 'voice_test_only' }); throw fail('voice_test_only'); }
  }
  const now = new Date().toISOString(), day = now.slice(0, 10), hour = now.slice(0, 13), c = CAPS(), signup = opts.purpose === 'signup';
  // every cap is taken before anything leaves; if the database cannot be reached, no call is placed (the error goes up)
  const capped = async () => { await record(k, opts.purpose || 'signin', 'capped'); return fail('voice_cap'); };
  if (!(await take('all', day, c.allDay))) { logError('family-voice', { code: 'voice_daily_cap' }); throw await capped(); }
  if (signup) {
    if (!(await take('signup-all', day, c.signupDay))) { logError('family-voice', { code: 'voice_signup_cap' }); throw await capped(); }   // sign-up alone stops; signing in goes on (S5)
    const [gap] = await db.query("SELECT 1 AS x FROM voice_calls WHERE number_hash = $1 AND created_at > now() - interval '60 seconds' LIMIT 1", [k]);
    if (gap) throw await capped();   // S3: a minute between calls to a number nobody verified
    if (!(await take('new:' + k, day, c.newPerDay))) throw await capped();
    if (opts.from) {   // S4: a few different numbers a day from one address
      const first = await db.query('INSERT INTO voice_counters (key, period, n) VALUES ($1, $2, 1) ON CONFLICT (key, period) DO NOTHING RETURNING n', ['ipnum:' + opts.from + ':' + k, day]);
      if (first.length && !(await take('ipnums:' + opts.from, day, c.ipNumbersDay))) throw await capped();
    }
  }
  if (!(await take('n:' + k, day, c.perDay)) || !(await take('h:' + k, hour, c.perHour))) throw await capped();
  let r;
  try { r = await transport().call({ phone: to, code, template: TEMPLATE }); }
  catch (e) { await record(k, opts.purpose || 'signin', e && e.code === 'voice_uncertain' ? 'uncertain' : 'refused'); throw e; }
  await record(k, opts.purpose || 'signin', 'queued', r);
  r.playback = r.campaignId ? await firstPlayback(r.campaignId) : 'pending';   // without a campaign id the replay cannot be confirmed: the code stays held and is cancelled (P1)
  return r;
}

/* ---- P1 (the owner, 16.12.2026, through the telephony lab): the replay of every campaign is switched off and confirmed before its code can be used ----
   The first try is made right after the call, with a short wait; up to two more tries are made when the family types the code (or by the daily comparison). A try only sets and reads the setting:
   it never places a call. When every try failed, the code is cancelled, the administrators are alerted, and after three such campaigns in a row voice sign-in stops by itself (a 'kill' row, the same
   one the daily comparison writes; dial() and ready() read it). Logs and alerts carry the campaign id and the platform's error code only: never the code, the key or the number. */
const TRIES = 3, FAILS_TO_STOP = 3;
async function settle(campaignId, ms) {
  if (sink) return { ok: sinkPlayback === 'off', errorCode: sinkPlayback === 'off' ? '0' : 'sink' };
  const t = transport(); if (!t || typeof t.playbackOff !== 'function') return { ok: false, errorCode: 'none' };   // a way out that cannot switch replay off never makes a usable code
  return t.playbackOff(campaignId, ms);
}
async function playbackNow(campaignId, ms) {   // read only
  if (sink) return { ok: sinkPlayback === 'off', errorCode: sinkPlayback === 'off' ? '0' : 'sink' };
  const t = transport(); if (!t || typeof t.playbackGet !== 'function') return { ok: false, errorCode: 'none' };
  return t.playbackGet(campaignId, ms);
}
async function note(campaignId, state) {
  const [row] = await db.query("INSERT INTO voice_playback (campaign_id, state, tries) VALUES ($1, $2, 1) ON CONFLICT (campaign_id) DO UPDATE SET state = CASE WHEN voice_playback.state = 'off' THEN 'off' ELSE EXCLUDED.state END, tries = voice_playback.tries + 1, updated_at = now() RETURNING tries", [String(campaignId).slice(0, 40), state]);
  if (state === 'off') await db.query("UPDATE voice_counters SET n = 0 WHERE key = 'playback-fail' AND period = 'run'");   // a success ends a run of failures
  return row.tries;
}
async function firstPlayback(campaignId) {
  const p = await settle(campaignId, 3000);
  await note(campaignId, p.ok ? 'off' : 'pending');
  if (!p.ok) logError('family-voice', { code: 'playback_pending', campaignId: String(campaignId).slice(0, 40), errorCode: p.errorCode });
  return p.ok ? 'off' : 'pending';
}
async function retryPlayback(campaignId) {
  if (!campaignId) return false;
  const p = await settle(campaignId, 3000);
  await note(campaignId, p.ok ? 'off' : 'pending');
  if (!p.ok) logError('family-voice', { code: 'playback_retry_failed', campaignId: String(campaignId).slice(0, 40), errorCode: p.errorCode });
  return p.ok;
}
async function playbackFailed(campaignId) {
  const id = campaignId ? String(campaignId).slice(0, 40) : 'unknown';
  if (campaignId) await db.query("INSERT INTO voice_playback (campaign_id, state, tries) VALUES ($1, 'failed', 0) ON CONFLICT (campaign_id) DO UPDATE SET state = 'failed', updated_at = now() WHERE voice_playback.state <> 'off'", [id]);
  logError('family-voice', { code: 'playback_failed', campaignId: id });
  const [run] = await db.query("INSERT INTO voice_counters (key, period, n) VALUES ('playback-fail', 'run', 1) ON CONFLICT (key, period) DO UPDATE SET n = voice_counters.n + 1 RETURNING n");
  try { await opsAlert('ביטול ההשמעה החוזרת נכשל', 'בקמפיין ' + id + ' לא אושר ביטול ההשמעה החוזרת. הקוד שהושמע בוטל, והמשפחה התבקשה לבקש קוד חדש. כשלים ברצף: ' + run.n + '.'); } catch (e) { logError('family-voice', { code: 'alert_failed' }); }
  if (run.n >= FAILS_TO_STOP) {
    await db.query("INSERT INTO voice_counters (key, period, n) VALUES ('kill', 'on', 1) ON CONFLICT (key, period) DO NOTHING");
    try { await opsAlert('כניסה קולית הושבתה אוטומטית', 'ביטול ההשמעה החוזרת נכשל ב־' + run.n + ' קמפיינים ברצף, ולכן הכניסה הקולית הושבתה. הכניסה בדוא״ל ממשיכה. נדרשת בדיקה מול טכנוליין לפני שמחזירים אותה.'); } catch (e) { logError('family-voice', { code: 'alert_failed' }); }
  }
  return run.n;
}

/* ---- Turnstile (S2), checked on the server: one token, the right site and the right action. Off while no secret is set; then a hosted voice call is refused, since calling without it is not allowed ---- */
async function human(token, action, ip, host) {
  const secret = process.env.TURNSTILE_SECRET; if (!secret) return !!sink;   // local servers and tests: the box stands in
  if (typeof token !== 'string' || token.length > 2048) return false;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret, response: token, remoteip: ip || '' }), signal: ctl.signal });
    const j = await r.json();
    return j.success === true && j.action === action && (!host || String(j.hostname || '').toLowerCase() === host);
  } catch (e) { return false; } finally { clearTimeout(timer); }
}

/* ---- the daily comparison (the lab's analysis): every call the platform lists must be one we asked for; one that is not is a sign that the key leaked ---- */
// ours: rows of voice_calls of the day; theirs: [{ callId, campaignId, time }] as filtered from the platform's report (no number kept). Returns the calls nobody here asked for.
function strangers(ours, theirs) {
  const known = new Set(ours.flatMap((r) => [r.call_id, r.campaign_id].filter(Boolean).map(String)));
  return theirs.filter((t) => !known.has(String(t.callId || '')) && !known.has(String(t.campaignId || '')));
}

module.exports = { demo, TRIES, settle, playbackNow, retryPlayback, playbackFailed, killed, SWITCH, TEMPLATE, OWN_NUMBER, ready, dial, destination, human, strangers, setSink, calls, spoken, allowed, transport, numberKey };

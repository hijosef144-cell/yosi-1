'use strict';
// Technoline makeCall (voice), called directly. Isolated on purpose: no third-party library, nothing else imports the key, and nothing of a request or an answer is ever logged (the answer carries the number).
// The key (TECHNOLINE_VOICE_KEY) belongs to a Technoline system used for voice sign-in ONLY, and lives as a secret of the production context alone (the lab's analysis, 17.12.2026, DIRECT-NETLIFY.md).
// The request is form-urlencoded, without callerId: the contract the lab verified (INTEGRATION-BRIEF, 16.12.2026). A 403 without JSON is the address restriction (infrastructure, not an unknown outcome).
// An answer "OK" means only that the call was queued, never that it was heard. A timeout, a 5xx or an answer that is not JSON is an UNKNOWN outcome: never retried here (the family asks for a new code).
const URL_MAKE_CALL = 'https://api.tlivr.com/ivrFilesApi.php', TIMEOUT_MS = 8000;

async function call(v) {   // v: { phone: '05XXXXXXXX', code: '6 digits', template: '... {code} ...' }
  const key = process.env.TECHNOLINE_VOICE_KEY; if (!key) throw Object.assign(new Error('no key'), { code: 'voice_not_configured' });
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let r, text;
  try {
    r = await fetch(URL_MAKE_CALL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'makeCall', mode: 'voice', apiKey: key, phone: v.phone, cid: String(v.code), voiceText: v.template }).toString(), signal: ctl.signal, redirect: 'error' });
    text = await r.text();
  } catch (e) { throw Object.assign(new Error('uncertain'), { code: 'voice_uncertain' }); } finally { clearTimeout(timer); }
  let j = null; try { j = JSON.parse(text); } catch (e) { j = null; }
  if (!j) throw Object.assign(new Error('refused'), { code: r.status >= 500 ? 'voice_uncertain' : 'voice_infra' });   // 403 without JSON: an address that is not allowed; HTML or a redirect: infrastructure
  if (j.status === 'OK') return { queued: true, callId: j.callId ? String(j.callId).slice(0, 40) : null, campaignId: j.campaignId ? String(j.campaignId).slice(0, 40) : null };
  throw Object.assign(new Error('error'), { code: String(j.errorCode) === '4' ? 'voice_rate' : 'voice_error', providerCode: String(j.errorCode || '').slice(0, 4) });
}
// P1 (the owner, 16.12.2026): switch the campaign's replay off and confirm it. Set, then Get; true only when Get answers errorCode 0 with playInHistory and callbackPlayback both "no".
// Idempotent and never a call: whoever retries this never dials again. Never throws; nothing of an answer is logged here.
const URL_CAMPAIGN = 'https://api.tlivr.com/campaignApi.php';
async function post(body, ms) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(URL_CAMPAIGN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, redirect: 'error' }); return JSON.parse(await r.text()); }
  finally { clearTimeout(timer); }
}
async function playbackOff(campaignId, ms) {
  const key = process.env.TECHNOLINE_VOICE_KEY, id = Number(campaignId); if (!key || !Number.isSafeInteger(id) || id <= 0) return { ok: false, errorCode: 'bad' };
  const t = ms || 10000;
  try {
    const set = await post({ action: 'campaignPlaybackSet', apiKey: key, campaignId: id, playInHistory: 'no', callbackPlayback: 'no' }, t);
    if (!set || String(set.errorCode) !== '0') return { ok: false, errorCode: String(set && set.errorCode != null ? set.errorCode : 'shape').slice(0, 6) };
    const got = await post({ action: 'campaignPlaybackGet', apiKey: key, campaignId: id }, t);
    const ok = !!got && String(got.errorCode) === '0' && got.playInHistory === 'no' && got.callbackPlayback === 'no';
    return { ok, errorCode: String(got && got.errorCode != null ? got.errorCode : 'shape').slice(0, 6) };
  } catch (e) { return { ok: false, errorCode: 'net' }; }
}
// Read only: is the campaign's replay off now? (the daily comparison reads every campaign, also those confirmed before)
async function playbackGet(campaignId, ms) {
  const key = process.env.TECHNOLINE_VOICE_KEY, id = Number(campaignId); if (!key || !Number.isSafeInteger(id) || id <= 0) return { ok: false, errorCode: 'bad' };
  try { const got = await post({ action: 'campaignPlaybackGet', apiKey: key, campaignId: id }, ms || 10000); return { ok: !!got && String(got.errorCode) === '0' && got.playInHistory === 'no' && got.callbackPlayback === 'no', errorCode: String(got && got.errorCode != null ? got.errorCode : 'shape').slice(0, 6) }; }
  catch (e) { return { ok: false, errorCode: 'net' }; }
}
module.exports = { call, playbackOff, playbackGet, URL_MAKE_CALL, URL_CAMPAIGN };

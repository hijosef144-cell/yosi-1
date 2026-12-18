'use strict';
// The same call through a relay of our own, if one is ever set up (none is: the owner set the telephony budget at 0, 17.12.2026). Kept so that dial() can change its way out by configuration alone.
// The relay holds the Technoline key; here only the signing secret (VOICE_RELAY_SECRET). HMAC-SHA256 over time.nonce.body, a 60-second window and a one-time nonce are checked by the relay.
const crypto = require('crypto');
const TIMEOUT_MS = 8000;
function sign(secret, time, nonce, body) { return crypto.createHmac('sha256', secret).update(time + '.' + nonce + '.' + body).digest('hex'); }
async function call(v) {
  const url = process.env.VOICE_RELAY_URL, secret = process.env.VOICE_RELAY_SECRET;
  if (!url || !/^https:\/\//.test(url) || !secret) throw Object.assign(new Error('no relay'), { code: 'voice_not_configured' });
  const body = JSON.stringify({ action: 'makeCall', phone: v.phone, cid: String(v.code) }), time = String(Math.floor(Date.now() / 1000)), nonce = crypto.randomBytes(16).toString('hex');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let r, j = null;
  try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kc-Time': time, 'X-Kc-Nonce': nonce, 'X-Kc-Sig': sign(secret, time, nonce, body) }, body, signal: ctl.signal, redirect: 'error' }); j = await r.json().catch(() => null); }
  catch (e) { throw Object.assign(new Error('uncertain'), { code: 'voice_uncertain' }); } finally { clearTimeout(timer); }
  if (j && j.status === 'OK') return { queued: true, callId: j.callId ? String(j.callId).slice(0, 40) : null };
  throw Object.assign(new Error('error'), { code: !j ? 'voice_uncertain' : 'voice_error' });
}
module.exports = { call, sign };

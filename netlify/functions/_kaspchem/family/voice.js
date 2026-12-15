'use strict';
// The second way into the family's personal area: a voice call that reads the one-time code aloud, for a phone that receives no text messages (the owner, 14.12.2026).
// NOT CONNECTED: no calling service was chosen yet, so on a hosted site ready() is always false, the page does not offer the call, and a request for one is refused. What exists is everything around the call
// (the code, its limits, the sign-in) and a box that stands in for it on the local servers. Connecting a service means: an adapter in dial(), its account in the environment, a real test call, and only then
// the owner's switch private.family_voice_enabled.
const offers = require('./offers');
const mailer = require('../provider-mailer');
const { header } = require('../http');

const SWITCH = 'private.family_voice_enabled';
let sink = null;   // local servers and tests only
const setSink = (on) => { sink = on ? [] : null; };
const calls = () => (sink || []).slice();

async function ready(event) {
  if (!sink) return false;
  const s = await offers.settings(['meta.environment', SWITCH]), host = String(header(event, 'host') || '').toLowerCase().replace(/:\d+$/, '');
  return s[SWITCH] === true && s['meta.environment'] !== 'production' && !mailer.PRODUCTION_HOSTS.includes(host);
}
// each digit on its own, and the whole code twice: it is written down by hand
const spoken = (code) => { const d = code.split('').join(', '); return 'שלום, כאן כספכם. קוד הכניסה שלכם לאזור האישי הוא: ' + d + '. שוב: ' + d + '. הקוד תקף לעשר דקות. אין למסור אותו לאיש.'; };
async function dial(phone, code) {
  if (!sink) throw Object.assign(new Error('no calling service'), { code: 'voice_not_connected' });
  sink.push({ to: phone, text: spoken(code), at: new Date().toISOString() });
}

module.exports = { SWITCH, ready, dial, setSink, calls, spoken };

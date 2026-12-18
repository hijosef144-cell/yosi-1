'use strict';
// "Send me the results only" (the owner's decisions s-9, s-9a, s-10, s-11, 15.12.2026): a summary by mail, and nothing else. No case, no item, no message to any provider, no account, no saving, no identity detail.
// The findings are computed here again from the stored content (what the page claims about them is not read). The summary holds the areas and the services found (without the ones the family took out),
// that it is a preliminary check and not an entitlement, and a link to check again: no price, no provider, no answer.
// Signed in: to the address of the account, with no code, and the saved questionnaire is NOT touched (s-11). Not signed in: only after a code of the purpose "results" proved the address (portal.proveForResults).
const crypto = require('crypto');
const db = require('../db');
const mailer = require('../provider-mailer');
const { HttpError, clientIp, logError } = require('../http');
const F = require('../../../../kaspchem/assets/family-engine.js');
const offers = require('./offers');
const outbox = require('./outbox');
const messages = require('./messages');
const portal = require('./portal');
const { throttle, ipHash } = require('./submit');

const hashOf = (email) => crypto.createHash('sha256').update((process.env.KASPCHEM_HASH_SALT || 'dev-salt') + '|results|' + email).digest('hex').slice(0, 32);

function summaryOf(content, b, st) {
  if (!['family', 'focus'].includes(b.entry)) throw new HttpError(400, 'bad_entry');
  const view = { available: offers.available(st), modules: null, questions: null };
  if (b.entry === 'focus') {
    const ok = content.modules.map((m) => m.id).filter((m) => m !== 'profile');
    if (!Array.isArray(b.areas) || !b.areas.length || !b.areas.every((a) => ok.includes(a))) throw new HttpError(400, 'bad_entry');
    view.modules = b.areas;
  }
  if (!F.validate(content, b.answers, view)) throw new HttpError(409, 'bad_answers', 'השאלון השתנה בינתיים. חזרו לתשובות ונסו שוב.');
  const off = Array.isArray(b.off) ? b.off : [], found = F.evaluate(content, b.answers, view).offers.filter((o) => !off.includes(o.key));
  if (!found.length) throw new HttpError(400, 'nothing_found', 'לא נמצאו שירותים לסיכום.');
  const areas = F.areas(content, found).map((a) => { const items = found.filter((o) => o.module === a.id).map((o) => ({ key: o.key, title: (b.entry === 'focus' && F.offer(content, o.key).focusTitle) || F.offer(content, o.key).title })); return { id: a.id, name: a.name, items, services: items.map((it) => it.title) }; });
  return areas;
}

async function send(event, headers, b) {
  const content = await offers.openContent(), st = await offers.states(content);
  await throttle(ipHash(clientIp(event)), 'results-ip', Number(process.env.KASPCHEM_RATE_MAX) || 10);
  let to = null, signedIn = false, accountId = null;
  try { const me = await portal.session(headers, 'family'); if (me) accountId = me.id; if (me && !String(me.email).startsWith('tel:')) { to = me.email; signedIn = true; } } catch (e) { if (!(e instanceof HttpError)) throw e; }
  const areas = summaryOf(content, b, st);   // the answers are checked before any code is used
  if (!to) to = await portal.proveForResults(event, b);
  // a signed-in family with a questionnaire saved in its personal area goes on from there; it is never told to start over (the owner, 17.12)
  const saved = accountId ? (await db.query("SELECT 1 AS x FROM family_drafts WHERE account_id = $1 AND status = 'open' LIMIT 1", [accountId])).length > 0 : false;
  const base = outbox.base(event), recheck = base + '/kaspchem/family';
  // the summary PDF (s-9a): the areas, the services and a line about each, made here from what the server computed; the body of the mail holds the same summary as text
  const pdf = require('./results-pdf').make(areas, saved ? base + '/kaspchem/my' : recheck, { saved }), art = pdf ? { pdf } : null, line = require('./results-pdf').line;
  const asText = areas.map((a) => ({ name: a.name, services: a.items.map((it) => line(it.key) ? it.title + ' – ' + line(it.key) : it.title) }));
  const ctx = await outbox.context(event);
  let state = 'failed';
  try {
    if (!ctx.switchOpen) throw Object.assign(new Error('mail_switch_closed'), { code: 'mail_switch_closed' });
    await mailer.send(Object.assign({ to }, messages.resultsSummary({ areas: asText, recheck: saved ? base + '/kaspchem/my' : recheck, saved, art })), ctx);
    state = 'sent';
  } catch (e) { logError('family-results', { code: (e && e.code) || 'mail' }); }
  await db.query("INSERT INTO result_mails (email_hash, asked_by, origin, state, sent_at) VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'sent' THEN now() END)", [hashOf(to), ipHash(clientIp(event)), b.station === true ? 'station' : 'home', state]);
  if (state !== 'sent') throw new HttpError(503, 'not_sent', 'השליחה לא הצליחה. שום דבר לא נמחק. אפשר לנסות שוב.');
  return { sent: true, to, signedIn };
}

module.exports = { send, summaryOf };

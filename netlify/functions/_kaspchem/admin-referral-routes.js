'use strict';
// The administration of the automatic referral to providers (owner decision of 3.12.2026): follow-up and supervision only. Nothing here sends on its own and nothing is approved here:
// the family's request has already been sent (or held, or has failed) by the time it appears. What an administrator can do is look, STOP the sending at once, switch it on again,
// and retry a referral that failed or was held (each retry is one attempt, at most 3 in all, one at a time, and a referral that was sent is never sent again). Where the earlier message may have arrived,
// the retry needs confirm_resend: the administrator's statement that it is not in the sent mail. More than 14 days after the family's consent it needs family_contacted: the statement that the family was asked first.
const { HttpError, logError } = require('./http');
const referral = require('./referral');
const mailer = require('./provider-mailer');

function register(on, deps) {
  const { idOf } = deps;   // deps.audit writes the journal row of the self-test

  // The state of the whole route, for the screen: the stop switch, what the mailer would do for THIS request's host and database (live / sink / blocked and why), the counts, the latest referrals.
  on('GET', '/referrals', async (c) => {
    const ctx = await referral.mailContext(c.event); const d = mailer.decide(ctx);
    return { enabled: ctx.switchOpen === true, environment: ctx.dbEnv || null, host: ctx.host || null, mail: { mode: d.mode, reason: d.reason, sink_messages: d.mode === 'sink' ? mailer.sinkMessages().length : null },
      counts: await referral.counts(), max_attempts: referral.MAX_ATTEMPTS, referrals: await referral.list(200) };
  });
  // THE STOP. Closing it ends the offer on the site at once (the public answer is cached for a minute at most) and every referral not yet sent is held. Opening it again is the same call.
  on('PUT', '/referrals/switch', async (c) => {
    if (typeof c.body.enabled !== 'boolean') throw new HttpError(400, 'enabled_required', 'יש לציין אם להפעיל או לעצור');
    await referral.setSwitch(c.body.enabled, c.me.email);
    return { enabled: c.body.enabled };
  });
  // The referrals of one request, for its page.
  on('GET', '/referrals/request/(\\d+)', async (c, id) => ({ referrals: await referral.forRequest(idOf(id)) }));
  // A mail check that touches NO provider and NO family: one clearly labelled message to the signed-in administrator's OWN address, through the same mailer and the same rules (live only on a production host
  // with every condition, a sink everywhere else). It is how the owner proves, once, that the mail account works in production without sending anything to a provider. The stop switch is not needed for it.
  on('POST', '/referrals/self-test', async (c) => {
    const ctx = Object.assign({}, await referral.mailContext(c.event), { switchOpen: true });
    try {
      const r = await mailer.send({ to: c.me.email, subject: 'כספכם: בדיקת תשתית דואר (זו אינה פנייה של משפחה)', text: 'זו הודעת בדיקה שביקשת ממסך "הפניות לספקים" בניהול כספכם. היא נשלחה רק אליך. לא נשלח דבר לנותן שירות ולא למשפחה.', html: '<p dir="rtl">זו הודעת בדיקה שביקשת ממסך "הפניות לספקים" בניהול כספכם. היא נשלחה רק אליך. לא נשלח דבר לנותן שירות ולא למשפחה.</p>' }, ctx);
      await deps.audit(c.me.email, 'referral.self_test', 'setting', 'mail', { mode: r.mode });
      return { mode: r.mode };
    } catch (e) {
      if (e && e.code === 'mail_blocked') throw new HttpError(409, 'mail_blocked', 'השליחה חסומה בסביבה הזו (' + e.reason + ')');
      logError('referral-self-test', e); throw new HttpError(502, 'mail_failed', 'השליחה נכשלה. פרטים ביומן השרת.');
    }
  });
  // One more attempt for a referral that failed or was held (or, knowingly, one that crashed while sending: allow_stale; or one that may have arrived: confirm_resend).
  on('POST', '/referrals/(\\d+)/(\\d+)/retry', async (c, rid, sid) => {
    const out = await referral.retry(idOf(rid), idOf(sid), c.me.email, c.event, { allowStale: c.body.allow_stale === true, confirmResend: c.body.confirm_resend === true, familyContacted: c.body.family_contacted === true });
    return { referral: out };
  });
}

module.exports = { register };

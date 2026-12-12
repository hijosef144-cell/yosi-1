'use strict';
// 1.1 item 16 (owner, 7.12): a family chooses several services at once. One form, one set of contact details; every chosen service becomes its OWN request, with its own consent record, its own duplicate
// guard and its own referral to its own provider, which learns nothing about the other services. Everything that a single referral requires is required of each one (referral.js).
// Closed by default: public.multi_service_enabled must be true, in addition to the request gate and the referral stop switch. While it is not, the public pages and the intake behave exactly as before.
const db = require('./db');
const referral = require('./referral');
const referralGuard = require('./referral-guard');
const contactNote = require('./contact-note');
const { HttpError, logError } = require('./http');
const { opsAlert } = require('./ops-alert');

const SWITCH_KEY = 'public.multi_service_enabled';
const MAX_SERVICES = 6;

async function enabled() {
  const rows = await db.query('SELECT value FROM settings WHERE key = $1', [SWITCH_KEY]);
  return rows.length > 0 && rows[0].value === true;
}

// Before anything is stored: every chosen service is offered right now and confirmed. One that is not refuses the whole submission, so a family never learns later that part of what it confirmed was dropped.
async function precheck(event, b) {
  if (!(await enabled())) throw new HttpError(409, 'offer_unavailable', 'בחירת כמה שירותים אינה זמינה כרגע. רעננו את הדף ונסו שוב.');
  const items = b.items;
  if ((b.pricingId !== undefined && b.pricingId !== null) || !Array.isArray(items) || !items.length || items.length > MAX_SERVICES || items.some((i) => !i)) throw new HttpError(400, 'bad_service', 'אפשר לבחור בין שירות אחד ל־' + MAX_SERVICES + ' שירותים.');
  if (b.consentTransfer !== true) throw new HttpError(400, 'transfer_consent_required', 'כדי להעביר את הפניות יש לאשר את תיבת הסימון.');   // one box for all that was chosen (owner, 7.12)
  if (b.consentVersion !== referral.MULTI_CONSENT_VERSION) throw new HttpError(409, 'consent_outdated', 'נוסח ההסכמה באתר התעדכן. רעננו את הדף ושלחו שוב.');
  const offers = []; let ctx = null;
  for (const item of items) {
    const checked = await referral.precheck(event, item.pricingId, null, { anyTopic: true });
    offers.push(checked.offer); ctx = checked.ctx;
  }
  if (new Set(offers.map((o) => o.service_id)).size !== offers.length) throw new HttpError(400, 'duplicate_service', 'אותו שירות נבחר פעמיים.');
  return { offers, ctx };
}

// After the shared checks of the intake. p: { chosen, typed: {name, phone, email}, topic, versionLabel, answers, outcome, findingIds, ipHash }
async function submit(p) {
  const { chosen, typed, topic, versionLabel, answers, outcome, findingIds, ipHash } = p;
  const fingerprint = referral.contactHash(typed), noteBody = contactNote.noteBody(typed);
  const results = [];
  for (const offer of chosen.offers) {   // one after the other: each statement stands alone, and one that fails does not undo the others
    try {
      const rows = await db.query(referralGuard.REQUEST_SQL, [typed.name, typed.phone, typed.email, topic.id, topic.questionnaireId, versionLabel, JSON.stringify(answers), outcome,
        JSON.stringify(findingIds), false, referral.MULTI_CONSENT_VERSION, ipHash, offer.service_id, offer.professional_id, fingerprint, noteBody]);
      if (rows[0].id == null) { await referralGuard.duplicateAnswer(fingerprint, offer); results.push({ offer, duplicate: true }); continue; }
      await referralGuard.remember(fingerprint, offer.service_id, rows[0].id);
      results.push({ offer, rid: Number(rows[0].id), applicantId: Number(rows[0].applicant_id) });
    } catch (e) {
      logError('lead-multi', e);
      results.push({ offer, error: true });
    }
  }

  const stored = results.filter((x) => x.rid);
  const failed = results.filter((x) => x.error);
  if (failed.length === results.length) throw new Error('multi_nothing_stored');
  if (failed.length) await opsAlert('חלק מהבקשות של משפחה לא נקלטו', 'בשליחה אחת של ' + results.length + ' שירותים, ' + failed.length + ' לא נקלטו (המשפחה קיבלה על כך הודעה). הפניות שנקלטו: ' + (stored.map((x) => x.rid).join(', ') || 'אין') + '.');
  if (stored.length > 1) {
    const together = 'המשפחה שלחה כמה בקשות יחד (מספרים ' + stored.map((x) => x.rid).join(', ') + '). לכל שירות בקשה נפרדת והעברה נפרדת; אישור אחד של המשפחה חל על כולן.';
    for (const x of stored) {
      try { await db.query("INSERT INTO request_notes (request_id, author, body) VALUES ($1, 'system:referral', $2)", [x.rid, together]); } catch (e) { logError('lead-multi-note', e); }
    }
  }
  if (stored.length) {
    await opsAlert('התקבלה פנייה חדשה', (stored.length === 1 ? 'התקבלה פנייה חדשה בתחום "' + topic.name + '" (מספר פנייה ' + stored[0].rid + ').'
      : 'התקבלו ' + stored.length + ' פניות חדשות מאותה משפחה, מבדיקה בתחום "' + topic.name + '" (מספרים ' + stored.map((x) => x.rid).join(', ') + ').') + ' הפרטים זמינים בדשבורד בלבד.');
  }

  // The referrals go out together: each creates its own ledger row first and never throws, so one provider's failure or slowness changes nothing for the others.
  await Promise.all(stored.map(async (x) => {
    let titles = [];
    try { titles = await referral.titlesForService(topic.id, findingIds, x.offer.topic); } catch (e) { logError('lead-multi-titles', e); }
    x.referral = await referral.refer({ rid: x.rid, applicantId: x.applicantId, offer: x.offer, applicant: typed, topic, findingIds, ipHash, ctx: chosen.ctx, consentVersion: referral.MULTI_CONSENT_VERSION, serviceTopic: x.offer.topic, titles });
  }));

  // What the family's browser may learn, per service: the names it already saw and the state in words. A repeat says only that it is one.
  return { ok: true, multi: results.map((x) => {
    const who = { service: x.offer.service_name, provider: x.offer.provider_name };
    if (x.duplicate) return Object.assign(who, { duplicate: true });
    if (x.error) return Object.assign(who, { error: true });
    return Object.assign(who, { ref: x.rid, status: x.referral.status, mail_mode: x.referral.mail_mode });
  }) };
}

module.exports = { precheck, submit, enabled, SWITCH_KEY, MAX_SERVICES };

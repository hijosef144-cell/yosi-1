'use strict';
// Operations routes added for the pilot (owner brief of 2.12): the income report per service and provider, and the manual hand-off of a request to a provider.
// They use only what exists (the approved income table, the request, its service and provider, the catalog's engagement state); nothing here sends anything anywhere:
// the hand-off prepares a message that a person copies and sends, after confirming that the family explicitly agreed to the transfer, and writes who did it to the journal.
const { HttpError } = require('./http');
const db = require('./db');
const content = require('./content');
const contactNote = require('./contact-note');
const engagement = require('./catalog-engagement-check');
const referral = require('./referral');

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TRANSFER_CONSENT_VERSION = 'admin-confirmed-2026-12';   // the family's agreement is confirmed by the administrator who hands the request over; the lawyer's wording replaces this label
const OPEN_STATUSES = ['new', 'contacted', 'in_progress', 'awaiting_client'];

const n2 = (v) => Math.round(Number(v || 0) * 100) / 100;
function addTo(map, key, label, row) {
  const a = map.get(key) || { id: key, name: label, requests: 0, approved_revenue: 0, approved_cost: 0, pending_revenue: 0, approved_count: 0 };
  a.requests += row.requests; a.approved_revenue = n2(a.approved_revenue + row.approved_revenue); a.approved_cost = n2(a.approved_cost + row.approved_cost);
  a.pending_revenue = n2(a.pending_revenue + row.pending_revenue); a.approved_count += row.approved_count; map.set(key, a);
}

async function findingTitles(r) {
  const topic = await content.loadTopic(r.topic);
  if (!topic) return [];
  if (topic.kind === 'deep') {
    const deep = await content.loadDeepConfig({ ignoreRequires: true });
    return (r.findings || []).map((s) => { const m = /^(high|missing|low):(.+)$/.exec(String(s)) || [null, 'high', String(s)]; const rule = (deep && deep.rules.find((x) => x.id === m[2])) || {}; return (rule.finding || {}).title || m[2]; });
  }
  return (r.findings || []).map((fid) => { const f = ((topic.rules.find((x) => x.id === fid) || {}).finding) || {}; const t = f.title || fid; return topic.kind === 'router' && f.groupTitle ? f.groupTitle + ': ' + t : t; });
}

// What a provider is told about the check: when the service belongs to a field other than the check's (a request that was one of several), only what is of the service's own field (referral.js).
async function handoffTitles(r) {
  if (r.service_topic && r.service_topic !== r.topic) return referral.titlesForService(r.topic, r.findings, r.service_topic);
  return findingTitles(r);
}

// Everything that must hold before a request may be handed over. Returns the list of what is missing (an empty list = ready) plus the names involved.
async function readiness(rid) {
  const [r] = await db.query(
    `SELECT r.id, r.topic, r.status, r.findings, r.consent_contact, r.service_id, r.professional_id, a.name, a.phone, a.email, s.name AS service_name, s.topic AS service_topic, p.name AS professional_name, ${contactNote.FLAG('r')} AS other_contact
     FROM treatment_requests r JOIN applicants a ON a.id = r.applicant_id LEFT JOIN services s ON s.id = r.service_id LEFT JOIN professionals p ON p.id = r.professional_id WHERE r.id = $1`, [rid]);
  if (!r) throw new HttpError(404, 'not_found');
  const missing = [];
  if (!OPEN_STATUSES.includes(r.status)) missing.push('request_not_open');
  if (r.consent_contact !== true) missing.push('no_contact_consent');
  if (r.other_contact) missing.push('contact_mismatch');   // shared phone: a message built from the record could carry another person's name and e-mail
  if (!r.service_id) missing.push('no_service');
  if (!r.professional_id) missing.push('no_provider');
  if (r.service_id && r.professional_id) {
    const { switchOpen, engaged, available } = await engagement.engagementReady(r.professional_id, r.service_id);   // the catalog is asked in one place (catalog-engagement-check.js); no answer means no
    if (!switchOpen) missing.push('activation_closed');
    if (!engaged) missing.push('engagement_not_active');
    else if (!available) missing.push('provider_unavailable');   // paused, archived or no open capacity at the provider level
  }
  return { r, missing };
}

const REASONS = {
  request_not_open: 'הבקשה כבר סגורה או הועברה לסטטוס סופי', no_contact_consent: 'אין הסכמה לחזרה בנושא הבדיקה', no_service: 'לא נבחר שירות', no_provider: 'לא נבחר נותן שירות',
  activation_closed: 'הפעלת נותני שירות סגורה (מתג נפרד, באישור הבעלים)', engagement_not_active: 'נותן השירות אינו מופעל לשירות הזה בקטלוג',
  provider_unavailable: 'נותן השירות מושהה, בארכיון או ללא קיבולת פנויה',
  contact_mismatch: 'השם והדוא״ל ברשומה אינם של מי שהגיש את הפנייה (טלפון משותף, ראו את הערת המערכת). לא תיבנה הודעה מהרשומה: טיפול ידני אחרי אימות מול הפונה'
};

function register(on, deps) {
  const { audit, idOf } = deps;

  // Income per service and per provider: approved entries only count as income; entries waiting for approval are shown apart; rejected entries are left out. Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD.
  on('GET', '/revenue-report', async (c) => {
    const from = DAY.test(String(c.query.from || '')) ? c.query.from : null, to = DAY.test(String(c.query.to || '')) ? c.query.to : null;
    const rows = await db.query(
      `SELECT r.service_id, s.name AS service_name, r.professional_id, p.name AS professional_name,
              count(DISTINCT r.id)::int AS requests,
              coalesce(sum(v.amount) FILTER (WHERE v.status = 'approved'), 0) AS approved_revenue,
              coalesce(sum(v.cost) FILTER (WHERE v.status = 'approved'), 0) AS approved_cost,
              coalesce(sum(v.amount) FILTER (WHERE v.status = 'pending'), 0) AS pending_revenue,
              (count(v.id) FILTER (WHERE v.status = 'approved'))::int AS approved_count
       FROM revenues v JOIN treatment_requests r ON r.id = v.request_id LEFT JOIN services s ON s.id = r.service_id LEFT JOIN professionals p ON p.id = r.professional_id
       WHERE v.status <> 'rejected' AND ($1::text IS NULL OR v.created_at >= $1::date) AND ($2::text IS NULL OR v.created_at < ($2::date + 1))
       GROUP BY r.service_id, s.name, r.professional_id, p.name ORDER BY s.name NULLS LAST, p.name NULLS LAST`, [from, to]);
    const pairs = rows.map((x) => ({ service_id: x.service_id, service_name: x.service_name || 'לא משויך לשירות', professional_id: x.professional_id, professional_name: x.professional_name || 'לא משויך לנותן שירות', requests: x.requests,
      approved_revenue: n2(x.approved_revenue), approved_cost: n2(x.approved_cost), approved_profit: n2(Number(x.approved_revenue) - Number(x.approved_cost)), pending_revenue: n2(x.pending_revenue), approved_count: x.approved_count }));
    const byService = new Map(), byProvider = new Map(), total = { requests: 0, approved_revenue: 0, approved_cost: 0, pending_revenue: 0, approved_count: 0 };
    for (const x of pairs) {
      addTo(byService, x.service_id || 0, x.service_name, x); addTo(byProvider, x.professional_id || 0, x.professional_name, x);
      total.requests += x.requests; total.approved_revenue = n2(total.approved_revenue + x.approved_revenue); total.approved_cost = n2(total.approved_cost + x.approved_cost); total.pending_revenue = n2(total.pending_revenue + x.pending_revenue); total.approved_count += x.approved_count;
    }
    const fin = (m) => [...m.values()].map((a) => Object.assign(a, { approved_profit: n2(a.approved_revenue - a.approved_cost) })).sort((p, q) => q.approved_revenue - p.approved_revenue || String(p.name).localeCompare(String(q.name), 'he'));
    total.approved_profit = n2(total.approved_revenue - total.approved_cost);
    return { from, to, total, byService: fin(byService), byProvider: fin(byProvider), pairs };
  });

  // Is this request ready to be handed to its provider, and if not, what is missing? (reads only; the answer carries no contact details)
  on('GET', '/requests/(\\d+)/handoff', async (c, id) => {
    const { r, missing } = await readiness(idOf(id));
    return { ready: missing.length === 0, missing: missing.map((k) => ({ code: k, text: REASONS[k] })), service: r.service_name || null, provider: r.professional_name || null, service_id: r.service_id || null, professional_id: r.professional_id || null };
  });

  // The hand-off itself. A person confirms that the family explicitly agreed to pass its contact details to THIS provider (consent_confirmed: true); the answer is a message to copy and send
  // by hand (nothing is sent from here). Only the contact details, the service and the topics found are in it: no raw answers, and nothing sensitive (no ID number, no documents).
  on('POST', '/requests/(\\d+)/handoff', async (c, id) => {
    const rid = idOf(id);
    if (c.body.consent_confirmed !== true) throw new HttpError(400, 'consent_not_confirmed', 'יש לאשר שהמשפחה הסכימה במפורש להעברת פרטיה לנותן השירות');
    const { r, missing } = await readiness(rid);
    // the confirmation belongs to the provider and the service that were shown: if the assignment changed since (another administrator), nothing is recorded and the person confirms again
    if (!Number.isInteger(Number(c.body.professional_id)) || !Number.isInteger(Number(c.body.service_id))) throw new HttpError(400, 'confirm_target_required', 'יש לאשר מול נותן השירות והשירות שהוצגו');
    if (Number(c.body.professional_id) !== Number(r.professional_id) || Number(c.body.service_id) !== Number(r.service_id)) throw new HttpError(409, 'assignment_changed', 'השיוך השתנה מאז שהוצג. בדקו שוב ואשרו מחדש');
    if (missing.length) throw new HttpError(409, 'handoff_not_ready', missing.map((k) => REASONS[k]).join('; '));
    const titles = await handoffTitles(r);
    const message = [
      'פנייה מכספכם (מספר ' + r.id + ')',
      'לכבוד ' + r.professional_name,
      'שירות: ' + r.service_name,
      'שם: ' + r.name, 'טלפון: ' + r.phone, 'דוא״ל: ' + (r.email || '—'),
      titles.length ? 'נושאים שעלו בבדיקה:\n' + titles.map((t) => '• ' + t).join('\n') : '',
      'המשפחה אישרה במפורש להעביר אליך את פרטי הקשר שלה לצורך חזרה בנושא הזה בלבד.',
      'פרטים רגישים (מספר זהות, מסמכים) לא נאספו אצלנו ואינם מועברים כאן. יש לאסוף אותם בערוץ שלך, באישור המשפחה.'
    ].filter(Boolean).join('\n');
    // one statement: the note and the status change (an "awaiting" request becomes "in progress") together; the journal gets who and to whom, never the details
    const note = 'הועבר ל' + r.professional_name + ' (שירות: ' + r.service_name + '), ידנית. אישור המשפחה להעברה (' + TRANSFER_CONSENT_VERSION + ') אושר על ידי ' + c.me.email + '.';
    await db.query("WITH u AS (UPDATE treatment_requests SET status = CASE WHEN status IN ('new','contacted','awaiting_client') THEN 'in_progress' ELSE status END, updated_at = now() WHERE id = $1 RETURNING id) INSERT INTO request_notes (request_id, author, body) SELECT id, $2::text, $3::text FROM u", [rid, c.me.email, note]);
    await audit(c.me.email, 'request.handoff', 'request', rid, { professional_id: r.professional_id, service_id: r.service_id, consent: TRANSFER_CONSENT_VERSION });
    return { message, provider: r.professional_name, service: r.service_name };
  });
}

module.exports = { register, readiness, TRANSFER_CONSENT_VERSION, shownPriceIds: engagement.shownPriceIds, agreementSummary: engagement.agreementSummary };

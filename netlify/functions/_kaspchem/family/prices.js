'use strict';
// The price list: what a family pays, per service and provider. ONE place, the table price_list, changed by the owner in the administration: a number, a percentage, a range, or words
// in place of a number. Without the owner's approval (shown) no family sees a price, and the offer is not given. Kaspchem's own share is in none of these columns, in no answer of this file and in no message.
const db = require('../db');
const { HttpError } = require('../http');
const { cleanText } = require('../validate');
const T = require('../../../../kaspchem/assets/price-text.js');

const MODELS = ['fixed', 'percent', 'percent_min', 'percent_or', 'range', 'quote', 'free'];
const COLS = 'item_key, service_id, professional_id, offer_key, label, price, price_model AS model, percent_low, percent_high, minimum_amount, basis_text, headline, terms_text, open_question, source_note, shown, approved_by, approved_at, updated_by, updated_at';

async function all() { return db.query('SELECT ' + COLS + ' FROM price_list'); }
// What the form says about one offer: one price, or (a refinance) one for each of the two services the adviser will choose between. null: something is missing, so nothing is shown and the offer is not given.
function forOffer(o, rows) {
  const shown = (r) => r && r.shown && T.say(r);
  if (!o.catalogIds.length) { const r = rows.find((x) => x.offer_key === o.key && Number(x.professional_id) === o.providerId), s = shown(r); return s ? [s] : null; }
  const out = o.catalogIds.map((id) => { const r = rows.find((x) => Number(x.service_id) === id && Number(x.professional_id) === o.providerId), s = shown(r); return s ? (o.catalogIds.length > 1 ? Object.assign({ name: r.label }, s) : s) : null; });
  return out.every(Boolean) ? out : null;
}
const lines = (list) => (list || []).map((p) => (p.name ? p.name + ': ' : /מחיר/.test(p.main) ? '' : 'מחיר: ') + T.line(p)).concat((list || []).length > 1 ? [T.EITHER] : []);   // for the letters

/* ---- the administration ---- */
async function list(content) {
  const [rows, services] = await Promise.all([all(), db.query('SELECT ps.service_id, ps.professional_id, ps.agreement_state, s.name AS service, p.name AS provider FROM provider_services ps JOIN services s ON s.id = ps.service_id JOIN professionals p ON p.id = ps.professional_id ORDER BY ps.service_id, ps.professional_id')]);
  const offers = (content && content.offers) || [], uses = (sid, pid) => offers.filter((o) => o.providerId === pid && o.catalogIds.includes(sid)).map((o) => o.title);
  const out = services.map((s) => ({ key: 's' + s.service_id + '-p' + s.professional_id, service_id: Number(s.service_id), professional_id: Number(s.professional_id), service: s.service, provider: s.provider, signed: s.agreement_state === 'signed', offered: uses(Number(s.service_id), Number(s.professional_id)) }));
  for (const o of offers.filter((x) => !x.catalogIds.length)) { const p = services.find((s) => Number(s.professional_id) === o.providerId); out.push({ key: 'o-' + o.key, service_id: null, professional_id: o.providerId, service: o.title, provider: p ? p.provider : null, signed: !!p && p.agreement_state === 'signed', offered: [o.title] }); }
  return { prices: out.map((x) => { const r = rows.find((y) => y.item_key === x.key); return Object.assign(x, { label: r ? r.label : x.service, price: r ? clean(r) : null, says: r ? T.say(r) : null, shown: !!(r && r.shown), question: r ? r.open_question : null, source: r ? r.source_note : null, by: r ? r.updated_by : null, at: r ? r.updated_at : null }); }) };
}
const num = (v) => (v == null ? null : Number(v));
const clean = (r) => ({ model: r.model, price: num(r.price), percent_low: num(r.percent_low), percent_high: num(r.percent_high), minimum_amount: num(r.minimum_amount), basis_text: r.basis_text, headline: r.headline, terms_text: r.terms_text });

const bad = (code, message) => new HttpError(400, code, message);
function amount(v, what, max) { const n = typeof v === 'number' ? v : Number(String(v == null ? '' : v).replace(/[,\s₪%]/g, '')); if (v == null || v === '' || !Number.isFinite(n) || n <= 0 || n > max || Math.round(n * 100) !== n * 100 && Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) throw bad('bad_number', 'יש למלא ' + what + '.'); return Math.round(n * 100) / 100; }
function text(v, max, what) { if (v == null || String(v).trim() === '') return null; const t = cleanText(v, 1, max); if (!t) throw bad('bad_text', what + ': עד ' + max + ' תווים.'); return t; }
// Saved whole, in one step: the price, its terms, and whether families see it. What was there before is kept in the journal; a family that already sent its request keeps the price it was shown (it is copied into the case).
async function save(me, key, b, content, audit) {
  const now = await list(content), x = now.prices.find((p) => p.key === key); if (!x) throw new HttpError(404, 'not_found');
  const model = String(b.model || ''); if (!MODELS.includes(model)) throw bad('bad_model', 'יש לבחור איך נקבע המחיר.');
  const r = { price: null, percent_low: null, percent_high: null, minimum_amount: null, basis_text: null, headline: null };
  if (model === 'fixed') { r.price = amount(b.price, 'את המחיר בשקלים', 1e6); r.basis_text = text(b.basis_text, 80, 'יחידת החיוב'); }   // with its unit, as the mapping table has it (18.12): "לכל ילד"
  if (model === 'percent' || model === 'percent_min' || model === 'percent_or' || model === 'range') { r.percent_low = amount(b.percent_low, 'את האחוז', 100); r.basis_text = text(b.basis_text, 80, 'ממה מחושב האחוז'); }
  if (model === 'range') { r.percent_high = amount(b.percent_high, 'את האחוז הגבוה', 100); if (r.percent_high <= r.percent_low) throw bad('bad_range', 'האחוז השני צריך להיות גבוה מהראשון.'); }
  if (model === 'percent_min' || model === 'percent_or') r.minimum_amount = amount(b.minimum_amount, 'את סכום המינימום', 1e6);
  if (model === 'quote') { r.headline = text(b.headline, 80, 'הנוסח'); if (!r.headline) throw bad('headline_required', 'יש לכתוב איך המחיר נקבע, למשל ״לפי מורכבות התיק״.'); }
  const terms = text(b.terms_text, 300, 'תנאי התמחור'), label = text(b.label, 160, 'שם השירות') || x.service, question = text(b.question, 300, 'מה עוד צריך להחליט'), source = text(b.source, 600, 'מקור המחיר'), show = b.shown === true;
  await db.query(`INSERT INTO price_list (item_key, service_id, professional_id, offer_key, label, price, price_model, percent_low, percent_high, minimum_amount, basis_text, headline, terms_text, open_question, source_note, shown, approved_by, approved_at, updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::boolean, CASE WHEN $16::boolean THEN $17 END, CASE WHEN $16::boolean THEN now() END, $17)
    ON CONFLICT (item_key) DO UPDATE SET label = EXCLUDED.label, price = EXCLUDED.price, price_model = EXCLUDED.price_model, percent_low = EXCLUDED.percent_low, percent_high = EXCLUDED.percent_high, minimum_amount = EXCLUDED.minimum_amount, basis_text = EXCLUDED.basis_text,
      headline = EXCLUDED.headline, terms_text = EXCLUDED.terms_text, open_question = EXCLUDED.open_question, source_note = EXCLUDED.source_note, shown = EXCLUDED.shown, approved_by = EXCLUDED.approved_by, approved_at = EXCLUDED.approved_at, updated_by = EXCLUDED.updated_by, updated_at = now()`,
  [key, x.service_id, x.professional_id, x.service_id == null ? key.slice(2) : null, label, r.price, model, r.percent_low, r.percent_high, r.minimum_amount, r.basis_text, r.headline, terms, question, source, show, me.email]);
  await audit(me.email, 'family.price.save', 'price_list', key, { before: x.price ? Object.assign({}, x.price, { shown: x.shown }) : null, after: Object.assign({ model }, r, { terms_text: terms, shown: show }) });
  return list(content);
}

module.exports = { all, forOffer, lines, list, save };

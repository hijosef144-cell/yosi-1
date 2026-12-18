'use strict';
// The family route: its content and what can be given right now. READ ONLY.
// The wording of the questionnaire is never in this (public) repository: it is a published row of questionnaire_versions with topic 'family'. Without that row, or while public.family_enabled is not true, the route does not exist.
const crypto = require('crypto');
const db = require('../db');
const { HttpError } = require('../http');
const priceList = require('./prices');

const GATE = 'public.family_enabled', MAIL_SWITCH = 'private.family_mail_enabled';

async function settings(keys) {
  const rows = await db.query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [keys]);
  const out = {}; rows.forEach((r) => { out[r.key] = r.value; }); return out;
}
async function isOpen() { return (await settings([GATE]))[GATE] === true; }
async function gateValue() { return (await settings([GATE]))[GATE]; }   // true: open to all; 'admins': only a signed-in administrator (the test before opening); false: closed
async function isInstalled() { const g = await gateValue(); return typeof g === 'boolean' || g === 'admins'; }   // the switch exists, open or closed: the administration may prepare the prices and the services
async function loadContent() {
  const rows = await db.query("SELECT version, content FROM questionnaire_versions WHERE topic = 'family' AND status = 'published'");
  if (!rows.length) return null;
  return Object.assign({}, rows[0].content, { versionLabel: 'family:v' + rows[0].version });
}
async function openContent() {
  const g = await gateValue(); if (g !== true && g !== 'admins') throw new HttpError(404, 'not_open', 'השאלון המשפחתי עדיין לא פתוח.');   // 'admins': the route itself already let only an administrator in
  const c = await loadContent(); if (!c) throw new HttpError(404, 'not_open', 'השאלון המשפחתי עדיין לא פתוח.');
  return c;
}

// How a family sees a provider: the professional name the owner gave it (15.12: no first names). The full name stays in the administration and in the messages to the provider itself.
const labelOf = (content, id, name) => (content && (content.providerLabels || {})[String(id)]) || name || null;

// What a family is asked to prepare after it sent its request. Only what the owner wrote: the text saved in the administration, else the one that came with the content, else nothing at all (an emptied text stays empty).
// when: 'returns' belongs only to a family that reported returned payments.
function guidance(content, key, s) {
  const own = s && s.prep_text != null, base = (content.prep || {})[key] || null, g = own ? { text: s.prep_text, url: s.prep_url || null, when: s.prep_when || 'always' } : base;
  return g && g.text ? { title: (base && base.title) || 'לקראת הטיפול', text: g.text, url: g.url || null, link: g.url ? (base && base.url === g.url && base.link) || 'לקישור' : null, when: g.when === 'returns' ? 'returns' : 'always' } : null;
}

// Per offer: state 'open' (a provider receives it), 'internal' (the owner allowed a call back from Kaspchem, and it is called that) or 'off', with every reason that holds it back.
// Matching is by the offer's own key and the provider named for it, never by a field of interest: two services of one field can never stand in for each other.
async function states(content) {
  const ids = Array.from(new Set(content.offers.map((o) => o.providerId)));
  const [own, pros, eng, prices] = await Promise.all([
    db.query('SELECT * FROM offer_settings'),
    db.query('SELECT p.id, p.name, pp.contact_email, pp.contact_phone, (pp.archived_at IS NOT NULL) AS archived, (pp.paused_until IS NOT NULL AND pp.paused_until > now()) AS paused FROM professionals p LEFT JOIN provider_profiles pp ON pp.professional_id = p.id WHERE p.id = ANY($1::bigint[])', [ids]),
    db.query('SELECT professional_id, service_id, agreement_state, activation FROM provider_services WHERE professional_id = ANY($1::bigint[])', [ids]),
    priceList.all()
  ]);
  const set = {}, pro = {}, out = {};
  own.forEach((r) => { set[r.offer_key] = r; }); pros.forEach((r) => { pro[Number(r.id)] = r; });
  content.offers.forEach((o) => {
    const s = set[o.key] || {}, p = pro[o.providerId], why = [];
    const mine = eng.filter((e) => Number(e.professional_id) === o.providerId), forOffer = o.catalogIds.map((id) => mine.find((e) => Number(e.service_id) === id));
    const signed = (e) => !!e && e.agreement_state === 'signed' && e.activation !== 'paused' && e.activation !== 'retired';
    if (s.route_state !== 'open') why.push(s.route_state === 'internal' ? 'internal_only' : 'not_opened');
    if (!p) why.push('no_provider'); else {
      if (p.archived) why.push('provider_archived');
      if (p.paused) why.push('provider_paused');
      if (!p.contact_email) why.push('no_address');
    }
    if (o.catalogIds.length ? !forOffer.every(signed) : !mine.some(signed)) why.push('no_signed_agreement');
    const price = p ? priceList.forOffer(o, prices) : null;   // in the words the family reads
    if (!price) why.push('no_price');   // nothing is offered without an approved price (or the approved words about it)
    out[o.key] = {
      key: o.key, state: !why.length ? 'open' : s.route_state === 'internal' ? 'internal' : 'off', why,
      provider: p ? { id: Number(p.id), name: p.name, label: labelOf(content, p.id, p.name), email: p.contact_email || null, phone: p.contact_phone || null } : null,
      price,
      prep: guidance(content, o.key, s), share: s.share_fields || [], settings: s
    };
  });
  return out;
}
// A fingerprint of everything the form says about an offer: who receives it, for what price, and which answers go with it. The browser sends back the one it was shown; a different one now means the family
// confirmed something else, and the submission is refused before anything is stored.
const mark = (s) => crypto.createHash('sha256').update(JSON.stringify([s.key, s.state, s.state === 'open' ? [s.provider.id, s.provider.label, s.price, s.share.slice().sort()] : null])).digest('hex').slice(0, 16);
const available = (st) => { const a = {}; Object.keys(st).forEach((k) => { if (st[k].state !== 'off') a[k] = true; }); return a; };

// What the browser receives: an allow-list. Working notes, sources, the owner's review remarks and unconfirmed preparation lists stay here.
const pick = (o, keys) => { const r = {}; keys.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; };
const option = (o) => pick(o, ['id', 'label', 'note', 'icon', 'exclusive', 'no', 'showIf', 'offers', 'conflicts']);
function publicContent(c, st) {
  return {
    id: c.id, name: c.name, version: c.versionLabel, modules: c.modules, focusTry: c.focusTry, entries: Object.fromEntries(Object.entries(c.entries).filter((e) => !e[1].off)), messages: c.messages,   // an entrance that is off (the quick check) is not sent at all
    questions: c.questions.map((q) => Object.assign(pick(q, ['id', 'module', 'scope', 'text', 'help', 'info', 'multi', 'showIf', 'person', 'type', 'flag', 'fields', 'total', 'totalOne', 'none', 'focus', 'free']), { options: q.options.map(option) })),
    offers: c.offers.map((o) => Object.assign(pick(o, ['key', 'module', 'modules', 'title', 'focusTitle', 'icon', 'reason', 'matches', 'subtypeLabels', 'subtypeReason', 'identity', 'creditCheck']), {
      state: st[o.key].state, provider: st[o.key].state === 'open' ? st[o.key].provider.label : null, price: st[o.key].state === 'open' ? st[o.key].price : null,
      seen: mark(st[o.key]),
      shares: st[o.key].state === 'open' ? (o.fields || []).filter((f) => st[o.key].share.includes(f)).map((f) => { const q = c.questions.find((x) => x.id === f); return q.factLabel || q.text; }) : [] })),
    intake: c.intake.map((q) => Object.assign(pick(q, ['id', 'offers', 'text', 'help', 'info']), { options: q.options.map(option) }))
  };
}

module.exports = { labelOf, GATE, MAIL_SWITCH, settings, isOpen, isInstalled, gateValue, loadContent, openContent, states, available, mark, publicContent };

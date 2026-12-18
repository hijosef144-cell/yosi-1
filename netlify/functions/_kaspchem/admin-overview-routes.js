'use strict';
// 1.1 item 5: what the administrators' screens need to say how things stand. READ ONLY: nothing here changes a setting, writes a row or sends anything.
// "מצב המערכת" is answered with yes / no only: no value of a setting or of a server variable ever leaves this file, and "could not ask" is never turned into "yes".
const db = require('./db');
const content = require('./content');
const mailer = require('./provider-mailer');
const referral = require('./referral');
const googleAuth = require('./google-auth');
const guards = require('./catalog-guards');
const priceGuard = require('./catalog-price-guard');
const offers = require('./catalog-engagement-check');
const impact = require('./impact');
const ackMail = require('./ack-mail');
const { logError } = require('./http');

const KEYS = ['public.legal_approved', 'public.deep_enabled', 'public.multi_service_enabled', 'public.org_details', ackMail.SWITCH_KEY];
const isSet = (name) => !!String(process.env[name] || '').trim();
async function ask(fn) { try { return await fn(); } catch (e) { logError('admin.system', e); return null; } }

async function system(event) {
  const rows = await db.query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [KEYS]);
  const v = {}; rows.forEach((r) => { v[r.key] = r.value; });
  const gate = v['public.legal_approved'] === true;
  const [ctx, catalogState, catalogOpen, activationOpen, deep, counter, shown, family] = await Promise.all([
    ask(() => referral.mailContext(event)),
    ask(() => priceGuard.catalogState()),
    ask(() => guards.isOpen()),
    ask(() => guards.activationOpen()),
    // as the public configuration decides it: switched on AND every part the route needs is served
    v['public.deep_enabled'] === true ? ask(async () => { const d = await content.loadDeepConfig(); return !!d && !d.unavailable; }) : false,
    ask(() => impact.publicSummary()),
    ask(() => offers.publicPrices()),
    ask(async () => { const [r] = await db.query("SELECT (SELECT count(*)::int FROM price_list WHERE shown) AS n, (SELECT value FROM settings WHERE key = 'public.family_enabled') AS gate"); return r; })
  ]);
  const sending = ctx ? ctx.switchOpen === true : null;
  return {
    public: {
      requests_open: gate,
      deep_shown: deep,
      several_services: gate && sending === true && v['public.multi_service_enabled'] === true,
      prices_shown: gate && shown ? shown.length : 0,   // a price is shown to families only while requests are open
      family_prices_shown: family && family.gate != null ? (family.gate === true ? family.n : 0) : null,   // the family questionnaire's price list (18.12), shown while that route is open to the public
      family_prices_admins: family && family.gate != null ? (family.gate === 'admins' ? family.n : 0) : null,
      counter_shown: counter ? counter.enabled === true : null,
      org_details_shown: !!String(v['public.org_details'] || '').trim()
    },
    flags: {
      requests_open: gate,
      sending_on: sending,
      deep_on: v['public.deep_enabled'] === true,
      several_services_on: v['public.multi_service_enabled'] === true,
      ack_mail_on: v[ackMail.SWITCH_KEY] === true,
      provider_mail_live: ctx ? mailer.decide(ctx).mode === 'live' : null,
      alert_mail_set: isSet('GMAIL_USER') && isSet('GMAIL_APP_PASSWORD') && isSet('KASPCHEM_NOTIFY_EMAILS'),
      catalog_ready: catalogState === null ? null : catalogState === 'usable',
      catalog_open: catalogOpen,
      activation_open: activationOpen,
      google_signin_set: !!googleAuth.config(),
      database: db.configured(),
      mail_account: isSet('GMAIL_USER') && isSet('GMAIL_APP_PASSWORD'),
      alert_list: isSet('KASPCHEM_NOTIFY_EMAILS'),
      hash_key: isSet('KASPCHEM_HASH_SALT'),
      session_key: isSet('KASPCHEM_SESSION_SECRET'),
      google_keys: isSet('KASPCHEM_GOOGLE_CLIENT_ID') && isSet('KASPCHEM_GOOGLE_CLIENT_SECRET'),
      admin_address: isSet('KASPCHEM_ADMIN_ORIGIN'),
      admin_list: isSet('KASPCHEM_ADMIN_EMAILS')
    }
  };
}

function register(on) {
  on('GET', '/system', async (c) => system(c.event));
  on('GET', '/live', async () => offers.liveOffers());
}

module.exports = { register };

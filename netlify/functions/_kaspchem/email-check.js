'use strict';
// The immediate check of the e-mail address a family types (the lawyer's answer to question 17, 04.12.2026): it is verified behind the scenes, BEFORE anything is stored or sent, and returned to the family
// when it is not valid or cannot be verified. No verification message is sent to anyone.
// What can be verified without sending: the form of the address, and that the domain after the @ exists and takes mail (DNS: its MX record, or, where there is none, the address of the domain itself, as
// RFC 5321 delivers; a "null MX" of RFC 7505 says the domain takes no mail). Whether that particular mailbox exists cannot be verified without sending to it, and nothing here claims to.
// Only the domain is looked up: the address itself leaves the function for nobody.
const dns = require('dns').promises;
const { domainToASCII } = require('url');

const TIMEOUT_MS = () => Number(process.env.KASPCHEM_EMAIL_DNS_TIMEOUT_MS) || 3500;
const LOCAL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i;
const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_RE = /^([a-z]{2,}|xn--[a-z0-9-]{2,})$/;

const MESSAGES = {
  form: 'נא להזין כתובת דוא״ל תקינה',
  domain: 'כתובת הדוא״ל לא נראית תקינה: לא מצאנו תיבות דואר בתחום שאחרי ה־@. בדקו את הכתובת.',
  unverified: 'לא הצלחנו לאמת כרגע את כתובת הדוא״ל, ולכן הפנייה לא נשלחה. נסו שוב בעוד רגע.'
};

// The domain of a well formed address (in its ASCII form), or null.
function domainOf(address) {
  const s = String(address == null ? '' : address); const at = s.lastIndexOf('@');
  if (at < 1) return null;
  const local = s.slice(0, at);
  if (local.length > 64 || !LOCAL_RE.test(local)) return null;
  const domain = domainToASCII(s.slice(at + 1));
  if (!domain || domain.length > 253) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL_RE.test(l)) || !TLD_RE.test(labels[labels.length - 1])) return null;
  return domain;
}

let injected = null;   // tests only: no test asks the real DNS
function setResolver(r) { injected = r || null; }
function resolver() { return injected || new dns.Resolver({ timeout: 1500, tries: 2 }); }

const absent = (e) => !!e && (e.code === 'ENOTFOUND' || e.code === 'ENODATA');

// 'yes' the domain takes mail; 'no' it certainly does not; 'unknown' the answer could not be obtained.
async function takesMail(domain) {
  const r = resolver();
  try {
    const mx = await r.resolveMx(domain);
    if ((mx || []).some((x) => x && x.exchange && x.exchange !== '.')) return 'yes';
    if (mx && mx.length) return 'no';   // a null MX: the domain says it takes no mail
  } catch (e) {
    if (e && e.code === 'ENOTFOUND') return 'no';   // no such domain
    if (!e || e.code !== 'ENODATA') return 'unknown';
  }
  let unsure = false;
  for (const kind of ['resolve4', 'resolve6']) {
    try { const a = await r[kind](domain); if (a && a.length) return 'yes'; }
    catch (e) { if (!absent(e)) unsure = true; }
  }
  return unsure ? 'unknown' : 'no';
}

// { ok: true } or { ok: false, reason: 'form' | 'domain' | 'unverified', message }
async function check(address) {
  const no = (reason) => ({ ok: false, reason, message: MESSAGES[reason] });
  const domain = domainOf(address);
  if (!domain) return no('form');
  let timer; let answer;
  try {
    answer = await Promise.race([takesMail(domain), new Promise((resolve) => { timer = setTimeout(() => resolve('unknown'), TIMEOUT_MS()); })]);
  } catch (e) { answer = 'unknown'; }
  finally { clearTimeout(timer); }
  if (answer === 'yes') return { ok: true };
  return no(answer === 'no' ? 'domain' : 'unverified');
}

module.exports = { check, domainOf, takesMail, setResolver, MESSAGES };

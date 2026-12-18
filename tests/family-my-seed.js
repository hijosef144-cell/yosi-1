'use strict';
// Three families for the personal area (the owner's acceptance round, 17.12), made through the real API of a running local demo (mail only to its sink, never a real database):
// "none" (signed in, a saved questionnaire, no services), "one" (one service) and "many" (exactly 15 services over several requests, in every state the system keeps:
// completed, cancelled, not suitable, waiting for the family, in progress with an update and an internal note that the family must never see, and not yet started).
// Usage: node tests/family-my-seed.js http://localhost:4795   (or require it and call seed(base))
const crypto = require('crypto');
const F = require('../kaspchem/assets/family-engine.js');
const CONSENT = require('../netlify/functions/_kaspchem/referral').MULTI_CONSENT_VERSION;
const SECRET = 'הערה פנימית לבדיקה: לא להציג למשפחה';

async function seed(base) {
  let ip = 0;
  const call = async (method, path, body, cookie) => {
    const r = await fetch(base + path, { method, headers: Object.assign({ 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.7.' + (++ip % 250) + '.' + (1 + (ip % 200)) }, cookie ? { cookie } : {}), body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let j; try { j = JSON.parse(text); } catch (e) { j = { raw: text }; }
    return { s: r.status, j, cookie: (r.headers.getSetCookie ? r.headers.getSetCookie()[0] || '' : '').split(';')[0] };
  };
  const api = (m, p, b, c) => call(m, '/api/kaspchem/family' + p, b, c);
  const demo = (await call('GET', '/__demo/content')).j, content = (await api('GET', '/content')).j.content;
  const available = Object.fromEntries(content.offers.filter((o) => o.state !== 'off').map((o) => [o.key, true])), seen = Object.fromEntries(content.offers.map((o) => [o.key, o.seen]));
  const answersOf = (id) => F.prune(content, JSON.parse(JSON.stringify(demo.demo.families.find((f) => f.id === id).answers)), { available });
  const foundOf = (a) => F.evaluate(content, a, { available }).offers.map((o) => o.key);
  const enter = async (role, email) => { const r = await call('POST', '/__demo/enter', { role, email }); if (r.s !== 200) throw new Error('enter ' + email + ' ' + JSON.stringify(r.j)); return r.cookie; };
  let n = 0;
  async function send(who, email, name, phone, keys, more) {
    const a = answersOf(who); n++;
    const b = { submission: crypto.randomUUID(), entry: 'family', consent: true, consentVersion: CONSENT, intake: Object.fromEntries(F.intake(content, a, keys.map((key) => ({ key }))).map((x) => [x.kind, (content.intake.find((q) => q.id === x.kind).options.find((o) => o.id === 'no') || content.intake.find((q) => q.id === x.kind).options[0]).id])), seen, answers: a, chosen: keys, name, phone, email }; Object.assign(b, more || {});
    const r = await api('POST', '/submit', b); if (r.s !== 200) throw new Error('submit ' + who + ' ' + JSON.stringify(r.j)); return r.j;
  }
  const out = { none: { email: 'my-none@example.test' }, one: { email: 'my-one@example.test', name: 'משפחת אחד' }, many: { email: 'my-many@example.test', name: 'ישראל ישראלי' }, secret: SECRET };

  // "one": a single service
  const ownerA = answersOf('owner'), k1 = foundOf(ownerA)[0];
  await send('owner', out.one.email, out.one.name, '0527000001', [k1]);

  // "many": exactly 15 services, never the same service twice (so nothing is held as a duplicate), over as many requests as it takes
  const used = new Set(); let left = 15;
  for (const fam of demo.demo.families.map((f) => f.id)) {
    if (!left) break;
    const keys = foundOf(answersOf(fam)).filter((k) => !used.has(k)).slice(0, left); if (!keys.length) continue;
    try { await send(fam, out.many.email, out.many.name, '0527000015', keys); keys.forEach((k) => used.add(k)); left -= keys.length; } catch (e) {
      for (const k of keys) { if (!left) break; try { await send(fam, out.many.email, out.many.name, '0527000015', [k]).catch((x) => { if (!/identity_required/.test(x.message)) throw x; return send(fam, out.many.email, out.many.name, '0527000015', [k], { consentVersion: require('../netlify/functions/_kaspchem/family/submit').CONSENT_WITH_ID, identity: [{ person: 'husband', id: '000000018', issued: '2015-01-01', born: '1990-01-01' }] }); }); used.add(k); left--; } catch (e2) { if (process.env.SEED_DEBUG) console.error(fam, k, e2.message.slice(0, 200)); } }
    }
  }
  if (left) throw new Error('could not reach 15 services, ' + left + ' left');

  // the providers update some of them, the normal way (the family sees the update; the internal note stays with the provider and Kaspchem)
  const plan = [['in_progress', { family_update: 'קיבלנו את המסמכים ואנחנו בודקים אותם.', internal_note: SECRET }], ['completed'], ['cancelled', { reason: 'המשפחה ביקשה לבטל' }], ['not_relevant', { reason: 'אין זכאות לפי הנתונים' }],
    ['waiting_for_family', { next_action: 'לשלוח לנותן השירות את תלושי השכר של שלושת החודשים האחרונים' }], ['not_started', { reason: 'ממתינים לפתיחת שנת המס', expected_start_on: new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10) }], ['contacted', { family_update: 'דיברנו בטלפון וקבענו פגישה.' }]];
  for (const p of demo.demo.providers) {
    if (!plan.length) break;
    const cookie = await enter('provider', 'provider' + p.id + '@example.test'), home = (await api('GET', '/provider', null, cookie)).j;
    for (const it of (home.items || []).filter((x) => x.name === out.many.name && x.status === 'new')) {
      const step = plan.shift(); if (!step) break; const [to, more] = step;
      if (to === 'completed') { const a = await api('POST', '/provider/items/' + it.id + '/status', { status: 'in_progress' }, cookie); if (a.s !== 200) throw new Error(JSON.stringify(a.j)); }
      const r = await api('POST', '/provider/items/' + it.id + '/status', Object.assign({ status: to }, more || {}), cookie); if (r.s !== 200) throw new Error(to + ' ' + JSON.stringify(r.j));
    }
  }

  // "none" signs in from a questionnaire and saves it: an account with a saved questionnaire and nothing sent
  const c0 = await call('POST', '/api/kaspchem/family/code', { role: 'family', email: out.none.email, purpose: 'signin' });
  const mail = (await call('GET', '/__demo/mail')).j.mail.filter((m) => m.to === out.none.email).shift();
  if (c0.s === 200 && mail) {
    const r = await api('POST', '/enter', { role: 'family', email: out.none.email, code: /\d{6}/.exec(mail.text)[0], ticket: c0.j.ticket });
    const a = answersOf('owner');
    await api('POST', '/my/drafts', { entry: 'family', areas: [], answers: a, off: [], intake: {}, stage: 'q', step: 3, contentVersion: content.version }, r.cookie);
  }
  // "many" also keeps a saved questionnaire
  const cm = await enter('family', out.many.email);
  await api('POST', '/my/drafts', { entry: 'focus', areas: ['mortgage'], answers: {}, off: [], intake: {}, stage: 'q', step: 1, contentVersion: content.version }, cm);
  return out;
}
module.exports = { seed, SECRET };
if (require.main === module) seed(process.argv[2] || 'http://localhost:4795').then((o) => console.log(JSON.stringify(o, null, 1)), (e) => { console.error(e); process.exit(1); });

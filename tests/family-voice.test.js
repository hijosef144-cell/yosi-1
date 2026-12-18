'use strict';
// The voice sign-in adapter (b5, b6, the lab's analysis; budget 0, 17.12.2026): one shape for dial(), the way out chosen by configuration, and NO call unless every condition holds; atomic caps;
// nothing retried; nothing of the number or the answer logged. Network calls are replaced by a fake fetch: nothing here reaches Technoline.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const T = require('../netlify/functions/_kaspchem/family/voice-technoline');
const R = require('../netlify/functions/_kaspchem/family/voice-relay');
const voice = require('../netlify/functions/_kaspchem/family/voice');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

const realFetch = global.fetch, ENV = Object.assign({}, process.env);
function fake(answer) { const seen = []; global.fetch = async (url, o) => { seen.push({ url, o }); if (answer === 'abort') { const e = new Error('aborted'); e.name = 'AbortError'; throw e; } return { status: answer.status || 200, text: async () => answer.body, json: async () => JSON.parse(answer.body) }; }; return seen; }
function restore() { global.fetch = realFetch; for (const k of Object.keys(process.env)) if (!(k in ENV)) delete process.env[k]; Object.assign(process.env, ENV); }
const logs = []; const spy = () => { for (const m of ['log', 'error', 'warn', 'info']) { const f = console[m]; console[m] = (...a) => { logs.push(a.map(String).join(' ')); }; console[m].real = f; } };
const unspy = () => { for (const m of ['log', 'error', 'warn', 'info']) if (console[m].real) console[m] = console[m].real; };

test('the template: the code once, the approved slogan, ten minutes, under 200 characters (b5, b6)', () => {
  assert.equal((voice.TEMPLATE.match(/\{code\}/g) || []).length, 1); assert.match(voice.TEMPLATE, /כספכם — אל תוותרו על שלכם/); assert.match(voice.TEMPLATE, /עשר דקות/); assert.ok(voice.TEMPLATE.length <= 200);
  assert.equal(voice.TEMPLATE, 'שלום, כאן כספכם. קוד הכניסה שלכם לאזור האישי הוא {code}. הקוד תקף עשר דקות. אם לא ביקשתם קוד, אפשר לנתק. כספכם — אל תוותרו על שלכם.', 'the approved words (H-6)');
});

test('direct: the request Technoline documents (cid as a 6-digit string); OK is only "queued"; errors sorted; an unknown outcome is never retried; nothing logged', async () => {
  process.env.TECHNOLINE_VOICE_KEY = 'test-key-not-real'; spy();
  try {
    let seen = fake({ body: JSON.stringify({ status: 'OK', errorCode: '0', callId: 'c1', phone: '0521234567' }) });
    assert.deepEqual(await T.call({ phone: '0521234567', code: '001234', template: voice.TEMPLATE }), { queued: true, callId: 'c1', campaignId: null });
    const body = Object.fromEntries(new URLSearchParams(seen[0].o.body)); assert.equal(seen[0].o.headers['Content-Type'], 'application/x-www-form-urlencoded'); assert.equal(seen[0].url, T.URL_MAKE_CALL); assert.equal(body.action, 'makeCall'); assert.equal(body.mode, 'voice'); assert.equal(body.cid, '001234'); assert.equal(typeof body.cid, 'string'); assert.equal(body.voiceText, voice.TEMPLATE);
    fake({ body: JSON.stringify({ status: 'ERROR', errorCode: '4' }) }); await assert.rejects(T.call({ phone: '0521234567', code: '123456', template: 'x{code}' }), { code: 'voice_rate' });
    fake({ status: 403, body: '<html>Access denied</html>' }); await assert.rejects(T.call({ phone: '0521234567', code: '123456', template: 'x{code}' }), { code: 'voice_infra' });
    fake({ status: 502, body: 'bad gateway' }); await assert.rejects(T.call({ phone: '0521234567', code: '123456', template: 'x{code}' }), { code: 'voice_uncertain' });
    seen = fake('abort'); await assert.rejects(T.call({ phone: '0521234567', code: '123456', template: 'x{code}' }), { code: 'voice_uncertain' }); assert.equal(seen.length, 1, 'tried once, never again');
    delete process.env.TECHNOLINE_VOICE_KEY; await assert.rejects(T.call({ phone: '0521234567', code: '123456', template: 'x{code}' }), { code: 'voice_not_configured' });
  } finally { unspy(); restore(); }
  assert.ok(!logs.some((l) => /0521234567|test-key-not-real|123456/.test(l)), 'no number, key or code in any log line');
});

test('relay (kept for configuration only): HMAC over time.nonce.body; https only', async () => {
  process.env.VOICE_RELAY_URL = 'https://relay.example.test/call'; process.env.VOICE_RELAY_SECRET = 'secret';
  try {
    const seen = fake({ body: JSON.stringify({ status: 'OK', callId: 'r1' }) }); assert.deepEqual(await R.call({ phone: '0521234567', code: '000001' }), { queued: true, callId: 'r1' });
    const h = seen[0].o.headers; assert.equal(h['X-Kc-Sig'], R.sign('secret', h['X-Kc-Time'], h['X-Kc-Nonce'], seen[0].o.body)); assert.ok(!seen[0].o.body.includes('apiKey'), 'no Technoline key here');
    process.env.VOICE_RELAY_URL = 'http://plain.example.test'; await assert.rejects(R.call({ phone: '0521234567', code: '000001' }), { code: 'voice_not_configured' });
  } finally { restore(); }
});

let d;
// private.voice_open_to_all: these tests describe launch day; the test window (closed by default, 18.12) has its own test
before(async () => { if (skip) return; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-voice-')) }); await d.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('private.voice_open_to_all', 'true', 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value"); });
after(async () => { if (d) await d.close(); voice.setSink(true); });

test('dial without the box: no call unless a transport, production, VOICE_OTP_ENABLED and the switch all hold; then the caps per number per hour stop the fourth call', { skip }, async () => {
  voice.setSink(false);
  const sw = (v) => d.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('private.family_voice_enabled', $1::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(v)]);
  try {
    const seen = fake({ body: JSON.stringify({ status: 'OK', callId: 'x' }) });
    await assert.rejects(voice.dial('0521234567', '123456'), { code: 'voice_not_connected' });   // nothing configured
    Object.assign(process.env, { VOICE_TRANSPORT: 'direct', TECHNOLINE_VOICE_KEY: 'k', VOICE_OTP_ENABLED: '1', CONTEXT: 'deploy-preview' }); await sw(true);
    await assert.rejects(voice.dial('0521234567', '123456'), { code: 'voice_not_connected' }, 'a preview never dials');
    process.env.CONTEXT = 'production'; await sw(false); await assert.rejects(voice.dial('0521234567', '123456'), { code: 'voice_not_connected' }, 'the switch is off');
    await sw(true); process.env.VOICE_OTP_ENABLED = '0'; await assert.rejects(voice.dial('0521234567', '123456'), { code: 'voice_not_connected' }, 'the kill switch');
    process.env.VOICE_OTP_ENABLED = '1';
    for (let i = 0; i < 3; i++) assert.equal((await voice.dial('0521234567', '12345' + i)).queued, true);
    await assert.rejects(voice.dial('0521234567', '123459'), { code: 'voice_cap' }, 'three an hour for one number');
    assert.equal(seen.length, 3, 'the fourth never left');
    await assert.rejects(voice.dial('1800123456', '123456'), { code: 'voice_bad_request' }); await assert.rejects(voice.dial(voice.OWN_NUMBER, '123456'), { code: 'voice_bad_request' });
  } finally { await sw(false); restore(); voice.setSink(true); }
});

test('the test window (the owner, 18.12): closed by default; only a listed number is called, in any written form; only the value true opens calls to everyone; a refused number takes no cap and leaves nothing', { skip }, async () => {
  voice.setSink(false);
  const set = (k, v) => d.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [k, JSON.stringify(v)]);
  const del = (k) => d.pg.query('DELETE FROM settings WHERE key = $1', [k]);
  const counters = async () => (await d.pg.query('SELECT coalesce(sum(n), 0)::int AS n FROM voice_counters')).rows[0].n;
  try {
    const seen = fake({ body: JSON.stringify({ status: 'OK', callId: 'x' }) }), calls = () => seen.filter((x) => x.url === T.URL_MAKE_CALL).length;
    Object.assign(process.env, { VOICE_TRANSPORT: 'direct', TECHNOLINE_VOICE_KEY: 'k', VOICE_OTP_ENABLED: '1', CONTEXT: 'production' }); await set('private.family_voice_enabled', true);
    await del('private.voice_open_to_all'); await del('private.voice_only_numbers'); const before = await counters();
    await assert.rejects(voice.dial('0581234567', '123456'), { code: 'voice_test_only' }, 'no list and not open: nobody is called');
    await set('private.voice_only_numbers', ['050-123-4567']);
    await assert.rejects(voice.dial('0581234567', '123456'), { code: 'voice_test_only' }, 'a number that is not on the list');
    assert.equal(await counters(), before, 'a refused number takes no cap'); assert.equal(calls(), 0, 'and nothing left');
    assert.equal((await voice.dial('+972501234567', '123456')).queued, true, 'the listed number, written another way');
    await set('private.voice_open_to_all', 'yes'); await assert.rejects(voice.dial('0581234567', '123456'), { code: 'voice_test_only' }, 'only the value true opens');
    await set('private.voice_open_to_all', true); assert.equal((await voice.dial('0581234567', '123456')).queued, true, 'launch day: open to everyone');
    assert.equal(calls(), 2, 'exactly the two allowed calls left');
  } finally { await set('private.family_voice_enabled', false); await set('private.voice_open_to_all', true); await del('private.voice_only_numbers'); restore(); voice.setSink(true); }
});

test('where a call may go (S1): Israeli mobiles; landlines only after their own test (VOICE_ALLOW_LANDLINE); never premium, short, abroad or our own number', () => {
  try {
    for (const [raw, out] of [['052-123-4567', '0521234567'], ['+972521234567', '0521234567'], ['00972521234567', '0521234567'], ['031234567', null], ['0721234567', null], ['1800123456', null], ['1700123456', null], ['*1234', null], ['+12125551234', null], ['0765674070', null], ['0701234567', null]]) assert.equal(voice.destination(raw), out, raw);
    process.env.VOICE_ALLOW_LANDLINE = '1';
    assert.equal(voice.destination('031234567'), '031234567'); assert.equal(voice.destination('0721234567'), '0721234567'); assert.equal(voice.destination('0765674070'), null); assert.equal(voice.destination('0701234567'), null);
  } finally { restore(); }
});

test('Turnstile on the server (S2): success, the right action and the right site; without a secret a hosted call is refused', async () => {
  voice.setSink(false);
  try {
    assert.equal(await voice.human('t', 'voice_code', '1.2.3.4', 'kaspchem.com'), false, 'no secret: refused');
    process.env.TURNSTILE_SECRET = 's';
    let seen = fake({ body: JSON.stringify({ success: true, action: 'voice_code', hostname: 'kaspchem.com' }) });
    assert.equal(await voice.human('t', 'voice_code', '1.2.3.4', 'kaspchem.com'), true); assert.match(seen[0].url, /siteverify/);
    fake({ body: JSON.stringify({ success: true, action: 'other', hostname: 'kaspchem.com' }) }); assert.equal(await voice.human('t', 'voice_code', '', 'kaspchem.com'), false);
    fake({ body: JSON.stringify({ success: true, action: 'voice_code', hostname: 'evil.example' }) }); assert.equal(await voice.human('t', 'voice_code', '', 'kaspchem.com'), false);
    fake({ body: JSON.stringify({ success: false }) }); assert.equal(await voice.human('t', 'voice_code', '', 'kaspchem.com'), false);
  } finally { restore(); voice.setSink(true); }
});

test('the daily comparison: a call the platform lists that nobody here asked for is flagged', () => {
  const ours = [{ call_id: 'c1', campaign_id: '100' }, { call_id: null, campaign_id: '101' }];
  assert.deepEqual(voice.strangers(ours, [{ callId: 'c1' }, { campaignId: '101' }, { callId: 'zz', campaignId: '999' }]), [{ callId: 'zz', campaignId: '999' }]);
});

test('signing up with a new number (S3, S5): a minute between calls, a daily total of its own; every call is in our own record, without the number', { skip }, async () => {
  voice.setSink(false);
  const sw = (v) => d.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('private.family_voice_enabled', $1::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(v)]);
  try {
    fake({ body: JSON.stringify({ status: 'OK', callId: 'n1', campaignId: '501' }) });
    Object.assign(process.env, { VOICE_TRANSPORT: 'direct', TECHNOLINE_VOICE_KEY: 'k', VOICE_OTP_ENABLED: '1', CONTEXT: 'production' }); await sw(true);
    assert.equal((await voice.dial('0537654321', '111111', { purpose: 'signup', from: 'ip1' })).queued, true);
    await assert.rejects(voice.dial('0537654321', '222222', { purpose: 'signup', from: 'ip1' }), { code: 'voice_cap' }, 'a minute between calls to a new number');
    const rows = (await d.pg.query("SELECT number_hash, purpose, outcome, campaign_id FROM voice_calls ORDER BY id DESC LIMIT 2")).rows;
    assert.deepEqual(rows.map((r) => [r.purpose, r.outcome]), [['signup', 'capped'], ['signup', 'queued']]); assert.ok(!rows.some((r) => r.number_hash.includes('0537654321'))); assert.equal(rows[1].campaign_id, '501');
  } finally { await sw(false); restore(); voice.setSink(true); }
});

test('the daily comparison against campaignsHistory: a campaign we did not start, or one of ours with more than one phone, stops voice calls', { skip }, async () => {
  const RC = require('../netlify/functions/_kaspchem/family/voice-reconcile');
  assert.deepEqual(RC.judge([{ campaign_id: '501' }, { campaign_id: '502' }], [{ id: '501', phones: 1 }, { id: '502', phones: 3 }, { id: '777', phones: 1 }]), { strangers: ['777'], crowded: ['502'] });
  voice.setSink(false);
  const sw = (v) => d.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('private.family_voice_enabled', $1::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(v)]);
  try {
    Object.assign(process.env, { VOICE_TRANSPORT: 'direct', TECHNOLINE_VOICE_KEY: 'k', VOICE_OTP_ENABLED: '1', CONTEXT: 'production' }); await sw(true);
    const seen = fake({ body: JSON.stringify([{ id: 501, total_phones: 1 }, { id: 888, total_phones: 1 }]) });
    const r = await RC.run(new Date()); assert.equal(r.strangers >= 1, true); assert.equal(JSON.parse(seen[0].o.body).action, 'campaignsHistory'); assert.ok(JSON.parse(seen[0].o.body).fromDate && JSON.parse(seen[0].o.body).toDate);
    await d.pg.query("DELETE FROM voice_counters WHERE key = 'kill'");
    fake({ status: 500, body: '<html>error</html>' }); const r2 = await RC.run(new Date()); assert.equal(r2.campaigns, 'unverified', 'a 500 fails quietly'); assert.equal((await d.pg.query("SELECT count(*)::int n FROM voice_counters WHERE key = 'kill'")).rows[0].n, 0, 'and stops nothing');
    await d.pg.query("INSERT INTO voice_counters (key, period, n) VALUES ('kill', 'on', 1)");   // as the first run left it
    fake({ body: JSON.stringify({ status: 'OK', callId: 'z', campaignId: '9' }) });
    await assert.rejects(voice.dial('0541112233', '123456'), { code: 'voice_stopped' }, 'stopped until a person looks');
  } finally { await d.pg.query("DELETE FROM voice_counters WHERE key = 'kill'"); await sw(false); restore(); voice.setSink(true); }
});

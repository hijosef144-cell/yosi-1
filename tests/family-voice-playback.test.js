'use strict';
// P1 (the owner, 16.12.2026, through the telephony lab): after every voice call the platform's replay is switched off, and a code read aloud is usable only once that is confirmed.
// A try at the switch never calls again; three failed tries cancel the code; three such campaigns in a row stop voice sign-in and alert the administrators; logs carry ids only.
// Network calls are replaced by a fake fetch, or the local box stands in: nothing here reaches Technoline.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startFamilyDemo, privateDir } = require('./family-demo-server');
const T = require('../netlify/functions/_kaspchem/family/voice-technoline');
const voice = require('../netlify/functions/_kaspchem/family/voice');
const reconcile = require('../netlify/functions/_kaspchem/family/voice-reconcile');
const skip = privateDir() ? false : 'the private wording is not in this checkout';

const realFetch = global.fetch, ENV = Object.assign({}, process.env);
// answers by action: { makeCall, campaignPlaybackSet, campaignPlaybackGet } -> object (JSON) or 'abort'
function fake(by) {
  const seen = [];
  global.fetch = async (url, o) => {
    const body = String(o.body || ''), action = body.startsWith('{') ? JSON.parse(body).action : new URLSearchParams(body).get('action');
    seen.push({ url, action, body }); const a = by[action];
    if (a === 'abort' || a === undefined) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
    return { status: 200, text: async () => JSON.stringify(a) };
  };
  return seen;
}
function restore() { global.fetch = realFetch; for (const k of Object.keys(process.env)) if (!(k in ENV)) delete process.env[k]; Object.assign(process.env, ENV); }
const logs = []; const spy = () => { for (const m of ['log', 'error', 'warn', 'info']) { const f = console[m]; console[m] = (...a) => { logs.push(a.map(String).join(' ')); }; console[m].real = f; } };
const unspy = () => { for (const m of ['log', 'error', 'warn', 'info']) if (console[m].real) console[m] = console[m].real; };
const OFF = { errorCode: 0, campaignId: 190557, playInHistory: 'no', callbackPlayback: 'no', audience: 'recipients' };

test('the switch: Set then Get on the campaign API, JSON, an integer id; true only when Get says both are "no"; never a call; nothing logged', async () => {
  process.env.TECHNOLINE_VOICE_KEY = 'test-key-not-real'; spy();
  try {
    let seen = fake({ campaignPlaybackSet: OFF, campaignPlaybackGet: OFF });
    assert.deepEqual(await T.playbackOff('190557', 1000), { ok: true, errorCode: '0' });
    assert.deepEqual(seen.map((s) => s.action), ['campaignPlaybackSet', 'campaignPlaybackGet']); assert.ok(seen.every((s) => s.url === T.URL_CAMPAIGN));
    const set = JSON.parse(seen[0].body); assert.deepEqual([set.campaignId, set.playInHistory, set.callbackPlayback], [190557, 'no', 'no']);
    seen = fake({ campaignPlaybackSet: OFF, campaignPlaybackGet: Object.assign({}, OFF, { callbackPlayback: 'yes' }) }); assert.equal((await T.playbackOff(190557, 1000)).ok, false, 'Get must confirm both');
    seen = fake({ campaignPlaybackSet: { errorCode: 3 } }); const r = await T.playbackOff(190557, 1000); assert.deepEqual(r, { ok: false, errorCode: '3' }); assert.equal(seen.length, 1, 'no Get after a failed Set');
    fake({ campaignPlaybackSet: 'abort' }); assert.deepEqual(await T.playbackOff(190557, 1000), { ok: false, errorCode: 'net' }, 'a timeout is a failure, never a throw');
    assert.equal((await T.playbackOff('not-a-number', 1000)).ok, false);
    assert.ok(!logs.some((l) => /test-key-not-real/.test(l)));
  } finally { unspy(); restore(); }
});

let d, base, ip = 0;
// private.voice_open_to_all: these tests describe launch day; the test window (closed by default, 18.12) has its own test
before(async () => { if (skip) return; d = await startFamilyDemo(0, { notesDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fam-p1-')) }); await d.pg.query("INSERT INTO settings (key, value, updated_by) VALUES ('private.voice_open_to_all', 'true', 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value");; base = 'http://localhost:' + d.server.address().port; });
after(async () => { if (d) await d.close(); voice.setSink(true); });
async function api(method, path, body) {
  const r = await realFetch(base + '/api/kaspchem/family' + path, { method, headers: { 'content-type': 'application/json', 'x-kaspchem': '1', 'x-forwarded-for': '10.7.0.' + (++ip % 250) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json() };
}
const sql = async (q, p) => (await d.pg.query(q, p)).rows;
const sw = (on) => sql("INSERT INTO settings (key, value, updated_by) VALUES ('private.family_voice_enabled', $1::jsonb, 'test') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(on)]);
let n = 0; const phone = () => '05' + String(40000000 + (++n) * 7919 + Math.floor(Math.random() * 1000)).slice(-8);
async function codeFor(p) { const t = (await api('POST', '/code', { role: 'family', way: 'voice', phone: p })).j; const call = voice.calls().pop(); return { ticket: t.ticket, code: /הוא ((?:\d, ){5}\d)\./.exec(call.text)[1].replace(/\D/g, '') }; }
const enter = (p, c) => api('POST', '/enter', { role: 'family', way: 'voice', phone: p, code: c.code, ticket: c.ticket });
const failRun = async () => (await sql("SELECT n FROM voice_counters WHERE key = 'playback-fail' AND period = 'run'"))[0]?.n || 0;

test('a code read aloud waits for the switch: "not active yet" without counting the try; three failed tries cancel it; once confirmed, it signs in and the run of failures ends', { skip }, async () => {
  await sw(true);
  try {
    voice.setSink(true, { playback: 'fail' }); const p = phone(), c = await codeFor(p), dialled = voice.calls().length;
    const wait = await enter(p, c); assert.equal(wait.s, 409); assert.equal(wait.j.error, 'code_pending'); assert.match(wait.j.message, /עדיין לא פעיל/);
    assert.equal((await sql('SELECT attempts FROM portal_codes ORDER BY id DESC LIMIT 1'))[0].attempts, 0, 'a held try is not counted');
    const gone = await enter(p, c); assert.equal(gone.s, 400); assert.equal(gone.j.error, 'bad_code', 'the third failed try cancels the code, in the words of a wrong code');
    assert.equal((await enter(p, c)).j.error, 'bad_code', 'the cancelled code never works'); assert.equal(await failRun(), 1);
    assert.equal(voice.calls().length, dialled, 'the tries never called again');
    // confirmed on the second try: the code works, and the run of failures is over
    const p2 = phone(), c2 = await codeFor(p2); assert.equal((await enter(p2, c2)).s, 409);
    voice.setSink(true, { playback: 'off' }); const ok = await enter(p2, c2); assert.equal(ok.s, 200); assert.equal(await failRun(), 0);
    // the usual case: confirmed right after the call, the code works at once
    const p3 = phone(), c3 = await codeFor(p3); assert.equal((await enter(p3, c3)).s, 200);
  } finally { await sw(false); voice.setSink(true); }
});

test('three campaigns in a row whose replay was never confirmed off stop voice sign-in by itself; e-mail goes on', { skip }, async () => {
  await sw(true); spy();
  try {
    voice.setSink(true, { playback: 'fail' });
    for (let i = 0; i < 3; i++) { const p = phone(), c = await codeFor(p); await enter(p, c); assert.equal((await enter(p, c)).j.error, 'bad_code'); }
    assert.equal(await failRun(), 3); assert.equal((await sql("SELECT count(*)::int n FROM voice_counters WHERE key = 'kill' AND period = 'on'"))[0].n, 1);
    assert.equal((await api('GET', '/ways')).j.voice, false, 'the way is not offered'); assert.equal((await api('POST', '/code', { role: 'family', way: 'voice', phone: phone() })).j.error, 'voice_not_ready');
    assert.equal((await api('GET', '/ways')).j.email, true);
    assert.ok(logs.some((l) => /playback_failed/.test(l))); assert.ok(!logs.some((l) => /\b\d{6}\b/.test(l.replace(/sink-\d+/g, ''))), 'no code in any log line');
  } finally { unspy(); await sql("DELETE FROM voice_counters WHERE key IN ('kill', 'playback-fail')"); await sw(false); voice.setSink(true); }
});

test('direct: the switch right after makeCall; a later try only sets and reads, never calls; the daily comparison tries again and records it', { skip }, async () => {
  voice.setSink(false); await sw(true);
  Object.assign(process.env, { VOICE_TRANSPORT: 'direct', TECHNOLINE_VOICE_KEY: 'k', VOICE_OTP_ENABLED: '1', CONTEXT: 'production' });
  try {
    // real calls: the page must not say that the call is only a demonstration (18.12)
    const ways = (await api('GET', '/ways')).j; assert.equal(ways.voice, true); assert.equal(ways.demo, undefined, 'a real call is never called a demonstration');
    let seen = fake({ makeCall: { status: 'OK', campaignId: 190601 }, campaignPlaybackSet: OFF, campaignPlaybackGet: OFF });
    const r = await voice.dial('0521234001', '123456', { purpose: 'signin' }); assert.equal(r.playback, 'off'); assert.deepEqual(seen.map((s) => s.action), ['makeCall', 'campaignPlaybackSet', 'campaignPlaybackGet']);
    assert.equal((await sql("SELECT state FROM voice_playback WHERE campaign_id = '190601'"))[0].state, 'off');
    seen = fake({ makeCall: { status: 'OK', campaignId: 190602 }, campaignPlaybackSet: { errorCode: 5 } });
    assert.equal((await voice.dial('0521234002', '123456', { purpose: 'signin' })).playback, 'pending');
    seen = fake({ campaignPlaybackSet: OFF, campaignPlaybackGet: OFF }); assert.equal(await voice.retryPlayback('190602'), true); assert.ok(!seen.some((s) => s.action === 'makeCall'), 'a retry never dials');
    // the daily comparison: a queued campaign of ours with no confirmation is tried again
    await sql("INSERT INTO voice_calls (number_hash, purpose, campaign_id, outcome) VALUES ('h', 'signin', '190603', 'queued')");
    // every campaign of the day is read again, also the ones confirmed before (190601 was 'off'): here the platform says replay is on again for all, so each is switched off again
    let gets = 0; seen = []; global.fetch = async (url, o) => { const b = JSON.parse(o.body); seen.push(b.action); if (b.action === 'campaignPlaybackGet') gets++; const on = b.action === 'campaignPlaybackGet' && seen.filter((x) => x === 'campaignPlaybackSet').length === 0; return { status: 200, text: async () => JSON.stringify(on ? Object.assign({}, OFF, { callbackPlayback: 'yes' }) : OFF) }; };
    const s = await reconcile.playbackSweep(); const ours = (await sql("SELECT count(DISTINCT campaign_id)::int n FROM voice_calls WHERE outcome = 'queued' AND campaign_id IS NOT NULL"))[0].n;
    assert.equal(s.checked, ours, 'every campaign of ours is read'); assert.equal(s.failed, 0); assert.ok(s.fixed >= 1); assert.ok(!seen.includes('makeCall'));
    assert.equal((await sql("SELECT state FROM voice_playback WHERE campaign_id = '190603'"))[0].state, 'off');
    // all off on the platform: each is read once, nothing is set
    seen = fake({ campaignPlaybackGet: OFF }); const again = await reconcile.playbackSweep(); assert.equal(again.off, ours); assert.ok(seen.every((x) => x.action === 'campaignPlaybackGet'));
    // one stays on whatever is done: alerted and recorded as failed
    fake({ campaignPlaybackGet: Object.assign({}, OFF, { playInHistory: 'yes' }), campaignPlaybackSet: OFF }); const bad = await reconcile.playbackSweep(); assert.equal(bad.failed, ours);
    assert.equal((await sql("SELECT state FROM voice_playback WHERE campaign_id = '190601'"))[0].state, 'failed');
  } finally { await sw(false); restore(); voice.setSink(true); }
});

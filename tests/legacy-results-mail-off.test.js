'use strict';
// Owner, 3.12.2026 (security): the results e-mail of the older calculators is switched off. These tests prove that the server address sends nothing whatever it is asked,
// and that it never touches the mail account. Nothing here connects to a mail server or any other host.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const net = require('net');
const tls = require('tls');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'netlify', 'functions', 'send-results.js');

// Loads the function fresh and calls it while watching for module loads, environment reads and outgoing connections.
async function call(events) {
  const loads = [], envReads = [], connections = [];
  const load = Module._load, env = process.env, connect = net.Socket.prototype.connect, secure = tls.connect;
  Module._load = function (request, ...rest) { loads.push(request); return load.call(this, request, ...rest); };
  net.Socket.prototype.connect = function () { connections.push('tcp'); throw new Error('no connections in this test'); };
  tls.connect = () => { connections.push('tls'); throw new Error('no connections in this test'); };
  // a configured mail account must make no difference, so dummy values are present
  process.env = new Proxy({ ...env, GMAIL_USER: 'sender@example.invalid', GMAIL_APP_PASSWORD: 'not-a-real-password' }, { get: (t, k) => { envReads.push(String(k)); return t[k]; } });
  try {
    delete require.cache[require.resolve(FILE)];
    const { handler } = require(FILE);
    const answers = [];
    for (const e of events) answers.push(await handler(e, {}));
    return { answers, loads, envReads, connections };
  } finally {
    Module._load = load; process.env = env; net.Socket.prototype.connect = connect; tls.connect = secure;
  }
}

test('the old results e-mail address answers "unavailable" to every method and body, and sends nothing', async () => {
  const body = JSON.stringify({ userEmail: 'someone@example.invalid', calculatorType: 'salary', resultsHtml: '<p>x</p>', resultsData: { a: '1' } });
  const events = [];
  for (const httpMethod of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) events.push({ httpMethod, headers: {}, body });
  events.push({ httpMethod: 'POST', headers: { origin: 'https://matzpenkalkali.com' }, body }, { httpMethod: 'POST', headers: {}, body: 'not json' }, { httpMethod: 'POST', headers: {}, body: null }, {});
  const r = await call(events);
  assert.equal(r.answers.length, events.length);
  for (const a of r.answers) {
    assert.equal(a.statusCode, 410);
    assert.deepEqual(JSON.parse(a.body), { ok: false, error: 'results_email_unavailable' });
    assert.ok(!Object.keys(a.headers).some((h) => h.toLowerCase().startsWith('access-control-')), 'no cross-site permission is granted');
    assert.equal(a.headers['Cache-Control'], 'no-store');
  }
  assert.deepEqual(r.loads.filter((m) => m !== FILE), [], 'no module is loaded, so no mail library');
  assert.deepEqual(r.envReads.filter((k) => /GMAIL|MAIL|KASPCHEM/.test(k)), [], 'the mail account variables are not read');
  assert.deepEqual(r.connections, [], 'no outgoing connection');
});

test('the function file holds no mail code, reads nothing from the request and no environment variable', () => {
  const src = fs.readFileSync(FILE, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const re of [/require\s*\(/, /import[\s(]/, /process\.env/, /\bevent\b/, /fetch\s*\(/, /nodemailer|createTransport|sendMail/]) assert.ok(!re.test(src), String(re));
});

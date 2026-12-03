'use strict';
// Owner, 3.12.2026 (security): the results e-mail of the older calculators is switched off. These tests prove that the server address sends nothing whatever it is asked,
// that it never touches the mail account, and that no page offers or calls it. Nothing here connects to a mail server or any other host.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const net = require('net');
const tls = require('tls');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'netlify', 'functions', 'send-results.js');
const PAGES = ['pension-calc.html', 'מחשבון-אנונה.html', 'מחשבון-נדלן-מקצועי.html', 'מחשבון-עלות-דירה.html', 'מחשבון-שכר-ברוטו-נטו.html'];
const NOTE = 'שליחת התוצאות במייל אינה זמינה כרגע';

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

test('no page of the site calls the old address', () => {
  const hits = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!['node_modules', '.git', 'docs', '.netlify', 'tests', 'scripts', 'test-results', 'playwright-report', 'netlify'].includes(e.name)) walk(full); continue; }
      if (/\.(html|js|mjs)$/i.test(e.name) && fs.readFileSync(full, 'utf8').includes('send-results')) hits.push(path.relative(ROOT, full));
    }
  })(ROOT);
  assert.deepEqual(hits, []);
});

test('the five calculators that offered the e-mail now say it is unavailable, keep printing, and their scripts still parse', () => {
  for (const f of PAGES) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(html.includes(NOTE), f + ': the notice');
    assert.match(html, /\.mail-off-note\{display:none!important\}/, f + ': the notice is not printed');
    assert.match(html, /onclick="(window\.print|printPensionReport)\(\)"/, f + ': printing');
    for (const gone of ['openEmailModal', 'closeEmailModal', 'sendEmailResults', 'sendEmail(', 'id="emailModal"', 'id="emailInput"', 'id="emailSendBtn"']) assert.ok(!html.includes(gone), f + ': ' + gone);
    let n = 0;
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/\bsrc=|ld\+json|type="module"/.test(m[1])) continue;
      assert.doesNotThrow(() => new vm.Script(m[2]), f + ': script ' + (++n));
    }
    // every function that a button or field of the page calls by name is still defined in it
    for (const name of new Set([...html.matchAll(/\son(?:click|input|change|blur|keydown)="\s*([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]))) {
      if (name === 'if') continue;
      assert.ok(new RegExp('function\\s+' + name.replace('$', '\\$') + '\\b|window\\.' + name + '\\s*=|\\b(?:var|let|const)\\s+' + name + '\\s*=').test(html), f + ': ' + name + ' is called but not defined');
    }
  }
});

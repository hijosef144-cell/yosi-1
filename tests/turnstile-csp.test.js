'use strict';
// Voice sign-in (launch 1.0, 18.12): the personal area loads Cloudflare Turnstile (script + its frame) before a code is read aloud.
// The /kaspchem/* policy allows exactly that origin for scripts and frames, and nothing else is widened.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const toml = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
const policyOf = (scope) => { const i = toml.indexOf('for = "' + scope + '"'); const m = /Content-Security-Policy = "([^"]*)"/.exec(toml.slice(i)); return m[1]; };
const dir = (p, name) => (p.split(';').map((x) => x.trim()).find((x) => x.startsWith(name + ' ')) || '').split(/\s+/).slice(1);
test('the Kaspchem pages allow Turnstile, and only Turnstile, beyond the site itself', () => {
  const p = policyOf('/kaspchem/*');
  assert.deepEqual(dir(p, 'script-src'), ["'self'", 'https://challenges.cloudflare.com']);
  assert.deepEqual(dir(p, 'frame-src'), ["'self'", 'https://challenges.cloudflare.com']);
  assert.deepEqual(dir(p, 'connect-src'), ["'self'"], 'the server checks the token; the page connects nowhere else');
  assert.deepEqual(dir(p, 'default-src'), ["'self'"]);
  assert.ok(!/unsafe-eval|\*/.test(dir(p, 'script-src').join(' ')), 'no wildcard, no eval');
});
test('the administration keeps its own policy unchanged: scripts from the site only', () => {
  assert.deepEqual(dir(policyOf('/admin/kaspchem/*'), 'script-src'), ["'self'"]);
});
test('the personal area loads Turnstile from that same origin', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'kaspchem', 'assets', 'personal-area.js'), 'utf8');
  assert.ok(js.includes("'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'"));
});

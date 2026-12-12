'use strict';
// Owner, 11.12.2026: the Kaspchem logo ends every e-mail the site sends. Nothing here sends anything: the family and provider mail goes to the in-memory sink, the team alert is only built.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { withLogo, LOGO_URL } = require('../netlify/functions/_kaspchem/mail-logo');
const mailer = require('../netlify/functions/_kaspchem/provider-mailer');
const { alertHtml } = require('../netlify/functions/_kaspchem/ops-alert');
const ack = require('../netlify/functions/_kaspchem/ack-mail');

const count = (s) => s.split(LOGO_URL).length - 1;

test('the logo is a public file of the site, with the same address for everyone', () => {
  assert.equal(LOGO_URL, 'https://kaspchem.com/kaspchem/og-image.png');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'kaspchem', 'og-image.png')));
  assert.ok(!LOGO_URL.includes('?'), 'no per-recipient mark in the address');
});

test('it goes after the text, and inside the page when the message is a whole document', () => {
  assert.match(withLogo('<p>שלום</p>'), /^<p>שלום<\/p><div dir="rtl"[^>]*><img src="https:\/\/kaspchem\.com\/kaspchem\/og-image\.png" alt="כספכם[^"]*"/);
  assert.match(withLogo('<html><body><p>א</p></body></html>'), /<\/p><div dir="rtl".*<img .*<\/div><\/body><\/html>$/);
});

test('a family or provider message ends with the logo once; its words are unchanged', async () => {
  mailer.setSink({});
  try {
    const msg = ack.message([12]);
    await mailer.send(Object.assign({ to: 'family@example.test' }, msg), { host: 'localhost:4181', dbEnv: 'simulation', switchOpen: true });
    const [m] = mailer.sinkMessages();
    assert.equal(count(m.html), 1); assert.ok(m.html.startsWith(msg.html), 'the message itself comes first, as written');
    assert.equal(m.text, msg.text); assert.equal(m.subject, msg.subject);
  } finally { mailer.setSink(null); }
});

test('a team alert carries the same words, escaped, with a clickable dashboard address and the logo', () => {
  const h = alertHtml('התחום <b>"x" & y\n\nדשבורד: https://matzpenkalkali.com/admin/kaspchem/');
  assert.ok(h.includes('התחום &lt;b&gt;&quot;x&quot; &amp; y<br><br>דשבורד: <a href="https://matzpenkalkali.com/admin/kaspchem/">https://matzpenkalkali.com/admin/kaspchem/</a></p>'));
  assert.equal(count(h), 1); assert.match(h, /^<div dir="rtl" lang="he">/);
});

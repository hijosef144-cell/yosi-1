'use strict';
// The family summary e-mail (prepared 2.12; NOT sent by anything). Only the message builder is tested: content, wording, escaping, links, and that no route or function uses it yet.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const content = require('../netlify/functions/_kaspchem/content');
const summary = require('../netlify/functions/_kaspchem/summary-email');

test('the summary lists the findings with the next step and the official link, in Hebrew RTL, with the notice, the way back and the privacy link', async () => {
  const topic = await content.loadTopic('mortgage');
  const m = summary.build({ topic, topicName: 'משכנתאות', name: 'שרה', findingIds: ['mg-refi'] });
  assert.equal(m.subject, 'סיכום הבדיקה שלכם בכספכם: משכנתאות'); assert.equal(m.count, 1);
  for (const part of ['בדיקת מחזור או שינוי תנאים', 'הצעד הבא:', 'https://boi.org.il/information/bank-paymnts/financial-education/competition-in-mortgages/', 'שלום שרה,', 'חזרה לכספכם', 'https://kaspchem.com/', 'https://kaspchem.com/kaspchem/privacy.html', 'ואינו מהווה ייעוץ']) {
    assert.ok(m.html.includes(part), 'html has: ' + part); assert.ok(m.text.includes(part.replace(/&amp;/g, '&')), 'text has: ' + part);
  }
  assert.match(m.html, /<html lang="he" dir="rtl">/); assert.match(m.html, /direction:rtl/); assert.match(m.html, /<meta name="viewport"/);
  assert.ok(!/<script|javascript:|onerror=|onclick=/i.test(m.html), 'no script of any kind');
  assert.ok(/<a href="https:\/\/[^"]+"/.test(m.html) && !/href="http:\/\//.test(m.html), 'every link is https');
});

test('wording: no entitlement claims, no raw answers, no marketing, no other brand', async () => {
  const topic = await content.loadTopic('tax-refunds');
  const ids = topic.rules.slice(0, 3).map((r) => r.id);
  const m = summary.build({ topic, topicName: 'החזרי מס', findingIds: ids });
  for (const w of ['זכאי', 'מגיע לכם', 'מגיע לך', 'מבטיחים', 'הכי ', 'מבצע', 'מחיר מיוחד', 'יוסי כץ', 'להסרה', 'הרשמה לניוזלטר']) assert.ok(!m.text.includes(w) && !m.html.includes(w), 'forbidden: ' + w);
  assert.ok(m.text.includes('כספכם') && !m.text.includes('מצפן כלכלי / '));
  assert.ok(m.count >= 1);
});

test('untrusted text is escaped, a non-https link is dropped, an empty result and the quick check\'s "needs more information" are handled', () => {
  const topic = { id: 'x', kind: 'router', rules: [
    { id: 'a', finding: { title: '<img src=x onerror=alert(1)>', why: 'a & b', step: '"quoted"', official: { label: 'קישור', url: 'javascript:alert(1)' } } },
    { id: 'b', finding: { title: 'נושא להמשך', groupTitle: 'דיור', needsInfo: true, official: { label: 'אתר', url: 'https://example.gov.il/x?a=1&b=2' } } }] };
  const m = summary.build({ topic, topicName: 'בדיקה מהירה', name: '<b>x</b>', findingIds: ['a', 'b', 'does-not-exist'] });
  assert.ok(!m.html.includes('<img src=x') && m.html.includes('&lt;img src=x onerror=alert(1)&gt;') && !m.html.includes('<b>x</b>'));
  assert.ok(!m.html.includes('javascript:'), 'a link that is not https is dropped');
  assert.ok(m.html.includes('href="https://example.gov.il/x?a=1&amp;b=2"'));
  assert.equal(m.count, 1); assert.equal(m.moreCount, 1); assert.ok(m.html.includes('כדאי להמשיך ולבדוק') && m.html.includes('דיור: נושא להמשך'));
  const none = summary.build({ topic, topicName: 'בדיקה', findingIds: [] });
  assert.equal(none.count, 0); assert.ok(none.text.includes('לא עלה נושא מוגדר'));
});

test('nothing sends it yet: no route, function or script requires the builder, and no mail library is added', () => {
  const root = path.join(__dirname, '..');
  const files = ['netlify/functions/kaspchem-lead.js', 'netlify/functions/kaspchem-config.js', 'netlify/functions/kaspchem-admin.mjs', 'netlify/functions/_kaspchem/admin-router.js', 'netlify/functions/_kaspchem/admin-ops-routes.js', 'netlify/functions/_kaspchem/admin-entry.js'];
  for (const f of files) assert.ok(!/summary-email/.test(fs.readFileSync(path.join(root, f), 'utf8')), f + ' does not use the summary builder');
  const mod = fs.readFileSync(path.join(root, 'netlify/functions/_kaspchem/summary-email.js'), 'utf8');
  assert.ok(!/require\(['"](nodemailer|@sendgrid|resend|postmark|mailgun)/.test(mod) && !/fetch\(|https?\.request|smtp/i.test(mod.replace(/\/\/.*$/gm, '')), 'it only builds text');
});

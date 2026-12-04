'use strict';
// The two legal pages name the same operator and the same owner (the owner's instruction of 04.12.2026): they must never drift apart.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const text = (page) => fs.readFileSync(path.join(__dirname, '..', 'kaspchem', page + '.html'), 'utf8').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

test('privacy policy and terms: one operator, the database and the content belong to פ.כ., and Kaspchem stays a charity organization working with Matzpen Kalkali', () => {
  const privacy = text('privacy'), terms = text('terms');
  for (const page of [privacy, terms]) {
    assert.ok(page.includes('מופעל על ידי יוסי כץ – מצפן כלכלי'), 'the operator');
    assert.ok(page.includes('ארגון חסד הפועל בשיתוף מצפן כלכלי'), 'the charity organization');
    assert.ok(!page.includes('אביגדור') && !page.includes('פ. כ.') && !page.includes('מופעל על ידי פ.כ.'), 'no older wording');
  }
  assert.ok(privacy.includes('פ.כ. הוא בעל מאגר המידע'), 'the owner of the database');
  assert.ok(terms.includes('התכנים והעיצוב שייכים ל־פ.כ.'), 'the owner of the content');
});

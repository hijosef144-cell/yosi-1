'use strict';
// The ten published topics. The content may differ from the version that was published (fixture published-v1.content.json, recorded from commit e951bed)
// ONLY by (a) a `step` or `official` added to a finding (version 1.0: what a family can do by itself) and (b) the wording fixes listed below that removed
// promises of personal help. Any other difference fails, so the published questions, conditions, rules and findings can never change silently.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const ORIGINAL = read(path.join(__dirname, 'fixtures', 'golden', 'published-v1.content.json'));
const CURRENT = read(path.join(__dirname, '..', 'kaspchem', 'content', 'topics.json'));

function keyed(x) {
  if (Array.isArray(x) && x.length && x.every((o) => o && typeof o === 'object' && !Array.isArray(o) && typeof o.id === 'string')) { const m = {}; x.forEach((o) => { m[o.id] = keyed(o); }); return m; }
  if (Array.isArray(x)) return x.map(keyed);
  if (x && typeof x === 'object') { const m = {}; Object.keys(x).forEach((k) => { m[k] = keyed(x[k]); }); return m; }
  return x;
}
function walk(a, b, p, out) {
  const obj = (v) => v && typeof v === 'object';
  if (obj(a) && obj(b)) {
    if (Array.isArray(a) !== Array.isArray(b)) { out.changed.push({ path: p, old: a, now: b }); return; }
    const keys = Array.from(new Set(Object.keys(a).concat(Object.keys(b))));
    keys.forEach((k) => {
      if (!(k in a)) out.added.push(p + '.' + k);
      else if (!(k in b)) out.removed.push(p + '.' + k);
      else walk(a[k], b[k], p + '.' + k, out);
    });
    return;
  }
  if (a !== b) out.changed.push({ path: p, old: a, now: b });
}

const NEW_INSUFFICIENT_TAIL = ['או להשאיר פרטים ונעזור להשלים את התמונה.', 'או לבדוק תחום אחר.'];
const WORDING = {
  'topics.national-insurance.intro': ['נעזור לכוון איפה כדאי לבדוק זכאות.', 'הבדיקה מכוונת לאן כדאי לבדוק זכאות.'],
  'topics.payslip-rights.rules.ps-monthly.finding.why': ['מומלץ להתחיל לעבור עליו, ואנחנו נעזור להבין מה כדאי לבדוק.', 'מומלץ להתחיל לעבור עליו מדי חודש ולברר כל רכיב שאינו ברור.'],
  'topics.education-work.rules.ed-soldier.finding.why': ['שוחררים זכאים להטבות שונות שלעיתים מתקבלות רק לאחר פנייה.', 'לשוחררים קיימות הטבות שונות, ולעיתים הן ניתנות רק לאחר פנייה.'],
  'topics.banking-loans.rules.bk-idle.finding.why': ['להתאים להשקעה שמתאימה לצורכי הנזילות שלכם.', 'להתאים לחיסכון או לפיקדון שמתאימים לצורכי הנזילות שלכם.']
};
ORIGINAL.topics.forEach((t) => { WORDING['topics.' + t.id + '.messages.insufficientBody'] = NEW_INSUFFICIENT_TAIL; });

// ---- Revision of 3.12.2026 (the owner's review of the visual simulation), tax-refunds and national-insurance ONLY. These are the ONLY other differences allowed, each pinned to its exact value:
// plainer wording of three questions, 'לא יודע/ת' instead of 'לא בטוח/ה' (labels and the not-enough-information message), a short `help` and a `explain` ("מה הכוונה?") on some questions, the new answer `both`
// (an employee who is also self-employed) on the two employment questions, and `both` added next to the employment values that three conditions (two showIf, one rule) already listed. That every answer path of
// before still validates and gives the same result is proved in tests/questionnaire-revision-2026-12.test.js. The seed version moved 1 -> 2 (requests record 'seed:<version>').
const REV_CHANGED = {"topics.tax-refunds.questions.filed.text":["האם הוגש עבורכם דוח שנתי למס הכנסה או שקיבלתם החזר מס בשנים האחרונות?","האם בשנים האחרונות הוגש עבורכם דוח שנתי לרשות המסים, או שקיבלתם החזר מס?"],"topics.tax-refunds.questions.family.text":["האם חל שינוי משפחתי בשנים האחרונות, כמו נישואין, לידה, גירושין או ילד שהגיע לגיל מסוים?","האם בשנים האחרונות נולד לכם ילד, התחתנתם, התגרשתם או חל שינוי אחר במצב המשפחתי שלכם?"],"topics.tax-refunds.questions.deposits.text":["האם הפקדתם בשנה האחרונה לפנסיה, לקרן השתלמות, לביטוח חיים או תרמתם לעמותה מוכרת?","האם הפקדתם, או שהופקדו עבורכם, בשנה האחרונה כספים לפנסיה, לקרן השתלמות או לביטוח חיים, או שתרמתם לעמותה מוכרת?"],"topics.tax-refunds.questions.filed.options.unk.label":["לא בטוח/ה","לא יודע/ת"],"topics.tax-refunds.questions.family.options.unk.label":["לא בטוח/ה","לא יודע/ת"],"topics.tax-refunds.questions.deposits.options.unk.label":["לא בטוח/ה","לא יודע/ת"],"topics.national-insurance.questions.asked.options.unk.label":["לא בטוח/ה","לא יודע/ת"]};
const REV_ADDED_TEXT = {"topics.tax-refunds.questions.work.help":"בחרו לפי מה שנרשם עליכם, ולא רק לפי עבודה בפועל: תלושי שכר שהונפקו על שמכם, או עסק או תיק עצמאי רשום (גם אם אינו פעיל), עשויים להיחשב הכנסה מדווחת. פרטים ב״מה הכוונה?״ למטה.","topics.tax-refunds.questions.work.explain":"בחרו לפי מה שנרשם עליכם מול רשות המסים, ולא רק לפי עבודה בפועל:\n• עבדתם כשכירים: ״עבדתי כשכיר/ה לאורך כל השנה״ או ״עבדתי חלק מהשנה״.\n• הונפקו על שמכם תלושי שכר, גם אם לא עבדתם בפועל: ייתכן שנרשמה על שמכם הכנסה. בחרו לפי התלושים (כל השנה או חלק ממנה). אם אינכם בטוחים אילו תלושים הונפקו, אפשר לברר באזור האישי ברשות המסים או מול המעסיק.\n• רשום על שמכם עסק או תיק עצמאי, גם אם אינו פעיל כעת: כדאי לציין זאת, וייתכן שנדרש לדווח עליו. בחרו ״עצמאי/ת״, או ״גם שכיר/ה וגם עצמאי/ת״ אם יש גם תלושים.\n• לא היו תלושי שכר, ולא היה עסק או תיק עצמאי: ״לא עבדתי״.\nזו בדיקה ראשונית: היא לא קובעת שהייתה הכנסה, אלא מכוונת מה כדאי לבדוק.","topics.tax-refunds.questions.multi.help":"ספרו מעסיק גם אם עבדתם אצלו זמן קצר, וגם אם הונפקו על שמכם תלושי שכר ממעסיק שלא עבדתם אצלו בפועל, כי ייתכן שנרשמה על שמכם הכנסה.","topics.tax-refunds.questions.filed.help":"אפשר לענות ״כן״ גם אם רואה חשבון או מישהו אחר הגיש בשבילכם.","topics.tax-refunds.questions.filed.explain":"דוח שנתי הוא דיווח לרשות המסים על ההכנסות והניכויים של שנה שלמה. יש מי שחייב להגיש אותו, ויש שכירים שמגישים בקשה להחזר מס (דוח מקוצר, טופס 135) כדי לבדוק אם ייתכן החזר. אם אינכם יודעים אם הוגש עבורכם דוח, או אם קיבלתם החזר, בחרו ״לא יודע/ת״.","topics.tax-refunds.questions.family.explain":"שינויים כאלה עשויים להשפיע על נקודות הזיכוי במס, ולכן הם נשאלים כאן. אם אינכם יודעים אם היה שינוי כזה, בחרו ״לא יודע/ת״.","topics.tax-refunds.questions.deposits.help":"אם אתם שכירים, בדרך כלל אפשר לראות בתלוש השכר את ההפקדות לפנסיה. קרן השתלמות אינה קיימת אצל כולם, וגם אותה אפשר לבדוק בתלוש. תרומות לעמותות מוכרות עשויות להקנות הטבת מס.","topics.tax-refunds.questions.deposits.explain":"הפקדה יכולה להיעשות דרך המעסיק (ורואים אותה בתלוש) או על ידיכם ישירות לקופה או לחברת הביטוח, ושתי הדרכים מתאימות לשאלה. תרומה לעמותה מוכרת היא תרומה לעמותה שמוכרת לצורכי מס (סעיף 46). אם אינכם יודעים, בחרו ״לא יודע/ת״."};
const REV_ADDED_OTHER = {"topics.tax-refunds.questions.work.options.both":{"id":"both","label":"גם שכיר/ה וגם עצמאי/ת"},"topics.national-insurance.questions.work.options.both":{"id":"both","label":"גם שכיר/ה וגם עצמאי/ת"},"topics.tax-refunds.questions.multi.showIf.in.2":"both","topics.tax-refunds.questions.filed.showIf.in.3":"both","topics.tax-refunds.rules.tx-nofile.when.all.0.in.3":"both"};
const REV_TWO_TOPICS = ['tax-refunds', 'national-insurance'];
const REV_UNKNOWN = ['לא בטוח/ה', 'לא יודע/ת'];   // applied after the earlier wording fix, to the not-enough-information message of the two revised topics


test('the ten published topics keep their order, questions, conditions and rules; same ids everywhere', () => {
  assert.deepEqual(CURRENT.topics.map((t) => t.id), ORIGINAL.topics.map((t) => t.id));
  CURRENT.topics.forEach((t, i) => {
    assert.deepEqual(t.rules.map((r) => r.id), ORIGINAL.topics[i].rules.map((r) => r.id), t.id + ' rules');
    assert.deepEqual(t.questions.map((q) => q.id), ORIGINAL.topics[i].questions.map((q) => q.id), t.id + ' questions');
    t.rules.forEach((r, j) => {
      const was = JSON.parse(JSON.stringify(ORIGINAL.topics[i].rules[j].when));
      if (r.id === 'tx-nofile') was.all[0].in.push('both');   // revision of 3.12.2026: an employee who is also self-employed is read like both
      assert.deepEqual(r.when, was, r.id + ' condition');
    });
  });
});

test('the ten published topics differ from what was published only by added steps/links and the listed wording fixes', () => {
  const out = { added: [], removed: [], changed: [] };
  walk(keyed(ORIGINAL), keyed(CURRENT), 'root', out);
  const clean = (p) => p.replace(/^root\./, '');
  assert.deepEqual(out.removed, [], 'nothing published may be removed');
  const STEP = /^topics\.[a-z-]+\.rules\.[a-z-]+\.finding\.(step|official|officialMore)$/, isStep = (p) => STEP.test(clean(p));
  out.added.filter((p) => !isStep(p)).forEach((p) => assert.match(clean(p), /^topics\./, p));
  assert.deepEqual(out.added.filter((p) => !isStep(p)).map(clean).sort(), Object.keys(REV_ADDED_TEXT).concat(Object.keys(REV_ADDED_OTHER)).sort(), 'the added fields are exactly the revision of 3.12.2026: help, explain, the answer both and its three conditions');
  out.added.filter(isStep).forEach((p) => assert.match(clean(p), STEP, 'only a finding may gain a step or official links: ' + p));
  const get = (root, dotted) => dotted.split('.').reduce((o, k) => (o == null ? o : o[k]), root);
  const keyedNow = keyed(CURRENT);
  Object.keys(REV_ADDED_TEXT).forEach((p) => assert.equal(get(keyedNow, p), REV_ADDED_TEXT[p], 'pinned text: ' + p));
  Object.keys(REV_ADDED_OTHER).forEach((p) => assert.deepEqual(get(keyedNow, p), p.indexOf('.options.both') !== -1 ? Object.assign({}, REV_ADDED_OTHER[p]) : REV_ADDED_OTHER[p], 'pinned value: ' + p));
  const expectedPaths = Object.keys(WORDING).concat(Object.keys(REV_CHANGED), ['version']).sort();
  assert.deepEqual(out.changed.map((c) => clean(c.path)).sort(), expectedPaths, 'the changed texts are exactly the listed wording fixes and the revision of 3.12.2026');
  out.changed.forEach((c) => {
    const p = clean(c.path);
    if (p === 'version') { assert.deepEqual([c.old, c.now], [1, 2]); return; }
    if (REV_CHANGED[p]) { assert.deepEqual([c.old, c.now], REV_CHANGED[p], p); return; }
    const w = WORDING[p];
    let expected = c.old.replace(w[0], w[1]);
    if (/^topics\.(tax-refunds|national-insurance)\.messages\.insufficientBody$/.test(p)) expected = expected.split(REV_UNKNOWN[0]).join(REV_UNKNOWN[1]);
    assert.equal(c.now, expected, p);
    assert.notEqual(c.now, c.old, p);
  });
});

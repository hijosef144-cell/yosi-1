'use strict';
// The messages of the family route. Pure: what each one says is decided from the stored rows only. None of them carries an identity value, a raw answer, an internal note or a document.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ltr = (x) => '⁦' + x + '⁩';
const shekel = (n) => Number(n).toLocaleString('he-IL', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₪';
function when(d) {
  const p = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).forEach((x) => { p[x.type] = x.value; });
  return { date: p.day + '.' + p.month + '.' + p.year, time: p.hour + ':' + p.minute };
}
const PERSON = { me: 'הפונה', sp: 'הבעל או האישה' }, PERSON_FAMILY = { me: 'עבורי', sp: 'עבור הבעל או האישה' };
const persons = (list, names) => (list || []).map((p) => names[p]).join(' ו');
const PRELIM = 'הבדיקה באתר היא ראשונית בלבד ואינה קובעת זכאות.';
const PREPARE = 'יש להכין את המסמכים הנדרשים לכל שירות. ';
const DOCUMENTS = 'אין לשלוח מסמכים בתגובה למייל זה או לכתובת הדוא״ל של כספכם. את המסמכים יש להעביר ישירות לנותן השירות הרלוונטי, בהתאם להנחיות שתקבלו ממנו ובערוץ המאובטח שיספק.';

// blocks: { p } a paragraph, { b, lines, list } a box, { link, text } a button. The same content as plain text and as HTML.
function render(subject, blocks) {
  const list = blocks.filter(Boolean);
  const text = list.map((x) => (x.link ? x.text + ': ' + x.link : x.b ? [x.b].concat(x.lines || [], (x.list || []).map((l) => '• ' + l)).join('\n') : x.p)).join('\n\n');
  const one = (x) => {
    if (x.link) return '<p><a href="' + esc(x.link) + '" style="display:inline-block;background:#0e3b41;color:#f4d27f;text-decoration:none;font-weight:bold;padding:10px 20px;border-radius:10px">' + esc(x.text) + '</a></p>';
    if (x.b) return '<div style="background:#f6f1e4;padding:10px 14px;border-right:4px solid #c9a24b;margin:0 0 12px"><b>' + esc(x.b) + '</b>' + (x.lines || []).map((l) => '<br>' + esc(l)).join('') +
      ((x.list || []).length ? '<ul style="margin:6px 0 0;padding-right:18px">' + x.list.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '') + '</div>';
    return '<p>' + esc(x.p).replace(/\n/g, '<br>') + '</p>';
  };
  return { subject, text, html: '<div dir="rtl" lang="he" style="font-family:Arial,Helvetica,sans-serif;line-height:1.6;color:#1a2433;max-width:560px">' + list.map(one).join('') + '</div>' };
}

function providerReferral(v) {   // v: { caseId, provider, contact, consent_at, consent_version, items, portal }
  const t = when(v.consent_at);
  return render('כספכם | פנייה חדשה מס׳ ' + v.caseId + ' | ' + (v.items.length === 1 ? 'שירות אחד' : v.items.length + ' שירותים'), [
    { p: 'שלום ' + v.provider + ',' }, { p: 'התקבלה פנייה חדשה מכספכם, מס׳ ' + v.caseId + '.' },
    { b: 'פרטי הפונה', lines: [v.contact.name, ltr(v.contact.phone), ltr(v.contact.email)] },
    ...v.items.map((it) => ({
      b: it.title,
      lines: [it.persons.length ? 'עבור: ' + persons(it.persons, PERSON) : null, it.price != null ? 'המחיר שהוצג למשפחה: ' + shekel(it.price) : null, it.identity ? 'פרטי הזיהוי וההרשאה נמצאים באזור האישי בלבד.' : null].filter(Boolean),
      list: (it.subtypes || []).map((s) => s.label).concat((it.facts || []).map((f) => f.label + ': ' + f.value))
    })),
    { p: PRELIM }, { link: v.portal, text: 'לצפייה בפנייה ולעדכון מצב הטיפול' },
    { p: 'נא ליצור קשר עם המשפחה ולהנחות אותה כיצד למסור מסמכים ישירות אליכם בערוץ מאובטח.' },
    { p: 'הסכמה: הפונה סימן/ה בטופס באתר, ב־' + t.date + ' בשעה ' + t.time + ' (נוסח הסכמה ' + v.consent_version + '), את ההסכמה לכך שכספכם או נותן השירות מטעמם ייצרו קשר בנושאים שהוצגו, בהתאם למדיניות הפרטיות. הפרטים מועברים לצורך יצירת קשר בנושא השירותים האלה בלבד.' },
    { p: 'לא נמסרו בהודעה הזו: מספר זהות, מסמכים ותשובות השאלון.' }, { p: 'אפשר להשיב להודעה: התשובה תגיע ישירות לפונה.' }, { p: 'בברכה,\nצוות כספכם' }]);
}

function familySummary(v) {   // v: { caseId, items, portal, credit }
  const missing = (it) => (it.identityMissing ? 'נשאר לכם להשלים: פרטי זיהוי באזור האישי, וחתימה על הרשאה שתקבלו מהסוכנות.' : it.identity ? 'נשאר לכם להשלים: חתימה על הרשאה שתקבלו מהסוכנות.' : null);
  return render('כספכם | פנייתכם התקבלה – מס׳ ' + v.caseId, [
    { p: 'שלום וברכה,' }, { p: 'פנייתכם התקבלה בכספכם.\nלהלן השירותים שבחרתם וההנחיות לקראת הטיפול.' },
    ...v.items.map((it) => ({
      b: it.title,
      lines: [it.persons.length ? persons(it.persons, PERSON_FAMILY) : null,
        it.route === 'provider' ? 'נותן השירות: ' + it.provider : 'נחזור אליכם מכספכם. הפנייה עדיין לא הועברה לנותן שירות.',
        it.price != null ? 'המחיר שהוצג: ' + shekel(it.price) : null,
        it.prep ? 'מה להכין: ' + it.prep : it.route === 'provider' ? 'נותן השירות ימסור לכם מה להכין.' : null, missing(it)].filter(Boolean)
    })),
    v.credit ? { b: 'דוח נתוני אשראי', lines: [v.credit.text, v.credit.url] } : null,
    { p: (v.items.some((it) => it.prep) ? PREPARE : '') + DOCUMENTS },
    { link: v.portal, text: 'לאזור האישי: מצב הטיפול ומה עליכם לעשות' },
    { p: 'הבדיקה ראשונית בלבד ואינה קובעת זכאות או מבטיחה תוצאה.' }, { p: 'בברכה, צוות כספכם\nאל תוותרו על שלכם.' }]);
}

function providerReminder(v) {   // v: { caseId, provider, items: [title], portal }
  return render('כספכם | תזכורת: פנייה מס׳ ' + v.caseId + ' ממתינה לעדכון', [
    { p: 'שלום ' + v.provider + ',' }, { p: 'עברו 24 שעות מאז שנשלחה אליכם פנייה מס׳ ' + v.caseId + ', ועדיין לא עודכן בה מצב הטיפול.' }, { b: 'ממתינים לעדכון', list: v.items },
    { p: 'נא לסמן באזור האישי: בטיפול, טרם התחלתי (עם סיבה ומועד צפוי) או סיימתי.' }, { link: v.portal, text: 'לעדכון הפנייה' }, { p: 'בברכה,\nצוות כספכם' }]);
}

const loginCode = (code) => render('כספכם | קוד הכניסה שלכם', [{ p: 'שלום וברכה,' }, { p: 'קוד הכניסה לאזור האישי בכספכם: ' + ltr(code) },
  { p: 'הקוד תקף לעשר דקות ולכניסה אחת. אם לא ביקשתם להיכנס, אפשר להתעלם מההודעה. אין למסור את הקוד לאיש.' }, { p: 'צוות כספכם' }]);

module.exports = { providerReferral, familySummary, providerReminder, loginCode, PERSON, PERSON_FAMILY };

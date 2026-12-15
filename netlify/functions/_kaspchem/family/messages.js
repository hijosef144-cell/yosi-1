'use strict';
// The messages of the family route. Pure: what each one says is decided from the stored rows only. None of them carries an identity value, a raw answer, an internal note or a document.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ltr = (x) => '⁦' + x + '⁩';
const { lines: priceLines } = require('./prices');
const { line: priceLine } = require('../../../../kaspchem/assets/price-text.js');
const PERSON = { me: 'הפונה', sp: 'בן/בת הזוג', husband: 'הבעל', wife: 'האישה' }, PERSON_FAMILY = { me: 'עבורי', sp: 'עבור בן/בת הזוג', husband: 'הבעל', wife: 'האישה' };
const persons = (list, names) => (list || []).map((p) => names[p]).join(' ו');
const PRELIM = 'הבדיקה באתר היא ראשונית בלבד ואינה קובעת זכאות.';
// blocks: { p } a paragraph, { b, lines, list } a box, { link, text } a button, { html, text } a drawing of our own (its words are in `text`). The same content as plain text and as HTML.
function render(subject, blocks) {
  const list = blocks.filter(Boolean);
  const text = list.map((x) => (x.html ? x.text : x.link ? x.text + ': ' + x.link : x.b ? [x.b].concat(x.lines || [], (x.list || []).map((l) => '• ' + l)).join('\n') : x.p)).join('\n\n');
  const one = (x) => {
    if (x.html) return x.html;
    if (x.link) return '<p><a href="' + esc(x.link) + '" style="display:inline-block;background:#0e3b41;color:#f4d27f;text-decoration:none;font-weight:bold;padding:10px 20px;border-radius:10px">' + esc(x.text) + '</a></p>';
    if (x.b) return '<div style="background:#f6f1e4;padding:10px 14px;border-right:4px solid #c9a24b;margin:0 0 12px"><b>' + esc(x.b) + '</b>' + (x.lines || []).map((l) => '<br>' + esc(l)).join('') +
      ((x.list || []).length ? '<ul style="margin:6px 0 0;padding-right:18px">' + x.list.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '') + '</div>';
    return '<p>' + esc(x.p).replace(/\n/g, '<br>') + '</p>';
  };
  return { subject, text, html: '<div dir="rtl" lang="he" style="font-family:Arial,Helvetica,sans-serif;line-height:1.6;color:#1a2433;max-width:560px">' + list.map(one).join('') + '</div>' };
}

function providerReferral(v) {   // v: { caseId, provider, contact, items, portal }. When and to what the family agreed is kept with the case; it is not repeated here (owner, 15.12)
  return render('כספכם | פנייה חדשה מס׳ ' + v.caseId + ' | ' + (v.items.length === 1 ? 'שירות אחד' : v.items.length + ' שירותים'), [
    { p: 'שלום ' + v.provider + ',' }, { p: 'התקבלה פנייה חדשה מכספכם, מס׳ ' + v.caseId + '.' },
    { b: 'פרטי הפונה', lines: [v.contact.name, ltr(v.contact.phone), ltr(v.contact.email)] },
    ...v.items.map((it) => ({
      b: it.title,
      lines: [it.persons.length ? 'עבור: ' + persons(it.persons, PERSON) : null, ...(it.price || []).map((p) => 'המחיר שהוצג למשפחה' + (p.name ? ' (' + p.name + ')' : '') + ': ' + priceLine(p)), it.identity ? 'פרטי הזיהוי וההרשאה נמצאים באזור האישי בלבד.' : null].filter(Boolean),
      list: (it.subtypes || []).map((s) => s.label).concat((it.facts || []).map((f) => f.label + ': ' + f.value))
    })),
    { p: PRELIM }, { link: v.portal, text: 'לצפייה בפנייה ולעדכון מצב הטיפול' },
    { p: 'נא ליצור קשר עם המשפחה ולהנחות אותה כיצד למסור מסמכים ישירות אליכם בערוץ מאובטח.' },
    { p: 'אפשר להשיב להודעה: התשובה תגיע ישירות לפונה.' }, { p: 'בברכה,\nצוות כספכם' }]);
}

function familySummary(v) {   // v: { caseId, items, portal }
  const missing = (it) => (!it.identity ? null : it.identityNone ? 'נשאר לכם להשלים: מספר זהות ותאריך הנפקה, באזור האישי.' : it.identityMissing.length ? 'מומלץ להשלים באזור האישי גם את פרטי ' + PERSON_FAMILY[it.identityMissing[0]] + ', כדי שאפשר יהיה לבדוק את כל מה שיש למשפחה.' : null);
  const guides = []; v.items.forEach((it) => { if (it.prep && !guides.some((g) => g.text === it.prep.text)) guides.push(it.prep); });   // the same instruction for two services is said once
  return render('כספכם | פנייתכם התקבלה – מס׳ ' + v.caseId, [
    { p: 'שלום וברכה,' }, { p: 'פנייתכם התקבלה בכספכם.\nאלה השירותים שבפנייה שלכם:' },
    ...v.items.map((it) => ({
      b: it.title,
      lines: [it.later ? 'תזכורת לפעם אחרת, לפי הבקשה שלכם.' : null, it.persons.length ? persons(it.persons, PERSON_FAMILY) : null,
        it.route === 'provider' ? 'נותן השירות: ' + it.provider : 'נחזור אליכם מכספכם. הפנייה עדיין לא הועברה לנותן שירות.',
        ...(it.price ? priceLines(it.price) : []), missing(it)].filter(Boolean)
    })),
    v.items.some((it) => it.price) ? { p: 'הבדיקה וההדרכה של כספכם בחינם. את השירותים המקצועיים משלמים ישירות לנותן השירות, ורק אם תחליטו להמשיך איתו. שליחת הפנייה אינה מחייבת בתשלום.' } : null,
    ...guides.flatMap((g) => [{ b: g.title, lines: [g.text] }, g.url ? { link: g.url, text: g.link } : null]),
    { link: v.portal, text: 'לאזור האישי: מצב הטיפול ועדכונים' },
    { p: 'הבדיקה ראשונית בלבד ואינה קובעת זכאות או מבטיחה תוצאה.' }, { p: 'בברכה, צוות כספכם\nאל תוותרו על שלכם.' }]);
}

// The certificate by e-mail, made to be passed on: the areas only. Nothing about the family, the services, the providers or any sum. The words are the ones of the printed one (kaspchem/assets/certificate.js).
function certificate(v) {   // v: { areas: [{ id, name }], site, art: { png, pdf } | null }. With the pictures: the real certificate in the body and as a file; without them (an area that has no picture): the simpler drawing below
  const C = require('../../../../kaspchem/assets/certificate.js'), w = C.words(v.areas), serif = "font-family:'Frank Ruhl Libre','David Libre',David,Georgia,serif", names = v.areas.map((a) => a.name);
  const picture = v.art && '<p style="margin:0 0 18px"><a href="https://kaspchem.com"><img src="cid:certificate@kaspchem" width="560" alt="' + esc([w.title, w.praise, w.body, names.join(', '), w.torah].join(' ')) + '" style="display:block;border:0;width:100%;max-width:560px;height:auto"></a></p>';
  const html = picture || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 0 18px;background:#0e3b41"><tr><td style="padding:10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid #e3b04b;background:#fffaf0"><tr><td align="center" style="padding:0">' +
    '<div style="background:#08262b;padding:18px 10px"><img src="' + esc(v.site) + '/kaspchem/assets/brand/03-transparent.png" width="240" alt="כספכם · אל תוותרו על שלכם." style="border:0;max-width:80%;height:auto"></div>' +
    '<div style="padding:22px 20px 24px;color:#0a2a2f"><div style="' + serif + ';font-size:40px;line-height:1.15;font-weight:bold;color:#8a5d0c">' + esc(w.title) + '</div><div style="' + serif + ';font-size:22px;font-weight:bold;margin:10px 0 0">' + esc(w.praise) + '</div><div style="font-size:16px;margin:12px 0 14px">' + esc(w.body) + '</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="6" align="center">' + names.map((n) => '<tr><td align="center" style="background:#fff1c2;border:1px solid #e3b04b;padding:8px 22px;font-size:17px;font-weight:bold;color:#0a2a2f">' + esc(n) + '</td></tr>').join('') + '</table>' +
    '<div style="' + serif + ';font-size:21px;font-weight:bold;margin:18px 0 0;color:#17756c">' + esc(w.torah) + '</div><div style="font-size:16px;margin:10px 0 0">' + esc(w.invite) + '</div><div style="margin:14px 0 0"><a href="https://kaspchem.com" style="display:inline-block;background:#e3b04b;color:#0a2a2f;font-weight:bold;font-size:18px;text-decoration:none;padding:10px 26px;border-radius:99px">kaspchem.com</a></div></div></td></tr></table></td></tr></table>';
  return Object.assign(render('התעודה שלכם מכספכם: עשיתם צעד חכם!', [
    { p: 'שלום וברכה,' }, { p: 'מזל טוב על הצעד החכם! עצרתם לרגע ובדקתם מה מגיע לכם, והנה התעודה שלכם.' + (v.art ? ' היא מצורפת גם כקובץ PDF, מוכנה להדפסה.' : '') },
    { html, text: [w.title, w.praise, w.body].concat(names.map((n) => '• ' + n), [w.torah, w.invite, 'kaspchem.com']).join('\n') },
    { b: 'מכירים עוד משפחה שזורקת כסף לפח?', lines: ['העבירו להם את המייל הזה: לחברים, למשפחה, לשכנים ולחברותא. גם להם מגיע לדעת מה מגיע להם. הבדיקה בחינם.'] },
    { link: 'https://kaspchem.com', text: 'לבדיקה מקצועית ומקיפה' }, { p: 'בברכה, צוות כספכם\nאל תוותרו על שלכם.' }]), v.art ? { attachments: [
    { filename: 'תעודת כספכם.pdf', content: v.art.pdf, contentType: 'application/pdf' },
    { filename: 'certificate.png', content: v.art.png, contentType: 'image/png', cid: 'certificate@kaspchem', contentDisposition: 'inline' }] } : {});
}

function providerReminder(v) {   // v: { caseId, provider, items: [title], portal }
  return render('כספכם | תזכורת: פנייה מס׳ ' + v.caseId + ' ממתינה לעדכון', [
    { p: 'שלום ' + v.provider + ',' }, { p: 'עברו 24 שעות מאז שנשלחה אליכם פנייה מס׳ ' + v.caseId + ', ועדיין לא עודכן בה מצב הטיפול.' }, { b: 'ממתינים לעדכון', list: v.items },
    { p: 'נא לסמן באזור האישי: בטיפול, טרם התחלתי (עם סיבה ומועד צפוי) או סיימתי.' }, { link: v.portal, text: 'לעדכון הפנייה' }, { p: 'בברכה,\nצוות כספכם' }]);
}

const loginCode = (code) => render('כספכם | קוד הכניסה שלכם', [{ p: 'שלום וברכה,' }, { p: 'קוד הכניסה לאזור האישי בכספכם: ' + ltr(code) },
  { p: 'הקוד תקף לעשר דקות ולכניסה אחת. אם לא ביקשתם להיכנס, אפשר להתעלם מההודעה. אין למסור את הקוד לאיש.' }, { p: 'צוות כספכם' }]);

module.exports = { providerReferral, familySummary, certificate, providerReminder, loginCode, PERSON, PERSON_FAMILY };

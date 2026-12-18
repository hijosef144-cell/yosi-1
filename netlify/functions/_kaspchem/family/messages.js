'use strict';
// The messages of the family route. Pure: what each one says is decided from the stored rows only. None of them carries a raw answer, an internal note or a document.
// One exception, by the owner's decision (18.12.2026): the referral to the insurance agency of 23 carries the identity details the family gave (number, issue date, date of birth), one section per person,
// and only that message; every other message, the family's included, never carries an identity value.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ltr = (x) => '⁦' + x + '⁩';
const { lines: priceLines } = require('./prices');
const { line: priceLine } = require('../../../../kaspchem/assets/price-text.js');
const PERSON = { me: 'הפונה', sp: 'בן/בת הזוג', husband: 'הבעל', wife: 'האישה', kids: 'הילדים' }, PERSON_FAMILY = { me: 'עבורי', sp: 'עבור בן/בת הזוג', husband: 'הבעל', wife: 'האישה', kids: 'עבור הילדים' };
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

const day = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('.') : '');
function providerReferral(v) {   // v: { caseId, provider, contact, items, portal }. When and to what the family agreed is kept with the case; it is not repeated here (owner, 15.12)
  return render('כספכם | פנייה חדשה מס׳ ' + v.caseId + ' | ' + (v.items.length === 1 ? 'שירות אחד' : v.items.length + ' שירותים'), [
    { p: 'שלום ' + v.provider + ',' }, { p: 'התקבלה פנייה חדשה מכספכם, מס׳ ' + v.caseId + '.' },
    { b: 'פרטי הפונה', lines: [v.contact.name, ltr(v.contact.phone), ltr(v.contact.email)] },
    ...v.items.flatMap((it) => {
      const agency = it.identityKind === 'insurance';   // 23: no price line (the family sees "free"), no line about the personal area; the details themselves, per person
      return [{
        b: it.title,
        lines: [it.persons.length ? 'עבור: ' + persons(it.persons, PERSON) : null, ...(agency ? [] : (it.price || []).map((p) => 'המחיר שהוצג למשפחה' + (p.name ? ' (' + p.name + ')' : '') + ': ' + priceLine(p))),
          !agency && it.identity ? 'פרטי הזיהוי וההרשאה נמצאים באזור האישי בלבד.' : null].filter(Boolean),   // returned payments: in the adviser's own area only, never by e-mail (the earlier decision)
        list: (it.subtypes || []).map((s) => s.label).concat((it.facts || []).map((f) => f.label + ': ' + f.value))
      }].concat(agency ? ((it.ids || []).length ? it.ids.map((x) => ({ b: 'פרטי זיהוי: ' + (PERSON[x.person] || x.person), lines: ['מספר תעודת זהות: ' + ltr(x.id), 'תאריך הנפקה: ' + ltr(day(x.issued)), x.born ? 'תאריך לידה: ' + ltr(day(x.born)) : null].filter(Boolean) }))
        : [{ p: 'פרטי הזיהוי עוד לא נמסרו. כשהמשפחה תשלים אותם, הם יוצגו באזור האישי שלכם.' }]) : []);
    }),
    { p: PRELIM }, { link: v.portal, text: 'לצפייה בפנייה ולעדכון מצב הטיפול' },
    { p: 'נא ליצור קשר עם המשפחה ולהנחות אותה כיצד למסור מסמכים ישירות אליכם בערוץ מאובטח.' },
    { p: 'אפשר להשיב להודעה: התשובה תגיע ישירות לפונה.' }, { p: 'בברכה,\nצוות כספכם' }]);
}

function familySummary(v) {   // v: { caseId, items, portal }
  const missing = (it) => (!it.identity ? null : it.identityNone ? 'נשאר לכם להשלים: מספר זהות, תאריך הנפקה ותאריך לידה, באזור האישי.' : it.identityMissing.length ? 'מומלץ להשלים באזור האישי גם את פרטי ' + PERSON_FAMILY[it.identityMissing[0]] + ', כדי שאפשר יהיה לבדוק את כל מה שיש למשפחה.' : null);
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

// A service of the family's request was not passed on again, because the same service is already open in an earlier request of theirs (the owner's decision t-3, 16.12.2026). The words are draft n-22;
// they never name the earlier request, its date or for whom it was: the match may have been only a shared phone or address.
const DUPLICATE_LINE = 'את הבקשה הזו לא העברנו שוב, כי כבר יש אצלנו פנייה פתוחה לאותו שירות. הטיפול ממשיך שם, ואין צורך לעשות דבר. יש שאלה? כתבו לנו.';
function duplicateNotice(v) {   // v: { title, others, portal }
  return render('כספכם | עדכון על הפנייה שלכם', [
    { p: 'שלום וברכה,' }, { p: 'בפנייה ששלחתם ביקשתם גם ' + v.title + '.' },
    { p: 'כבר יש אצלנו פנייה פתוחה לאותו שירות, ולכן לא העברנו אותה פעם נוספת. הטיפול ממשיך בפנייה הקיימת, ואין צורך לעשות דבר.' },
    v.others ? { p: 'שאר השירותים בפנייה שלכם ממשיכים כרגיל.' } : null,
    { link: v.portal, text: 'לאזור האישי' }, { p: 'יש שאלה? אפשר להשיב למייל הזה.' }, { p: 'בברכה, צוות כספכם' }]);
}

// The results-only path (s-9, s-9a). words n-13 (approved 17.12) and n-11. No price, provider, answer or identity detail; preliminary, never an entitlement.
const SLOGAN = 'כספכם — אל תוותרו על שלכם';   // approved by the owner, 17.12.2026
const resultsCode = (code) => render('כספכם | קוד לאימות הכתובת', [{ p: 'שלום וברכה,' }, { p: 'קוד האימות לשליחת סיכום הבדיקה: ' + ltr(code) }, { p: 'הקוד תקף 10 דקות. אם לא ביקשתם, אפשר להתעלם.' }, { p: SLOGAN }]);
function resultsSummary(v) {   // v: { areas: [{ name, services: [title] }], recheck, art }
  return Object.assign(render('כספכם | סיכום הבדיקה שלכם', [
    { p: 'שלום וברכה,' }, { p: v.art ? 'מצורף סיכום הבדיקה שביצעתם באתר כספכם.' : 'זה סיכום הבדיקה שביצעתם באתר כספכם.' },
    { p: 'זו בדיקה ראשונית לפי התשובות שלכם, ולא אישור זכאות.' }, { p: 'לא נשלחה פנייה לאף נותן שירות.' },
    ...v.areas.map((a) => ({ b: a.name, list: a.services })),
    v.saved ? { p: 'השאלון שלכם שמור באזור האישי. כשתרצו להתקדם, אפשר להמשיך ממנו ולהשאיר פנייה, בלי להתחיל מחדש.' } : null,   // the owner, 17.12: never sent to start over
    { link: v.recheck, text: v.saved ? 'להמשך מהאזור האישי' : 'כשתרצו להתקדם ולקבל עזרה' }, { p: 'בברכה,\n' + SLOGAN }].filter(Boolean)), v.art ? { attachments: [{ filename: 'סיכום הבדיקה – כספכם.pdf', content: v.art.pdf, contentType: 'application/pdf' }] } : {});
}

// A change in the ways into an account (s-17), to every e-mail of it. words n-20 (approved 17.12).
const methodsChanged = (words) => render('כספכם | שינוי בדרכי הכניסה לחשבון שלכם', [{ p: 'שלום וברכה,' }, { p: words }, { p: 'אם זה לא אתם, היכנסו לאזור האישי ולחצו "יציאה מכל המכשירים", או כתבו לנו: A2682426824@gmail.com' }, { p: SLOGAN }]);

// Saved questionnaires (s-16): no answer, no personal detail; a way back and a way to stop. words n-16 (approved 17.12), n-17, n-18.
const draftReminder = (v) => render('כספכם | השאלון שלכם מחכה', [{ p: 'שלום וברכה,' }, { p: 'התחלתם בדיקה באתר כספכם ועוד לא סיימתם. השאלון שמור באזור האישי, ואפשר להמשיך בדיוק מהמקום שבו עצרתם.' },
  { link: v.resume, text: 'להמשך הבדיקה' }, { p: 'אם לא עכשיו, אז אימתי?' }, { link: v.stop, text: 'לא רוצים תזכורות? להפסקת התזכורות' }, { p: SLOGAN }]);
const draftManual = (v) => render('כספכם | אפשר לעזור לכם להשלים את הבדיקה?', [{ p: 'שלום וברכה,' }, { p: 'ראינו שהתחלתם בדיקה באתר כספכם. אם משהו לא היה ברור, או שאתם צריכים עזרה להשלים אותה, השיבו למייל הזה ונשמח לעזור, בסייעתא דשמיא.' },
  { link: v.resume, text: 'להמשך הבדיקה' }, { link: v.stop, text: 'לא רוצים שנפנה אליכם? להפסקה' }, { p: SLOGAN }]);

module.exports = { draftReminder, draftManual, methodsChanged, resultsCode, resultsSummary, SLOGAN, providerReferral, familySummary, certificate, providerReminder, loginCode, duplicateNotice, DUPLICATE_LINE, PERSON, PERSON_FAMILY };

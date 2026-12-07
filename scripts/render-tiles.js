// Bakes the home page cubes into kaspchem/index.html (between markers) from the lists below. One entry = one cube; to change a cube, change its entry and run this script.
// 1.1, item 9: ten cubes, one per questionnaire (name, one bold sentence, one short line; the whole cube is the link). The two self-help windows of 4.12-5.12
// (paperwork, a business) stay, as two small strips under the cubes, with the owner's titles. No service, provider or price is promised or listed here.
// Why baked in: cubes injected by JS after a fetch caused layout shift (CLS 0.2-0.4) and left the page empty without JS.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const R = (f) => path.join(__dirname, '..', f);

const OFFICIAL_COORDINATION = 'https://www.gov.il/he/service/tax-coordination-online';
const OFFICIAL_ANNUAL = 'https://www.gov.il/he/service/reporting-and-payment-2025-annual-tax-report-for-individuals';
const OFFICIAL_ADVANCES = 'https://www.gov.il/he/service/itc-2216a';

// [questionnaire, name, the bold sentence, the short line]
const AREAS = [
  ['lost-funds', 'כספים אבודים', 'יש כסף על שמך ששכחת?', 'חסכונות, פוליסות וחשבונות ישנים: איפה בודקים באתרים הרשמיים.'],
  ['tax-refunds', 'מסים והחזרים', 'אף שקל מיותר למס.', 'החזרי מס, נקודות זיכוי ותרומות: מתי כדאי לבדוק ואיך מגישים.'],
  ['national-insurance', 'ביטוח לאומי', 'מה שלא ביקשת, אולי לא קיבלת.', 'לידה, הפסקת עבודה, בריאות וגיל פרישה: אילו קצבאות ומענקים לברר.'],
  ['insurance-pension', 'ביטוחים ופנסיה', 'על מה אתה משלם כל חודש?', 'כפל כיסויים, דמי ניהול וקרנות ממקומות עבודה קודמים.'],
  ['mortgage', 'משכנתא', 'ההחזר חונק? תבדוק.', 'לפני לקיחה או מחזור: מה לבקש מהבנק ואיך להשוות הצעות.'],
  ['housing', 'דיור וארנונה', 'ארנונה מלאה? אולי לא חייבים.', 'הנחות בארנונה, שכר דירה וסיוע: מה אפשר לבקש ואיפה.'],
  // (bank fees left the check on 7.12, so the cube does not promise them)
  ['banking-loans', 'בנק והלוואות', 'המינוס לא ייסגר מעצמו.', 'מינוס, ריבית על הלוואות וכסף שנשאר בעו״ש בלי לעבוד.'],
  ['payslip-rights', 'תלוש וזכויות עובדים', 'התלוש שלך. תקרא אותו.', 'הפרשות לפנסיה, שעות נוספות, חופשה, מחלה והבראה.'],
  ['household', 'הוצאות הבית', 'משלם על מה שכבר לא צריך?', 'חשמל, טלפון, אינטרנט, מנויים וביטוח דירה.'],
  ['education-work', 'לימודים ותעסוקה', 'לפני שמשלמים על קורס, בודקים.', 'מימון לימודים, הכשרה מקצועית ושינוי בעבודה.']
];

// owner, 5.12: each window says plainly what a person can do now on their own and what is not here; nobody is expected to do the paperwork for them
const HELP = [
  {
    id: 'bureaucracy',
    title: 'מס הכנסה? ביטוח לאומי? נמאס לך להסתבך עם הבירוקרטיה הזאת?',
    button: 'בוא נבדוק איך לסדר את זה',
    choose: {
      title: 'מה אפשר לעשות כבר עכשיו, בעצמך',
      lead: 'כדי שלא תשבור את הראש, ריכזנו כאן מאיפה להתחיל. את הבקשות וההגשה אתה עושה בעצמך.',
      groups: [
        { title: 'פעולה באתר הרשמי', items: [{ official: OFFICIAL_COORDINATION, label: 'עריכת תיאום מס מקוון', sub: 'באתר רשות המסים' }] },
        { title: 'בדיקה קצרה כאן באתר', items: [{ check: 'national-insurance' }, { check: 'tax-refunds' }] }
      ],
      off: { title: 'עדיין אין כאן', lines: ['בעל מקצוע שיטפל בזה במקומך, כולל תיאום מס. שירות כזה עדיין לא פעיל דרך כספכם.', 'קישור או שאלון לקוד אישי ולפתיחת אזור אישי בביטוח לאומי.'] }
    }
  },
  {
    id: 'business',
    title: 'יש לך עסק? לא פתחת אותו בשביל לרדוף אחרי טפסים!',
    note: 'בינתיים: הכוונה לעשייה עצמאית בלבד.',
    button: 'בוא נראה מאיפה מתחילים בעסק שלך',
    // there is no questionnaire for a business, and none of the services for the self-employed in the catalog is active (owner, 5.12): guidance for doing it oneself only,
    // and what is not here is listed in the window. The quick check stays the first questionnaire (where the strip leads without JavaScript); it is not about business paperwork, and says so.
    choose: {
      title: 'מאיפה מתחילים בעסק שלך',
      lead: 'בינתיים זו הכוונה לעשייה עצמאית בלבד: את הניירת אתה מגיש בעצמך.',
      groups: [
        { title: 'פעולה באתר הרשמי', items: [{ official: OFFICIAL_ANNUAL, label: 'בדיקה אם חייבים בדוח שנתי, טופס 1301', sub: 'באתר רשות המסים' }, { official: OFFICIAL_ADVANCES, label: 'ביטול או הקטנה של מקדמות מס, טופס 2216א׳', sub: 'באתר רשות המסים' }] },
        { title: 'בדיקה קצרה כאן באתר', items: [{ check: 'quick', label: 'השאלון המהיר', sub: 'על הכסף והזכויות שלך בכלל, לא על ניירת העסק' }] }
      ],
      off: { title: 'עדיין אין כאן', lines: ['ליווי של בעל מקצוע לעסק. שירות כזה עדיין לא פעיל דרך כספכם.', 'קישור או שאלון לפתיחת תיק עצמאי ולהצהרת הון.'] }
    }
  }
];

const read = (f) => fs.readFileSync(R('kaspchem/content/' + f), 'utf8');
const topics = new Map(['topics.json', 'routes.json'].flatMap((f) => JSON.parse(read(f)).topics).map((t) => [t.id, t]));
const approved = read('topics.json');
const need = (id) => { const t = topics.get(id); if (!t) throw new Error('no such questionnaire: ' + id); return t; };
const official = (u) => { if (!approved.includes('"' + u + '"')) throw new Error('not an official page that a questionnaire points to: ' + u); return u; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const url = (id) => '/kaspchem/check/' + need(id).id;
// the same drawings the check pages use
const win = {}; vm.runInNewContext(fs.readFileSync(R('kaspchem/assets/icons.js'), 'utf8'), { window: win });
const ARROW = '<svg class="arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';

const area = ([id, name, hook, text]) =>
  `        <li><a class="tile" data-tile="${need(id).id}" href="${url(id)}"><span class="tile-top"><span class="tile-ico">${win.KaspIcon(need(id).icon, 48)}</span><h3 class="tile-name">${esc(name)}</h3><span class="tile-hook">${esc(hook)}</span></span>` +
  `<span class="tile-bot"><span class="tile-text">${esc(text)}</span><span class="tile-go" aria-hidden="true">${ARROW}</span></span></a></li>`;

const groups = (c) => c.groups || [{ items: c.items }];
const strip = (h) => {
  const first = groups(h.choose).flatMap((g) => g.items).find((x) => x.check).check, hid = 'strip-' + h.id;
  return `        <li class="strip" data-strip="${h.id}"><h3 id="${hid}">${esc(h.title)}</h3>${h.note ? `<p class="strip-note">${esc(h.note)}</p>` : ''}` +
    `<a class="strip-go" href="${url(first)}" data-choose="choose-${h.id}" aria-describedby="${hid}"><span>${esc(h.button)}</span>${ARROW}</a></li>`;
};
const item = (x) => {
  if (x.official) return `<li><a class="ch-item out" href="${esc(official(x.official))}" target="_blank" rel="noopener noreferrer"><b>${esc(x.label)}</b><span>${esc(x.sub)}<span class="sr"> (נפתח בלשונית חדשה)</span></span></a></li>`;
  const t = need(x.check);
  return `<li><a class="ch-item" href="${url(x.check)}"><b>${esc(x.label || t.name)}</b><span>${esc(x.sub || t.tagline)}</span></a></li>`;
};
const choice = (h) => {
  const c = h.choose, id = 'choose-' + h.id;
  const lists = groups(c).map((g) => `${g.title ? `<h3 class="ch-group">${esc(g.title)}</h3>` : ''}<ul>${g.items.map(item).join('')}</ul>`).join('');
  const off = c.off ? `<div class="ch-off"><h3>${esc(c.off.title)}</h3><ul>${c.off.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>` : '';
  return `      <dialog class="choose" id="${id}" aria-labelledby="${id}-h"${c.lead ? ` aria-describedby="${id}-d"` : ''}><div class="ch-box"><div class="ch-head"><h2 id="${id}-h">${esc(c.title)}</h2><button type="button" class="ch-x" aria-label="סגירה">✕</button></div>` +
    `${c.lead ? `<p class="ch-lead" id="${id}-d">${esc(c.lead)}</p>` : ''}${lists}${off}</div></dialog>`;
};

const bake = (s, name, body) => {
  const a = `<!--${name}:start-->`, b = `<!--${name}:end-->`, i = s.indexOf(a), j = s.indexOf(b);
  if (i < 0 || j < 0) throw new Error('markers not found: ' + name);
  const indent = s.slice(s.lastIndexOf('\n', j) + 1, j);
  return s.slice(0, i + a.length) + '\n' + body + '\n' + indent + s.slice(j);
};
const f = R('kaspchem/index.html');
const raw = fs.readFileSync(f, 'utf8'), crlf = raw.includes('\r\n');
let s = raw.split('\r\n').join('\n');
s = bake(s, 'tiles', AREAS.map(area).join('\n'));
s = bake(s, 'tile-extras', ['      <ul class="strips">'].concat(HELP.map(strip), ['      </ul>'], HELP.map(choice)).join('\n'));
fs.writeFileSync(f, crlf ? s.split('\n').join('\r\n') : s);
console.log('cubes rendered:', AREAS.length);

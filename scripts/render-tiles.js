// Bakes the home page tiles into kaspchem/index.html (between markers) from the list below. One entry = one tile; to add a tile, add an entry and run this script.
// Owner, 4.12: tiles that speak to one person (singular), with his wording, word for word. A tile leads only to what exists: a questionnaire of this system, or an
// official page that an approved questionnaire already points to. No service, provider or price is promised or listed here.
// Why baked in: tiles injected by JS after a fetch caused layout shift (CLS 0.2-0.4) and left the page empty without JS.
const fs = require('fs');
const path = require('path');
const R = (f) => path.join(__dirname, '..', f);

const OFFICIAL_COORDINATION = 'https://www.gov.il/he/service/tax-coordination-online';
const OFFICIAL_ANNUAL = 'https://www.gov.il/he/service/reporting-and-payment-2025-annual-tax-report-for-individuals';
const OFFICIAL_ADVANCES = 'https://www.gov.il/he/service/itc-2216a';

// `check`: the tile opens that questionnaire. `choose`: the tile opens a short choice first (its first questionnaire is where the tile leads without JavaScript).
// The mark inside `icon` that is gold carries class "a".
const HOME = [
  {
    id: 'mortgage', check: 'mortgage',   // the first question of this questionnaire is the choice itself: a mortgage that exists, or one that is planned
    title: 'אתה משלם יותר מדי על המשכנתא? לא חבל?',
    text: 'ההחזר החודשי חונק אותך? או שאתה בכלל צריך משכנתא בשביל לקנות דירה? בוא נראה מה אפשר לעשות.',
    button: 'בוא נבדוק מה אפשר לעשות עם המשכנתא שלך',
    icon: '<path d="M5 21L21 8l16 13"/><path d="M9 19v20h16"/><path d="M33 19v5"/><path d="M15 39V28h8v6"/><circle class="a" cx="33" cy="31" r="5.5"/><path class="a" d="M37 35l7.500 7.500M40.500 38.500l3-3M43.500 41.500l2.500-2.500"/>'
  },
  {
    id: 'taxes', check: 'tax-refunds',
    title: 'למה שתשלם למס הכנסה שקל אחד יותר ממה שצריך?',
    text: 'אולי מגיע לך החזר מס? אולי פספסת הטבות או נקודות זיכוי? יכול להיות שיש כסף ששווה לך לבדוק!',
    button: 'בוא נבדוק אם מגיע לך החזר',
    icon: '<circle cx="24" cy="26" r="12.5"/><path fill="currentColor" stroke="none" transform="matrix(.5 0 0 .5 8 10)" d="M19 44.5V19.5h12.2a6.53 6.53 0 0 1 6.53 6.53V37h-4.2V26.03a2.33 2.33 0 0 0-2.33-2.33H23.2v20.8zM45 19.5v25H32.8a6.53 6.53 0 0 1-6.53-6.53V27h4.2v10.97a2.33 2.33 0 0 0 2.33 2.33h8V19.5z"/><path class="a" d="M7.500 23A17 17 0 0 1 36 13.500"/><path class="a" d="M37 6v8h-8"/>'
  },
  {
    id: 'insurance',
    title: 'כל חודש יורד לך כסף על ביטוחים. אתה בכלל יודע על מה?',
    text: 'אולי אתה משלם פעמיים על אותו ביטוח? ומה עם הפנסיה — בדקת שהמעסיק שלך מפריש כמו שצריך? אל תיתן לכסף שלך להיעלם סתם!',
    button: 'בוא נעשה סדר בביטוחים ובפנסיה שלך',
    // the insurance and pension questionnaire does not ask about what the employer sets aside; the payslip questionnaire does
    choose: { title: 'מה תרצה לבדוק קודם?', items: [{ check: 'insurance-pension' }, { check: 'payslip-rights' }] },
    icon: '<path d="M24 5l16 6v12c0 9.500-7 16.500-16 20C15 39.500 8 32.500 8 23V11z"/><path class="a" d="M15 24a9 8.500 0 0 1 18 0z"/><path class="a" d="M24 24v8a2.800 2.800 0 0 1-5.600 0M24 13v2.500"/>'
  },
  {
    id: 'bureaucracy',
    title: 'מס הכנסה? ביטוח לאומי? נמאס לך להסתבך עם הבירוקרטיה הזאת?',
    text: 'צריך תיאום מס? קוד אישי? לפתוח אזור אישי בביטוח לאומי? לא חייבים לשבור את הראש לבד!',
    button: 'בוא נבדוק איך לסדר את זה',
    // owner, 5.12: the window says plainly what a person can do now on their own and what is not here; nobody is expected to do the paperwork for them
    choose: {
      title: 'מה אפשר לעשות כבר עכשיו, בעצמך',
      lead: 'כדי שלא תשבור את הראש, ריכזנו כאן מאיפה להתחיל. את הבקשות וההגשה אתה עושה בעצמך.',
      groups: [
        { title: 'פעולה באתר הרשמי', items: [{ official: OFFICIAL_COORDINATION, label: 'עריכת תיאום מס מקוון', sub: 'באתר רשות המסים' }] },
        { title: 'בדיקה קצרה כאן באתר', items: [{ check: 'national-insurance' }, { check: 'tax-refunds' }] }
      ],
      off: { title: 'עדיין אין כאן', lines: ['בעל מקצוע שיטפל בזה במקומך, כולל תיאום מס. שירות כזה עדיין לא פעיל דרך כספכם.', 'קישור או שאלון לקוד אישי ולפתיחת אזור אישי בביטוח לאומי.'] }
    },
    icon: '<path d="M11 5h18l9 9v15M25 43H11V5"/><path d="M29 5v9h9"/><path d="M17 19h9M17 26h11M17 33h5"/><circle class="a" cx="33" cy="37" r="7.500"/><path class="a" d="M29.500 37.200l2.500 2.500 4.500-5"/>'
  },
  {
    id: 'business',
    title: 'יש לך עסק? לא פתחת אותו בשביל לרדוף אחרי טפסים!',
    text: 'צריך לפתוח תיק עצמאי? הדוח השנתי כבר יושב לך על הראש? מס הכנסה דורש הצהרת הון? אתה תתמקד בעסק שלך — ובוא נראה מה צריך לסדר בניירת.',
    note: 'בינתיים: הכוונה לעשייה עצמאית בלבד.',
    button: 'בוא נראה מאיפה מתחילים בעסק שלך',
    // there is no questionnaire for a business, and none of the services for the self-employed in the catalog is active (owner, 5.12): guidance for doing it oneself only,
    // and what is not here is listed in the window. The quick check stays the first questionnaire (where the tile leads without JavaScript); it is not about business paperwork, and says so.
    choose: {
      title: 'מאיפה מתחילים בעסק שלך',
      lead: 'בינתיים זו הכוונה לעשייה עצמאית בלבד: את הניירת אתה מגיש בעצמך.',
      groups: [
        { title: 'פעולה באתר הרשמי', items: [{ official: OFFICIAL_ANNUAL, label: 'בדיקה אם חייבים בדוח שנתי, טופס 1301', sub: 'באתר רשות המסים' }, { official: OFFICIAL_ADVANCES, label: 'ביטול או הקטנה של מקדמות מס, טופס 2216א׳', sub: 'באתר רשות המסים' }] },
        { title: 'בדיקה קצרה כאן באתר', items: [{ check: 'quick', label: 'השאלון המהיר', sub: 'על הכסף והזכויות שלך בכלל, לא על ניירת העסק' }] }
      ],
      off: { title: 'עדיין אין כאן', lines: ['ליווי של בעל מקצוע לעסק. שירות כזה עדיין לא פעיל דרך כספכם.', 'קישור או שאלון לפתיחת תיק עצמאי ולהצהרת הון.'] }
    },
    icon: '<path d="M7.500 18L11 8h26l3.500 10"/><path d="M7.500 18c0 3 2.200 5 5.500 5s5.500-2 5.500-5c0 3 2.200 5 5.500 5s5.500-2 5.500-5c0 3 2.200 5 5.500 5s5.500-2 5.500-5z"/><path d="M11 23.500V42h26V23.500"/><path class="a" d="M18.500 42V30h11v12"/><path class="a" d="M26 36.500h.100"/>'
  }
];
// the questionnaires that had a tile of their own before stay one tap away
const MORE = [['housing', 'ארנונה ושכירות'], ['education-work', 'מענקים ומלגות']];

const read = (f) => fs.readFileSync(R('kaspchem/content/' + f), 'utf8');
const topics = new Map(['topics.json', 'routes.json'].flatMap((f) => JSON.parse(read(f)).topics).map((t) => [t.id, t]));
const approved = read('topics.json');
const need = (id) => { const t = topics.get(id); if (!t) throw new Error('no such questionnaire: ' + id); return t; };
const official = (u) => { if (!approved.includes('"' + u + '"')) throw new Error('not an official page that a questionnaire points to: ' + u); return u; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const url = (id) => '/kaspchem/check/' + need(id).id;
const svg = (inner) => `<svg class="ico" width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
const ARROW = '<svg class="arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>';

// a choice is one list (`items`), or lists under a title each (`groups`)
const groups = (c) => c.groups || [{ items: c.items }];
const tile = (h) => {
  const first = h.check || groups(h.choose).flatMap((g) => g.items).find((x) => x.check).check, hid = 'tile-' + h.id;
  return `        <li><article class="tile" data-tile="${h.id}"><span class="tile-ico">${svg(h.icon)}</span><h3 id="${hid}">${esc(h.title)}</h3><p>${esc(h.text)}</p>${h.note ? `<p class="tile-note">${esc(h.note)}</p>` : ''}` +
    `<a class="tile-go" href="${url(first)}"${h.choose ? ` data-choose="choose-${h.id}"` : ''} aria-describedby="${hid}"><span>${esc(h.button)}</span>${ARROW}</a></article></li>`;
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
s = bake(s, 'tiles', HOME.map(tile).join('\n'));
s = bake(s, 'tile-extras', [`      <p class="tiles-more"><span>תחומים נוספים:</span> ${MORE.map(([id, label]) => `<a href="${url(id)}">${esc(label)}</a>`).join(' ')}</p>`].concat(HOME.filter((h) => h.choose).map(choice)).join('\n'));
fs.writeFileSync(f, crlf ? s.split('\n').join('\r\n') : s);
console.log('tiles rendered:', HOME.length);

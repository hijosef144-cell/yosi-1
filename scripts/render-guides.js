// Writes the five guides of 1.1 (item 6) into kaspchem/guides/ (run: node scripts/render-guides.js; the output is committed and a test checks it is current). The steps and the official links are the APPROVED findings of the questionnaires
// (kaspchem/content/topics.json), so a guide never says something the check does not; only the framing sentences are written here. No amount and no condition
// is added: where a finding states a time limit, the guide sends the reader to the official page for it. The date shown is the day the links were last checked.
const fs = require('fs');
const path = require('path');
const R = (f) => path.join(__dirname, '..', f);
const topics = new Map(JSON.parse(fs.readFileSync(R('kaspchem/content/topics.json'), 'utf8')).topics.map((t) => [t.id, t]));

const GUIDES = [
  {
    slug: 'lost-money', topic: 'lost-funds', rules: ['lf-jobs', 'lf-forgot', 'lf-inherit', 'lf-acc'], related: ['insurance-pension', 'tax-refund'],
    title: 'כסף אבוד: איך מוצאים חסכונות, פוליסות וחשבונות ישנים',
    description: 'איפה בודקים באתרים הרשמיים אם נשאר על שמכם חיסכון פנסיוני, פוליסה או חשבון בנק ישן, כולל של קרוב שנפטר.',
    short: 'כספים אבודים',
    who: 'למי שעבדו בכמה מקומות עבודה, למי שלא ברור להם מה קרה לחיסכון או לפוליסה, ולמי שמטפלים בענייניו של קרוב שנפטר.',
    prepare: ['תעודת זהות, לצורך ההזדהות באתר הרשמי.', 'רשימה של מקומות עבודה קודמים ושל גופים שידוע לכם שהיה בהם חשבון.'],
    pro: 'כשמופיעים כמה חשבונות ולא ברור מה לעשות איתם, במיוחד לפני איחוד, משיכה או ביטול כיסוי.',
    not: 'כספכם לא מחפש בשמכם, לא מבקש מספרי זהות או חשבון, ולא מושך כסף. החיפוש והפנייה לגוף המנהל נעשים בידיכם, באתר הרשמי.'
  },
  {
    slug: 'tax-refund', topic: 'tax-refunds', rules: ['tx-multi', 'tx-nofile', 'tx-family', 'tx-dep'], related: ['national-insurance', 'lost-money'],
    title: 'החזר מס הכנסה: מתי כדאי לבדוק ואיך מגישים',
    description: 'שכירים שעבדו אצל כמה מעסיקים או חלק מהשנה, שינוי במשפחה, הפקדות ותרומות: איפה בודקים ברשות המסים אם ייתכן החזר.',
    short: 'החזר מס',
    who: 'לשכירים שעבדו אצל יותר ממעסיק אחד או רק חלק מהשנה, למי שלא הגישו בקשה להחזר, ולמי שהיה אצלם שינוי במשפחה או שהפקידו ותרמו.',
    prepare: ['טופס 106 מכל מעסיק, לכל שנה שבודקים.', 'אישורים שנתיים על הפקדות ותרומות, אם יש.'],
    pro: 'כשיש הכנסה מעסק או מחו״ל, כשנדרש דוח שנתי מלא, או כשלא ברור אם בכלל חייבים להגיש.',
    not: 'כספכם אינו חלק מרשות המסים, לא מגיש בקשות בשמכם ולא קובע אם מגיע לכם החזר.'
  },
  {
    slug: 'national-insurance', topic: 'national-insurance', rules: ['ni-birth', 'ni-layoff', 'ni-ill', 'ni-ret', 'ni-kids'], related: ['tax-refund', 'arnona-discount'],
    title: 'ביטוח לאומי אחרי שינוי במשפחה: מה כדאי לברר',
    description: 'לידה, הפסקת עבודה, מחלה או פגיעה, גיל פרישה וקצבת ילדים: באיזה עמוד של ביטוח לאומי בודקים ואיך מגישים.',
    short: 'ביטוח לאומי',
    who: 'למשפחה אחרי לידה או הפסקת עבודה, כשיש מחלה או פגיעה, בהגעה לגיל פרישה, ולמשפחות עם ילדים.',
    prepare: ['תעודת זהות, לאזור האישי באתר ביטוח לאומי.', 'מסמכים על מה שקרה, למשל מהמעסיק או מהרופא, לפי מה שהדף הרשמי מבקש.'],
    pro: 'כשתביעה נדחתה, כשצריך להופיע בוועדה רפואית, או כשלא ברור איזו תביעה להגיש.',
    not: 'כספכם אינו חלק מביטוח לאומי, לא מגיש תביעות בשמכם ולא קובע זכאות.'
  },
  {
    slug: 'arnona-discount', topic: 'housing', rules: ['hs-disc', 'hs-never', 'hs-empty', 'hs-disc-renew'], related: ['national-insurance', 'insurance-pension'],
    title: 'הנחה בארנונה: איך בודקים ואיך מבקשים',
    description: 'אילו הנחות בארנונה אפשר לבקש, איך בודקים שהחשבון נכון, ומה עושים כשהנכס ריק: לפי דפי משרד הפנים.',
    short: 'הנחה בארנונה',
    who: 'למי שמשלמים ארנונה, במיוחד כשיש מצב שמאפשר לבקש הנחה, כשהנכס ריק או בשיפוץ, או כשלא בטוחים שהחשבון נכון.',
    prepare: ['חשבון ארנונה אחרון.', 'אישורים על המצב שבגללו מבקשים הנחה.'],
    pro: 'כשרוצים להגיש השגה או ערר על שטח, סוג נכס או שימוש, ולא ברור איך.',
    not: 'כספכם לא פונה לעירייה בשמכם. התנאים והטפסים נקבעים בכל רשות מקומית.',
    // the finding states the days for an appeal; a guide stays on the page for a long time, so it sends to the official page instead
    replace: { 'hs-never': [/^השגה וערר:.*$/m, 'השגה וערר: אם השטח, סוג הנכס או השימוש אינם תואמים לחשבון, אפשר להגיש למנהל הארנונה השגה בכתב. יש לכך מועדים: בדקו אותם בדף משרד הפנים מיד כשקיבלתם את החשבון.'] }
  },
  {
    slug: 'insurance-pension', topic: 'insurance-pension', rules: ['ip-overlap', 'ip-fees', 'ip-review', 'ip-none'], related: ['lost-money', 'tax-refund'],
    title: 'ביטוחים ופנסיה: איך עושים סדר',
    description: 'כפל ביטוחים, דמי ניהול וכיסוי שמתאים למשפחה: איך בודקים בהר הביטוח, בהר הכסף ובמחשבון של רשות שוק ההון.',
    short: 'ביטוחים ופנסיה',
    who: 'למי שיש כמה פוליסות או כמה חשבונות חיסכון, ולמי שלא בדקו את הכיסויים מזמן.',
    prepare: ['תעודת זהות, לצורך ההזדהות באתרים הרשמיים.', 'הדוחות השנתיים מקרנות, קופות וחברות ביטוח.'],
    pro: 'לפני ביטול כיסוי, איחוד חשבונות או מעבר בין גופים: טעות כאן עלולה להשאיר בלי כיסוי.',
    not: 'כספכם לא משווק ביטוח או פנסיה, לא ממליץ על מוצר או על גוף, ולא מבטל שום דבר בשמכם.'
  }
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const heDate = (d) => d.split('-').reverse().join('.');
const bySlug = new Map(GUIDES.map((g) => [g.slug, g]));
// Areas with no service are hidden from the public (owner, 15.12): their guide keeps its text, and the way to their questionnaire stays in the page as a comment only. The questionnaires themselves stay in place.
const HIDDEN_AREAS = ['lost-funds', 'housing'];
const SITE = 'https://kaspchem.com';

function rule(g, id) {
  const r = topics.get(g.topic).rules.find((x) => x.id === id);
  if (!r || r.active === false || r.unverified) throw new Error(g.slug + ': not an approved active finding: ' + id);
  return r.finding;
}
function section(g, id) {
  const f = rule(g, id);
  let step = f.step;
  const swap = g.replace && g.replace[id];
  if (swap) { if (!swap[0].test(step)) throw new Error(g.slug + ': the text to replace is gone: ' + id); step = step.replace(swap[0], swap[1]); }
  const o = f.official;
  return `    <h3>${esc(f.title)}</h3>\n    <p>${esc(f.why)}</p>\n    <ol>${step.split('\n').map((l) => `<li>${esc(l)}</li>`).join('')}</ol>\n` +
    (o ? `    <p class="gd-link"><a href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">${esc(o.label)}<span class="sr"> (נפתח בלשונית חדשה)</span></a></p>\n` : '');
}
function page(g, frame) {
  const checked = g.rules.map((id) => rule(g, id).official).filter(Boolean).map((o) => o.checked).sort()[0];
  const url = `${SITE}/kaspchem/guides/${g.slug}`;
  const topic = topics.get(g.topic);
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(g.title)} – כספכם</title>
<meta name="description" content="${esc(g.description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:locale" content="he_IL">
<meta property="og:site_name" content="כספכם">
<meta property="og:title" content="${esc(g.title)}">
<meta property="og:description" content="${esc(g.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/kaspchem/og-image.png">
<link rel="icon" href="/kaspchem/favicon-48.png" type="image/png" sizes="48x48">
<link rel="apple-touch-icon" href="/kaspchem/apple-touch-icon.png">
<link rel="stylesheet" href="/kaspchem/assets/fonts.css">
<link rel="stylesheet" href="/kaspchem/assets/kaspchem.css">
<script src="/kaspchem/assets/site-tools.js" data-totop></script>
</head>
<body>
<a class="skip" href="#main">דלג לתוכן הראשי</a>
${frame.header}
<main class="legal guide" id="main">
  <p class="gd-crumb"><a href="/kaspchem">דף הבית</a> · מדריכים</p>
  <h1>${esc(g.title)}</h1>
  <p class="legal-ver">הקישורים לאתרים הרשמיים נבדקו בתאריך <span dir="ltr">${heDate(checked)}</span>. זה מידע כללי, לא ייעוץ ולא קביעת זכאות.</p>

  <h2>למי זה מתאים</h2>
  <p>${esc(g.who)}</p>

  <h2>מה להכין</h2>
  <ul>${g.prepare.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>

  <h2>הצעדים, באתר הרשמי</h2>
${g.rules.map((id) => section(g, id)).join('')}
  <h2>מתי כדאי איש מקצוע</h2>
  <p>${esc(g.pro)}</p>

  <h2>מה כספכם לא עושה</h2>
  <p>${esc(g.not)}</p>

${HIDDEN_AREAS.includes(topic.id) ? '  <!-- hidden from the public (owner, 15.12: no service in this area); the questionnaire stays in place:\n' : ''}  <div class="gd-check">
    <p><strong>לא בטוחים מה מתאים לכם?</strong> כמה שאלות קצרות, בלי שם ובלי טלפון.</p>
    <p><a class="btn" href="/kaspchem/check/${topic.id}">לבדיקה: ${esc(topic.name)}</a></p>
  </div>
${HIDDEN_AREAS.includes(topic.id) ? '  -->\n' : ''}
  <h2>מדריכים קשורים</h2>
  <ul>${g.related.map((s) => `<li><a href="/kaspchem/guides/${s}">${esc(bySlug.get(s).title)}</a></li>`).join('')}</ul>
</main>
${frame.footer}
</body>
</html>
`;
}

const text = (f) => fs.readFileSync(R(f), 'utf8').split('\r\n').join('\n');
const cut = (file, a, b) => { const s = text(file), i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error(file + ': ' + a); return s.slice(i, j + b.length); };
// the header of the other text pages, and the footer of the home page (without the line the home page fills by script)
const frame = { header: cut('kaspchem/privacy.html', '<header', '</header>'), footer: cut('kaspchem/index.html', '<footer', '</footer>').split('\n').filter((l) => !l.includes('org-details-foot')).join('\n') };
const pages = () => GUIDES.map((g) => ({ slug: g.slug, topic: g.topic, rules: g.rules, short: g.short, title: g.title, html: page(g, frame) }));
module.exports = { pages };
if (require.main === module) {
  fs.mkdirSync(R('kaspchem/guides'), { recursive: true });
  for (const p of pages()) fs.writeFileSync(R(`kaspchem/guides/${p.slug}.html`), p.html.split('\n').join('\r\n'));
  console.log('guides written:', GUIDES.length);
}

// SEO L3 (owner approved 16.12.2026): writes the eight area pages (kaspchem/topics/<area>.html) and the page about the full check (kaspchem/full-check.html)
// from kaspchem/content/area-pages.json. Run: node scripts/render-area-pages.js (the output is committed; tests/area-pages.test.js checks it is current).
// The pages name no price and no provider, show the area's approved choices word for word, and lead to the focused entry of the family route
// (/kaspchem/family?entry=focus&area=<id>, the dev manager's ids of 16.12). They are published on the public launch day only (decision ה5).
const fs = require('fs');
const path = require('path');
const R = (f) => path.join(__dirname, '..', f);
const C = JSON.parse(fs.readFileSync(R('kaspchem/content/area-pages.json'), 'utf8'));
const SITE = 'https://kaspchem.com';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const out = (label, url) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}<span class="sr"> (נפתח בלשונית חדשה)</span></a>`;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

function head(title, description, url) {
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#08262b">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="כספכם">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="he_IL">
<meta property="og:image" content="${SITE}/kaspchem/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="כספכם – אל תוותרו על שלכם.">
<link rel="icon" href="/kaspchem/favicon-48.png" type="image/png" sizes="48x48">
<link rel="icon" href="/kaspchem/apple-touch-icon.png" type="image/png" sizes="180x180">
<link rel="apple-touch-icon" href="/kaspchem/apple-touch-icon.png">
<link rel="stylesheet" href="/kaspchem/assets/fonts.css">
<link rel="stylesheet" href="/kaspchem/assets/kaspchem.css">
<script src="/kaspchem/assets/site-tools.js" data-totop></script>`;
}

const HEADER = `<header class="top on-dark"><div class="wrap"><a class="brand" href="/kaspchem" aria-label="כספכם – דף הבית"><img class="brand-logo" src="/kaspchem/assets/logo-header.webp" width="176" height="38" alt="" decoding="async"></a><nav aria-label="ניווט ראשי"><a href="/kaspchem">לדף הראשי</a><a href="/kaspchem/topics">כל התחומים</a><a href="/kaspchem/about">מי אנחנו</a></nav></div></header>`;
const FOOTNOTE = `  <p class="about-note">${esc(C.common_note)} <a href="/kaspchem/about">מי אנחנו</a> · <a href="/kaspchem/privacy.html">מדיניות פרטיות</a> · <a href="/kaspchem/terms.html">תנאי שימוש</a> · <a href="/kaspchem">לדף הראשי</a></p>`;
const HOW = `  <h2>איך זה עובד</h2>\n  <ol>${C.how.map(([b, t]) => `<li><b>${esc(b)}</b> ${esc(t)}</li>`).join('')}</ol>`;

function areaPage(a) {
  const url = `${SITE}/kaspchem/topics/${a.slug}`;
  const title = `${a.name} – כספכם`;
  const data = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': url + '#page', url, name: title, inLanguage: 'he', isPartOf: { '@id': SITE + '/#website' }, about: { '@id': SITE + '/#org' } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'כספכם', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'תחומים', item: SITE + '/kaspchem/topics' },
      { '@type': 'ListItem', position: 3, name: a.name, item: url }] }] };
  const go = `  <p class="area-go"><a class="btn" href="/kaspchem/family?entry=focus&amp;area=${a.slug}">לבדיקה בתחום ${esc(a.name)}</a> <a class="btn link" href="/kaspchem/full-check">או: בדיקה מקיפה לכל התחומים</a></p>`;
  const notes = a.notes.map((n) => `<li>${esc(n)}</li>`).join('');
  const withdraw = a.withdraw ? `\n  <h3>משיכה מחיסכון לכל ילד, בקצרה</h3>\n  <ul>${C.withdraw.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
  const sources = a.sources.length ? `\n  <h2>מקורות רשמיים</h2>\n  <ul>${a.sources.map(([l, u]) => `<li>${out(l, u)}</li>`).join('')}</ul>` : '';
  const guide = a.guide ? `\n  <h2>מדריך</h2>\n  <p><a href="${esc(a.guide[1])}">${esc(a.guide[0])}</a></p>` : '';
  return `${head(title, a.description, url)}
${ld(data)}
</head>
<body>
${HEADER}
<main class="legal area" id="main">
  <p class="gd-crumb"><a href="/kaspchem">כספכם</a> › <a href="/kaspchem/topics">תחומים</a> › ${esc(a.name)}</p>
  <h1>${esc(a.name)}</h1>
  <p>${esc(a.intro)}</p>
${go}

  <h2>מה אפשר לבדוק כאן</h2>
  <ul>${a.options.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>

  <h2>חשוב לדעת</h2>
  <ul>${notes}<li>${esc(C.common_note)}</li></ul>${withdraw}

${HOW}${sources}${guide}

  <p>${esc(C.trust)} <a href="/kaspchem/about">מי אנחנו</a></p>
${go}
${FOOTNOTE}
</main>
</body>
</html>
`;
}

function fullCheckPage() {
  const f = C.fullcheck;
  const url = `${SITE}/kaspchem/full-check`;
  const title = `${f.title} – כספכם`;
  const data = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': url + '#page', url, name: title, inLanguage: 'he', isPartOf: { '@id': SITE + '/#website' }, about: { '@id': SITE + '/#org' } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'כספכם', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: f.title, item: url }] }] };
  const go = `  <p class="area-go"><a class="btn" href="/kaspchem/family">להתחלת הבדיקה המקיפה</a> <a class="btn link" href="/kaspchem/topics">או: בחירת תחום אחד</a></p>`;
  return `${head(title, f.description, url)}
${ld(data)}
</head>
<body>
${HEADER}
<main class="legal area" id="main">
  <p class="gd-crumb"><a href="/kaspchem">כספכם</a> › ${esc(f.title)}</p>
  <h1>${esc(f.title)}</h1>
  <p>${esc(f.intro)}</p>
${go}

${HOW}

  <h2>פרטיות</h2>
  <p>הפרטים שלכם נשמרים לפי <a href="/kaspchem/privacy.html">מדיניות הפרטיות</a>.</p>

  <p>${esc(C.trust)} <a href="/kaspchem/about">מי אנחנו</a></p>
${go}
${FOOTNOTE}
</main>
</body>
</html>
`;
}

function pages() {
  return C.areas.map((a) => ({ file: `kaspchem/topics/${a.slug}.html`, slug: a.slug, html: areaPage(a) }))
    .concat([{ file: 'kaspchem/full-check.html', slug: 'full-check', html: fullCheckPage() }]);
}

module.exports = { pages, content: C };

if (require.main === module) {
  fs.mkdirSync(R('kaspchem/topics'), { recursive: true });
  for (const p of pages()) fs.writeFileSync(R(p.file), p.html.split('\n').join('\r\n'));
  console.log('area pages written: ' + pages().length);
}

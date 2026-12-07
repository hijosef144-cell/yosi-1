'use strict';
// The summary e-mail to a family (owner decision 3 of 10.11, prepared 2.12). THIS FILE ONLY BUILDS THE MESSAGE (subject, HTML, plain text) from a topic and the finding ids stored with a request.
// It sends nothing and is not called by any route: choosing a sending service, the sender domain (SPF/DKIM/DMARC), the delivery log and the lawyer's wording are decisions that are still open.
// Wording rules (same as the result screen): topics "worth checking", never a statement of entitlement; no raw answers; no sensitive details; the same notice that the content is general and is not advice.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null);

const SITE = 'https://kaspchem.com/';
// The approved logo (brand book 1.0): the transparent no-slogan file, which is made for a dark surface (the header cell below is dark). Many mail programs hide images until the reader allows them, so the picture carries the name as its alternative text, set in the same gold,
// and the official slogan is plain text under it. Nothing in the picture is redrawn.
const LOGO = SITE + 'kaspchem/assets/brand/04-no-tagline-transparent.png';
const SLOGAN = 'אל תוותרו על שלכם.';
const PRIVACY = 'https://kaspchem.com/kaspchem/privacy.html';
const NOTICE = 'התוכן כללי ואינו מהווה ייעוץ פיננסי, פנסיוני, ביטוחי, משפטי או מיסויי. אלה נושאים שכדאי לבדוק, ואין בהם קביעה לגבי זכות, החזר או חיסכון. רק בירור מול הגוף הרלוונטי יכול לקבוע זאת.';

// Findings of a stored request, in the order of the topic's rules. The quick check's "needs more information" findings are listed apart; a deep check's findings keep their titles only.
function collect(topic, findingIds, deepRules) {
  const out = [];
  for (const raw of findingIds || []) {
    let id = String(raw), tier = null;
    const m = /^(high|missing|low):(.+)$/.exec(id); if (m) { tier = m[1]; id = m[2]; }
    const rule = ((topic && topic.rules) || []).find((x) => x.id === id) || (deepRules || []).find((x) => x.id === id) || null;
    const f = (rule && rule.finding) || {};
    if (!f.title) continue;
    out.push({ title: f.groupTitle && topic && topic.kind === 'router' ? f.groupTitle + ': ' + f.title : f.title, why: f.why || '', step: f.step || '', official: f.official && safeUrl(f.official.url) ? { label: String(f.official.label || 'האתר הרשמי'), url: f.official.url } : null,
      more: !!f.needsInfo || tier === 'missing' });
  }
  return out;
}

function build(o) {
  const topicName = String(o.topicName || (o.topic && o.topic.name) || 'הבדיקה'), name = String(o.name || '').trim();
  const items = collect(o.topic, o.findingIds, o.deepRules), firm = items.filter((x) => !x.more), more = items.filter((x) => x.more);
  const subject = 'סיכום הבדיקה שלכם בכספכם: ' + topicName;
  const hello = name ? 'שלום ' + name + ',' : 'שלום,';
  const intro = 'תודה שפניתם אלינו. זה סיכום של מה שעלה בבדיקה "' + topicName + '": נושאים שכדאי לבדוק, עם הצעד הבא והקישור לגוף הרשמי.';
  const empty = 'בבדיקה הזו לא עלה נושא מוגדר שכדאי לבדוק. אפשר תמיד להמשיך לבדוק תחומים נוספים באתר.';

  const card = (x) => '<tr><td style="padding:0 0 14px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #d9e2e0;border-right:5px solid #e3b04b;border-radius:10px"><tr><td style="padding:16px 18px;font-family:Arial,Helvetica,sans-serif;direction:rtl;text-align:right">' +
    '<div style="font-size:17px;font-weight:bold;color:#08262b;margin:0 0 6px 0">' + esc(x.title) + '</div>' +
    (x.why ? '<div style="font-size:15px;line-height:1.6;color:#2b4a4e;margin:0 0 8px 0">' + esc(x.why) + '</div>' : '') +
    (x.step ? '<div style="font-size:15px;line-height:1.6;color:#2b4a4e;margin:0 0 8px 0"><b>הצעד הבא:</b> ' + esc(x.step) + '</div>' : '') +
    (x.official ? '<div style="margin:6px 0 0 0"><a href="' + esc(x.official.url) + '" style="font-size:15px;color:#0b5560;text-decoration:underline">' + esc(x.official.label) + '</a></div>' : '') +
    '</td></tr></table></td></tr>';
  const html = '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(subject) + '</title></head>' +
    '<body style="margin:0;padding:0;background:#f3f0e6"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f0e6"><tr><td align="center" style="padding:20px 10px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">' +
    '<tr><td style="background:#08262b;padding:20px 22px;border-radius:10px 10px 0 0;font-family:Arial,Helvetica,sans-serif;direction:rtl;text-align:right"><img src="' + LOGO + '" width="176" height="38" alt="כספכם" style="display:block;border:0;height:38px;width:176px;font-size:24px;font-weight:bold;color:#f0c46a"><div style="margin:8px 0 0 0;font-size:15px;font-weight:bold;color:#f0c46a">' + SLOGAN + '</div></td></tr>' +
    '<tr><td style="background:#faf8f1;padding:22px;font-family:Arial,Helvetica,sans-serif;direction:rtl;text-align:right;color:#08262b">' +
    '<p style="font-size:17px;margin:0 0 10px 0">' + esc(hello) + '</p><p style="font-size:15px;line-height:1.6;margin:0 0 18px 0">' + esc(intro) + '</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + (firm.length ? firm.map(card).join('') : '<tr><td style="font-size:15px;padding:0 0 14px 0">' + esc(empty) + '</td></tr>') + '</table>' +
    (more.length ? '<p style="font-size:16px;font-weight:bold;margin:8px 0 10px 0">כדאי להמשיך ולבדוק</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + more.map(card).join('') + '</table>' : '') +
    '<p style="margin:18px 0 6px 0"><a href="' + SITE + '" style="display:inline-block;background:#08262b;color:#f0c46a;text-decoration:none;font-size:16px;font-weight:bold;padding:12px 22px;border-radius:8px">חזרה לכספכם</a></p>' +
    '</td></tr>' +
    '<tr><td style="background:#e7e2d3;padding:16px 22px;border-radius:0 0 10px 10px;font-family:Arial,Helvetica,sans-serif;direction:rtl;text-align:right;color:#3e5f63;font-size:13px;line-height:1.6">' +
    '<p style="margin:0 0 8px 0">' + esc(NOTICE) + '</p><p style="margin:0">קיבלתם הודעה זו כי השארתם פנייה באתר כספכם. <a href="' + PRIVACY + '" style="color:#0b5560">מדיניות הפרטיות</a></p></td></tr>' +
    '</table></td></tr></table></body></html>';

  const line = (x) => ['• ' + x.title, x.why ? '  ' + x.why : '', x.step ? '  הצעד הבא: ' + x.step : '', x.official ? '  ' + x.official.label + ': ' + x.official.url : ''].filter(Boolean).join('\n');
  const text = [hello, '', intro, '', firm.length ? firm.map(line).join('\n\n') : empty, more.length ? '\nכדאי להמשיך ולבדוק:\n\n' + more.map(line).join('\n\n') : '', '', 'חזרה לכספכם: ' + SITE, 'כספכם · ' + SLOGAN, '', NOTICE, 'קיבלתם הודעה זו כי השארתם פנייה באתר כספכם. מדיניות הפרטיות: ' + PRIVACY].filter((x) => x !== null).join('\n');
  return { subject, html, text, count: firm.length, moreCount: more.length };
}

module.exports = { build, collect, NOTICE };

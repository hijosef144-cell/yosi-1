'use strict';
// 1.1, owner 7.12.2026: the bank-fees part left the bank and loans questionnaire (no service is offered for it, and a question must lead to something real). The card-fee question is the same kind.
const GONE = { 'banking-loans': { questions: ['fees', 'cards'], rules: ['bk-fees', 'bk-cards'], tagline: ['עמלות, ריביות ויתרות שלא עובדות בשבילכם', 'הלוואות, ריביות ויתרות שלא עובדות בשבילכם'] } };
// An older recording, read without what was removed since. Fails if a listed item was never there.
function withoutRemoved(content) {
  content.topics.forEach((t) => {
    const g = GONE[t.id]; if (!g) return;
    ['questions', 'rules'].forEach((k) => { if (g[k].some((id) => !t[k].some((x) => x.id === id))) throw new Error(t.id + ': listed as removed but never published'); t[k] = t[k].filter((x) => !g[k].includes(x.id)); });
    if (t.tagline !== g.tagline[0]) throw new Error(t.id + ': unexpected older tagline'); t.tagline = g.tagline[1];
  });
  return content;
}
module.exports = { GONE, withoutRemoved };

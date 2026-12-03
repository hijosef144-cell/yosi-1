// Bakes the home page tiles into kaspchem/index.html (between markers) from the short list below + icons.js.
// Owner, 3.12: the home page shows only the areas it focuses on, each button leading to a questionnaire that exists. The other topics are not removed from the system:
// their addresses still work and the quick check still leads to them.
// Why baked in: tiles injected by JS after a fetch caused layout shift (CLS 0.2-0.4) and left the page empty without JS.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const R = (f) => path.join(__dirname, '..', f);

const HOME = [
  // two questionnaires under one heading: neither is about help with buying a home, so the buttons say what each one really checks
  { title: 'דיור ורכישת דירה', links: [['housing', 'ארנונה ושכירות'], ['mortgage', 'משכנתה']] },
  { title: 'מיסים והחזרים', topic: 'tax-refunds' },
  // there is no general grants questionnaire: this one covers scholarships and grants for studies, training vouchers and discharged soldiers, and the line under the title says so
  { title: 'מענקים ומלגות', topic: 'education-work', text: 'ללימודים, להכשרה מקצועית ולחיילים משוחררים' },
  { title: 'ביטוחים ופנסיה', topic: 'insurance-pension' }
];

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(R('kaspchem/assets/icons.js'), 'utf8'), ctx);
const topics = new Map(JSON.parse(fs.readFileSync(R('kaspchem/content/topics.json'), 'utf8')).topics.map((t) => [t.id, t]));
const need = (id) => { const t = topics.get(id); if (!t) throw new Error('no such questionnaire: ' + id); return t; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const face = (t) => `<span class="face">${ctx.window.KaspIcon(t.icon)}</span>`;
const html = HOME.map((h) => {
  if (h.links) {
    const first = need(h.links[0][0]), id = 'tile-' + first.id;
    const go = h.links.map(([topic, label]) => `<a class="tile-go" href="/kaspchem/check/${need(topic).id}">${esc(label)}</a>`).join('');
    return `        <li><div class="tile tile-two" role="group" aria-labelledby="${id}">${face(first)}<h3 id="${id}">${esc(h.title)}</h3><span class="tile-links">${go}</span></div></li>`;
  }
  const t = need(h.topic);
  return `        <li><a class="tile" href="/kaspchem/check/${t.id}">${face(t)}<h3>${esc(h.title)}</h3><p>${esc(h.text || t.tagline)}</p></a></li>`;
}).join('\n');

const f = R('kaspchem/index.html');
let s = fs.readFileSync(f, 'utf8');
const a = '<!--tiles:start-->', b = '<!--tiles:end-->';
const i = s.indexOf(a), j = s.indexOf(b);
if (i < 0 || j < 0) throw new Error('markers/tiles list not found');
s = s.slice(0, i + a.length) + '\n' + html + '\n        ' + s.slice(j);
fs.writeFileSync(f, s);
console.log('tiles rendered:', HOME.length);

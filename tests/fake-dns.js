'use strict';
// TEST ONLY (never deployed): no test asks the real DNS about an address. Every domain takes mail, except the invented ones whose first label says otherwise:
//   nodomain.*  no such domain        nullmx.*  the domain says it takes no mail       nomail.*  no mail record and no address
//   aonly.*     no MX, but an address (mail is delivered there)                         dnsdown.*  the question cannot be answered
const emailCheck = require('../netlify/functions/_kaspchem/email-check');

const fail = (code) => Promise.reject(Object.assign(new Error(code), { code }));
const first = (d) => String(d).split('.')[0];
const resolver = {
  asked: [],
  resolveMx(d) {
    resolver.asked.push(d);
    const k = first(d);
    if (k === 'nodomain') return fail('ENOTFOUND');
    if (k === 'nullmx') return Promise.resolve([{ exchange: '', priority: 0 }]);
    if (k === 'nomail' || k === 'aonly') return fail('ENODATA');
    if (k === 'dnsdown') return fail('ETIMEOUT');
    return Promise.resolve([{ exchange: 'mx.' + d, priority: 10 }]);
  },
  resolve4(d) { return first(d) === 'aonly' ? Promise.resolve(['192.0.2.1']) : fail('ENODATA'); },
  resolve6() { return fail('ENODATA'); }
};
function install() { emailCheck.setResolver(resolver); resolver.asked.length = 0; return resolver; }
install();
module.exports = { install, resolver };

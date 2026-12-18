'use strict';
// What each role may do in the administration (the owner's decisions, 17.12.2026), checked by the server on every request, before any data is read.
// A main administrator may do everything. For an office or a station worker a route is allowed only if it is listed here: a route that is not listed is refused (closed by default),
// so a new route opens to the main administrators only until someone writes it here on purpose. Hiding a menu in the page is a convenience; this file is the rule.
// The case level (which family a station worker may open) and the line between an operational update and a provider's professional decision are checked where the data is (family/admin.js).
const ALLOW = {
  // /api/kaspchem/admin/*
  admin: {
    office: [
      ['GET', /^\/me$/], ['GET', /^\/stats$/], ['GET', /^\/requests$/], ['GET', /^\/requests\/\d+$/], ['GET', /^\/requests\/\d+\/handoff$/], ['GET', /^\/referrals$/], ['GET', /^\/referrals\/request\/\d+$/],
      ['GET', /^\/services$/], ['GET', /^\/professionals$/], ['GET', /^\/questionnaires$/], ['GET', /^\/settings$/], ['GET', /^\/system$/], ['GET', /^\/live$/], ['GET', /^\/catalog(\/.*)?$/],
      ['PATCH', /^\/requests\/\d+$/], ['POST', /^\/requests\/\d+\/notes$/], ['POST', /^\/requests\/\d+\/handoff$/], ['POST', /^\/referrals\/\d+\/\d+\/retry$/],
      ['PUT', /^\/referrals\/switch$/, (b) => b && b.enabled === false]   // an emergency stop, never a start (the owner: starting again is a main administrator's)
    ],
    station: [['GET', /^\/me$/]]
  },
  // /api/kaspchem/family/admin/*
  family: {
    office: [
      ['GET', /^\/board$/], ['GET', /^\/families$/], ['GET', /^\/families\/\d+$/], ['GET', /^\/search$/], ['GET', /^\/cases$/], ['GET', /^\/cases\/\d+$/], ['GET', /^\/drafts$/], ['GET', /^\/drafts\/\d+$/],
      ['GET', /^\/offers$/], ['GET', /^\/prices$/], ['GET', /^\/providers$/],
      ['POST', /^\/cases\/\d+\/test$/], ['POST', /^\/items\/\d+\/status$/], ['POST', /^\/items\/\d+\/reopen$/], ['POST', /^\/items\/\d+\/note$/], ['POST', /^\/items\/\d+\/service$/],
      ['POST', /^\/items\/\d+\/release$/], ['POST', /^\/items\/\d+\/duplicate$/], ['POST', /^\/items\/\d+\/identity\/erase-request$/], ['POST', /^\/outbox\/\d+\/retry$/], ['POST', /^\/reminders$/],
      ['POST', /^\/drafts\/\d+\/contact$/], ['POST', /^\/draft-reminders$/],
      ['POST', /^\/mail\/stop$/]   // an emergency stop of the family route's e-mail; /mail/start is not listed: a main administrator's
    ],
    station: [['GET', /^\/station\/today$/], ['POST', /^\/station\/locate$/], ['GET', /^\/families\/\d+$/], ['POST', /^\/items\/\d+\/status$/], ['POST', /^\/items\/\d+\/note$/]]
  }
};
function allowed(space, role, method, path, body) {
  if (role === 'owner') return true;
  const rules = (ALLOW[space] || {})[role] || [];
  return rules.some((r) => r[0] === method && r[1].test(path) && (!r[2] || r[2](body)));
}
module.exports = { allowed, ALLOW };

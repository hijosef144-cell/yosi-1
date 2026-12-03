'use strict';
// One applicant record per phone number (UNIQUE(phone) in the database), and a phone is often shared in a family: when a request arrives with another name or e-mail on a number that is already known, the
// record keeps the FIRST details. Until requests get contact columns of their own (a change of the data model, not made here), the details THIS requester confirmed are written as a system note on THIS
// request, inside the same statement that stores it (so they can neither be lost nor mistaken for the record's). The administration marks such a request, warns above the record's details, and prepares no
// hand-off from them (admin-router.js, admin-ops-routes.js, admin.js). A retry of the automatic referral is held by its own fingerprint check (referral.js).
const AUTHOR = 'system:contact';

// the SQL of the note, as a step of the intake statement: `a` must return id, name and email of the applicant row; `r` the new request; name/email are the parameters of what was typed
const noteSql = (nameParam, emailParam, bodyParam) => `INSERT INTO request_notes (request_id, author, body)
         SELECT r.id, '${AUTHOR}', ${bodyParam}::text FROM r, a WHERE a.name <> ${nameParam}::text OR lower(coalesce(a.email, '')) <> lower(${emailParam}::text)
         RETURNING 1`;

const noteBody = (typed) => 'שימו לב: ברשומה של מספר הטלפון הזה מופיעים שם או דוא״ל אחרים (ייתכן טלפון משותף במשפחה). הפרטים שהפונה אישר בפנייה הזו: שם: ' + typed.name + ' · דוא״ל: ' + typed.email +
  '. אין להשתמש עבור הפנייה הזו בשם ובדוא״ל שבראש הכרטיס.';

const WARNING = 'פרטי הקשר שבראש הכרטיס שייכים לרשומה של מספר הטלפון, ולא בהכרח למי שהגיש את הפנייה הזו. הפרטים שאושרו בפנייה מופיעים בהערת המערכת.';

// SQL expression: does request <alias> carry such a note?
const FLAG = (alias) => `EXISTS (SELECT 1 FROM request_notes cn WHERE cn.request_id = ${alias}.id AND cn.author = '${AUTHOR}')`;

module.exports = { AUTHOR, noteSql, noteBody, WARNING, FLAG };

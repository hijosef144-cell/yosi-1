'use strict';
// The certificate as a picture and as a one-page A4 PDF: the very design of the page (kaspchem/assets/certificate.js), put together from its photographs (certificate-art.js) for exactly these areas.
// It holds the areas and nothing else: no name, no date, no number. An area without a photograph (the list of areas changed): null, and the message goes out with the simpler drawing.
const P = require('./png');
const { logError } = require('../http');
const { words } = require('../../../../kaspchem/assets/certificate.js');

// the picture of the certificate for exactly these areas, or null; the same picture make() mails, and the first page of the "results only" summary (results-pdf.js)
function picture(areas) {
  const A = require('./certificate-art'), open = (b64) => P.decode(Buffer.from(b64, 'base64')), sheet = A.sheets[areas.length];   // loaded only when a certificate is really made
  if (!sheet || !areas.every((a, i) => A.areas[a.id] === a.name && sheet.tiles[i + ':' + a.id])) return null;
  const img = open(A.sheets[1].base); if (sheet !== A.sheets[1]) P.paste(img, open(sheet.base), sheet.from[0], sheet.from[1]);
  areas.forEach((a, i) => P.paste(img, open(sheet.tiles[i + ':' + a.id]), sheet.at[i][0], sheet.at[i][1]));
  return { img, link: A.link, order: Object.keys(A.areas) };
}
function make(areas) {
  try {
    const pic = picture(areas); if (!pic) return null;
    const A = { link: pic.link }, img = pic.img, data = P.body(img), w = words(areas);
    return { png: P.png(img, data), pdf: P.pdf(img, data, { title: w.title + ' – כספכם', author: 'כספכם', url: 'https://kaspchem.com', link: A.link }) };
  } catch (e) { logError('family-certificate', e); return null; }
}

module.exports = { make, picture };

'use strict';
// The logo under every e-mail the site itself sends (owner, 11.12.2026): the same card the mailbox signature uses. It is a public file of the site (the white lettering needs its dark background) and the
// address is the same for every recipient, so it follows nobody. Only the HTML part can carry a picture; the plain-text part is left as written.
const LOGO_URL = 'https://kaspchem.com/kaspchem/og-image.png';
const LOGO = '<div dir="rtl" style="margin:20px 0 0;text-align:right"><img src="' + LOGO_URL + '" alt="כספכם · אל תוותרו על שלכם." width="200" height="105" style="border:0;border-radius:6px;max-width:100%;height:auto"></div>';

// Inside the page when the message is a whole document, after the text otherwise.
function withLogo(html) {
  const h = String(html || '');
  const end = h.lastIndexOf('</body>');
  return end < 0 ? h + LOGO : h.slice(0, end) + LOGO + h.slice(end);
}

module.exports = { withLogo, LOGO_URL };

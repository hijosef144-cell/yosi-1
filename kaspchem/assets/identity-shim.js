/* kc-identity-shim for the Kaspchem landing page (it is also the home page of kaspchem.com): an invite / password-reset / confirmation / e-mail-change link
   from Netlify Identity that opens this page is sent to the Kaspchem admin sign-in with its token kept. Any other visit: nothing happens.
   Same logic as the shim of the main site's index.html; a separate file because the Kaspchem pages allow scripts only from 'self'. */
(function () { try { if (/^#(invite|recovery|confirmation|email_change)_token=/.test(location.hash)) { location.replace('/admin/kaspchem/' + location.hash); } } catch (e) {} })();

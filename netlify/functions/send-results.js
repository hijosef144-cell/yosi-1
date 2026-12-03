'use strict';
// Switched off (owner, 3.12.2026): the results e-mail of the older calculators. This address stays only so that pages already open in a browser get a clear answer.
// It reads nothing from the request, uses no mail account and sends nothing. Turning an e-mail feature on again needs a separate owner approval and a new design.
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

exports.handler = async () => ({ statusCode: 410, headers: HEADERS, body: JSON.stringify({ ok: false, error: 'results_email_unavailable' }) });

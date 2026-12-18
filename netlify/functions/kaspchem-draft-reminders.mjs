// Once an hour: reminders about saved questionnaires (contact.js). Sends nothing unless the owner's switch and the mail are on, and only with the family's consent.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { remind } = require('./_kaspchem/family/contact.js');
export const config = { schedule: '@hourly' };
export default async () => { try { await remind({ headers: { host: 'kaspchem.com' } }); } catch (e) { require('./_kaspchem/http').logError('draft-reminders', { code: (e && e.code) || 'failed' }); } return new Response('ok'); };

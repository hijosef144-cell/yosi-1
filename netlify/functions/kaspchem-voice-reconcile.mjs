// Once a day: our voice calls against the platform's list of campaigns (voice-reconcile.js). Does nothing unless the voice key is set in production.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { run } = require('./_kaspchem/family/voice-reconcile.js');
export const config = { schedule: '@daily' };
export default async () => { try { await run(); } catch (e) { require('./_kaspchem/http').logError('voice-reconcile', { code: (e && e.code) || 'failed' }); } return new Response('ok'); };

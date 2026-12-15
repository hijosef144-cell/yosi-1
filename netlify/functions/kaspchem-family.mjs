// The family route: the questionnaire that leads to services, the personal areas and their administration. Closed (404) until the owner opens public.family_enabled.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { run } = require('./_kaspchem/family/index.js');

export const config = { path: '/api/kaspchem/family/*' };

export default async (req, context) => run(req, undefined, context && typeof context.waitUntil === 'function' ? (work) => context.waitUntil(work) : undefined);

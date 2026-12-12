// Admin API entry (Netlify Functions v2). Auth happens first, before any routing or database access.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { run } = require('./_kaspchem/admin-entry.js');

export const config = { path: '/api/kaspchem/admin/*' };

export default async (req) => run(req);   // 1.1: no second door. The only way in is the signed Google session that admin-entry.js reads itself.

// Sign-in to the administration with Google (issue 22). Does nothing until the owner sets the Google values in the site's environment.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { handle } = require('./_kaspchem/google-auth.js');

export const config = { path: '/api/kaspchem/auth/*' };

export default async (req) => handle(req);

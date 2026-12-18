# כספכם (Kaspchem)

Standalone product inside matzpenkalkali.com. Static pages + Netlify Functions + a dedicated Neon Postgres.

| Path | What |
|---|---|
| `/kaspchem` | public landing (10 tiles) |
| `/kaspchem/check/<topic>` | questionnaire → result → lead form (all on one screen) |
| `/admin/kaspchem/` | admin dashboard (Google sign-in; roles: main administrator, office, station — see below) |
| `/api/kaspchem/{config,lead,admin/*}` | functions in `netlify/functions/kaspchem-*.js` |

## Local development & tests (no real DB, no production)
- `node tests/dev-server.js` serves everything on :4173 with an in-memory Postgres (PGlite). Admin locally: `/admin/kaspchem/?test=yosi@example.test|admin`.
- `node --test tests/backend.test.js` and `npx playwright test` (4 widths: 360/390/768/1440; uses system Edge, set `PW_CHANNEL=chrome` to change). Screenshots land in `tests/shots/`.
- Questionnaire seed: edit `scripts/gen-kaspchem-seed.js`, run it, it rewrites `kaspchem/content/topics.json`.

## Environment variables (Netlify → Site settings; never commit)
`KASPCHEM_DATABASE_URL` (dedicated Neon DB), `KASPCHEM_ADMIN_EMAILS` (comma list of the main administrators), `KASPCHEM_HASH_SALT` (random string), optional `KASPCHEM_NOTIFY_EMAILS` (+ existing `GMAIL_USER`/`GMAIL_APP_PASSWORD`; notification mail contains no personal data).

## Launch checklist
1. Create a NEW Neon project/database for Kaspchem only; set `KASPCHEM_DATABASE_URL`; run `node scripts/kaspchem-migrate.js` (it refuses to run against a DB holding non-Kaspchem tables).
2. Administration sign-in is **Google only** (`google-auth.js`; `KASPCHEM_GOOGLE_CLIENT_ID`, `KASPCHEM_GOOGLE_CLIENT_SECRET`, `KASPCHEM_SESSION_SECRET`, `KASPCHEM_ADMIN_ORIGIN`). Netlify Identity is not used.
   Roles, checked by the server on every request (`staff.js`, `permissions.js`):
   - **main administrator** — the addresses in `KASPCHEM_ADMIN_EMAILS`; everything. Nobody becomes one from a screen.
   - **office** and **station** workers — rows of `staff_members` (migration 008), added and revoked by a main administrator in "ניהול המערכת → צוות והרשאות". A revoked worker is refused at once, also with an open session.
   - Every route an office or station worker may use is listed in `permissions.js`; anything not listed is refused to them (closed by default). A station worker reaches only the cases assigned to them (taken in at their station, or located with the full phone and the full e-mail).
3. Node 24 is set in `netlify.toml` (Neon driver needs >=19, Node 18) — verify the existing site still deploys on a deploy preview first.
4. Have a lawyer finalize `privacy.html` / `terms.html` (marked DRAFT) and the consent wording; if the wording changes, bump `CONSENT_VERSION` in `kaspchem-lead.js`.
5. Settings → legal-entity details (optional free text, shown on the public page only if filled; enter only after the legal structure and who receives payments are confirmed).

Branding: Kaspchem is a charity organization (ארגון חסד) working in partnership with מצפן כלכלי, its professional body. Do not describe it as a commercial venture or as a registered nonprofit until that is confirmed. Pricing/revenue tooling stays: a charity may charge for follow-up services.
6. Deploy preview → test → production. Rollback: Netlify "Publish deploy" on the previous deploy; questionnaires roll back from the admin (versions list).

## Rules baked in
- Outcome is recomputed on the server from stored rules; the browser's claim is ignored.
- No prices are seeded. A price is public only if approved + public (DB CHECK constraint); editing resets approval.
- Revenue counts only after approval. Audit log on every admin write.

## Environments & test safety
- Neon project `kaspchem`: branch `main` = reserved for production (marker `settings['meta.environment'] = "production"`), branch `test` = isolated test database (marker `"test"`), used by Deploy Previews and `tests/real-env.js`.
- `tests/real-env.js` refuses to run unless BASE is a deploy preview/localhost AND the database is marked `test` AND it holds no foreign data. It deletes only rows it created (phone prefix `0531230`), and restores the launch gate to its original state in a `finally` block / on SIGINT.
- The publish directory is the repo root, so `netlify.toml` forces 404 for `/tests`, `/scripts`, `/db`, `/docs`, `/node_modules`, `/netlify`, package/config files and the legacy root `.md` files.
- Before production: create the production env vars (`KASPCHEM_DATABASE_URL` → `main` branch URL, salt, admin emails) — never reuse the test branch URL.

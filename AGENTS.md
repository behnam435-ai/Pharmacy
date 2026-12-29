# Pharmacy Merged — Project Instructions for OpenCode

## 1. Project identity and verified structure

This repository is the `pharmacy-merged` Node.js application. It combines the pharmacy staff/manager application with the finance application.

Verified from the supplied project snapshot:
- Node.js project using ES modules (`"type": "module"`).
- `engines.node` is `>=22.24`.
- Start command: `node server/index.js`.
- Test command: `node --test "test/**/*.test.js"`.
- Main server entry: `server/index.js`.
- Main app/server wiring: `server/app.js`.
- Pharmacy API: `server/pharmacy/api.js`.
- Finance API and data layer: `server/finance/api.js`, `server/finance/db.js`, `server/finance-dispatch.js`, `server/finance-http.js`.
- Shared server logic includes `server/db.js`, `server/d1.js`, `server/http.js`, `server/hooks.js`, `server/tasks.js`, `server/webpush.js`.
- Main frontend: `public/core.js`, `public/tabs/*.js`, `public/app.css`.
- Finance frontend: `public/fin/`.
- Database migrations: `db/pharmacy/` and `db/finance/`.
- Tests: `test/`, including frontend, server, finance, sales-hook, web-push, import, and version-specific tests.
- `legacy/finance-public/` is retained as a reference copy; do not assume it is served by the current application.

These are a snapshot map, not a guarantee that every file remains unchanged. Always inspect the current checkout.

## 2. Existing behavior and preservation

- Preserve the merged application's existing workflows and UI unless the user requests a behavior change.
- Preserve the separation between pharmacy and finance areas and their existing authentication/session integration.
- The finance HTTP area is intended to be manager-only; verify the current backend guard before changing related behavior.
- The application has online/offline and synchronization behavior. Do not casually alter local persistence, sync ordering, document timestamps, or conflict handling.
- Web Push and presence behavior are integrated with the pharmacy app. Preserve permission checks and subscription lifecycle.
- The nightly report-to-finance sales hook and its unit conversion are business-critical. Verify units and source semantics before changing it.
- Do not assume a frontend-only restriction is sufficient; verify the server API's authorization and validation.

## 3. Source-of-truth and migration rules

The project was created by merging two previously separate applications. The user's established migration rule is:
- The old/legacy applications remain available as reference/source systems.
- The new merged application's test data is not authoritative when it conflicts with the old application.
- Relevant future changes/deletions in the old source applications are expected to be reflected in the merged application when the migration/synchronization workflow requires it.
- Do not delete or retire the old applications as part of routine changes.
- Preserve behavior that the user has not explicitly asked to change.
- Never infer exact historical record relationships from matching names alone.
- Before any migration, import, backfill, or bulk synchronization, explain the direction, scope, idempotency, and rollback plan and obtain user approval if it can affect real data.

If a task concerns legacy synchronization, confirm the current agreed source of truth with the user if the request or current repository evidence is ambiguous.

## 4. High-risk domains

Treat these as High or Critical until proven otherwise:
- Authentication, password/session handling, login throttling.
- Role-based permissions and manager/staff/shift-manager/warehouse access.
- Pharmacy shortages, orders, order history, stock and expiry workflows.
- Finance, checks, daily sales, monthly limits, forecasts, and unit conversions.
- Attendance, payroll, staff records, and audit history.
- Database schema/migrations, imports, backfills, and data synchronization.
- Web Push notifications and user-targeting.
- Proxy/IP handling, cookies, file uploads, and static-file access.

For these areas:
1. Trace frontend → API → authorization → persistence → response/sync.
2. Check server-side enforcement independently.
3. Check transaction boundaries and concurrent updates.
4. Consider old records and backward compatibility.
5. Add or update tests for both allowed and denied cases.
6. Require independent reviewer inspection before completion.

## 5. Data safety and security

- Never access or modify production data unless explicitly authorized.
- Never run destructive SQL, reset commands, mass deletes, bulk updates, migrations, imports, or backfills without explicit approval.
- Do not run deployment, VPS, Cloudflare, or remote-server commands unless explicitly requested.
- Do not print `.env`, secrets, API keys, cookies, tokens, private keys, or credentials.
- Do not copy real pharmacy, patient, customer, or staff personal data into fixtures, prompts, or logs.
- Use synthetic test data.
- Use parameterized SQL and preserve existing validation conventions.
- Do not expose internal stack traces or raw sensitive errors to clients.
- Treat external input, forwarded headers, uploaded files, and browser-provided values as untrusted.

## 6. Implementation discipline

- Read the relevant source before editing.
- Make the smallest targeted change that satisfies the request.
- Do not perform unrelated formatting or refactoring.
- Do not add a package unless the benefit and maintenance cost are justified.
- Do not silently change API shapes, database columns, units, role semantics, or record identifiers.
- Do not assume client-calculated values are trustworthy.
- Do not remove tests or weaken assertions to make a change pass.
- If a required business rule is missing, ask rather than invent it.

## 7. Tests and commands

Use Node.js `>=22.24`. There is no external dependency (`node_modules` not required).

- Start: `npm start` (`node server/index.js`)
- Tests (full): `npm test` (`node --test "test/**/*.test.js"`)
- Single test: `node --test test/server.test.js` (or any test file path)
- Lint: no linter is configured; do not invent one. Code style must match surrounding files.
- Build: no build step; frontend files in `public/` are served directly.
- Version check: `GET /healthz` returns `ok`; `GET /version` returns JSON `{ "version", "commit" }`.
- Init local empty DBs: `npm run init` (writes to `./data`; never run against production data)
- Backup: `npm run backup` (uses `DATA_DIR`, default `./data`)

Before running tests, inspect `package.json` and relevant test files. Run focused tests first when possible, then the full suite when appropriate. Report exact commands and results. Do not claim tests passed unless actually executed.

Do not run `npm run init`, backup/restore, migration, import, or deployment scripts against real data unless the user explicitly asks and the data impact is understood.

## 8. Versioning, releases, and GitHub

- Repository: `https://github.com/behnam435-ai/Pharmacy` (branch `main`). The VPS is deployed only from version tags.
- Versioning is Semantic Versioning (`MAJOR.MINOR.PATCH`) stored in `package.json`. Current version: `12.0.0`.
- Every code change must be committed with a focused Conventional Commit message (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
- Every user-visible change must be recorded in `CHANGELOG.md` under the upcoming version (Keep a Changelog sections: Added / Changed / Fixed / Removed).
- To release: (1) update `CHANGELOG.md` with a new `## [X.Y.Z] - YYYY-MM-DD` section and commit normal changes first; (2) run `node tools/release.mjs <patch|minor|major|X.Y.Z>`. The script verifies a clean tree, runs `npm test`, bumps `package.json`, commits `chore(release): vX.Y.Z`, creates annotated tag `vX.Y.Z`, and pushes `main` and the tag to GitHub.
- Pushing a `v*` tag triggers `.github/workflows/release.yml`, which runs tests again and creates the GitHub Release using the matching section of `CHANGELOG.md`.
- Never force-push, rewrite published history, move a published tag, or tag a dirty working tree.
- **Never commit** local databases (`*.db`, `*.db-wal`, `*.db-shm`, `newpharmacy.db`, `newfinance.db`), `data/` (including `vapid.json` and backups), `.env` files, `staff-passwords.txt`, keys, logs, or `.DS_Store`. `.gitignore` enforces this; verify with `git status` before every commit.
- CI: `.github/workflows/ci.yml` runs `npm test` on pushes to `main`, pull requests, and manual runs.

## 9. Automatic VPS deployment

- `.github/workflows/deploy-vps.yml` deploys a successful Release to the VPS over SSH by running `deploy/vps-update.sh` on the server.
- Automatic deployment only runs after the repository variable `AUTO_DEPLOY` is set to `true` and secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` (optional: `VPS_PORT`, `VPS_KNOWN_HOSTS`) are configured. Manual deploy uses the workflow's `workflow_dispatch` with a tag.
- Server assumptions: Ubuntu server installed per `docs/vps-guide.html` (`/opt/pharmacy-merged`, `/var/lib/pharmacy-merged`, systemd service `pharmacy`, Node `>=22.24`, `/etc/pharmacy-merged.env`).
- `deploy/vps-update.sh <tag> <archive.tar.gz> [commit]` must run as root. It validates the archive version, runs tests in staging, backs up production data with `tools/backup.mjs`, saves the previous code for rollback, runs `deploy/install.sh`, verifies `/healthz` and `/version`, and rolls back the code automatically if verification fails.
- Never deploy uncommitted code or a tag with failing tests. Never delete or overwrite `/var/lib/pharmacy-merged` data. Database migrations are high-risk; if a deployment runs a migration, code rollback alone may not be sufficient.
- Detailed activation steps: `docs/auto-deploy.md`.

## 10. Required reporting

Every implementation report must state:
- User-visible behavior changed.
- Files changed.
- Whether schema/data changed.
- Tests actually run and results.
- Tests not run.
- Security/data-integrity/regression risks.
- Any manual action or user approval still required.

Always distinguish:
- Confirmed in source.
- Confirmed by executed test/runtime.
- Probable.
- Unknown / needs user decision.

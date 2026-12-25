# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and the `module-platform` delta spec under `openspec/changes/module-origin-grants-any/`; verify `OPENSPEC_TELEMETRY=0 openspec validate --all --strict` passes.

## 2. Host capabilities

- [x] 2.1 `desktop/modules.cjs`: accept the wildcard `{domain:"*",includeSubdomains:true}` rule in `manifest()`, match it in `optionalOriginMatches` only for exact HTTPS DNS-name origins, render it in `grantSummary` through `src/i18n.js`, and add host feature `network.origin-grants-any`; verify with `npm test`.
- [x] 2.2 `src/modules-ui.js` and `src/i18n.js`: render the wildcard rule in `moduleCatalogGrants` with the `любой HTTPS-сервер` translation; verify with `npm test` and `npm run test:modules`.
- [x] 2.3 `docs/modules/development.md`: document the wildcard rule, its feature and its limits; verify by review.

## 3. Regression wiring

- [x] 3.1 Extend `test/modules.test.cjs` (manifest acceptance and rejection), `test/module-sdk.test.cjs` (matching, denied formats, grant summary, exact-origin effective manifest) and `test/module-catalog.test.cjs` (catalog grant display); verify with `npm run test:module-sdk`, `npm run test:modules` and `npm test`.

## 4. Cross-cutting verification

- [x] 4.1 Run `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary` and `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`; report Windows-only verification as not run on macOS.
- [x] 4.2 In `aster-mail-modules`, update the catalog validator, schema and docs for `network.origin-grants-any` and the Jira module for custom hosts; verify with `npm run check`, `npm test` and `ASTER_MAIL_HOST=/Users/artemkochegizov/Documents/ChatGPT/owamail npm run check:catalog`.

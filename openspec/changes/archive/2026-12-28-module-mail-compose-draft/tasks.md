# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and the `module-platform` delta spec under `openspec/changes/module-mail-compose-draft/`; verify `OPENSPEC_TELEMETRY=0 openspec validate --all --strict` passes.

## 2. Host capabilities

- [x] 2.1 `desktop/modules.cjs`: add the `mail.draft` permission and label, and the `mail.draft` host feature; verify with `npm test`.
- [x] 2.2 `desktop/module-host.cjs` and `desktop/main.cjs`: map `mail.composeDraft` to `mail.draft`, validate `to`, `subject` and `text`, guard the account session and live window, and send `aster-module-action` without any send path; verify with `npm test` and `npm run test:module-sdk`.
- [x] 2.3 `src/modules-ui.js`, `src/app.js` and `src/i18n.js`: permission label, open the standard compose dialog prefilled with `to`, `subject` and `text` only for an enabled module of the current session, support `options.subject` in `compose`; verify with `npm run test:modules`, `npm run test:compose-stability`, `npm run test:compose-recipients`.

## 3. Regression wiring and docs

- [x] 3.1 Extend `test/modules.test.cjs` and `test/module-profile.test.cjs` for denied and authorized `mail.composeDraft`, invalid input, retired session and closed window; verify with `npm test` and `npm run test:module-sdk`.
- [x] 3.2 Update `docs/modules/architecture.md`, `docs/modules/development.md` and `docs/modules/module.schema.json` for the `mail.draft` permission and `mail.composeDraft` method; verify by review.

## 4. Cross-cutting verification

- [x] 4.1 Run `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary`, `npm run test:compose-stability`, `npm run test:compose-recipients` and `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`; report Windows-only verification as not run on macOS.

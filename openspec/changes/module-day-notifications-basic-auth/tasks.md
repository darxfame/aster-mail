# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and the `module-platform` and `notifications` delta specs under `openspec/changes/module-day-notifications-basic-auth/`; verify `OPENSPEC_TELEMETRY=0 openspec validate --all --strict` passes.

## 2. Host capabilities

- [x] 2.1 `desktop/modules.cjs`: add `notifications` permission and label, `day` view slot, `day.views`/`notifications.show`/`network.basic-auth` features, and validated `basic` credential in `requestJSON`; verify with `npm test`.
- [x] 2.2 `desktop/module-host.cjs` and `desktop/main.cjs`: map `notifications.show`, reject `basic` with session token, add the validated privacy-aware in-memory `notifications.show` handler with session-bound navigation and closing on disable/remove/privacy/reset/retire; verify with `npm test` and `npm run test:module-sdk`.
- [x] 2.3 `src/modules-ui.js`, `src/day-summary-ui.js`, `src/app.js`, `src/i18n.js`, `src/styles.css`: permission label, day slots inside the day summary, re-render after contributions load, day-module navigation; verify with `npm run test:day-summary`.

## 3. Regression wiring and docs

- [x] 3.1 Extend `test/modules.test.cjs` and `scripts/test-day-summary-ui.cjs` for denied and authorized paths; verify with `npm test`, `npm run test:modules`, `npm run test:day-summary`.
- [x] 3.2 Update `docs/modules/architecture.md` and `docs/modules/development.md` for the day slot, `notifications` permission and `basic` credential; verify by review.

## 4. Cross-cutting verification

- [x] 4.1 Run `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary` and `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`; report Windows-only verification as not run on macOS.

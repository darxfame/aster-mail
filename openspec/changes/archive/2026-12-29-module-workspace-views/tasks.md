# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and the `module-platform` delta spec under `openspec/changes/module-workspace-views/`; verify `OPENSPEC_TELEMETRY=0 openspec validate --all --strict` passes.

## 2. Host capability

- [x] 2.1 `desktop/modules.cjs`: accept the `workspace` view slot and list the `workspace.views` host feature; verify with `npm test`.
- [x] 2.2 `desktop/main.cjs`: allow `ui.openExternal` from a mounted view without a command context while keeping the live-window, permission, origin, session and confirmation checks; verify with `npm test`.
- [x] 2.3 `src/modules-ui.js`, `src/app.js` and `src/meeting.css`: render workspace tabs in the left view switcher for enabled modules without errors, open the view full-size in the workspace, hide quick-create, and fall back to mail when the module or view disappears; verify with `npm run test:modules`.

## 3. Regression wiring and docs

- [x] 3.1 Extend `test/modules.test.cjs`, `test/module-profile.test.cjs` and `scripts/test-sidebar-catalog-ui.cjs` for the workspace slot, the null-context external link, the destroyed window and the tab mount/fallback; verify with `npm test` and `npm run test:modules`.
- [x] 3.2 Update `docs/modules/architecture.md`, `docs/modules/development.md` and `docs/modules/module.schema.json` for the `workspace` slot and the `ui.openExternal` view call; verify by review.

## 4. Cross-cutting verification

- [x] 4.1 Run `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary` and `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`; report Windows-only verification as not run on macOS.

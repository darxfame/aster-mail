# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and the `module-platform` delta spec under `openspec/changes/module-update-indicator/`; verify `OPENSPEC_TELEMETRY=0 openspec validate --all --strict` passes.

## 2. Main-window indicator

- [x] 2.1 `src/index.html`: add the hidden status bar button `data-action="module-updates"`; verify with `npm run check` and the Electron script.
- [x] 2.2 `src/modules-ui.js`: add `moduleUpdatesFor`, `renderModuleUpdateIndicator`, `checkModuleUpdates` and `openModuleUpdates`, recompute in `refreshModuleList`, call the background check from `loadModuleContributions`, and route `module-updates` in `handleModuleAction`; verify with `npm test`.
- [x] 2.3 `src/app.js`: re-render the indicator in `applyLanguage`; verify with `npm test`.
- [x] 2.4 `src/i18n.js`: add the English translation for `Обновление модуля`; verify with `npm test`.

## 3. Regression wiring

- [x] 3.1 Add `test/module-update-indicator.test.cjs` covering the update comparison, indicator toggling, once-per-account background check with stale and failed results, and opening Settings on the Modules tab; verify with `npm test`.
- [x] 3.2 Extend `scripts/test-sidebar-catalog-ui.cjs` with main-window indicator assertions for the installed, available, declined, installed-update, offline and settings-jump paths; verify with `npm run test:modules`.

## 4. Cross-cutting verification

- [x] 4.1 Run `npm run check`, `npm test`, `npm run test:modules` and `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`; report Windows-only verification as not run on macOS.

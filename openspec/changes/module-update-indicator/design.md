# Design

## Context

`desktop/module-catalog.cjs` builds the approved catalog from the modules repository and `moduleAuthorCatalog` returns it to the renderer without caching. `refreshModuleList()` in `src/modules-ui.js` already fetches this catalog inside Settings → Modules and compares each installed module with `moduleVersionNewer`, rendering `.module-update` rows. The main window has no module surface except `renderModuleContributions()` (topbar and calendar `⋯` menus, day summary, meeting form). The status bar already uses `.statusbar button.version` buttons and the `.update-available` class for the app update button.

## Goals / Non-Goals

**Goals**

- Surface the existing update comparison in the main window using the status bar button pattern and the existing strings where possible.
- One background catalog read per account session, and keep it consistent with the catalog already read by the Settings list.
- Clicking leads to the existing Settings → Modules update action; no new install path.

**Non-Goals**

- Caching or pushing catalog updates, periodic polling, or notifications outside the main window.
- Main-process or preload changes; the existing `moduleAuthorCatalog` IPC is enough.
- Provider-specific behavior or new strings beyond one label.

## Decisions

### Status bar button as the indicator

`src/index.html` adds `<button type="button" class="version" data-action="module-updates" hidden>` beside the app update button. `renderModuleUpdateIndicator()` toggles `hidden`, the `update-available` class and the text/title. The label uses the new i18n key `Обновление модуля` ("Module update"), the title reuses `Доступно обновление:` and lists `name version` pairs. `handleAction` already routes `module-*` actions to `handleModuleAction`, which maps `module-updates` to `openModuleUpdates()`.

### One background check per account session

`loadModuleContributions()` recomputes the indicator from the last known catalog and calls `checkModuleUpdates()`. The check skips when there is no desktop bridge, no installed module, or the same account session key (`state.account?.sessionId || ''`) was already checked. A failure resets the key so the next load retries; a result that arrives after the account changed is discarded. `refreshModuleList()` updates the stored catalog and indicator from its own fetch, so installing or refreshing in Settings keeps the main window current. `applyLanguage()` re-renders the indicator because dynamically assigned text is not re-translated by `setLanguage`.

### Opening Settings on the Modules tab

`openModuleUpdates()` mirrors `openMcpSettings()`: if the settings form is not present, it refuses with the existing "finish working in the open dialog" toast when `#modal` is open or `modalBusy` is set, otherwise opens `settingsModal()`; then selects `#settings-tab-modules` and focuses it.

## Risks / Trade-offs

- The indicator sits in the right status bar span, which is hidden at ≤640px in sidebar placement and at ≤1000px in bottom placement by existing `.statusbar>span` rules. The default sidebar placement (minimum window width 760px) shows it.
- The catalog is fetched once per account session at startup in the background without caching, which adds one network read per account load; a transient failure is retried on the next `loadModuleContributions()` call.
- A module update already installed outside this window (for example by a manual import) appears only after the next catalog refresh or account load.

## Verification Limits

- Node tests cover the comparison, indicator toggling, once-per-account check, stale result discard, failure retry and settings opening with injected stubs.
- The Electron script `scripts/test-sidebar-catalog-ui.cjs` checks the main-window indicator in the actual renderer with a fictional catalog and no mailbox access; it runs on macOS here and in CI on macOS and Windows.
- Windows native verification cannot run on macOS and is reported as not run.

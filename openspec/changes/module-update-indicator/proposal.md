# Proposal

## Why

The host already knows when an installed module has a newer compatible package in the approved catalog, but it shows that only inside Settings → Modules (`#module-list .module-update`). A user who never opens that section of Settings does not learn that a module update is available. The main window should show the update and lead the user to the existing update action without adding any new install path.

## What Changes

- Add a hidden-by-default status bar button `data-action="module-updates"` to the main window. It becomes visible with the existing `update-available` accent when any installed module has a newer compatible version in the approved catalog, and its tooltip names the modules and versions.
- After an account loads its installed modules, check the approved catalog once per account session in the background. A failed or stale check keeps the previous state and never shows an error.
- Recompute the indicator when the Settings → Modules list refreshes the catalog, after an update is installed, and when the interface language changes.
- Clicking the indicator opens Settings on the Modules tab, or reports the existing "finish working in the open dialog" toast when another dialog is open. The indicator itself never installs or updates anything; the existing explicit confirmation flow stays the only update path.

Explicitly out of scope: automatic installation, update notifications outside the main window, provider-specific behavior, changing the catalog loading or IPC in the main process and preload, and any new permission or setting.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `module-platform`: adds the main-window module update indicator and its background catalog check to the catalog lifecycle.

## Impact

Affected code: `src/modules-ui.js`, `src/app.js`, `src/index.html`, `src/i18n.js`, `scripts/test-sidebar-catalog-ui.cjs`, `test/module-update-indicator.test.cjs`. Both macOS and Windows are affected: the same shared renderer code runs on both platforms. Security boundaries: the indicator reads the catalog only through the existing `moduleAuthorCatalog` IPC, adds no permission, origin, credential or storage, and cannot install, enable or change a module. Verification: `npm run check`, `npm test`, `npm run test:modules`, `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`. Windows native verification cannot run on macOS and is reported as not run.

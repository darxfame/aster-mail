# Proposal

## Why

Modules such as Jira's sprint board are cramped inside a 220-pixel day card and need to be opened full-size like the calendar. Clicking an issue in the day card or the workspace failed with «Не удалось открыть задачу в браузере.» because `ui.openExternal` rejected direct view calls that carry no command context, even though the user confirmed the native dialog.

## What Changes

- Add the `workspace` view slot to module manifests: a view with `"slot": "workspace"` appears as a tab in the left view switcher, next to the calendar, for connected and enabled modules without an error (at most four tabs, in module order).
- Selecting the tab opens the view filling the workspace. It hides the mail quick-create button, clears the mail search, and falls back to the mail view when the module or the view is disabled or removed.
- Relax the `ui.openExternal` context gate: a view mounted in the day card or the workspace can call it without a command context. The call still requires the `ui` permission, an open main window, an HTTPS URL without userinfo on an origin approved by the module, and the native confirmation, and a retired account session is still rejected.
- List `workspace.views` among the catalog host features; the modules repository declares it for the Jira package.

Explicitly out of scope: provider code and Jira-specific owner detection or URL building (they stay in `aster-mail-modules`), any new permission, a workspace slot for HTML-provided views chosen by the user, and more than four workspace tabs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `module-platform`: adds the `workspace` view slot and the `workspace.views` host feature, adds the left-menu workspace tab behavior with fallback, allows `ui.openExternal` from mounted views without a command context, and lists `workspace.views` in the catalog host feature list.

## Impact

Affected code: `desktop/modules.cjs`, `desktop/main.cjs`, `src/modules-ui.js`, `src/app.js`, `src/meeting.css`, `docs/modules/architecture.md`, `docs/modules/development.md`, `docs/modules/module.schema.json`, `test/modules.test.cjs`, `test/module-profile.test.cjs`, `scripts/test-sidebar-catalog-ui.cjs`. Both macOS and Windows are affected: the same main-process broker and renderer code run on both platforms. Security boundaries: `ui.openExternal` still checks the `ui` permission, the account-session guard, HTTPS without userinfo, an explicitly approved origin and the native confirmation before and after the dialog; the only change is that a view's own context is no longer required. Manifest validation still accepts only the four declared slots and validates view keys and height. Verification: `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary`, `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`. Windows native verification cannot run on macOS and is reported as not run. The modules repository tests cover the Jira package manifest and catalog entry.

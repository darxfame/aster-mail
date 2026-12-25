# Proposal

## Why

Modules can only render views inside the panel dialog and the new-meeting form, and cannot alert the user from the background. A sprint-tracking module such as a Jira integration needs a generic view slot on the "Your Day" screen, a way to show bounded in-memory system notifications, and a generic HTTP Basic credential path in the network broker for services authenticated with an email and API token. All three are host capabilities; provider behavior stays in the modules repository.

## What Changes

- Add the `day` view slot validated by the module manifest. Enabled, non-error modules with `day` views render up to four view slots inside the "Your Day" summary on the mail screen, and the summary stays renderable when only day module views are shown.
- Add the `notifications` permission and the brokered `notifications.show` method. The main process validates title and body, applies the existing privacy mode and bounded in-memory deduplication scoped to the module profile session, never persists notification content, binds the click navigation to the module session, and closes module alerts when the module is disabled, removed, privacy is hidden, local data is reset or the account retires. Notifications work without Exchange login.
- Add an optional `basic: { username, password }` credential to `network.request` for declared HTTPS origins. The host encodes it as `Authorization: Basic`, rejects malformed values, and treats it as mutually exclusive with `bearer` and with the stored service session token.
- Declare the new host features in the manifest feature list and module catalog validation.

Explicitly out of scope: storing API keys in a host authentication record, custom `Authorization` headers, Basic credentials against origins the module has not declared or been granted, Jira or any other provider logic, notification actions other than opening the "Your Day" screen, notification sounds beyond the existing mail sound, and re-showing suppressed alerts after privacy mode ends.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `module-platform`: adds the `day` view slot, the `notifications` permission with the `notifications.show` broker method, and the `basic` credential for brokered network requests.
- `notifications`: adds module-originated notifications under the existing privacy, deduplication, session-binding and closing rules.

## Impact

Affected code: `desktop/modules.cjs`, `desktop/module-host.cjs`, `desktop/main.cjs`, `src/modules-ui.js`, `src/day-summary-ui.js`, `src/app.js`, `src/i18n.js`, `src/styles.css`, `docs/modules/architecture.md`, `docs/modules/development.md`, `test/modules.test.cjs`, `test/module-sdk.test.cjs`, `scripts/test-native-modules.cjs`, `scripts/test-day-summary-ui.cjs`. Both macOS and Windows are affected: the same main-process broker and renderer code run on both platforms. Security boundaries: module code still runs only in the sandbox; Basic credentials travel only to a declared or granted HTTPS origin in the isolated module session and never into storage, logs or the catalog; notifications never persist content. Verification: `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary`, `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`. Windows native verification cannot run on macOS and is reported as not run. The modules repository tests cover the Jira module.

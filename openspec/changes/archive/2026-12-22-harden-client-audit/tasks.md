# Tasks

## 1. Release keys and packaged-build restrictions

- [x] 1.1 Move `ASTER-RELEASE-KEYS.md` outside the repository checkout (private key store with owner-only permissions) and commit the `.gitignore` rule that excludes it; verify `git status --ignored` no longer lists it in the checkout and `git check-ignore ASTER-RELEASE-KEYS.md` matches the committed rule; never read, print or commit the key contents.
- [x] 1.2 Restrict the `--mcp` source-launch flag to `!app.isPackaged` and never persist the flag-derived enablement; verify `test/mcp-preferences.test.cjs` and `npm test` cover packaged/flag and manual-enable persistence paths.
- [x] 1.3 Add `viewMenu` only when `!app.isPackaged`; verify the menu construction test in `npm test` and `npm run check`.
- [x] 1.4 Remove `allowHttp` from `src/server.js` and `desktop/owa.cjs`; verify `test/server.test.cjs` covers HTTPS-only normalization and `npm test`.

## 2. Account lifecycle, write safety and main-process settings

- [x] 2.1 Track `eventMessage` in `serverWrites` and the publish list; verify `test/settings-save.test.cjs` (server write + `calendar.changed` publish) and `test/account-boundaries.test.cjs`.
- [x] 2.2 Unified `writeError` in `desktop/send-outcome.cjs` preserving `connectionError`, `code`, `status` and setting `sendOutcome` only for ambiguous outcomes; use it in `desktop/folder-actions.cjs`, `desktop/owa-outgoing.cjs`, `desktop/owa-calendar.cjs`, `desktop/mail-drafts.cjs`; verify `test/send-outcome.test.cjs` and `test/mail-drafts.test.cjs`.
- [x] 2.3 Pass `followRedirects: false` (and `retry: false` where needed) for all EWS SOAP writes and `UpdateItem`/`MoveItem`, and treat status >= 300 on writes as failed; verify `test/mail-drafts.test.cjs`, `test/owa.test.cjs` and `test/transport.test.cjs`.
- [x] 2.4 Make `disconnect` reject while `activeServerWrites > 0`, reject new server writes while `disconnecting`, refuse `connect()` while disconnecting and clear the flag in `retireForQuit()`; verify `test/account-boundaries.test.cjs` and `test/settings-save.test.cjs`.
- [x] 2.5 Make `setLanguage` update and persist `notificationSettings.language` through the guarded local save with session checks; verify `test/settings-save.test.cjs`.
- [x] 2.6 Pass `bundle.digest` to `moduleHost.install` in both approved-catalog and manual import paths; verify `test/module-catalog.test.cjs`.

## 3. Module host: rate limit and user-gesture gate

- [x] 3.1 Return a `rate-limit` error when the 32-concurrent-request limit is exceeded; verify a new concurrency test in `test/modules.test.cjs` and `npm test`.
- [x] 3.2 Add a separate `userGesture` flag set only by the main-window main-frame IPC handler and require it in `network.requestOrigin`, `auth.signOut` and `desktop/module-auth.cjs` sign-in; verify denied tests (command/mount/invoke context only) and authorized tests in `test/modules.test.cjs` and `npm test`.
- [x] 3.3 Keep declared private/loopback origins and `identityRedirects` behavior unchanged, add a test asserting the documented behavior for declared origins and identity redirect token scope; verify `test/modules.test.cjs` and `test/module-catalog.test.cjs`.
- [x] 3.4 Update `docs/modules/architecture.md` and `docs/modules/development.md` for the gesture flag and `rate-limit` contract if the contract text changed; verify documentation matches `openspec/specs/module-platform/spec.md` and run `npm run test:modules` and `npm run test:module-sdk` on macOS.

## 4. Notifications, cache, drafts, reminders, search-timezone and transport

- [x] 4.1 Keep `preview: true` default and align the notifications behavior; verify `test/notifications.test.cjs`.
- [x] 4.2 Reminder fallback to `[lead]` when the shared lead-time selection is empty; verify `test/notifications.test.cjs`.
- [x] 4.3 Bind mail and meeting alert navigation to `active.syncId`, ignore clicks after session change and close stale alerts on session change; verify `test/notifications.test.cjs` and `test/account-boundaries.test.cjs`.
- [x] 4.4 Mail cache `refresh: true` bypasses pending reads and stores only current-generation results; verify `test/mail-reading.test.cjs` or a focused cache test in `npm test`.
- [x] 4.5 EWS `mail-drafts.cjs read()` rejects truncated item or body (`IsTruncated`) with the OWA continue-in-OWA message before any write; verify `test/mail-drafts.test.cjs`.
- [x] 4.6 Use `AsterMail/<version>` from `app.getVersion()` in the transport `User-Agent`; verify `test/transport.test.cjs`.
- [x] 4.7 Ensure canary attachment URLs are never logged, sent to the renderer or embedded in error messages; verify `test/owa.test.cjs` / `test/transport.test.cjs` error-message checks.
- [x] 4.8 Extend IPC `validate()` in `desktop/main.cjs` for `move.folder`, contact, search and attachment fields; verify `test/account-boundaries.test.cjs` and `test/settings-save.test.cjs`.

## 5. Renderer state, search, sidebar, HTML safety and DST

- [x] 5.1 Include account session and demo flag in `mailViewKey`; verify `test/mail-navigation.test.cjs` or `test/ui-readiness.test.cjs`.
- [x] 5.2 Reset `mailRefreshPending`, `mailBatchBusy`, `modalBusy`, close the active modal and timers in `applyAccount()` and retirement, with generation guards; verify `test/mail-navigation.test.cjs` and `test/ui-readiness.test.cjs`.
- [x] 5.3 Guard `runPlanner()` and `toggleMailProperty` after `await` by account, demo and generation; verify `test/mail-sync.test.cjs` / `test/mail-batch.test.cjs` or the relevant renderer VM test.
- [x] 5.4 Re-fetch calendar events when `timeZone` changes on settings save; verify `test/settings-save.test.cjs` or a calendar renderer test.
- [x] 5.5 Convert `matchesDate` to UTC and add day-boundary tests; verify `test/mail-search.test.cjs`.
- [x] 5.6 Switch the sidebar mini-expand toggle to `localPreferences` and update renderer state; verify `test/settings-tabs.test.cjs` or sidebar test.
- [x] 5.7 Escape/compute finite numeric values for dynamic attributes in `updates-ui.js`, `sidebar-ui.js`, `modules-ui.js`; verify `test/updates.test.cjs`, `test/mail-navigation.test.cjs`, `test/modules.test.cjs`.
- [x] 5.8 Build DST-aware wall-clock hour labels in `calendar-ui.js` and `widget.js` without wrapped or duplicate hours on transition days; verify `test/widget.test.cjs` / `test/calendar.test.cjs` and `test/renderer-audit.test.cjs`.
- [x] 5.9 Render module `command.title` without `tr()`; verify `test/modules.test.cjs` or `test/mails` renderer check.

## 6. Developer tooling, documentation and regression tests

- [x] 6.1 Sync `scripts/preview.cjs` allowlist with every script in `src/index.html` and add a test that requests each script; verify `npm test` and `npm run preview` in the browser demo.
- [x] 6.2 Remove the hardcoded 61-tool count in `test/mcp.test.cjs` and compare with the exported tool list; verify `npm test`.
- [x] 6.3 Add regression tests for `desktop/mcp-extended.cjs`, `desktop/mail-drafts.cjs` (EWS) and `desktop/svg-preview.cjs`; verify `npm test`.
- [x] 6.4 Update `docs/OWA-TODO.md`, `docs/FEATURE-ROADMAP.md`, `docs/improvement-plan.md`, the GAL line in `AGENTS.md`, MCP confirmation wording in `README.md` and `desktop/mcp-stdio.cjs`, and `docs/MCP.md` `--mcp` behavior; verify each statement matches the implemented code and specs.

## 7. Cross-cutting verification

- [x] 7.1 Run `npm run check` and `npm test` and verify all tests pass.
- [x] 7.2 Run the Electron scripts covering changed areas: `npm run test:connection`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:mcp`, `npm run test:search`, `npm run test:compose-recovery`, `npm run test:mail-context` on macOS and report any that cannot run on this OS.
- [x] 7.3 Verify visible UI changes in `npm run preview` or the real Electron app on macOS and Windows, using fictional data only; report unverified platform checks.
- [x] 7.4 Run `openspec validate --all --strict` and verify it passes.

## Workflow follow-up

- After all tasks are checked and macOS and Windows Checks are green, archive the change with `openspec archive harden-client-audit` and run `openspec validate --all --strict` again.
- Do not commit, tag or push unless the user explicitly asks; stage only files that belong to this change.

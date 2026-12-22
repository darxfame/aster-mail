# Proposal

## Why

The 0.2.83 client audit found reliability, security and contract gaps between the shipped behavior and the existing specifications: uncertain writes could lose transport metadata or follow redirects, account disconnect did not wait for active server writes, module gesture and rate-limit contracts were weaker than specified, and renderer state from a previous account or session could survive a switch. The same review found stale documentation and a few low-risk tests gaps that should be closed in one hardening change.

## What Changes

- Account lifecycle: `disconnect` waits for active server writes and rejects writes once disconnecting begins; `connect` is refused while disconnecting; quitting clears the disconnecting flag.
- Server address contract: drop the unused `allowHttp` parameter/field from server normalization callers; HTTPS remains the only accepted scheme in both renderer validation and the OWA client.
- Packaged-build restrictions: `--mcp` only has effect when the app is unpacked (source launch), while a manual MCP enablement still persists; `viewMenu` is omitted from the packaged menu.
- EWS and write safety: EWS SOAP writes and `UpdateItem`/`MoveItem` use `followRedirects: false`; HTTP status >= 300 on writes is treated as a failed write; unified `writeError` preserves `code`, `status` and `connectionError` and sets `sendOutcome` only for ambiguous outcomes; `eventMessage` is tracked as a server write and publishes `calendar.changed`.
- Settings: `setLanguage` updates and persists `notificationSettings.language` through the same guarded local-save path as other settings; both approved-install paths pass the verified package digest to the module host.
- Module host: the 32-concurrent-request limit reports `rate-limit`; a separate user-gesture flag, set only by the main-window main-frame IPC handler, is required for `network.requestOrigin`, `auth.signOut` and module sign-in, so command/mount context alone never satisfies the gesture gate.
- Notifications: keep `preview: true` as the default and align the notifications spec; reminders fall back to the item lead time when the shared selection is empty; mail and meeting alerts carry the account `sessionId` and stale alerts are closed when the account changes.
- Mail cache, drafts and search: `refresh: true` bypasses an existing pending read and stores only results from the current cache generation; EWS draft reads reject truncated items/bodies instead of silently saving partial content; mail search date filtering uses UTC consistently with the dialog text.
- Renderer state and safety: `mailViewKey` includes account/session and demo identity; account switch clears pending refresh/batch flags, modal state and timers and guards `runPlanner`, `toggleMailProperty` and other async handlers by account/generation; timezone changes re-fetch calendar events; the sidebar mini-expand toggle uses `localPreferences`; dynamic HTML attributes in updates/sidebar/module views are escaped or numerically validated; DST clock labels use local wall-clock hours; module command titles are rendered without UI translation.
- MCP and IPC validation: IPC `validate()` covers `move.folder`, contact, search and attachment fields; the MCP test compares the exported tool list instead of a hardcoded count; MCP documentation and `mcp-stdio.cjs` describe the existing confirmation/deny behavior accurately.
- Developer tooling and docs: `scripts/preview.cjs` allowlist matches every script in `src/index.html`; effective transport `User-Agent` carries the package version; canary stays in the attachment query but URLs are kept out of logs, renderer data and error messages; stale statements in `docs/OWA-TODO.md`, `docs/FEATURE-ROADMAP.md`, `docs/improvement-plan.md`, `AGENTS.md` (GAL fallback), `README.md` and `docs/MCP.md` are corrected.
- `ASTER-RELEASE-KEYS.md` stays outside the checkout and the ignore rule is committed; the file is never bundled.

Explicitly out of scope: release-key rotation, new protocol behavior not confirmed by the OWA references, provider implementations or service authentication (they stay in `aster-mail-modules`), and changing the identity-redirect or declared-origin policy beyond documenting and testing it as already approved.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `exchange-connection`: HTTPS-only server address contract without the dead `allowHttp` flag; disconnect waits for active server writes, rejects new writes while disconnecting and reuses the guarded retirement path; EWS write redirects/status handling and preserved transport error metadata.
- `mail-compose`: server drafts reject truncated EWS content; write errors keep transport metadata and ambiguous outcomes are not retried; `setLanguage` persistence is not a compose behavior, see `interface-platform`.
- `mail-reading`: cache refresh bypasses stale pending reads and respects cache generation; mail search date filtering is UTC-consistent.
- `mail-actions`: folder operations and message state changes keep transport error metadata; IPC validation covers move targets; state-change results after an account change are discarded.
- `calendar-meetings`: invitation message replies are tracked as server writes and publish calendar changes without replay; timezone changes re-fetch events.
- `mail-workflows`: empty shared meeting reminder selection falls back to the item lead time; no new meeting-creation behavior.
- `notifications`: preview text is enabled by default and can be disabled for generic alerts; alerts are bound to the account session and stale alerts close on account change.
- `mcp-agent-access`: `--mcp` is a developer-only source-launch flag and never enables or persists MCP in a packaged build; manual settings remain opt-in and persistent.
- `interface-platform`: language changes persist through the single settings source; packaged builds omit reload/devtools menu entries; dynamic UI attributes are escaped; DST-aware clock labels; module command titles are not translated.
- `local-storage`: legacy renderer preferences are not written by the sidebar; account switch resets transient renderer flags and modal state; language is stored with settings.
- `module-platform`: concurrency overload returns `rate-limit`; user-gesture gates require a separate main-frame gesture confirmation; approved catalog install passes the verified digest.
- `people-directory`: documentation and tests describe the OWA `FindPeople` first, EWS `ResolveNames` fallback behavior.
- `updates-distribution`: release keys live outside the checkout and are ignored; nothing from the keys file is bundled.

## Impact

Affected code: `desktop/main.cjs`, `desktop/owa.cjs`, `desktop/send-outcome.cjs`, `desktop/folder-actions.cjs`, `desktop/owa-outgoing.cjs`, `desktop/owa-calendar.cjs`, `desktop/mail-drafts.cjs`, `desktop/mail-cache.cjs`, `desktop/notifications.cjs`, `desktop/transport.cjs`, `desktop/module-host.cjs`, `desktop/module-auth.cjs`, `desktop/modules.cjs`, `src/server.js`, `src/app.js`, `src/mail-ui.js`, `src/mail-search.js`, `src/sidebar-ui.js`, `src/modules-ui.js`, `src/updates-ui.js`, `src/calendar-ui.js`, `src/widget.js`, `scripts/preview.cjs`, `test/*.test.cjs`, and documentation files listed above. No new dependencies. Both macOS and Windows are affected by shared main/renderer code; platform-specific menu behavior differs only by `app.isPackaged`, not by OS.

Verification: `npm run check`, `npm test`, and the Electron scripts covering the changed areas that can run on this OS: `npm run test:connection` (transport/auth), `npm run test:modules` and `npm run test:module-sdk` (module host), plus browser demo `npm run preview` for visible UI changes. Check the real app on macOS and Windows before release; never run sending or invitation flows against a real Exchange mailbox. `openspec validate --all --strict` must pass.

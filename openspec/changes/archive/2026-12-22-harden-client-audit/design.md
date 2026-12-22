# Design

## Context

See proposal.md - Why. This change hardens existing behaviors in the Electron desktop client: it does not add new transports, IPC operations, UI surfaces or dependencies. The constraints that shape the approach are:

- `desktop/main.cjs` owns IPC routing, the `serverWrites` set, `activeServerWrites`, `accountEpoch`, `disconnecting`, local settings saves and notifications. Renderer calls carry `data.sessionId`; the main process compares it with `client.syncId`.
- `desktop/owa.cjs` dispatches OWA JSON (`call`) and EWS SOAP (`requestSOAP`) requests through `desktop/transport.cjs`. Mutations are never retried; `followRedirects: false` is passed per request.
- Write failures are wrapped in several modules (`desktop/send-outcome.cjs`, `desktop/owa-outgoing.cjs`, `desktop/owa-calendar.cjs`, `desktop/mail-drafts.cjs`, `desktop/folder-actions.cjs`), and the main process derives `connectionError` from the error object.
- `desktop/module-host.cjs` and `desktop/module-auth.cjs` guard gesture-gated broker methods with the module call context.
- The renderer (`src/*.js`) is plain browser JavaScript with module-level flags and `state.generation`-based guards already used by some handlers.
- Both macOS and Windows share all main-process and renderer code; the only platform-specific difference touched is menu construction, which depends on `app.isPackaged`, not on the OS.

## Goals / Non-Goals

**Goals:**

- Make account retirement and disconnect wait for in-flight server writes, and make every write path share the same redirect, retry and error-metadata rules.
- Make the module host enforce the concurrency `rate-limit` contract and separate command context from a confirmed main-frame user gesture.
- Prevent previous-account renderer state (list key, flags, modal, planner and toggle results) from leaking into a new account or session.
- Keep release signing keys out of the repository and packaged builds.

**Non-Goals:**

- No new protocol shapes, no changes to OWA/EWS request or response formats, and no adaptation of reference-project code; the OWA reference review showed the existing shapes already match, this change only tightens client-side handling.
- No release-key rotation and no change to the manifest verification format.
- No new module capabilities or permissions; `identityRedirects` and private/loopback declared origins stay as approved.

## Decisions

### Disconnect waits for active writes

`disconnect` rejects while `activeServerWrites > 0`, sets `disconnecting = true` before `++accountEpoch`, and the IPC dispatch rejects any `serverWrites` operation while `disconnecting` is true. `connect()` is refused while `disconnecting`, and `retireForQuit()` clears the flag. Alternative (queue writes and retire afterwards) was rejected because the product rule is to refuse closing during an active write and a queued write would risk running against a retiring store.

`eventMessage` joins `serverWrites` and the publish list so invitation replies block retirement and publish `calendar.changed`.

### One write-error wrapper

`desktop/send-outcome.cjs` exports `writeError(error, message, metadata)`, which copies `connectionError`, `code` and `status` to the new error and sets `sendOutcome` only when the metadata was supplied and the failure is ambiguous (not a definitive 4xx other than 408, not `ErrorAccessDenied`, `ErrorInvalidRecipients` or `ErrorMessageSizeExceeded`). `uncertainSend` delegates to it. `folder-actions.cjs`, `owa-outgoing.cjs`, `owa-calendar.cjs` and `mail-drafts.cjs` use it instead of ad-hoc `Error` construction. `owa-calendar.cjs` still rethrows Exchange application errors unchanged.

### EWS writes never follow redirects

`requestSOAP` classifies write actions (`CreateItem`, `CreateAttachment`, `SendItem`, `UpdateItem`, `MoveItem`, `DeleteItem`, `UpdateInboxRules`, `MarkAllItemsAsRead`, `CreateFolder`, `UpdateFolder`, `MoveFolder`, `EmptyFolder`, `RespondToCalendarEvent`, `SetUserOofSettings`), passes `followRedirects: false` and treats status >= 300 as a failure. EWS `UpdateItem` and `MoveItem` in `owa.cjs` also pass `retry: false, followRedirects: false`. This matches the OWA JSON path and the no-replay contract; the transport already returns a failed response without following when `followRedirects === false`.

### Server address has no `allowHttp`

`src/server.js` `address()` no longer returns `allowHttp` and `desktop/owa.cjs` no longer passes a second argument to `normalizeServer`. `normalizeServer` already rejected `http://`; removing the dead flag prevents future code from assuming plain HTTP is selectable.

### Packaged-build restrictions

`--mcp` is evaluated as `process.argv.includes('--mcp') && !app.isPackaged`, so it only affects a source launch and never writes to `mcp-preferences.json`. `viewMenu` is added to the application menu only when `!app.isPackaged`.

### Module host: `rate-limit` and user gesture

The 32-concurrent-request guard throws an error with `code: 'rate-limit'`, matching the 40/s guard. `entry.context` remains the command/mount context (including `editorId`/`draft`), but it is always truthy by construction and therefore cannot prove a gesture. A separate `entry.userGesture` flag is set only by the main-window main-frame IPC handler for a module action that originated from a user click; `network.requestOrigin`, `auth.signOut` and `module-auth.cjs` sign-in check `entry.userGesture` instead of `entry.context`. `invoke` and `mounts` never set the flag. The optional-origin native confirmation and declaration checks stay unchanged.

Both approved-catalog and manual import paths call `moduleHost.install(bundle, enabled, bundle.digest)` so the host can verify the digest consistently.

### Language is a single settings value

`setLanguage` validates `ru|en`, checks the session, updates `notificationSettings.language` through `localStore.save({ notifications }, guard)` while the connection is still active, and only then updates `i18n`, tray and widget. `connect()` keeps preferring the saved `notifications.language`. The renderer calls `setLanguage` and no longer keeps a second divergent path.

### Renderer account identity and generations

`mailViewKey` gains the account session id (or `'demo'`) and the demo flag, so a key match can only occur within the same account/session. `applyAccount()` and retirement reset `mailRefreshPending`, `mailBatchBusy`, `modalBusy`, close the active modal and clear timers. `runPlanner` and `toggleMailProperty` capture `state.account`, `state.demo` and `state.generation` before awaiting and drop the result if any changed. Because renderer files are loaded as classic scripts in order and tests run them in a VM, the guard is implemented with small helper functions in the same file as the handler rather than a new module.

### Mail cache refresh, drafts, reminders, search, timezone

- `mail-cache.cjs`: `refresh: true` skips both the TTL cache and the `pending` map and stores the result only if the generation captured at start still matches.
- `mail-drafts.cjs` (EWS): `read()` checks `IsTruncated` on the item and on `Body` and rejects the edit with the OWA "continue in OWA" message before any write.
- `notifications.cjs`: reminder due list uses `custom ? custom.minutes : (common.length ? common : [lead])`.
- `mail-search.js`: `matchesDate` compares UTC calendar dates; the dialog text "Даты получения указаны в UTC" stays.
- `app.js` settings save: when `timeZone` changed, `loadView()` re-fetches events for the new zone instead of repainting stale ones.
- Alerts carry `navigation.sessionId = active.syncId`; `notify` closes alerts whose navigation session differs from the current `client.syncId` when the session changes.

### HTML safety and DST labels

Dynamic attributes in `updates-ui.js`, `sidebar-ui.js` and `modules-ui.js` pass through `esc()` or a finite-number check. `calendar-ui.js` and `widget.js` hour labels use the local wall-clock date computed from the grid start time plus offset via `time.wall`/local Date, so DST days skip or repeat the correct hour. Module `command.title` is rendered without `tr()`.

### MCP and IPC validation

`validate()` in `desktop/main.cjs` adds string checks for `move.folder`, move/batch references, search query/folder fields, contact creation fields and attachment actions. Canary stays in the attachment query parameter (the server expects it there); URLs are never logged, sent to the renderer or embedded in error messages.

### Verification limits

Node tests cover request shapes, wrappers, module-host limits/gesture and renderer VM checks. Electron-specific behavior (native `Notification` binding, IPC main-frame attributes, DST rendering on a real DST date, packaged menu) needs verification in the real Electron app on macOS and Windows; this environment can run only the local macOS checks and cannot verify Windows packaging. `test:connection` and `test:modules` use fictional loopback fixtures and never touch a real mailbox.

## Risks / Trade-offs

- Stricter redirect handling for EWS mutations may surface previously silent 3xx responses as errors → matches the documented no-replay rule; tests cover the redirect status path.
- Changing `disconnect` to refuse while writes are active changes UX slightly (user must wait) → error message tells the user to wait for the operation to finish; an uncertain write is never abandoned mid-flight.
- The user-gesture flag depends on IPC origin; a module command that previously worked without a fresh click may now be rejected → `invoke`/`mounts` still work for non-gated methods; gated methods are re-triggered by the user's click.
- Adding account identity to `mailViewKey` causes a full list re-render on account switch (intended) and possibly an extra fetch → acceptable and required to avoid stale rows.
- `setLanguage` writes the settings record on every language change; if the storage save fails the renderer shows the error and language is not applied → matches other settings saves.
- Escaping module `command.title` output and numeric checks could change rendering of malformed module values → values from old modules remain displayed as text; only unsafe markup is escaped.

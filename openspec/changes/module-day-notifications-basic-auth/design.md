# Design

## Context

Module views render only in the panel dialog and the new-meeting form (`views[].slot` allows `panel` and `meeting.create`). `src/modules-ui.js` renders meeting slots and mounts `.module-view-slot` elements through `moduleMounts` IPC; `src/day-summary-ui.js` rebuilds `#reader` on every `renderDaySummary()` without module slots. Notifications exist only for mail and meetings in `desktop/main.cjs` (`notify`, `activeNotifications`, privacy, closing on retirement). The network broker (`requestJSON` in `desktop/modules.cjs`) supports `bearer` and the stored session token but not HTTP Basic. Main-process handlers check the account session for module operations.

## Goals / Non-Goals

**Goals**

- A generic `day` view slot rendered in "Your Day" with the same isolated mount as meeting slots, at most four views.
- A generic `notifications.show` broker method under a new `notifications` permission; validated, privacy-aware, in-memory deduplicated, session-bound navigation to "Your Day", no persistence, works without Exchange login.
- A generic `basic: { username, password }` request credential in the isolated broker for declared or granted HTTPS origins.
- Denied and authorized tests for every new path.

**Non-Goals**

- Provider logic (Jira, API-key storage, sprint math, notification text) in this repository.
- Notification actions beyond opening "Your Day"; new sounds.
- Custom `Authorization` header values or Basic over undeclared origins.

## Decisions

### Day view slot

`manifest()` accepts `'day'` in view slots. `renderDaySummary()` appends a `.day-modules` section with `moduleViewSlot(item, view)` for enabled non-error modules' `day` views (slice 0..4); `showOverview` is also true when such views exist so the refresh gate and footer render. `loadModuleContributions()` re-renders the day summary when present, and `syncModuleMounts()` picks up the new `.module-view-slot` elements on its existing timer. Module runtime/view sandboxing is unchanged.

### Module notifications

`ModuleHost.receive` maps `notifications.show` to the `notifications` permission and forwards to `sdk`. In `desktop/main.cjs` the `sdk` handler runs before the Exchange account check so it works without login: it validates title (1..120 chars, no control chars) and body (1..400 chars, no control chars), returns `{ shown: false }` when privacy hides notifications, keeps a bounded in-memory map of recent `(entry.sessionId, title, body)` entries with a cooldown and per-module burst cap, and calls `notify('mail', title, body, { view: 'mail', dayModule: entry.id, sessionId: entry.sessionId })`. The click guard in `notify` also accepts a navigation whose `dayModule` matches the current module profile session when no Exchange client is active. `ModuleHost.stop` calls a `stopped(id)` callback that closes module notifications and clears their dedupe entries; `resetLocalData`, `retireAccount` and module disable/remove do the same alongside the existing `activeNotifications` set. No new IPC operation, no persistence of content.

### Basic credential

`requestJSON` accepts optional `basic` with exactly `username` and `password`, both non-empty strings, no `:`, CR or LF, bounded length. It sets `Authorization: Basic base64(username:password)` only for the already validated declared/granted HTTPS origin, and rejects `basic` combined with `bearer` or a session token. The session-token branch also rejects `input.basic`. The module keeps the API key in encrypted module storage (`storage.set`) and passes it per request; the host never returns it.

## Risks / Trade-offs

- Module notifications share the existing `mail` sound; a distinct sound would need a new bundled asset.
- Dedupe is in memory and bounded; a module stop or restart clears its entries because `ModuleHost.stop` notifies the main process through the `stopped` callback.
- The `day` section renders below the standard day sections; layout in narrow containers relies on the existing `.day-summary` container queries.

## Verification Limits

- All checks run on macOS (Apple Silicon). Windows x64 shares the same code and cannot be verified natively here.
- No real Exchange mailbox or Jira site is used; tests use fictional payloads and injected transports and fake Electron objects.

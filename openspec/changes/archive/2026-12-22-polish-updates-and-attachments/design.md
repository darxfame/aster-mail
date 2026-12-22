# Design

## Context

Update checks run in the main process in `desktop/updates.cjs`. `Updates.check()` fetches the latest stable GitHub release over the existing credential-free HTTPS request helper, borrows `releaseInfo()` for installer validation, and publishes a snapshot through `changed`, which `desktop/main.cjs` forwards to the renderer as `aster-update`. `desktop/preload.cjs` exposes `onUpdate`; `src/updates-ui.js` receives the snapshot, renders the status bar button, the automatic prompt and the update dialog panel. The renderer runs with `contextIsolation`, sandbox and a CSP that allows only self scripts and `style-src 'self' 'unsafe-inline'`; external navigation goes through `api('openLink', { url })`, whose main-process handler validates the URL and asks for confirmation before `shell.openExternal`.

`releaseInfo()` currently returns `null` as soon as the release version is not newer than the installed version, so once the app updates, the release body is discarded. The update dialog renders notes in a `<pre>` element as plain text. In the reader, `mailAttachments()` in `src/mail-ui.js` renders the first attachment as an always-visible card and the remaining files behind an `attachment-more` disclosure; `applyReaderDensity()` still toggles a no-longer-rendered `.mail-attachments-details` element. The recipients block already uses `<details class="mail-recipients">` with a summary count inside `.mail-recipient-groups`.

## Goals / Non-Goals

**Goals**

- Render release notes as readable, safely escaped Markdown without adding a dependency or a new script file (the preview allowlist and `npm run check` chain must stay unchanged).
- Keep release notes available after the installed version becomes the latest, persisted locally between launches and shown in the update dialog, without creating unsolicited prompts.
- Improve the update dialog's visual hierarchy and responsive geometry using existing theme tokens so light, dark and custom themes stay readable.
- Collapse attachments by default for any number of files, matching the recipient disclosure pattern and preserving preview, Save As, keyboard access and reader refresh behavior.

**Non-Goals**

- Any change to update transport, allowed hosts, manifest verification, download/resume/retry, installer launch, signing or platform release rules.
- Compose-window or reader flicker fixes owned by the parallel session; no compose layout or scroll behavior changes.
- Exchange protocol or OWA reference adaptation: this change does not add, remove or reshape any OWA/EWS request or response, so the reference projects are not consulted for protocol shapes.
- Markdown features beyond the release-notes subset (tables, images, raw HTML, footnotes, nested blocks); raw HTML stays escaped text.
- Comments or custom themes beyond using existing tokens; no new theme tokens unless a contrast pair requires one.

## Decisions

### Safe Markdown rendering in `src/updates-ui.js`

Add a pure `renderReleaseMarkdown(source)` helper in `src/updates-ui.js` (exported through the existing script, no new file) with a line-based block parser and an inline parser. Blocks: ATX headings `#`–`###`, unordered lists (`-`, `*`, `+`), ordered lists (`1.`), fenced code blocks (```` ``` ````), paragraphs and blank-line separation. Inline: code spans, bold (`**`), italic (`*`) and links `[text](url)` only when the URL parses as `https:`; any other scheme renders as literal text. All source text is escaped with the renderer's `esc` function before tags are emitted; raw HTML from the release body is never inserted as markup. Link text is escaped and each link carries `data-update="open-link"` and a `data-url` attribute; the delegated update-click handler calls `api('openLink', { url })`, which already validates and confirms in the main process. In demo mode without `window.aster`, the link is ignored without navigation. The rendered HTML is the only value assigned to the notes body's `innerHTML`, and only when its source text or version changed. The existing mounted-node contract remains: the `.update-notes` disclosure, its summary and its scrollable body node keep identity across progress, pause, retry and status changes; `dataset.version` tracks the release version; disclosure state resets only when the version changes. `test/update-prompt.test.cjs` runs `updates-ui.js` in a Node `vm` context with a minimal DOM stub, so the renderer keeps its current small DOM surface and the stub is extended in the test for `innerHTML`/`textContent` assertions.

### Persisted latest release notes in `desktop/updates.cjs`

Keep `releaseInfo()` and its exported contract unchanged so existing installer validation tests remain intact. Add a small pure helper in `desktop/updates.cjs` that validates a stable release response (same draft/prerelease and strict version rules) and returns `{ version, notes }` with notes bounded to the existing 12000-character limit, or `null` when the release is not a stable valid version. `Updates.check()` computes this latest-release record from the same API response it already fetched, independent of whether `releaseInfo()` returns an available update. `Updates.state` gains a `latestRelease` field (`null` or `{ version, notes }`). `initialize()` reads a private JSON file in the updates directory (for example `release-notes.json`) written with `{ mode: 0o600 }`, accepting only a validated version string and a string notes body bounded by the same limit; missing, malformed or oversized files are ignored without throwing and leave the field `null`. After a successful check that yields a stable record different from the stored one, the file is written atomically enough for this non-critical cache (write with mode 0o600; a failed write is ignored and never fails the update check or alters status). Renderer state receives the record through the existing snapshot and `updateState` bridge; no new IPC operations are needed. `maybePromptUpdate()` continues to require `value.available` and an `available`/`ready` status, so persisted notes never trigger a prompt. Account retirement and logout do not need to clear the file because it holds no mailbox, account or credential data and the update subsystem is app-global; the file is only read and written by the main process.

### Update dialog presentation

`renderUpdates()` shows the available release notes when an update is offered, and otherwise the latest persisted release notes with a neutral heading naming the version. The notes disclosure remains closed by default and keeps its existing identity/scroll/focus guarantees. `src/meeting.css` replaces the bare `.update-notes pre` rule with a scrollable notes body styled with theme tokens: readable paragraph and list spacing, compact code spans and fenced blocks, heading sizes, wrapping long words and links, and a bounded max height with internal scroll. Status, last-checked line, progress, cooldown note, error and action buttons get deliberate spacing and wrap within the dialog; long error text and button labels must not overflow at narrow widths or 200% scale. Existing selectors used by tests (`#updates-panel`, `.update-notes`, `summary`, `[data-update=...]`, `[role=alert]`) remain.

### Collapsed reader attachments

`mailAttachments(message)` in `src/mail-ui.js` returns one `<section class="mail-attachments-top">` containing `<details class="mail-attachments-disclosure">` with a `<summary>` showing the localized attachment label and count (for example «Вложения · 2») and a body containing a card for every attachment using the existing card markup and data attributes. The disclosure has no `open` attribute, so single-file and multi-file messages start collapsed. The summary mirrors `.mail-recipients summary` styling (accent label, pointer, 24 px minimum height); the body is hidden while closed by native `details` behavior and CSS, and shows compact rows with a bounded scroll area when opened. `applyReaderDensity()` drops the stale `.mail-attachments-details` loop. Preview and Save As button lookups are unchanged; tests open the disclosure before clicking an attachment. No persistence of open state is added: each reader render starts collapsed, consistent with recipients.

### Compact reader header

The recipient groups and the attachment section are siblings of `.sender-detail` inside `.reader-content`, so the compaction is done in `src/meeting.css` without changing the reader markup that existing tests assert (`test/mail-sync.test.cjs`, `test/mail-layout.test.cjs`). `.sender-detail` gets `align-items: flex-start` with `margin-bottom: 10px`, and its text wrapper (`.sender-detail > div:not(.avatar)`) becomes a baseline-aligned flex-wrap row with an 8 px column gap and `small { margin-top: 0 }`; short names therefore sit beside their address, while long names or narrow panes wrap the address to the next line inside the flex item's `min-width: 0; max-width: 100%` bounds. The same baseline flex-wrap with a 6 px gap is applied to the recipient row text (`.mail-person > span:not(.avatar)`), keeping the base `.mail-person` metrics unchanged so the contact-choice modal rows are not resized; reader recipient rows are scoped under `.mail-recipient-groups` with `4px 7px` padding, a 34 px minimum height, an 8 px gap, a 28 px square avatar and compact 12 px name / 11 px address text so a short name and its address share one line inside a grid column. The expanded recipient grid uses `align-items: start` so a wrapped row does not stretch its neighbors, `.mail-recipient-list` uses `margin-top: 6px`, `.mail-recipient-groups` uses `margin: 0 0 4px` with `gap: 2px 16px`, and `.mail-attachments-disclosure` uses `margin-top: 0`; the collapsed attachment summary then sits directly below the recipient line. The short-window media queries (`max-height: 650px` and `max-height: 500px`) are tightened to match. Tests in `scripts/test-reader-space-ui.cjs` assert inline name/address placement, the small gap between recipients and the collapsed attachments summary, and compact row heights while keeping the existing collapsed-by-default, preview and stale-response checks.

## Risks / Trade-offs

- Storing release notes on disk is a small persistent write outside account storage. It contains only public GitHub release text, no credentials or mailbox data, is stored in the existing per-user `updates` directory with owner-only mode, and write failures are ignored.
- A minimal Markdown parser can differ from a full CommonMark implementation on exotic input. The parser only emits escaped text and a small fixed tag set, so malformed input degrades to visible text rather than unsafe markup; tests cover headings, lists, emphasis, code, links and injection attempts.
- The notes body now renders HTML from the renderer's own escaped generator instead of plain `textContent`. Safety relies on escaping every source segment before tag emission and accepting only `https:` links routed through the existing confirmed `openLink` handler.
- Making all attachments collapsed adds one click to reach a single attachment; this matches the requested recipient-style disclosure and saves reader space.

## Verification Limits

- All checks run on macOS (Apple Silicon). Windows x64 is affected through shared code but cannot be executed on this machine; report Windows verification as not run.
- Visible UI changes are verified in the real Electron renderer with fictional release notes and fictional attachments; no real mailbox, installer download or external link is used.

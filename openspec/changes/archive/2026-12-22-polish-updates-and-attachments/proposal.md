# Proposal

## Why

The update dialog shows GitHub release notes as raw Markdown text in a plain `<pre>` block, so headings, lists, emphasis, code spans and links appear as literal characters and long notes are hard to scan. The dialog also mixes status, notes and actions without a clear visual hierarchy. After the app updates, the release notes disappear because the update check reports only a newer release, so the user cannot see what changed in the installed version. In the reader, attachments are always shown in full for single-file messages and partially expanded for multi-file messages, taking horizontal and vertical space even when the user only wants the message body.

## What Changes

- Render release notes in the update dialog and update prompt as safe Markdown: headings, paragraphs, unordered and ordered lists, inline code, fenced code blocks, bold and italic text, and HTTPS links rendered as clickable controls that use the existing confirmed external-link flow. Raw HTML in notes remains escaped text; unsafe link protocols remain plain text. The notes scroll area, disclosure state, scroll position and keyboard focus are preserved across status changes and reset for a different release version.
- Persist the latest stable release version and its release notes in the updates data directory with owner-only file permissions, load them without failing startup, and expose them in the update state. Show the latest release notes in the updates dialog even when the installed version is current, so the user can read what changed after updating. Persisted notes alone never show an automatic update prompt.
- Polish the update dialog layout and typography for the rendered notes, status, progress, last-checked time, cooldown note, error message and action row, using existing theme tokens and keeping the dialog within the viewport on narrow windows and at increased scale.
- Collapse the reader attachment block by default behind a `details` disclosure styled like the recipient disclosure, showing the attachment count in the summary. Expanding reveals all attachments as compact rows with the existing preview and Save As actions. Remove the stale density code that tried to auto-open an old attachment disclosure. Make the reader header block compact: the sender and recipient name and address sit on one line with a small gap when the name is short and wrap only for long names or narrow panes, the recipient block and rows use tighter spacing, and the collapsed attachments summary sits directly below the «Кому / Копия» line.

Explicitly out of scope: compose-window and reader scroll flicker work owned by another session, Exchange/OWA/EWS protocol changes, update transport, manifest or installer launch behavior, new runtime dependencies or renderer script files, and Windows-specific native UI not runnable on macOS.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `updates-distribution`: adds requirements for safe Markdown rendering of release notes and for persisted latest release notes shown after updating.
- `mail-reading`: adds requirements for default-collapsed attachment disclosure and for the compact reader header for recipients and attachments.

## Impact

Affected code: `desktop/updates.cjs`, `src/updates-ui.js`, `src/mail-ui.js`, `src/meeting.css`, `src/i18n.js`, `test/updates.test.cjs`, `test/update-prompt.test.cjs`, `scripts/test-update-ui.cjs`, `scripts/test-reader-space-ui.cjs`. Both macOS and Windows are affected because the main-process logic, renderer markup, styles and tests are shared; the change is not platform-scoped. Update state changes only in the existing `aster-update` snapshot and do not alter OWA traffic, credentials, TLS, manifest verification or installer launch behavior. Release notes are stored as plain text under the existing per-user updates directory; they contain no mailbox or account data.

Verification: `npm run check`, `npm test`, `npm run test:updates`, `npm run test:reader-space`, `openspec validate --all --strict`, plus visual verification of the update dialog and reader attachments in Electron with fictional data. Tests use fictional demo data only; no sending or invitation flow runs against a real mailbox. Windows-specific checks cannot be run on macOS and will be reported as not run.

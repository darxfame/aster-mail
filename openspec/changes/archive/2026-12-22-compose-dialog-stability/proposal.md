# Proposal

## Why

The compose dialog uses the shared translucent glass dialog styling: a semi-transparent dialog background, a blurred `dialog::backdrop`, and a gradient header, while the detached editor inherits the base blurred backdrop. When the user opens a new message, scrolls the compose fields and signature preview, or moves focus by clicking the signature preview or the footer, Chromium recomposites those layers and other screens briefly reappear through the dialog. The settings dialog already received an opaque-surface fix, but compose was not included, so the flicker persists in the window the user spends the most time in.

## What Changes

- Inline compose renders its dialog surface and header as opaque theme surfaces with no gradient header and no blurred `::backdrop`, matching the existing opaque settings dialog treatment and removing the compositing trigger while the fields scroll or focus moves.
- Detached compose windows keep the same opaque surface without a blurred backdrop in both the light and dark themes, at every transparency preference, including `prefers-reduced-transparency: reduce`.
- Existing compose behavior is unchanged: scrolling `#compose-fields`, clicking the signature preview iframe, focusing outside the editor, the recipient disclosure, expand toggle, detach flow, attachment cards, save-draft and send ordering all behave as before; the CSS override only changes dialog, backdrop and header compositing.
- Other non-compose dialogs (including `modal()` dialogs and `dialog#attachment-preview`) keep the shared translucent glass backdrop and is unchanged.

Explicitly out of scope: editor code-block/collapsible code buttons, update dialog Markdown and post-update notes, reader attachment collapse, `src/mail-editor.js` and `src/rich-content.js` sanitizer/format behavior, Exchange/OWA/EWS protocol shapes, IPC surface, window lifecycle, detached-window creation and native Windows-only verification not runnable on macOS.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mail-compose`: adds a requirement that the compose dialog and detached compose window render on opaque, unblurred surfaces and remain stable while scrolling and moving focus.

## Impact

Affected code: `src/air.css`, `scripts/test-air-ui.cjs`, `scripts/test-reader-space-ui.cjs`, new `scripts/test-compose-stability-ui.cjs`, `package.json` test script/check entry, and this OpenSpec change. Both macOS and Windows are affected because the fix is shared CSS and the regression fixture runs the shared Electron renderer; the change is not platform-scoped. No IPC, credentials, TLS, protocol, account-session, sanitizer or persistence behavior changes. Verification: `npm run check`, `npm test`, `npm run test:air`, `npm run test:reader-space`, `npm run test:compose-stability`, `npm run test:themes`, `npm run test:compose-paste`, `npm run test:compose-recovery`, `npm run test:compose-recipients`, `openspec validate --all --strict`, plus Electron runtime checks with fictional demo data. No sending or invitation flow runs against a real mailbox. Windows native verification cannot be run on macOS and will be reported as not run.

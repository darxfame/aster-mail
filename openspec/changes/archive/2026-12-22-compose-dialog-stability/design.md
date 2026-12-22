# Design

## Context

The compose dialog is the shared `#modal` `<dialog>` managed by `src/app.js` and `src/compose-ui.js`; detached editors are native `BrowserWindow` instances created by `desktop/compose-windows.cjs` that load the same renderer at `#compose` and add `body.compose-window` in `bootComposeWindow()`. The renderer runs with `contextIsolation`, sandbox and no `nodeIntegration`; no main-process or preload code changes are needed.

`src/air.css` applies the shared glass treatment inside `@supports (backdrop-filter: blur(12px))` under `@media (prefers-reduced-transparency: no-preference) and (forced-colors: none)`. It sets a translucent `--overlay-opacity` background on `body:not(.compose-window) dialog#modal`, a `backdrop-filter: blur(12px) saturate(108%)` on its `::backdrop`, and a gradient background on the modal header. `src/meeting.css` and `src/styles.css` previously supplied `.compose-dialog` sizing, a translucent base `dialog` background and a blurred `dialog::backdrop`; `body.compose-window` made the dialog full-window with a blurred `::backdrop` background. The earlier settings-dialog fix added an opaque override for `dialog#modal.settings-dialog` but did not cover `.compose-dialog` or `.compose-window #modal`.

## Goals / Non-Goals

**Goals**

- Keep the compose dialog surface (`--surface`), its backdrop (no `backdrop-filter`) and its header (`--surface2`, no gradient) opaque in inline and detached windows, in light and dark themes, and regardless of the transparency preference.
- Preserve all existing compose layout, scrolling, focus, signature preview, recipient disclosure, expand/detach, draft and send behavior and all non-compose dialog glass styling.

**Non-Goals**

- Changing `src/mail-editor.js`, `src/rich-content.js`, `src/mail-ui.js`, update dialog or reader attachment code owned by parallel work.
- Changing any dialog sizing, `::backdrop` background colour, window creation, IPC operations, session guards or protocol request shapes.
- Adding new CSS files, dependencies, formatter or linter.

## Decisions

### Compose-only opaque override in `src/air.css`

Add a compose-specific rule group after the settings-dialog opaque override and before the shared glass `@supports` block:

- `body:not(.compose-window) dialog#modal.compose-dialog, body.compose-window dialog#modal { background: var(--surface); border-color: var(--line); }`
- `body:not(.compose-window) dialog#modal.compose-dialog::backdrop, body.compose-window dialog#modal::backdrop { backdrop-filter: none; }`
- `body:not(.compose-window) dialog#modal.compose-dialog .modal-header, body.compose-window dialog#modal .modal-header { background: var(--surface2); }`

The selectors carry one ID, more classes than the glass rules and the `body.compose-window` scope, so they win by specificity independent of stylesheet order and need no `!important`. Inline compose keeps its existing measured size and the backdrop keeps its existing dim colour; only its blur, the dialog translucency and the header gradient are removed. Detached compose still fills its native window and keeps the backdrop painted with `var(--surface)` without a blur filter. Other dialogs are untouched by the new selectors. `dialog#attachment-preview` keeps its glass styling from the existing shared rules.

### Regression coverage

Update `scripts/test-air-ui.cjs` and `scripts/test-reader-space-ui.cjs` where they previously asserted a blurred glass compose dialog, and add `scripts/test-compose-stability-ui.cjs` using the real main process, IPC and detached-window path with fictional demo data. The fixture opens a new compose in demo mode with the server signature preview enabled, inserts long fictional body text, checks computed dialog/backdrop/header styles, scrolls `.compose-fields` down and up, clicks the signature preview iframe and the footer through Chromium input events, repeats in light, dark and reduced-transparency preferences, detaches the compose window and repeats the checks in the detached window, then verifies that a plain `modal()` dialog still has the glass backdrop and translucent surface. It fails before the CSS override because the compose backdrop still reports `blur(12px) saturate(1.08)` and passes after it.

## Risks / Trade-offs

- Inline compose no longer shows the blurred page behind its dialog; it intentionally looks like the settings dialog instead. The shared dim backdrop remains and other dialogs keep glass.
- Chromium's GPU compositor frame timing cannot be captured deterministically in headless CI; the fixture verifies the computed compositing styles and the scroll/click/focus outcomes that previously triggered the flicker, and the fix was checked visually in the Electron runtime during development.
- The new test adds one more Electron fixture to the manual `test:*` scripts; it uses fictional demo data and does not touch a mailbox.

## Verification Limits

- All checks run on macOS (Apple Silicon). Windows x64 shares the same CSS and renderer but native Windows verification cannot run on this machine and is reported as not run.
- No real Exchange account, sending, or attachment opening is used; all fixture data is fictional demo data.

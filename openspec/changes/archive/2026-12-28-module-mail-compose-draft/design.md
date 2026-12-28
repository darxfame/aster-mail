# Design

## Context

`ModuleHost.receive` in `desktop/module-host.cjs` maps each broker method to a manifest permission and forwards allowed calls to the `sdk` adapter in `desktop/main.cjs`. The adapter validates input, re-checks the module session with `guard()` and the `client !== active` check, and sends `aster-module-action` to the main window. `desktop/preload.cjs` forwards the event to `receiveModuleAction` in `src/modules-ui.js`, which acts only for an enabled module whose `sessionId` matches the current account.

`compose(mode, contact, snapshot, options)` in `src/app.js` opens the compose dialog. It already accepts `options.recipients` and `options.text` but not a subject. A day-view module calls `bridge.call` directly, outside a command, so `entry.context` is `null` for that call.

## Goals / Non-Goals

**Goals**

- Generic `mail.composeDraft` broker method under the `mail.draft` permission that opens the standard new-message dialog prefilled with one recipient, a subject and a text body.
- Denied and authorized tests for the host routing, the main-process validation and the renderer handling.
- The user remains the only one who can send the message.

**Non-Goals**

- Any send, save-draft, attachment, Cc/Bcc or template API for modules.
- Provider logic, overdue detection or reminder wording in this repository.

## Decisions

### Broker and main-process validation

`manifest()` accepts `mail.draft` and `features` lists it. `ModuleHost.receive` maps `mail.composeDraft` to `mail.draft`; a module without the permission gets `permission-denied`. The adapter branch runs before the Exchange-login check like `ui.openView` and does not require `context`, so a day-view button can call it. It accepts only an object with exactly `to`, `subject` and `text`: `to` is one email address (no whitespace, `<`, `>`, `,`, `;`, `@` inside the parts, up to 254 characters), `subject` is a non-empty one-line string up to 500 characters, and `text` is a non-empty string up to 8000 characters where only line breaks are allowed as control characters. Invalid input throws `Invalid mail draft` before anything is sent to the renderer. After validation it runs `guard()` and requires a live main window, then sends `{ sessionId, id, method, input }` on `aster-module-action` and returns `true`.

### Renderer

`receiveModuleAction` keeps its module and session check, then for `mail.composeDraft` waits when a modal is busy or the user declines `confirmDiscardChanges()`, and calls `compose('new', null, null, { recipients: { to, cc: '', bcc: '' }, subject, text })`. `compose` uses `options.subject` for the subject field of a new message and marks the form dirty when a subject or text was prefilled. The module gets no reference to the compose form or its submit action.

### Permission and account lifecycle

`mail.draft` is part of the manifest grant summary and `upgrade` therefore treats a module update that adds it as expanded capabilities and asks the user to confirm. When the account retires or the module is disabled, removed or the window is destroyed, the adapter rejects or drops the action, and the renderer ignores actions from a module that is no longer enabled for the current session.

## Risks / Trade-offs

- A module update that adds `mail.draft` shows the native capability-change confirmation; the user can decline and keep the previous version.
- The reminder is plain text; the existing compose signature and formatting behavior applies after it opens.

## Verification Limits

- All checks run on macOS (Apple Silicon). Windows x64 shares the same code and cannot be verified natively here.
- No real Exchange mailbox or Jira site is used; tests use fictional payloads and injected transports and fake Electron objects.

# Proposal

## Why

A team lead using a sprint module such as Jira wants to remind people with overdue issues by email. Modules have no mail API and must never send mail themselves, so the host needs a generic capability that opens the normal compose dialog prefilled with a recipient, subject and text. The user still reviews and sends the message.

## What Changes

- Add the `mail.draft` permission and the brokered `mail.composeDraft` method. The main process validates the input (exactly `to`, `subject` and `text`; one valid email address; a one-line subject up to 500 characters; text up to 8000 characters; no control characters except line breaks in the text), then asks the renderer to open the standard new-message compose dialog with those values.
- The dialog opens in the main window only while the module still belongs to the active account session and the window is open. When a busy modal is open or the user declines to discard unsaved changes, nothing opens. The module receives no result from the dialog and cannot submit the message; only the user presses Send.
- Declare the `mail.draft` host feature in the manifest feature list and module catalog validation, and show the permission label in `src/i18n.js`.

Explicitly out of scope: sending mail or saving drafts from module code, Cc/Bcc recipients, attachments, templates, automatic or scheduled reminders, provider logic (Jira overdue list, reminder wording) owned by `aster-mail-modules`, and changes to the existing meeting draft methods.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `module-platform`: adds the `mail.draft` permission, the `mail.composeDraft` broker method and the `mail.draft` host feature.

## Impact

Affected code: `desktop/modules.cjs`, `desktop/module-host.cjs`, `desktop/main.cjs`, `src/modules-ui.js`, `src/app.js`, `src/i18n.js`, `docs/modules/architecture.md`, `docs/modules/development.md`, `docs/modules/module.schema.json`, `test/modules.test.cjs`, `test/module-profile.test.cjs`. Both macOS and Windows are affected: the same main-process broker and renderer compose code run on both platforms. Security boundaries: modules still cannot send mail or edit saved mail; the main process validates the draft and forwards it to the renderer only after the module-host permission check and account-session guard, and the renderer accepts the action only from an enabled module of the current session. The user submits the message. Verification: `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary`, `npm run test:compose-stability`, `npm run test:compose-recipients`, `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`. Windows native verification cannot run on macOS and is reported as not run. The modules repository tests cover the Jira module.

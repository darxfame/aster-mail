# Proposal

## Why

Users need to reuse an existing meeting as a starting point for a new meeting at another time without retyping its title, participants, location and description, and without changing the original. Invitees cannot edit a meeting they do not organize, so today they have no way to duplicate its details; the only meeting form starts blank or converts an email.

## What Changes

- Add a "Copy meeting" action to the meeting dialog toolbar and the calendar context menu for non-cancelled meetings, including meetings the account does not organize or cannot modify.
- The action opens the existing new-meeting form prefilled with the meeting's title, location, participant email addresses and plain-text description. The default start is the next day at the same wall-clock time in the configured time zone and the end preserves the original duration; the user can change any field before submitting.
- A form note states that the original meeting stays unchanged, that optional attendees are merged into the attendee list, that formatting and attachments are not copied, and lists participant or time omissions when present.
- Opening the copy performs no Exchange write: the original is untouched and no invitation is sent until the user explicitly submits the prefilled form through the existing OWA/EWS meeting creation path.

Explicitly out of scope: a separate optional-attendees field in the new-meeting form, copying attachments or rich-text description formatting, copying a whole recurring series, creating all-day meetings through the new-meeting form, changing `createEvent` request shapes or any OWA/EWS protocol code, editing the original meeting, copies of cancelled meetings, and Electron runtime verification on Windows, which cannot run on macOS.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `calendar-meetings`: adds a requirement to copy an existing meeting into a prefilled new-meeting draft at a different time.

## Impact

Affected code: new `src/meeting-copy.js`, `src/meeting-ui.js`, `src/calendar-ui.js`, `src/index.html`, `src/i18n.js`, `scripts/preview.cjs`, `docs/USER-GUIDE.md`, new `test/meeting-copy.test.cjs`, new `scripts/test-meeting-copy-ui.cjs`, `scripts/test-meeting-attachments-ui.cjs`, `package.json`, `.github/workflows/checks.yml` and this OpenSpec change. Both macOS and Windows are affected because the change is shared renderer code and the regression fixture runs the shared Electron renderer; the change is not platform-scoped. No IPC, credentials, TLS, account-session, sanitizer, persistence or Exchange protocol changes. Verification: `npm run check`, `npm test`, `npm run test:meeting-copy`, `npm run test:meeting-attachments`, `npm run test:calendar-actions`, `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`, plus Electron runtime checks with fictional demo data. No sending or invitation flow runs against a real mailbox. Windows native verification cannot be run on macOS and will be reported as not run.

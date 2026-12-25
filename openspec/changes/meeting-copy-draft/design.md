# Design

## Context

The meeting dialog is rendered by `src/meeting-ui.js`; opening a meeting stores the loaded detail in `activeMeeting` (summary merged with the `eventDetails` response, including `body` or sanitized `html`, `attendees`, `location`, `start` and `end`). The calendar context menu is built in `src/calendar-ui.js` and calls the same `handleMeetingAction` path. The new-meeting form is `eventModal()` in `src/app.js`: it builds `#event-form`, uses `src/time.js` wall-time widgets from `src/meeting-ui.js`, and on submit calls `api('createEvent', data)` in the caller or pushes a demo event in demo mode. `createEvent` accepts only `title`, plain-text `body`, `start`, `end`, `location` and a comma-separated `attendees` string; OWA and EWS build the same `CreateItem` request and are never retried after an uncertain result.

The renderer runs with `contextIsolation`, sandbox and no `nodeIntegration`. No main-process, preload, IPC, account-session or protocol code changes are needed: copying is a local operation over data the renderer already displays.

## Goals / Non-Goals

**Goals**

- Let the user copy any non-cancelled meeting (own, invitee, `canModify: false`) into the existing new-meeting form with title, location, attendees and description prefilled and a different default time preserving duration.
- Never modify the original meeting and never perform an Exchange write until the user submits the form.
- Make the prefill transparent: note what was merged, omitted and not copied; mark the form dirty so closing asks for confirmation.
- Keep the behavior identical in demo, OWA and EWS because all three use the same loaded meeting detail and the same creation path.

**Non-Goals**

- Changing the new-meeting form fields, `createEvent` request shapes or OWA/EWS builders.
- Copying attachments, rich-text formatting, reminders, sensitivity, show-as values or a whole recurring series.
- Copying cancelled meetings.
- Adding dependencies, IPC operations, persistence or new styling.

## Decisions

### Renderer-only, synchronous copy from the loaded meeting detail

Choosing copy opens `eventModal()` directly with the data already in `activeMeeting`; no `api()` call is made. The detail was loaded when the meeting card opened, so the copy works in demo mode and for both transports without identity lookup, and any failure to load the detail leaves no card and no copy action. `copyMeeting()` refuses a missing or cancelled `activeMeeting`, opens the form (never setting `dataset.editing`), fills the fields directly (programmatic assignment does not fire `input`, so the automatic start/end duration coupling in `readMeetingTime` does not distort the computed copy times), prepends a `role="status"` note, calls `markModalDirty()` and focuses the title field, matching `meetingFromMail()`.

### Pure draft calculation in `src/meeting-copy.js`

A UMD module (`window.asterMeetingCopy` in the renderer, `module.exports` in Node) computes the draft from detail, time zone and plain body text, matching `src/mail-to-meeting.js`. Participants: entries with `role === 'resource'` are skipped; every other attendee with an email matching the same address shape used by `src/recipients.js` is kept in order and deduplicated case-insensitively; optional attendees are merged into the single attendees field and the `optionalMerged` flag drives the note; attendees without a valid email are counted in `omitted` and disclosed. Time: if `start` and `end` parse and `end > start`, start becomes `T.add(start, { days: 1 }, timeZone)` — the next day at the same wall-clock time in the configured zone, reusing the DST handling of `src/time.js` — and end becomes that instant plus the original elapsed duration, both formatted as `YYYY-MM-DDTHH:mm` wall time with `T.wall`. Missing or invalid times leave the form's default slot and set a note asking to check date and time. Description: the caller passes `meetingPlainBody(detail)`, which sanitizes HTML with DOMPurify and strips tags and images, same as edit/invite and mail-to-meeting.

### Entry points

The meeting card toolbar adds a `meeting-copy` button inside the existing `!e.cancelled` block before delete; the calendar menu adds `meeting-copy` before the delete entry. The existing menu disabled rule already disables every non-open action for cancelled meetings, and `meeting-copy` is not in the `canModify`-restricted list because it does not change the original. `handleMeetingAction()` routes `meeting-copy` to `copyMeeting()` after its `activeMeeting?.id` guard.

## Risks / Trade-offs

- Optional attendees are merged into the required attendee list because `createEvent` has no optional field; the form note states this, and preserving optional attendance would be a separate protocol and form change.
- The default time is the next day at the same wall time rather than a shorter offset; this avoids conflicts with the original slot and the user can change both fields before submitting. An all-day source yields a timed copy at the local wall time of its UTC start, covered by the "check date and time" guidance.
- A recurring meeting opened on one occurrence copies that occurrence as a standalone meeting, not the series; the series scope selector is not applied to the copy.
- Opening the copy discards any previously open dialog only through `eventModal()`'s existing modal replacement behavior; the confirm-discard handling for other modal actions is unchanged.

## Verification Limits

- All checks run on macOS (Apple Silicon). Windows x64 shares the same renderer code, but native Windows Electron verification cannot run on this machine and is reported as not run.
- No real Exchange account, sending, or invitation flow is used; the unit test uses fictional data and the Electron fixture runs demo mode with fictional meetings and injected operations.

# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and the `calendar-meetings` delta spec under `openspec/changes/meeting-copy-draft/`; verify `OPENSPEC_TELEMETRY=0 openspec validate --all --strict` passes.

## 2. Meeting copy action

- [x] 2.1 Add the pure draft module `src/meeting-copy.js` (attendee merge/dedupe/resource exclusion, next-day same wall time preserving duration, flags for notes) and `test/meeting-copy.test.cjs`; verify with `npm test` and `npm run check`.
- [x] 2.2 Add the copy button to the meeting card toolbar, the calendar context menu entry, the `handleMeetingAction` route and `copyMeeting()` in `src/meeting-ui.js`, and load `src/meeting-copy.js` in `src/index.html` and `scripts/preview.cjs`; verify with `npm run test:meeting-copy`.
- [x] 2.3 Add the new UI strings to `src/i18n.js` and the Russian copy-meeting paragraph to `docs/USER-GUIDE.md`; verify with `npm test` (including the i18n dictionary test).
- [x] 2.4 Add the Electron fixture `scripts/test-meeting-copy-ui.cjs` covering the prefilled form, attendee merge and omissions, next-day time with duration, dirty state, no write before submit, create submission and unchanged original, invitee access, calendar menu enabled/disabled state and the cancelled meeting; verify with `npm run test:meeting-copy`.

## 3. Regression wiring

- [x] 3.1 Update `scripts/test-meeting-attachments-ui.cjs` toolbar assertion to include `meeting-copy`; verify with `npm run test:meeting-attachments` and `npm run test:calendar-actions`.
- [x] 3.2 Register the new source and fixture in the `package.json` `check` chain and `test:meeting-copy` script and add the `test:meeting-copy` step to `.github/workflows/checks.yml`; verify with `npm run check` and a review of the workflow step.

## 4. Cross-cutting verification

- [x] 4.1 Run `npm run check`, `npm test`, `npm run test:meeting-copy`, `npm run test:meeting-attachments`, `npm run test:calendar-actions` and `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`; report Windows-only verification as not run on macOS.

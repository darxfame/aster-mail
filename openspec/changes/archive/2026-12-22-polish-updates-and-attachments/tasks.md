# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and delta specs under `openspec/changes/polish-updates-and-attachments/` for `updates-distribution` and `mail-reading`; verify `openspec validate --all --strict` passes.

## 2. Safe Markdown release notes

- [x] 2.1 Add the pure Markdown renderer for release notes in `src/updates-ui.js` supporting headings, paragraphs, ordered and unordered lists, fenced code, inline code, bold, italic and `https:` links with escaped source text and raw HTML kept as text; verify with Node assertions in `test/update-prompt.test.cjs` for rendered tags and injection attempts.
- [x] 2.2 Render notes with the safe renderer in `renderUpdates()`, route link activations through the existing `openLink` IPC operation, and preserve the mounted `.update-notes` node, scroll position, focus and disclosure state across status changes while resetting on a different release version; verify with `npm test` and `npm run test:updates`.

## 3. Persist and show latest release notes after updating

- [x] 3.1 Add stable-release notes parsing, owner-only persistence in the updates directory, graceful loading in `initialize()` and a `latestRelease` state field in `desktop/updates.cjs`; verify with new `test/updates.test.cjs` cases for newer release, current release, malformed or missing file, size bound and failed write not failing checks.
- [x] 3.2 Show persisted latest release notes in the updates dialog when no newer version is available with localized headings, without changing automatic prompt conditions; add the `src/i18n.js` strings and verify English coverage with `npm test` (`test/i18n.test.cjs`).

## 4. Update dialog polish

- [x] 4.1 Restyle the update dialog notes typography, scrolling, status, progress, cooldown, error and action layout in `src/meeting.css` using existing theme tokens without horizontal overflow in narrow windows, dark/light and custom themes; verify visually in Electron with fictional notes and with `npm run test:updates`.

## 5. Collapsed reader attachments

- [x] 5.1 Render the reader attachment block as a default-collapsed `details` disclosure styled like recipients with the attachment count, all attachments inside compact rows, and remove the stale `.mail-attachments-details` density code in `src/mail-ui.js`; style it in `src/meeting.css`; verify with `test/mail-features.test.cjs` and `npm run test:reader-space`.
- [x] 5.2 Update `scripts/test-reader-space-ui.cjs` to assert collapsed attachments by default, expand the disclosure before previewing, and verify compact rows after expansion; verify `npm run test:reader-space`.
- [x] 5.3 Compact the reader header in `src/meeting.css`: baseline inline name and address for the sender and recipient rows (wrapping only for long names or narrow panes), scoped compact recipient row metrics, tightened recipient groups margin and gap, and the collapsed attachment summary directly below the «Кому / Копия» line without changing reader markup; verify in the browser demo at wide, narrow and long-name fixtures.
- [x] 5.4 Add compact-header regression assertions to `scripts/test-reader-space-ui.cjs` (inline sender and recipient name/address, small recipient-to-attachments gap while collapsed, compact row heights) while preserving the existing reader, preview and compose-backdrop checks; verify `npm run test:reader-space` and `npm run test:window-chrome`.

## 6. Tests and cross-cutting verification

- [x] 6.1 Update `test/update-prompt.test.cjs` and `scripts/test-update-ui.cjs` for Markdown-rendered notes, injection safety, post-update latest notes display and the existing scroll/focus/disclosure/cooldown/error guarantees; verify `npm test` and `npm run test:updates`.
- [x] 6.2 Run `npm run check`, `npm test`, `npm run test:updates`, `npm run test:reader-space` and `openspec validate --all --strict`; verify visible UI in the Electron app or browser demo with fictional data; report Windows-only verification as not run on macOS.

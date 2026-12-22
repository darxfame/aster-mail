# Tasks

## 1. Contrast semantic tokens

- [x] 1.1 Add light and dark semantic tokens (`--muted-strong`, `--success-text`, `--success-bg`, `--warning-text`, `--warning-bg`, `--danger-text`, `--danger-bg`, `--tag-text`, `--tag-bg`, `--notice-text`, `--notice-bg`, `--version-text`) to `src/theme-tokens.css`; verify each text token is at least 4.5:1 against its paired background with the contrast probe and `npm run test:contrast`.
- [x] 1.2 Replace hardcoded contrast-failing literals in `src/styles.css`, `src/meeting.css` and `src/air.css` with the semantic tokens: compose demo notice, availability free/busy and colleague summary, invitation tag, mini-calendar selected day, event-card text, version label, danger button and demo banner; verify in the demo in light and dark themes that no audited pair is below 4.5:1.
- [x] 1.3 Extend `scripts/test-contrast-ui.cjs` with the new semantic token pairs and component contrast pairs measured in both themes; verify `npm run test:contrast` fails on a regressed pair and passes on the implementation.
- [x] 1.4 Check the compose demo notice text in `src/app.js` uses the notice token and readable size; verify the contrast probe reports ≥4.5:1 for the rendered `.modal-header p` in both themes.

## 2. Typography and target sizes

- [x] 2.1 Raise service text to at least 11 px and readable metadata (preview, sender address, contact address) to at least 12 px in `src/styles.css`, `src/meeting.css` and `src/air.css`, leaving 8–9 px only for decorative headings; verify with the audit probe that inbox, calendar, contacts, reader and status bar have no informative text below 11 px.
- [x] 2.2 Re-run the layout probe at 1280×800 with 80% and 200% scale and at 480×760; verify no horizontal overflow in mail list, reader, calendar, contacts, compose and settings.
- [x] 2.3 Enlarge hit areas to at least 24×24 px via padding or a pseudo-element hit area for `.folder-disclosure`, `.mini-month-arrow`, `.day-list-actions .icon-button`, `.search-submit`, open-calendar link, `.statusbar .version`, `.demo-banner button`, `.account-card`, compose summaries, `.format-toolbar select`, attachment picker and checkboxes (20×20 or full clickable label row); verify measured effective targets in the demo.
- [x] 2.4 Give `.sidebar-resize` and `.mail-list-resize` a 12 px transparent grab zone while keeping a 6–8 px visual strip; verify pointer drag still resizes the mail list and collapses the sidebar.

## 3. Sidebar edge control semantics

- [x] 3.1 Change `#sidebar-resize` in `src/index.html` and `src/app.js` to a toggle button with `role="button"`, `aria-controls="sidebar"`, `aria-expanded`, an aria-label describing collapse/expand, click/Enter/Space toggle, and keep drag-to-collapse and ArrowLeft/Home/ArrowRight/End; verify with `npm run test:air` after updating `scripts/test-air-ui.cjs` to assert `aria-expanded` instead of `aria-valuenow`.

## 4. Compose dialog sizing and expand state

- [x] 4.1 Set the default compose dialog to at most 680 px height and 860 px width with tighter field chrome in `src/air.css` and `src/meeting.css`, keeping the `compose-expanded` override and drag resize; verify in the demo at 1280×800 that the dialog opens within those bounds and the footer stays visible.
- [x] 4.2 Keep the existing Cc/Bcc disclosure toggles in `src/recipients.js` and verify that compose with reply-all/forward/draft/snapshot addresses reveals Cc/Bcc with `aria-expanded="true"`; verify `npm run test:compose-recipients` passes.
- [x] 4.3 Persist the «Развернуть окно» state in `localPreferences` under `aster-compose-expanded`, restore it after `modal()` resets dialog classes, auto-expand in windows shorter than 700 px or scale ≥ 150% without saving, and leave detached compose windows unaffected; verify by reopening compose in the demo and by checking `localPreferences` writes.

## 5. Settings dialog findability

- [x] 5.1 Add a settings search field in `src/app.js` and style it in `src/styles.css`/`src/air.css`: filter section labels, headings and field labels, open the first matching section, highlight matches, announce a result count with «Ничего не найдено» when empty, and clear with Escape; verify in the demo that searching for a setting in another section selects it.
- [x] 5.2 Make `.settings-tabs` a vertical navigation column on wide dialogs via container/viewport rules while keeping the horizontal strip and `.settings-section-picker` fallback on narrow dialogs and short containers; verify `npm run test:reader-space` and `npm run test:settings` pass.
- [x] 5.3 Add «Новое» markers to recently added settings and a short «Что нового» note, persisted as seen with `aster-settings-seen` through `localPreferences`; verify markers show on first open and hide after closing and reopening.
- [x] 5.4 Reduce vertical padding in the settings header, section titles and footer and widen the dialog to `min(860px, viewport - 48px)` with `min(760px, viewport - 48px)` height; verify the dialog stays within 1280×800, 640 px height and 200% scale with footer actions visible.
- [x] 5.5 Tidy the status bar in `src/index.html`, `src/styles.css` and `src/meeting.css`: 11 px text, readable token, 24×24 version/update button, remove the redundant 8 px letter-spaced duplicate label while keeping `#status`, `#compose-recovery-open` and `[data-action="updates"]`; verify `npm run test:update-ui` and the contrast probe.

## 6. Demo and preview error behavior

- [x] 6.1 Verify the preview allowlist from `harden-client-audit` loads the demo with no 404 and no `#error` banner (`npm run preview`, `test/preview.test.cjs`); if a single resource failure still surfaces the generic banner during demo boot, add a renderer guard without changing `showError` for API failures and verify with a simulated single failed resource.

## 7. Cross-cutting verification

- [x] 7.1 Run `npm run check` and `npm test`; verify both pass.
- [x] 7.2 Run the Electron UI scripts covering the changed behavior: `npm run test:contrast`, `npm run test:air`, `npm run test:settings`, `npm run test:reader-space`, `npm run test:compose-recipients`, `npm run test:themes`, `npm run test:mail-density`, `npm run test:folder-ui`, `npm run test:day-summary`, `npm run test:rules`, `npm run test:waiting-replies`, `npm run test:quick-replies`, `npm run test:update-ui`.
- [x] 7.3 Verify visible changes in the real Electron app and the browser demo with fictional data on macOS, including light/dark themes, 80%/200% scale, 480×760, 640 px height and wide settings; record that Windows native title-bar verification could not be run on this machine. (Verified on macOS: Electron `file://` demo and browser preview — settings 860×752 with vertical tabs at 1280×800, footer visible; compose ≤860×680 compact at 1280×800/480×760, auto-expanded without writing `aster-compose-expanded` at 640 px height and 200% scale; no horizontal overflow; preview demo loads with zero failed requests and no `#error` banner. Windows native title-bar remains unverified on this machine.)
- [x] 7.4 Run `openspec validate --all --strict`; verify it passes.

## 8. Follow-up fixes reported after the audit build

- [x] 8.1 Stop settings flicker: give the settings dialog an opaque surface with no blurred backdrop and keep header, navigation and footer fixed while panels scroll; verify in the demo that scrolling the long MCP panel does not repaint the backdrop or move the dialog.
- [x] 8.2 Widen the settings dialog to `min(1000px, viewport - 48px)` with a 220 px navigation column and 20 px column gap; verify at 1280×800 and at narrow containers in the demo.
- [x] 8.3 Give the auto-replies rich-text editor a 180 px minimum contenteditable height; verify the editor grows and keeps its toolbar reachable at 1280 px and 640 px.
- [x] 8.4 Clear «Новое» markers when a section is selected, its panel is scrolled or it is picked from the section picker, and persist the seen marker once when the first-open settings dialog closes; verify markers clear without reopening and stay cleared after reopening (`test/polish-ui-audit.test.cjs` and demo).
- [x] 8.5 Preserve plain-text whitespace in outgoing mail: wrap whitespace-dependent text nodes in `white-space: pre-wrap` spans and the body in a `white-space: normal` container so server re-indentation adds no visible spaces or breaks; verify with `test/mail-format.test.cjs` and `npm run test:compose-paste`.
- [x] 8.6 Parse meeting reminders conservatively (missing/empty values fall back to 15 minutes, never 0), validate edits as 0–40320 integers, and show the effective reminder on the meeting card (per-occurrence override → common Aster intervals → Exchange reminder → «выключено»); verify with `test/calendar-events.test.cjs` and `test/notifications.test.cjs`.
- [x] 8.7 Add personal colleague tags (up to 12 tags of 40 characters, trimmed, whitespace-collapsed, deduplicated case-insensitively) stored in the encrypted colleague entry: chips and an edit button in colleague rows, contact-card chips with an edit button, validation and stale-list guard in the tag dialog, demo tags in fictional contacts, and the `i-tag` icon; verify with the Electron fixture `npm run test:contact-history` (colleague-tags screenshots at 1280 and 640).
- [x] 8.8 Make colleague tags searchable: recipient and contact suggestions, demo contact filter, mail search contact group and search-object rendering match tags and show them with contact metadata; expose optional bounded `tags` in the MCP `get_colleagues`/`set_colleagues` schema; verify with `test/recipients.test.cjs`, `test/mcp-extended.test.cjs` and the tags UI fixture.
- [x] 8.9 Fade the sidebar scrollbar after scrolling stops (transparent thumb unless keyboard-focused or actively scrolling; hovering the sidebar or clicking a folder no longer pins the thumb, because the pointer rests there after a wheel scroll) and keep a 6 px gutter before folder counts; show the «aster mail» brand label in the status bar; verify in the demo in light and dark themes (`test/polish-ui-audit.test.cjs` plus demo: thumb toggles `is-scrolling` during scroll and clears after ~700 ms).
- [x] 8.10 Redesign the MCP settings section: connection overview card with status and enable action, numbered setup cards with expandable details, responsive permission grid with per-mode styling, scrollable monospace code blocks and compact container rules; verify with `npm run test:mcp-ui` and at 640 px width.

## 9. Follow-up verification

- [x] 9.1 Run `npm run check`, `npm test` and `openspec validate --all --strict`; verify all pass.
- [x] 9.2 Run the Electron UI scripts covering the follow-up behavior: `npm run test:contact-history`, `npm run test:compose-paste`, `npm run test:compose-recipients`, `npm run test:calendar-actions`, `npm run test:settings-save`, `npm run test:reader-space`, `npm run test:contrast`, `npm run test:themes`, `npm run test:air`, `npm run test:update-ui`, `npm run test:window-chrome` and `npm run test:mcp-ui`; record any script that cannot run on macOS.
- [x] 9.3 Verify the visible follow-up changes in the browser demo with fictional data (settings opacity/width, MCP layout, colleague tags, brand label, sidebar scrollbar) and record that Windows native verification was not run on this machine. (Browser preview at 1280×800: settings dialog 1000×752 px opaque with no backdrop blur, 220 px vertical navigation, panel-only scroll and static dialog bounds while scrolling MCP; «Новое» markers clear on selection and stay cleared after closing and reopening; auto-replies editor 180 px high with a 5-button toolbar and no horizontal overflow; colleague tags «Дизайнер», «Москва», «<lead>» render escaped, persist in memory and the «москва» query finds the colleague with tags; «aster mail» brand visible in the status bar; sidebar thumb only during scroll and cleared after ~700 ms, 6 px gutter with 13 px from a visible thumb to folder counts; MCP at 640 px uses the section picker and stays single-column with scrollable monospace code blocks and no overflow (the native-only permissions grid is absent in the browser demo and was verified by `npm run test:mcp-ui` in Electron). Windows native verification was not run on this macOS machine.)

## Workflow follow-up

After all tasks are checked and macOS and Windows Checks are green, archive the change with `openspec archive polish-ui-audit` and run `openspec validate --all --strict` again. Do not commit, tag or push unless the user explicitly asks; stage only files that belong to this change. Windows native title-bar checks must be run on Windows before archiving.

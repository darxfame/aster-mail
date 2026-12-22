# Proposal

## Why

The 2026-12-22 UI/UX audit of Aster Mail 0.2.83 (report in `docs/audit/ui-ux-audit-2026-12-22.md`) found that the browser demo failed on the first screen because the preview allowlist lagged behind `src/index.html`, and that the main window has several accessibility defects: text contrast below WCAG AA 4.5:1 (as low as 1.36:1 for the compose demo notice and 3.15:1 for availability states and the invitation tag), service text at 8–10 px that becomes 6.4–8 px at 80% scale, click targets smaller than 24×24 px, a sidebar separator that claims separator semantics while acting as a collapse toggle, and dialogs that fill nearly the whole 1280×800 window. Settings are also hard to scan because eight sections are only reachable through a horizontal tab strip or a picker.

The preview allowlist defect is already fixed in the working tree by the parallel `harden-client-audit` change (task 6.1); this change verifies that fix instead of duplicating it.

## What Changes

- Make the `#sidebar-resize` control honest: turn it into a toggle button with `aria-expanded` that still supports pointer drag-to-collapse and the existing keyboard keys, instead of a separator with a 0–1 range.
- Raise all audited text/background pairs to at least WCAG AA 4.5:1 in light and dark themes through semantic tokens, including the compose demo notice, availability free/busy/colleague summary, invitation tag, mini-calendar selected day, event card text, version label, danger button and demo banner.
- Raise service text to at least 11 px and metadata to at least 12 px, leaving 8–9 px only for decorative headings, without horizontal overflow at 80–200% scale.
- Enlarge interactive hit areas to at least 24×24 px via padding or pseudo-element expansion without changing the visual size; resize handles get a 6–8 px visual strip with a 12 px grab zone; checkboxes become at least 20×20 px or use a full clickable label row.
- Compress the compose dialog by default (680 px maximum height, 860 px maximum width, tighter field chrome) while keeping «Развернуть окно» and persisting its expanded state in account-local preferences; collapse Cc/Bcc behind the existing «Показать копию» toggles.
- Keep the settings dialog tall, add a settings search field that filters and switches to matching sections, add a vertical section navigation on wide windows, mark recently added settings, and reduce vertical dialog padding.
- Tidy the status bar so the version and update button are readable and reachable (24×24 px target, 11 px text) and remove redundant low-value text.
- Extend `scripts/test-contrast-ui.cjs` with semantic-token and component contrast pairs for both themes, and update `scripts/test-air-ui.cjs` for the new separator semantics.

Explicitly out of scope: Email body rendering inside the sandboxed iframe, module-provided views and palettes, Windows native title-bar visual verification, Exchange/OWA/EWS protocol behavior, preview server allowlist edits (owned by `harden-client-audit`), and any change to sending, draft, attachment or account-retirement flows beyond persisting one new UI preference through the existing account-local preference path.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `interface-platform`: adds requirements for semantic contrast tokens in both themes, minimum readable type scale, minimum target size, compact compose and settings dialogs, settings search and wide-window section navigation, honest sidebar toggle semantics, readable status bar, and dialog action reachability in short windows.
- `mail-compose`: adds a requirement for compose dialog sizing, Cc/Bcc disclosure and persisted expanded-window state.
- `local-storage`: modifies the account-local preference requirement to cover the persisted compose expanded state; the key is stored only through the encrypted account-local preference store.

## Impact

Affected code: `src/theme-tokens.css`, `src/styles.css`, `src/air.css`, `src/meeting.css`, `src/index.html`, `src/i18n.js`, `src/app.js`, `scripts/test-contrast-ui.cjs`, `scripts/test-air-ui.cjs`. Documentation: `docs/audit/ui-ux-audit-2026-12-22.md` remains the audit record. No new dependencies. Both macOS and Windows are affected because the styles, markup and renderer code are shared; the change is not platform-specific.

Verification: `npm run check`, `npm test`, `npm run test:contrast`, `npm run test:air`, `npm run test:settings`, `npm run test:reader-space`, `npm run test:compose-recipients`, `npm run test:themes`, `npm run test:mail-density`, `npm run test:folder-ui`, `npm run test:day-summary`, `npm run test:rules`, `npm run test:waiting-replies`, `npm run test:quick-replies`, `npm run preview`, and `openspec validate --all --strict`. Tests use fictional demo data only; no sending or invitation flow runs against a real mailbox.

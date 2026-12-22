# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and delta specs under `openspec/changes/editor-code-blocks/` for `mail-compose` and `mail-reading`; verify `openspec validate --all --strict` passes.

## 2. Editor controls and insertion

- [x] 2.1 Add visible main-toolbar «Блок кода» and «Сворачиваемый блок кода» buttons and insertion logic in `src/mail-editor.js`: wrap selected plain text, insert an empty block with a caret when collapsed, escape code text, handle an existing `pre`, keep details open while editing without summary clicks collapsing them, and remove `open` during outgoing serialization; verify with `npm run check` and `npm test`.
- [x] 2.2 Update plain-editor whitespace handling and paste block detection for `pre`/`code`/`details`/`summary`, and reopen `details` on mount for drafts and history; verify with `test/mail-format.test.cjs` and `npm run test:compose-paste`.

## 3. Sanitizer and reader rendering

- [x] 3.1 Allow `details`, `summary` and `open` in the shared sanitizer in `src/rich-content.js` without relaxing scripts, event handlers, unsafe links or unknown attributes, and add wrapped monospace `pre`/`code` and `details`/`summary` styles to the script-free reader iframe; verify with `npm test`, `npm run test:contrast` and the new Electron fixture.

## 4. Styles, strings and documentation

- [x] 4.1 Add editor code-block and disclosure styles for light and dark themes in `src/meeting.css`, Russian/English toolbar and placeholder strings in `src/i18n.js`, and note code block rendering and third-party client degradation in `docs/USER-GUIDE.md`; verify with `npm run check`, `npm test` (`test/i18n.test.cjs`) and visual inspection in the demo.

## 5. Regression tests and Electron fixture

- [x] 5.1 Extend `test/mail-format.test.cjs` or add Node assertions for toolbar markup, escaping, code block and collapsible block serialization, and the `details`/`summary`/`open` allowlist while forbidden markup stays stripped; verify `npm test`.
- [x] 5.2 Add `scripts/test-compose-code-ui.cjs` and the `test:compose-code` package script with Electron checks for visible toolbar buttons, selection wrapping, collapsed insertion, collapsible title editing, plain and HTML serialization, draft reopening, reader iframe disclosure/code rendering, sanitization and light/dark styles; verify `npm run test:compose-code`.

## 6. Cross-cutting verification

- [x] 6.1 Run `npm run check`, `npm test`, `npm run test:compose-code`, `npm run test:compose-paste`, `npm run test:compose-recipients`, `npm run test:reader-space`, `npm run test:contrast` and `openspec validate --all --strict`; verify visible UI in Electron or the browser demo with fictional data; report Windows-only verification as not run on macOS.

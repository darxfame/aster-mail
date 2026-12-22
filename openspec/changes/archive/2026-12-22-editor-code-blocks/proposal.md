# Proposal

## Why

The compose editor offers lists, alignment, colors and links, but no way to insert a code block or a collapsible code block. Users who paste configuration, logs or snippets get plain formatted paragraphs with collapsed spaces, and cannot hide long code behind a disclosure. The reader also strips `details` and `summary`, so incoming collapsible sections lose their structure.

## What Changes

- Add two visible buttons to the main compose editor toolbar: «Блок кода» inserts a `pre`/`code` block and «Сворачиваемый блок кода» inserts a `details`/`summary` disclosure containing a `pre`/`code` block. Selected text becomes the code content; with a collapsed caret an empty block is inserted and the caret is placed inside it. A collapsible block gets a localized placeholder summary that is selected for immediate renaming.
- Preserve code whitespace and line breaks in both plain and HTML editing modes, skip code blocks during plain-text whitespace rewriting, and serialize collapsible blocks without `open` so the recipient receives them collapsed. Reopening a draft opens existing `details` sections in the editor so their content stays editable.
- Allow `details`, `summary` and the boolean `open` attribute in the shared sanitizer while keeping scripts, event handlers, forms and non-HTTP(S) links stripped, and render code blocks and collapsible sections in the script-free reader frame with wrapped monospace code and native disclosure controls.
- Add Russian/English strings, light/dark editor and reader styles, Node regression coverage and an Electron fixture for editing, serialization, the reader frame and both themes.

Explicitly out of scope: syntax highlighting, language detection or code formatting tools; executable code; changes to Exchange/OWA/EWS requests, send ordering, drafts payloads, attachments or updates; a separate compose renderer; Windows-specific native verification not runnable on macOS.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mail-compose`: adds requirements for inserting and serializing code blocks and collapsible code blocks from the editor.
- `mail-reading`: adds a requirement for rendering code blocks and collapsible sections safely in the reader frame.

## Impact

Affected code: `src/mail-editor.js`, `src/rich-content.js`, `src/meeting.css`, `src/i18n.js`, `test/mail-format.test.cjs`, `scripts/test-compose-code-ui.cjs`, `package.json`, `docs/USER-GUIDE.md`. Both macOS and Windows are affected because the editor, sanitizer, styles and tests are shared; the change is not platform-scoped. It changes only client-side renderer markup and CSS, does not alter OWA traffic, credentials, TLS, send ordering, retry policy or credential boundaries, and adds no dependencies. The new sanitizer allowlist entries cover inert disclosure elements only; the reader iframe keeps its sandbox, CSP and parent-only link handling.

Verification: `npm run check`, `npm test`, `npm run test:compose-code`, `npm run test:compose-paste`, `npm run test:compose-recipients`, `npm run test:reader-space`, `npm run test:contrast`, `openspec validate --all --strict`, plus visual verification in the Electron app or browser demo with fictional data. Tests use fictional demo data only; no sending or invitation flow runs against a real mailbox. Windows native verification cannot be run on macOS and will be reported as not run.

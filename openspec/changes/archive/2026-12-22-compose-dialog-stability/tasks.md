# Tasks

## 1. OpenSpec change

- [x] 1.1 Create `proposal.md`, `design.md`, `tasks.md` and the `mail-compose` delta spec under `openspec/changes/compose-dialog-stability/`; verify `openspec validate --all --strict` passes.

## 2. Opaque compose dialog styling

- [x] 2.1 Add the compose-specific opaque surface, unblurred backdrop and flat header override in `src/air.css` for inline and detached compose in both themes; verify computed styles in the real Electron renderer with fictional demo data (`npm run test:compose-stability`) and confirm the existing settings and non-compose dialog glass remains (`npm run test:air`).

## 3. Regression tests

- [x] 3.1 Add `scripts/test-compose-stability-ui.cjs` and the `test:compose-stability` script in `package.json`, covering inline compose, detached compose, scrolling `.compose-fields` down/up, clicking the signature preview iframe and footer, light/dark themes, reduced transparency and the preserved glass backdrop on plain dialogs; verify `npm run test:compose-stability` fails without the override and passes with it.
- [x] 3.2 Update `scripts/test-air-ui.cjs` and `scripts/test-reader-space-ui.cjs` compose glass assertions to expect the opaque compose surface without changing the parallel reader attachment checks; verify `npm run test:air` and `npm run test:reader-space`.

## 4. Cross-cutting verification

- [x] 4.1 Run `npm run check`, `npm test`, `npm run test:air`, `npm run test:reader-space`, `npm run test:compose-stability`, `npm run test:themes`, `npm run test:compose-paste`, `npm run test:compose-recovery`, `npm run test:compose-recipients` and `openspec validate --all --strict`; report Windows-only verification as not run on macOS and note any tests affected by parallel uncommitted work.

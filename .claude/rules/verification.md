---
paths:
  - "desktop/**"
  - "src/**"
  - "test/**"
  - "scripts/**"
  - "package.json"
  - ".github/workflows/**"
---

# Verification and tests

- Default verification: `npm run check`, `npm test`, plus the Electron script
  that covers the changed behavior and can run on this OS.
- After transport or authentication changes run `npm run test:connection`.
- After module platform changes run `npm run test:modules`.
- Tests use Node's built-in `node:test` in `test/*.test.cjs`. Add or update a
  focused regression test for every behavior change.
- Use fictional data and injected transports. Never run sending or invitation
  flows, or any test script, against a real Exchange mailbox. Never use a real
  account in fixtures, logs, snapshots or test names.
- When adding a new `src/*.js` or `desktop/*.cjs` file, also add it to the
  `check` script in `package.json`; `node --check` must pass for every source
  file.
- Keep `.github/workflows/checks.yml` and `package.json` scripts in sync when
  adding a required test step.
- Do not weaken, skip or delete a failing test to make a check pass; fix the
  cause or report the failure.

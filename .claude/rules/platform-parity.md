---
paths:
  - "desktop/**"
  - "src/**"
  - "assets/**"
  - "scripts/**"
  - "native/**"
  - "package.json"
---

# Platform parity and style

- Aster Mail supports macOS 13+ on Apple Silicon and Windows x64. Shared
  features, fixes and UI changes MUST apply to both platforms in the same
  change. If a change is platform-only, scope it behind an explicit platform
  check and state the limitation in the final report and, when relevant, in
  `README`.
- Keep the existing architecture: Electron main/preload are CommonJS `.cjs`;
  renderer code is plain browser JavaScript without a build step; no new
  dependencies or tooling without a concrete need (see `AGENTS.md`).
- Follow existing style: two-space indent, semicolons, camelCase, single quotes
  in JS where the file uses them.
- Keep the renderer free of Node APIs. Preload exposes only the explicit
  `window.aster` bridge; never expose raw `ipcRenderer` or remote modules.
- Preserve macOS 13 deployment targets, Windows NSIS installer behavior, and
  the Ed25519 update manifest verification. Never auto-quit or replace an
  unsigned app.
- Existing tests that must not regress on both platforms are in
  `.github/workflows/checks.yml`; keep them green on macOS and Windows.
- Preserve MIT attribution for adapted third-party code and the separate CC0
  sound license; do not import proprietary modules.

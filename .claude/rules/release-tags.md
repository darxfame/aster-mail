---
paths:
  - ".github/workflows/**"
  - ".github/RELEASE_NOTES.md"
  - "package.json"
  - "package-lock.json"
  - "src/updates-ui.js"
  - "docs/DISTRIBUTION.md"
  - "scripts/update-manifest.cjs"
---

# Release tags on main-branch pushes

- Every push to `main` or `master` MUST include a new version tag on the final
  commit being pushed. Use a patch bump by default unless the user asks for a
  different version.
- Docs-only exception: a fast-forward push to `main` or `master` may skip the
  version bump, release notes and tag when every commit since `origin/main`
  changes only root README files (`README.md`, `README.ru.md`, `README.<lang>.md`).
  Push the specific docs commit (for example `git push origin <sha>:main`), not
  the whole `dev` branch, and confirm the diff first. Any other file or a
  non-fast-forward push still needs the full release-tag workflow.
- Before pushing, check remote tags (`git ls-remote --tags origin`), bump
  `package.json`, `package-lock.json` and displayed fallback versions
  (`src/updates-ui.js`), and update `.github/RELEASE_NOTES.md`.
- Run the required checks, commit the version changes, create an annotated
  `v<version>` tag, then push the branch and that specific tag atomically
  (`git push --atomic origin main v<version>`). Verify both remote refs.
- Never reuse, move or overwrite an existing release tag.
- A request to push to `main` or `master` includes authorization for this
  version/tag workflow and the existing tag-triggered release build. Do not
  publish, merge or upload release assets without an explicit user request.
- Release notes are written in Russian and contain only changes in that release,
  necessary installation or update instructions, and one short joke about bugs
  as the last bullet of the "Изменения" section, before "Установка и обновление".
  Compose a different joke for every release. Omit introductions, roadmaps, test
  reports and internal implementation details.
- Keep `src/updates-ui.js` fallback version and `package-lock.json` versions in
  sync with `package.json`; the hook reports a mismatch after edits.
- Release workflow and signing material: keep the release-signing environment
  limited to `main`, preserve the Ed25519 manifest verification and macOS 13
  deployment targets. Never auto-quit or replace the unsigned app.

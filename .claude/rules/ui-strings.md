---
paths:
  - "src/**"
  - "desktop/**"
---

# UI strings and localization

- All user-facing UI strings live in `src/i18n.js` and are used through `tr()`.
  Do not add hardcoded Russian or English UI strings to renderer files.
- Keep new strings in every locale dictionary that `src/i18n.js` ships. If a
  locale is missing, fall back through `src/i18n.js`; never inline a Russian
  fallback in a component.
- Never translate mailbox names, contact names, folder names, message subjects
  or user data.
- Code, comments, identifiers and commit messages are in English.
- Russian is used in `.github/RELEASE_NOTES.md` and documentation for users;
  other docs follow the language already used in that file.
- When editing `src/i18n.js`, keep the dictionaries structurally aligned (same
  key sets per locale) and run `npm test` — `test/i18n.test.cjs` validates them.

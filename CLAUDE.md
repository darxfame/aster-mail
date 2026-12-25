# Claude Code project guide

Aster Mail is an Electron client for Exchange OWA/EWS on macOS 13+ (Apple Silicon)
and Windows x64.

Read and follow:

- `AGENTS.md` — product behavior contracts and verification rules.
- `docs/agent-goals.md` — branch lane, goal lifecycle and stop conditions.
- `openspec/config.yaml` and `openspec/specs/<capability>/spec.md` before planning
  or changing observable behavior.
- `.claude/rules/*.md` — path-scoped project rules.

Default verification commands:

- `npm run check`
- `npm test`
- `npm run test:connection` after transport or authentication changes;
- `npm run test:modules` after module platform changes;
- the Electron script that covers changed behavior and can run on this OS.

Use fictional data and injected transports. Never run sending or invitation
flows against a real Exchange mailbox.

Never read or commit local secret files (`.env*` except `.env.example`,
`account.enc`, `local-data.enc`, `login-hint.*`, `notifications.json`,
`*.p12`, `*.pfx`, `*.key`, `*.pem`, `ASTER-RELEASE-KEYS.md`). Git actions on
`dev` are unrestricted; on `main` or `master` ask the user before commit, push
and pull request actions. Release pushes to `main` follow the release-tag
workflow in `AGENTS.md`.

Hooks live in `scripts/claude-hooks/` and are registered in `.claude/settings.json`.

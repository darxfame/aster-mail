'use strict';

const { readHookInput, projectDir, runGit } = require('./lib.cjs');

const input = readHookInput();
const project = projectDir(input);
const branch = runGit(project, ['branch', '--show-current']);

const context = [
  'Aster Mail project rules: read AGENTS.md, docs/agent-goals.md, openspec/config.yaml and .claude/rules/*.md before changing behavior.',
  branch ? `Current branch: ${branch}. Git actions on dev are unrestricted; on main/master ask the user before commit, push and pull request actions.` : '',
  'Verification: npm run check; npm test; npm run test:connection after transport/auth changes; npm run test:modules after module platform changes; plus the Electron script covering the changed behavior that runs on this OS.',
  'Use fictional data and injected transports. Never run sending or invitation flows against a real Exchange mailbox. Never read or commit secret files (.env*, account.enc, local-data.enc, login-hint.*, notifications.json, *.p12, *.pfx, *.key, *.pem, ASTER-RELEASE-KEYS.md).',
  'Releases: a push to main/master requires bumped versions (package.json, package-lock.json, src/updates-ui.js fallback), Russian .github/RELEASE_NOTES.md ending with a distinct bug joke, a new annotated v<version> tag and an atomic push; never move an existing tag.',
  'UI strings live in src/i18n.js via tr(); never translate mailbox/contact/folder names. OpenSpec validation: OPENSPEC_TELEMETRY=0 openspec validate --all --strict.',
].filter(Boolean).join('\n');

process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'SessionStart',
    additionalContext: context,
  },
}));
process.exit(0);

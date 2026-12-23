'use strict';

const { readHookInput, projectDir, relPath, runGit } = require('./lib.cjs');

function emit(decision, reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

const input = readHookInput();
const tool = input.tool_name || '';
if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) process.exit(0);

const filePath = relPath(input, (input.tool_input || {}).file_path || '');
if (!filePath) process.exit(0);
if (filePath.startsWith('.claude/') || filePath.startsWith('scripts/claude-hooks/') || filePath === 'CLAUDE.md') {
  process.exit(0);
}

const codePath = /^(src|desktop|test|native|openspec)\//.test(filePath)
  || /^(scripts\/(?!claude-hooks\/).+)$/.test(filePath)
  || /^package(-lock)?\.json$/.test(filePath)
  || /^\.github\/workflows\//.test(filePath)
  || filePath === '.github/RELEASE_NOTES.md';
if (!codePath) process.exit(0);

const project = projectDir(input);
const branch = runGit(project, ['branch', '--show-current']);
if (!branch || branch === 'dev') process.exit(0);

if (branch === 'main' || branch === 'master') {
  emit(
    'ask',
    `You are editing ${filePath} on ${branch}. Agent goals work on dev; on ${branch} only explicitly requested release work (version bump, release notes, tag push) is expected. Confirm or switch to dev first (git switch dev) without dropping unrelated changes.`
  );
}
emit(
  'ask',
  `You are editing ${filePath} on branch ${branch}. Agent goals must run on dev: switch to dev (create from origin/main if missing, never dropping unrelated changes) before editing.`
);

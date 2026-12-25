'use strict';

const { readHookInput, isSecretPath, projectDir, runGit } = require('./lib.cjs');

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

function ask(reason) {
  emit('ask', reason);
}

function deny(reason) {
  emit('deny', reason);
}

const input = readHookInput();
if (input.tool_name !== 'Bash') process.exit(0);
const command = String((input.tool_input || {}).command || '');
if (!command.trim()) process.exit(0);
const project = projectDir(input);

// Heredoc bodies are data (commit messages, PR bodies, file contents), not commands.
function stripHeredocs(text) {
  const lines = text.split('\n');
  const kept = [];
  let delimiter = null;
  let stripTabs = false;
  for (const line of lines) {
    if (delimiter === null) {
      const match = line.match(/<<(-?)\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/);
      kept.push(line);
      if (match) {
        stripTabs = match[1] === '-';
        delimiter = match[2];
      }
      continue;
    }
    const candidate = stripTabs ? line.replace(/^\t+/, '') : line;
    if (candidate.trim() === delimiter) delimiter = null;
    // Drop the body line; the surrounding command (e.g. git commit) remains.
  }
  return kept.join('\n');
}

// Shell-like tokenizer that keeps quoted values (format strings, paths) together.
function tokenize(segment) {
  return (segment.match(/'[^']*'|"[^"]*"|\S+/g) || []).map((token) => {
    if (token.length >= 2 && ((token[0] === "'" && token[token.length - 1] === "'") || (token[0] === '"' && token[token.length - 1] === '"'))) {
      return token.slice(1, -1);
    }
    return token;
  });
}

// Git subcommands that only inspect repository state.
const READ_ONLY_GIT = new Set([
  'status', 'log', 'diff', 'diff-tree', 'diff-index', 'diff-files', 'show', 'show-branch', 'rev-parse',
  'rev-list', 'ls-files', 'ls-tree', 'ls-remote', 'cat-file', 'merge-base', 'merge-tree', 'describe',
  'name-rev', 'shortlog', 'blame', 'grep', 'cherry', 'check-ignore', 'check-attr', 'whatchanged',
  'count-objects', 'verify-commit', 'verify-tag', 'for-each-ref', 'show-ref', 'range-diff', 'patch-id',
  'var', 'fsck', 'version', 'help',
]);

const READ_ONLY_BRANCH_FLAGS = /^(?:-[arvl]{1,3}|-[vi]|--all|--remotes|--verbose|--show-current|--list|--no-color|--color(?:=\w+)?|--column(?:=\w+)?|--no-column|--sort=.+|--format=.+|--abbrev=\d+|--no-abbrev|--ignore-case|-i)$/;
const READ_ONLY_TAG_FLAGS = /^(?:-l|--list|-n\d*|--ignore-case|-i|--no-color|--color(?:=\w+)?|--column(?:=\w+)?|--no-column|--sort=.+|--format=.+)$/;
const VALUE_FLAGS = new Set(['--contains', '--no-contains', '--merged', '--no-merged', '--points-at']);
const READ_ONLY_UTILITIES = new Set(['head', 'tail', 'grep', 'rg', 'sort', 'uniq', 'cut', 'wc', 'cat', 'tr', 'nl', 'column', 'jq', 'echo', 'printf', 'true', 'basename', 'dirname']);
const READ_ONLY_GH_RELEASE = new Set(['view', 'list', 'verify', 'verify-asset']);

function isReadOnlyListArgs(args, flagPattern) {
  let hasList = args.includes('--list') || args.includes('-l');
  let positional = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const name = arg.split('=')[0];
    if (VALUE_FLAGS.has(name)) {
      if (!arg.includes('=')) index += 1;
      continue;
    }
    if (arg.startsWith('-')) {
      if (!flagPattern.test(arg)) return false;
      continue;
    }
    positional = true;
  }
  return !positional || hasList;
}

function isReadOnlyGitCommand(tokens) {
  if (tokens[0] !== 'git') return false;
  let index = 1;
  while (tokens[index] === '--no-pager' || tokens[index] === '-P') index += 1;
  const subcommand = tokens[index];
  if (!subcommand) return false;
  const args = tokens.slice(index + 1);
  // Reject options that write output to a file or execute external programs.
  if (args.some((arg) => arg.startsWith('--output') || arg === '--ext-diff')) return false;
  if (READ_ONLY_GIT.has(subcommand)) return true;
  if (subcommand === 'branch') return isReadOnlyListArgs(args, READ_ONLY_BRANCH_FLAGS);
  if (subcommand === 'tag') return isReadOnlyListArgs(args, READ_ONLY_TAG_FLAGS);
  if (subcommand === 'stash') return args.length > 0 && (args[0] === 'list' || args[0] === 'show');
  if (subcommand === 'reflog') return args.length === 0 || args[0] === 'show';
  if (subcommand === 'worktree') return args.length === 0 || args[0] === 'list';
  if (subcommand === 'remote') {
    if (args.length === 0) return true;
    if (args.every((arg) => arg === '-v' || arg === '--verbose')) return true;
    return args[0] === 'show' || args[0] === 'get-url';
  }
  if (subcommand === 'symbolic-ref') {
    if (args.some((arg) => arg === '-d' || arg === '--delete' || arg === '-m')) return false;
    return args.filter((arg) => !arg.startsWith('-')).length <= 1;
  }
  if (subcommand === 'config') {
    if (args.some((arg) => /^(?:--unset|--add$|--replace-all|--remove-section|--rename-section|--edit|-e$|--append)/.test(arg))) return false;
    if (args.some((arg) => arg === '--get' || arg === '--get-all' || arg === '--get-regexp' || arg === '--get-urlmatch' || arg === '-l' || arg === '--list')) return true;
    return args.filter((arg) => !arg.startsWith('-')).length === 1;
  }
  if (subcommand === 'fetch') {
    return !args.some((arg) => arg === '--prune' || arg === '-p' || arg === '--prune-tags');
  }
  return false;
}

function isReadOnlySegment(segment) {
  // No redirections, command substitution or background operators in auto-allowed segments.
  if (/[<>`]|\$\(|(^|\s)&(\s|$)/.test(segment)) return false;
  const tokens = tokenize(segment);
  if (!tokens.length) return false;
  if (tokens[0] === 'git') return isReadOnlyGitCommand(tokens);
  // Utilities are only read-only without file-writing options (e.g. sort -o).
  if (tokens.slice(1).some((arg) => arg === '-o' || arg.startsWith('--output'))) return false;
  if (tokens[0] === 'gh' && tokens[1] === 'release' && READ_ONLY_GH_RELEASE.has(tokens[2] || '')) return true;
  return READ_ONLY_UTILITIES.has(tokens[0]);
}

const shellOnly = stripHeredocs(command);
// Project rule: git actions on dev need no approval; on main/master only commit, push and PR ask.
const branch = runGit(project, ['branch', '--show-current']);
const onMain = branch === 'main' || branch === 'master';

const segments = shellOnly.replace(/(?:\s*2>(?:\/dev\/null|&1)|\s*>>?\s*\/dev\/null)/g, '').split(/&&|\|\||;|\n|\|/);
const meaningful = segments.map((raw) => raw.trim()).filter(Boolean);
if (meaningful.length && meaningful.every(isReadOnlySegment) && meaningful.some((segment) => /^git\b/.test(tokenize(segment)[0] || ''))) {
  emit('allow', 'Read-only git command: it only inspects repository state and changes no data.');
}

for (const raw of segments) {
  const segment = raw.trim();
  if (!segment) continue;

  if (/\bgit\b/.test(segment) && /\bpush\b/.test(segment)) {
    const tokens = segment.split(/\s+/);
    const pushIndex = tokens.findIndex((t) => t === 'push' || t === 'push"');
    if (pushIndex === -1) continue;
    const refArgs = tokens.slice(pushIndex + 1).filter((t) => !t.startsWith('-'));
    const targetsMain = refArgs.some((t) => /(^|\/|:)(main|master)$/.test(t));
    if (onMain || targetsMain) {
      ask('Push to main/master. Confirm the target ref and that the user asked for this push; release pushes follow the release-tag workflow in AGENTS.md.');
    }
    continue;
  }

  if (onMain && /\bgit\b[^&;|\n]*\bcommit(?:\s|$)/.test(segment)) {
    ask('Commit on main/master. Confirm the user asked to commit on this branch.');
    continue;
  }

  if (onMain && /\bgh\s+pr\s+(?:create|merge|close|reopen|edit|comment|review|ready)\b/.test(segment)) {
    ask('Pull request action on main/master. Confirm the user asked for this PR action.');
    continue;
  }

  if (/\bgh\s+release\b/.test(segment)) {
    const tokens = tokenize(segment);
    const releaseIndex = tokens.indexOf('release');
    if (!READ_ONLY_GH_RELEASE.has(tokens[releaseIndex + 1] || '')) {
      ask('GitHub release actions publish or modify release artifacts. Confirm the user explicitly requested this.');
    }
  }

  if (/\b(npm\s+run\s+(dist:\S+|pack:\S+|setup:mac-signing)|npx?\s+electron-builder|electron-builder\b)/.test(segment)) {
    ask('Building or signing release artifacts needs explicit confirmation (signing material and release output are sensitive).');
  }

  if (/\b(npm\s+start|npm\s+run\s+dev)\b/.test(segment) || /(^|\s)(\.\/)?electron\s+\.(\s|$)/.test(segment)) {
    ask('Launching the app with the local profile may connect to a real Exchange mailbox. Confirm this is safe; use npm run preview with fixtures for UI checks, and never send or create invitations against real mail.');
  }

  if (/\b(npm\s+run\s+xerj|node\s+scripts\/xerj\.cjs)\b/.test(segment) && !/--(help|version)\b/.test(segment)) {
    ask('Xerj is opt-in and requires explicit user approval for each operation, purpose and corpus. Confirm the user approved this exact run; never use --approved without consent.');
  }

  const addMatch = segment.match(/\bgit\s+add\b(.*)$/);
  if (addMatch) {
    const tokens = addMatch[1].split(/\s+/).filter((t) => t && !t.startsWith('-'));
    for (const token of tokens) {
      const base = token.replace(/^["']|["']$/g, '').split('/').pop();
      if (base && isSecretPath(base)) {
        deny(`Refusing to stage "${base}": local secret files must never be committed or staged.`);
      }
    }
  }

  if (/\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(\/|\/\*|~|\$HOME|\.\.)(\s|$)/.test(segment)) {
    ask('Recursive delete outside the project or at a broad root is destructive. Confirm the exact target.');
  }
}

process.exit(0);

'use strict';

const { readHookInput, isSecretPath } = require('./lib.cjs');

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

// Never force-push anything.
if (/\bgit\b[^&;|\n]*\bpush\b[^&;|\n]*(\s--force(-with-lease)?\b|\s-f\b|\s-[A-Za-z]*f[A-Za-z]*\b)/.test(command)) {
  deny('Force-push is forbidden in this repository. Push dev as a fast-forward only; release pushes to main use --atomic with a new tag.');
}

// Never move, overwrite or delete release tags.
if (/\bgit\s+tag\b/.test(command) && /\s(-f|--force|-d|--delete)\b/.test(command)) {
  deny('Release tags are immutable: never reuse, move, overwrite or delete a v<version> tag.');
}

const segments = command.split(/&&|\|\||;|\n/);
for (const raw of segments) {
  const segment = raw.trim();
  if (!segment) continue;

  if (/\bgit\b/.test(segment) && /\bpush\b/.test(segment)) {
    const tokens = segment.split(/\s+/);
    const pushIndex = tokens.findIndex((t) => t === 'push' || t === 'push"');
    if (pushIndex === -1) continue;
    const args = tokens.slice(pushIndex + 1);
    const hasAtomic = args.includes('--atomic');
    const hasVersionTag = args.some((t) => /^v\d+\.\d+\.\d+$/.test(t) || /^refs\/tags\/v\d+\.\d+\.\d+$/.test(t));
    const pushesTags = args.some((t) => t === '--tags' || t === '--follow-tags' || /^refs\/tags\//.test(t) || /^v\d+\.\d+\.\d+$/.test(t));
    const refArgs = args.filter((t) => !t.startsWith('-'));
    const pushesMain = refArgs.some((t) => /(^|\/|:)(main|master)$/.test(t));
    if (pushesMain) {
      if (!hasAtomic || !hasVersionTag) {
        deny(
          'Pushing main/master requires the release-tag workflow: bump package.json/package-lock.json/src/updates-ui.js, update .github/RELEASE_NOTES.md, run checks, commit, create an annotated v<version> tag on the final commit, then push atomically: git push --atomic origin main v<version>. Never reuse an existing tag.'
        );
      }
      ask(
        'Release push to main/master. Confirm the version bump, release notes (Russian, ending with a joke bullet), annotated v<version> tag on HEAD and a tag name that does not exist remotely before pushing.'
      );
    }
    if (pushesTags) {
      ask('Pushing tags creates or publishes a release build. Confirm this is explicitly requested and tags are new and immutable.');
    }
    if (args.some((t) => t === '--delete' || t === '--prune' || t.startsWith(':'))) {
      ask('Deleting remote branches/tags is sensitive. Confirm the exact ref and that the user asked for it.');
    }
    continue;
  }

  if (/\bgit\s+tag\b/.test(segment)) {
    const listOnly = /^git\s+tag(\s+(-l|--list|-n\d*|--contains|--points-at|--merged|--no-merged|--sort=\S+))*\s*$/.test(segment);
    if (!listOnly) {
      ask('Creating a tag is part of the release workflow and needs explicit user authorization. Confirm the tag is a new annotated v<version> on the final commit.');
    }
    continue;
  }

  if (/\bgh\s+release\b/.test(segment)) {
    ask('GitHub release actions publish or modify release artifacts. Confirm the user explicitly requested this.');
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

  if (/\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|branch\s+-D|checkout\s+--\s+\.|checkout\s+\.|restore\s+\.)/.test(segment)) {
    ask('This command discards work. Confirm it will not drop unrelated dirty or untracked changes.');
  }

  if (/\bgit\s+add\s+(-A|--all|\.|\.\/)(\s|$)/.test(segment) || /\bgit\s+commit\b[^&;|\n]*\s(-a|-am|-am\s|-a\s)/.test(segment)) {
    ask('Stage only the files this goal changed — never unrelated dirty or untracked files. Confirm the staged set before committing.');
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

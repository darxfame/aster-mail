'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const hooks = path.join(root, 'scripts', 'claude-hooks');

function run(script, payload, dir = root) {
  const res = spawnSync(process.execPath, [path.join(hooks, script)], {
    cwd: dir,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  });
  return { code: res.status, out: `${res.stdout || ''}${res.stderr || ''}`.trim() };
}

const b = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const cases = [
  ['secret-guard', 'Read .env blocked', 'secret-guard.cjs', { tool_name: 'Read', tool_input: { file_path: '.env' } }, 2, 'Blocked'],
  ['secret-guard', 'Read .env.example allowed', 'secret-guard.cjs', { tool_name: 'Read', tool_input: { file_path: '.env.example' } }, 0, ''],
  ['secret-guard', 'Read account.enc blocked', 'secret-guard.cjs', { tool_name: 'Read', tool_input: { file_path: 'desktop/account.enc' } }, 2, 'Blocked'],
  ['secret-guard', 'Read src/app.js allowed', 'secret-guard.cjs', { tool_name: 'Read', tool_input: { file_path: 'src/app.js' } }, 0, ''],
  ['secret-guard', 'Read key blocked', 'secret-guard.cjs', { tool_name: 'Bash', tool_input: { command: 'cat ~/.config/foo.pem' } }, 2, 'Blocked'],
  ['secret-guard', 'git status allowed', 'secret-guard.cjs', b('git status'), 0, ''],
  ['bash-guard', 'git add secret denied', 'bash-guard.cjs', b('git add .env.local'), 0, 'Refusing to stage'],
  ['bash-guard', 'dev git actions unrestricted', 'bash-guard.cjs', b('git add -A && git commit -am "x" && git push --force origin dev && git tag -a v0.2.86 -m release && git tag -d v0.2.86 && git reset --hard && git branch -D old'), 0, ''],
  ['bash-guard', 'push main asks from dev', 'bash-guard.cjs', b('git push origin main'), 0, '"ask"'],
  ['bash-guard', 'push main atomic tag asks from dev', 'bash-guard.cjs', b('git push --atomic origin main v0.2.86'), 0, '"ask"'],
  ['bash-guard', 'push dev allowed', 'bash-guard.cjs', b('git push origin dev'), 0, ''],
  ['bash-guard', 'tag list allowed', 'bash-guard.cjs', b('git tag -l'), 0, '"allow"'],
  ['bash-guard', 'read-only git operations allowed', 'bash-guard.cjs', b('git fetch origin --prune=false && git branch -r --merged main && git log --oneline -5 | head -8'), 0, '"allow"'],
  ['bash-guard', 'read-only git status and remote allowed', 'bash-guard.cjs', b('git status --short --branch; git remote -v && git ls-tree -r HEAD --name-only | wc -l'), 0, '"allow"'],
  ['bash-guard', 'read-only git tag sort allowed', 'bash-guard.cjs', b('git tag --sort=-creatordate | head -8'), 0, '"allow"'],
  ['bash-guard', 'read-only git does not allow redirect', 'bash-guard.cjs', b('git log > out.txt'), 0, ''],
  ['bash-guard', 'read-only git does not allow output file', 'bash-guard.cjs', b('git diff --output=patch.diff'), 0, ''],
  ['bash-guard', 'read-only git does not allow config set', 'bash-guard.cjs', b('git config user.name "Test User"'), 0, ''],
  ['bash-guard', 'fetch prune asks nothing but no allow', 'bash-guard.cjs', b('git fetch --prune'), 0, ''],
  ['bash-guard', 'git stash without list is not auto-allowed', 'bash-guard.cjs', b('git stash'), 0, ''],
  ['bash-guard', 'git stash list allowed', 'bash-guard.cjs', b('git stash list'), 0, '"allow"'],
  ['bash-guard', 'sort with output file not auto-allowed', 'bash-guard.cjs', b('git log --oneline | sort -o x.txt'), 0, ''],
  ['bash-guard', 'npm start asks', 'bash-guard.cjs', b('npm start'), 0, '"ask"'],
  ['bash-guard', 'npm run check allowed', 'bash-guard.cjs', b('npm run check'), 0, ''],
  ['bash-guard', 'npm test allowed', 'bash-guard.cjs', b('npm test'), 0, ''],
  ['bash-guard', 'xerj asks', 'bash-guard.cjs', b('npm run xerj -- search --approved'), 0, '"ask"'],
  ['post-edit', 'i18n warns', 'post-edit.cjs', { tool_name: 'Edit', tool_input: { file_path: 'src/app.js', new_string: 'el.textContent = "Привет мир";' } }, 0, 'hardcoded Cyrillic'],
  ['post-edit', 'clean edit silent', 'post-edit.cjs', { tool_name: 'Edit', tool_input: { file_path: 'src/app.js', new_string: 'el.textContent = tr("hello");' } }, 0, ''],
  ['bash-guard', 'heredoc body ignored', 'bash-guard.cjs', b("gh pr create --body \"$(cat <<'EOF'\nNever run git push origin main without a tag.\nEOF\n)\""), 0, ''],
  ['bash-guard', 'secret-guard bare word allowed', 'secret-guard.cjs', b('git commit -m "Update release workflow and .env.example docs"'), 0, ''],
  ['session-start', 'context emitted', 'session-start.cjs', {}, 0, 'Git actions on dev are unrestricted'],
];

let failed = 0;
for (const [group, name, script, payload, wantCode, wantText] of cases) {
  const { code, out } = run(script, payload);
  const ok = code === wantCode && out.includes(wantText) && (wantText !== '' || out === '');
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${group}] ${name} (exit ${code})${ok ? '' : ` :: ${out.slice(0, 200)}`}`);
}

// Branch-aware git rule: on main/master ask only at commit, push and PR; on dev nothing asks.
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-branch-guard-'));
const git = (...args) => spawnSync('git', args, { cwd: fixture, encoding: 'utf8' });
git('init', '-q', '-b', 'main');
git('config', 'user.email', 'fixture@example.com');
git('config', 'user.name', 'Fixture');
git('config', 'commit.gpgsign', 'false');
fs.writeFileSync(path.join(fixture, 'README.md'), '# Fixture\n');
git('add', '.');
git('commit', '-q', '-m', 'base');
git('branch', 'dev');
const branchCases = [
  ['main commit asks', 'main', 'git commit -m "x"', '"ask"'],
  ['main commit -am asks', 'main', 'git commit -am "x"', '"ask"'],
  ['main push asks', 'main', 'git push origin main', '"ask"'],
  ['main force push asks', 'main', 'git push --force origin main', '"ask"'],
  ['main pr create asks', 'main', 'gh pr create --title x --body y', '"ask"'],
  ['main pr merge asks', 'main', 'gh pr merge 1 --merge', '"ask"'],
  ['main tag delete silent', 'main', 'git tag -d v0.2.86', ''],
  ['main add all silent', 'main', 'git add -A', ''],
  ['main branch delete silent', 'main', 'git branch -D old', ''],
  ['main secret add denied', 'main', 'git add .env.local', 'Refusing to stage'],
  ['dev commit silent', 'dev', 'git commit -m "x"', ''],
  ['dev push main asks', 'dev', 'git push origin main', '"ask"'],
  ['dev force push silent', 'dev', 'git push --force origin dev', ''],
  ['dev tag delete silent', 'dev', 'git tag -d v0.2.86', ''],
  ['dev pr create silent', 'dev', 'gh pr create --title x --body y', ''],
];
for (const [name, branch, command, wantText] of branchCases) {
  git('checkout', '-q', branch);
  const { code, out } = run('bash-guard.cjs', b(command), fixture);
  const ok = code === 0 && out.includes(wantText) && (wantText !== '' || out === '');
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} [bash-guard] ${name} (exit ${code})${ok ? '' : ` :: ${out.slice(0, 200)}`}`);
}
fs.rmSync(fixture, { recursive: true, force: true });

// Post-edit syntax failure path with a real temporary bad file.
const badPath = path.join(root, '.claude', '__bad_syntax__.cjs');
fs.writeFileSync(badPath, 'const x = ;\n');
try {
  const res = run('post-edit.cjs', { tool_name: 'Write', tool_input: { file_path: '.claude/__bad_syntax__.cjs' } });
  const ok = res.code === 2 && res.out.includes('Syntax check failed');
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} [post-edit] bad js blocks (exit ${res.code})`);
} finally {
  fs.unlinkSync(badPath);
}

// Clean hook state so the Stop hook does not count this self-test as a source edit.
const crypto = require('node:crypto');
const hash = crypto.createHash('sha1').update(root).digest('hex').slice(0, 12);
for (const p of [path.join(os.tmpdir(), 'aster-mail-claude-hooks', `${hash}.json`)]) {
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

console.log(failed ? `\n${failed} failed` : '\nall hook self-tests passed');
process.exit(failed ? 1 : 0);

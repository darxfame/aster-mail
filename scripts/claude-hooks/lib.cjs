'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const SECRET_BASENAMES = [
  /^\.env($|\.(?!example$))/,
  /^account\.enc$/,
  /^local-data\.enc$/,
  /^login-hint\./,
  /^notifications\.json$/,
  /\.(p12|pfx|key|pem|mobileprovision)$/i,
  /^ASTER-RELEASE-KEYS\.md$/i,
];

const SECRET_DIRS = [
  /(^|\/)\.tmp(\/|$)/,
  /(^|\/)release(\/|$)/,
  /(^|\/)\.claude-hook-state(\/|$)/,
];

// Paths always outside the secret list, even if a parent folder matches.
const SECRET_ALLOWLIST = [/^\.env\.example$/];

function readHookInput() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    if (!raw.trim()) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function projectDir(input) {
  return process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
}

function relPath(input, filePath) {
  if (!filePath) return '';
  const root = projectDir(input);
  const abs = path.isAbsolute(filePath) ? filePath : path.resolve(root, filePath);
  return path.relative(root, abs).split(path.sep).join('/');
}

function isSecretPath(p) {
  if (!p) return false;
  const norm = p.split(path.sep).join('/');
  const base = path.posix.basename(norm);
  if (SECRET_ALLOWLIST.some((re) => re.test(norm) || re.test(base))) return false;
  if (SECRET_BASENAMES.some((re) => re.test(base))) return true;
  return SECRET_DIRS.some((re) => re.test(norm));
}

function block(message) {
  process.stderr.write(message.endsWith('\n') ? message : `${message}\n`);
  process.exit(2);
}

function allow(message) {
  if (message) process.stdout.write(`${message}\n`);
  process.exit(0);
}

function stateFile(project) {
  const hash = crypto.createHash('sha1').update(project).digest('hex').slice(0, 12);
  const dir = path.join(os.tmpdir(), 'aster-mail-claude-hooks');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${hash}.json`);
}

function readState(project) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(project), 'utf8'));
  } catch {
    return {};
  }
}

function writeState(project, state) {
  try {
    fs.writeFileSync(stateFile(project), JSON.stringify(state));
  } catch {
    // State is advisory; never fail a hook write.
  }
}

function runGit(project, args) {
  const { spawnSync } = require('node:child_process');
  const res = spawnSync('git', args, { cwd: project, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : '';
}

module.exports = {
  SECRET_BASENAMES,
  readHookInput,
  projectDir,
  relPath,
  isSecretPath,
  block,
  allow,
  readState,
  writeState,
  runGit,
};

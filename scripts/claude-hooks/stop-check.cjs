'use strict';

const { spawnSync } = require('node:child_process');
const { readHookInput, projectDir, readState } = require('./lib.cjs');

const input = readHookInput();
if (input.stop_hook_active) process.exit(0);

const project = projectDir(input);
const state = readState(project);
if (!state.lastEdit) process.exit(0);
// Only enforce recently touched work (state file outlives sessions in tmpdir).
if (Date.now() - state.lastEdit > 6 * 60 * 60 * 1000) process.exit(0);

const status = spawnSync('git', ['status', '--porcelain', '--', 'src', 'desktop', 'test', 'scripts', 'package.json', 'openspec'], {
  cwd: project,
  encoding: 'utf8',
});
if (status.status !== 0) process.exit(0);
const changed = status.stdout.split('\n').filter((line) => line.trim() && !line.includes('scripts/claude-hooks/'));
if (!changed.length) process.exit(0);

const missing = [];
if (!state.lastCheck || state.lastCheck < state.lastEdit) missing.push('npm run check');
if (!state.lastTest || state.lastTest < state.lastEdit) missing.push('npm test');
if (!missing.length) process.exit(0);

const reason =
  `Changed files (${state.lastEditFile || 'working tree'}) were edited after the last successful verification. ` +
  `Run ${missing.join(' and ')} before finishing, name any Electron scripts covering the change, and report failures honestly. ` +
  'If a command genuinely does not apply to this edit, say why; otherwise run it and stop again.';

process.stdout.write(JSON.stringify({ decision: 'block', reason }));
process.exit(0);

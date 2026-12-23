'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readHookInput, projectDir, relPath, isSecretPath, readState, writeState } = require('./lib.cjs');

const input = readHookInput();
const tool = input.tool_name || '';
if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) process.exit(0);

const project = projectDir(input);
const abs = (input.tool_input || {}).file_path || '';
const rel = relPath(input, abs);
if (!rel || rel.startsWith('..')) process.exit(0);
if (isSecretPath(rel)) process.exit(0);

const warnings = [];

// Track the last edit time for code paths so the Stop hook can ask for checks.
if (/^(src|desktop|test|scripts)\//.test(rel) || /^package(-lock)?\.json$/.test(rel) || rel.startsWith('openspec/')) {
  if (!rel.startsWith('scripts/claude-hooks/')) {
    const state = readState(project);
    state.lastEdit = Date.now();
    state.lastEditFile = rel;
    writeState(project, state);
  }
}

// Syntax check every touched JS file.
if (/\.(c|m)?js$/.test(rel)) {
  const target = path.isAbsolute(abs) ? abs : path.join(project, abs);
  if (fs.existsSync(target)) {
    const result = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8', timeout: 15000 });
    if (result.status !== 0) {
      const detail = `${result.stderr || result.stdout || ''}`.trim().split('\n').slice(0, 15).join('\n');
      process.stderr.write(`Syntax check failed for ${rel}:\n${detail}\n`);
      process.exit(2);
    }
  }
}

// Validate OpenSpec after spec/config changes.
if (rel.startsWith('openspec/')) {
  const candidates = [
    process.env.OPENSPEC_BIN,
    path.join(process.env.HOME || '', '.local/bin/openspec'),
    'openspec',
  ].filter(Boolean);
  let ran = false;
  for (const bin of candidates) {
    const result = spawnSync(bin, ['validate', '--all', '--strict'], {
      cwd: project,
      encoding: 'utf8',
      timeout: 30000,
      env: { ...process.env, OPENSPEC_TELEMETRY: '0' },
    });
    if (result.error) continue;
    ran = true;
    if (result.status !== 0) {
      const detail = `${result.stdout || ''}\n${result.stderr || ''}`.trim().split('\n').slice(-20).join('\n');
      process.stderr.write(`OpenSpec validation failed after editing ${rel}:\n${detail}\n`);
      process.exit(2);
    }
    break;
  }
  if (!ran) warnings.push('OpenSpec CLI not found; run OPENSPEC_TELEMETRY=0 openspec validate --all --strict manually.');
}

// Conservative i18n warning: Cyrillic text added outside tr() in renderer files.
if (rel.startsWith('src/') && rel.endsWith('.js') && rel !== 'src/i18n.js' && rel !== 'src/demo.js') {
  const ti = input.tool_input || {};
  let added = '';
  if (typeof ti.new_string === 'string') added += `${ti.new_string}\n`;
  if (typeof ti.content === 'string') added += `${ti.content}\n`;
  if (Array.isArray(ti.edits)) {
    for (const edit of ti.edits) if (typeof edit.new_string === 'string') added += `${edit.new_string}\n`;
  }
  const hits = [];
  for (const line of added.split('\n')) {
    if (!/[Ѐ-ӿ]/.test(line)) continue;
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
    if (/\btr\s*\(/.test(line)) continue;
    if (/data:|demo|sample|fixture|example/i.test(line)) continue;
    hits.push(line.trim().slice(0, 120));
  }
  if (hits.length) {
    warnings.push(
      `Possible hardcoded Cyrillic UI strings in ${rel} (use src/i18n.js + tr() for UI text; ignore if this is fictional demo data):\n  ` +
      hits.slice(0, 5).join('\n  ')
    );
  }
}

// Version and release-note consistency warnings.
if (['package.json', 'package-lock.json', '.github/RELEASE_NOTES.md', 'src/updates-ui.js'].includes(rel)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
    const version = pkg.version;
    const lock = JSON.parse(fs.readFileSync(path.join(project, 'package-lock.json'), 'utf8'));
    if (lock.version !== version) warnings.push(`package-lock.json version (${lock.version}) != package.json (${version}).`);
    const rootPkg = lock.packages && lock.packages[''];
    if (rootPkg && rootPkg.version !== version) warnings.push(`package-lock.json packages[""].version (${rootPkg.version}) != package.json (${version}).`);
    const ui = fs.readFileSync(path.join(project, 'src/updates-ui.js'), 'utf8');
    const m = ui.match(/installed:\s*'([^']+)'/);
    if (m && m[1] !== version) warnings.push(`src/updates-ui.js installed fallback (${m[1]}) != package.json (${version}).`);
    if (rel === '.github/RELEASE_NOTES.md') {
      const notes = fs.readFileSync(path.join(project, '.github/RELEASE_NOTES.md'), 'utf8');
      if (!/##\s+Изменения/.test(notes)) warnings.push('RELEASE_NOTES.md lacks a "## Изменения" section.');
      if (!/##\s+Установка и обновление/.test(notes)) warnings.push('RELEASE_NOTES.md lacks a "## Установка и обновление" section.');
      if (!notes.includes(`Aster-Mail-${version}-mac-arm64.dmg`)) warnings.push(`RELEASE_NOTES.md does not mention Aster-Mail-${version}-mac-arm64.dmg.`);
      if (!notes.includes(`Aster-Mail-${version}-windows-x64.exe`)) warnings.push(`RELEASE_NOTES.md does not mention Aster-Mail-${version}-windows-x64.exe.`);
      if (!/баг/i.test(notes)) warnings.push('RELEASE_NOTES.md should end the changes list with one short, distinct bug joke.');
    }
    if (warnings.length && rel !== '.github/RELEASE_NOTES.md') {
      warnings.push('Keep package.json, package-lock.json, src/updates-ui.js fallback and .github/RELEASE_NOTES.md in sync for a release.');
    }
  } catch (err) {
    warnings.push(`Could not verify version sync: ${err.message}`);
  }
}

if (warnings.length) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      additionalContext: warnings.join('\n'),
    },
  }));
}
process.exit(0);

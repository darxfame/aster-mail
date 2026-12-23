'use strict';

const { readHookInput, relPath, isSecretPath, block, allow } = require('./lib.cjs');

const READ_COMMAND = /\b(cat|bat|head|tail|less|more|sed|awk|grep|rg|strings|xxd|od|hexdump|base64|cp|mv|scp|rsync|tar|zip|gzip|curl|source|open|pbcopy|python3?|node|perl|ruby)\b|<\s*\S/;

function secretToken(command) {
  const tokens = command.split(/[\s"'`|;&<>()]+/).filter(Boolean);
  for (let token of tokens) {
    token = token.replace(/^[a-z]+:\/\//i, '');
    const base = token.split('/').pop();
    if (!base) continue;
    if (/^\.env\*$/.test(base)) return token;
    // A bare word such as "release" or ".tmp" is not a file reference.
    if (!token.includes('/') && !token.includes('.')) continue;
    if (isSecretPath(base)) return token;
    if (token.includes('/') && isSecretPath(token)) return token;
  }
  return '';
}

const input = readHookInput();
const tool = input.tool_name || '';
const toolInput = input.tool_input || {};

if (tool === 'Read' || tool === 'Edit' || tool === 'Write' || tool === 'MultiEdit' || tool === 'NotebookEdit') {
  const p = relPath(input, toolInput.file_path || '');
  if (isSecretPath(p)) {
    block(`Blocked: ${p} is a local secret file. Never read, edit or commit account, key, token or release-signing files.`);
  }
  allow();
}

if (tool === 'Grep' || tool === 'Glob') {
  const p = relPath(input, toolInput.path || '');
  if (p && isSecretPath(p)) {
    block(`Blocked: searching inside ${p} (secret file or directory) is not allowed.`);
  }
  allow();
}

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
  }
  return kept.join('\n');
}

if (tool === 'Bash') {
  const command = String(toolInput.command || '');
  const commandWithoutBodies = stripHeredocs(command);
  if (READ_COMMAND.test(commandWithoutBodies)) {
    const token = secretToken(commandWithoutBodies);
    if (token) {
      block(`Blocked: the command appears to read local secret file "${token}". Never read, print, copy or commit credentials, keys, account data or release-signing files.`);
    }
  }
  allow();
}

allow();

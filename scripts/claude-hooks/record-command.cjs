'use strict';

const { readHookInput, projectDir, readState, writeState } = require('./lib.cjs');

const input = readHookInput();
if (input.tool_name !== 'Bash') process.exit(0);
const command = String((input.tool_input || {}).command || '');

const isCheck = /\bnpm\s+run\s+check\b/.test(command);
const isTest = /\bnpm\s+test\b|\bnpm\s+run\s+test(:\S+)?\b|\bnode\s+--test\b/.test(command);
if (!isCheck && !isTest) process.exit(0);

// Do not record failed runs as verification.
const response = input.tool_response;
let text = '';
if (typeof response === 'string') text = response;
else if (response && typeof response === 'object') {
  text = `${response.stdout || ''}\n${response.stderr || ''}`;
  if (response.interrupted === true) process.exit(0);
}
if (/\bnpm (error|ERR!)\b|\bnot ok \d|\bexit code [1-9]|\bFAILED\b/.test(text)) process.exit(0);

const project = projectDir(input);
const state = readState(project);
const now = Date.now();
if (isCheck) state.lastCheck = now;
if (isTest) state.lastTest = now;
writeState(project, state);
process.exit(0);

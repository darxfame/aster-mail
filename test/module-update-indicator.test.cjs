const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/modules-ui.js'), 'utf8');

function load(overrides = {}) {
  const context = vm.createContext({ setInterval() {}, tr: value => `tr:${value}`, window: { aster: {} }, state: { account: { sessionId: 'one' } }, modalBusy: false, api: async () => { throw new Error('unexpected api call'); }, document: { querySelector: () => null }, ...overrides });
  vm.runInContext(source, context);
  return context;
}

function indicator(overrides = {}) {
  const classes = new Set(), button = { hidden: true, textContent: '', title: '', classList: { toggle(name, value) { value ? classes.add(name) : classes.delete(name); } } };
  const context = load({ document: { querySelector: selector => selector === '.statusbar [data-action="module-updates"]' ? button : null }, ...overrides });
  return { context, button, classes };
}

test('module updates list only newer compatible catalog packages for installed modules', () => {
  const context = load();
  vm.runInContext(`connectedModules = [{ id: 'fictional.module', name: 'Fictional meetings', version: '1.0.0' }, { id: 'fictional.other', name: 'Other', version: '2.0.0' }]`, context);
  const catalog = { modules: [
    { manifest: { id: 'fictional.module', name: 'Fictional meetings', version: '1.1.0' }, compatible: true },
    { manifest: { id: 'fictional.module', version: '1.0.0' } },
    { manifest: { id: 'fictional.other', name: 'Other', version: '1.9.9' } },
    { manifest: { id: 'fictional.missing', name: 'Missing', version: '9.0.0' } },
    { manifest: { id: 'fictional.other', name: 'Other', version: '3.0.0' }, compatible: false },
  ] };
  assert.deepEqual(JSON.parse(JSON.stringify(context.moduleUpdatesFor(catalog))), [{ id: 'fictional.module', name: 'Fictional meetings', version: '1.1.0' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(context.moduleUpdatesFor({ modules: [{ manifest: { id: 'fictional.other', version: '2.1.0' }, compatible: false }] }))), []);
  assert.deepEqual(JSON.parse(JSON.stringify(context.moduleUpdatesFor(undefined))), []);
  assert.deepEqual(JSON.parse(JSON.stringify(context.moduleUpdatesFor({}))), []);
});

test('module update indicator toggles statusbar button from available updates', () => {
  const { context, button, classes } = indicator();
  context.renderModuleUpdateIndicator();
  assert.equal(button.hidden, true); assert.equal(classes.has('update-available'), false); assert.equal(button.textContent, ''); assert.equal(button.title, '');
  vm.runInContext(`moduleUpdates = [{ id: 'fictional.module', name: 'Fictional meetings', version: '1.1.0' }]`, context);
  context.renderModuleUpdateIndicator();
  assert.equal(button.hidden, false); assert.equal(classes.has('update-available'), true);
  assert.equal(button.textContent, 'tr:Обновление модуля');
  assert.equal(button.title, 'tr:Доступно обновление: Fictional meetings 1.1.0');
  vm.runInContext(`moduleUpdates.push({ id: 'fictional.other', name: 'Other', version: '2.1.0' })`, context);
  context.renderModuleUpdateIndicator();
  assert.equal(button.textContent, 'tr:Обновление модуля · 2');
  assert.equal(button.title, 'tr:Доступно обновление: Fictional meetings 1.1.0, Other 2.1.0');
  assert.doesNotThrow(() => load().renderModuleUpdateIndicator());
});

test('background module update check runs once per account, ignores stale results and retries after failure', async () => {
  const { context, button, classes } = indicator();
  let calls = 0, fail = false, pending = null;
  context.api = async operation => { assert.equal(operation, 'moduleAuthorCatalog'); calls++; if (fail) throw new Error('Fictional offline catalog'); return pending || { modules: [{ manifest: { id: 'fictional.module', name: 'Fictional meetings', version: '1.1.0' } }] }; };
  await context.checkModuleUpdates();
  assert.equal(calls, 0);
  vm.runInContext(`connectedModules = [{ id: 'fictional.module', name: 'Fictional meetings', version: '1.0.0' }]`, context);
  await context.checkModuleUpdates(); await context.checkModuleUpdates();
  assert.equal(calls, 1); assert.equal(button.hidden, false); assert.equal(classes.has('update-available'), true);
  context.state.account = { sessionId: 'two' };
  await context.checkModuleUpdates();
  assert.equal(calls, 2);
  context.state.account = { sessionId: 'three' }; fail = true;
  await context.checkModuleUpdates();
  assert.equal(calls, 3); assert.equal(button.hidden, false);
  fail = false; await context.checkModuleUpdates();
  assert.equal(calls, 4);
  context.state.account = { sessionId: 'four' };
  pending = new Promise(resolve => { context.release = resolve; });
  const inflight = context.checkModuleUpdates();
  context.state.account = { sessionId: 'five' };
  context.release({ modules: [{ manifest: { id: 'fictional.module', name: 'Fictional meetings', version: '2.0.0' } }] });
  await inflight;
  assert.equal(button.title, 'tr:Доступно обновление: Fictional meetings 1.1.0');
});

test('module update button opens settings on the modules tab or reports an open dialog', async () => {
  const modal = { open: true }, tab = { focus() { this.focused = true; } }, toasts = [];
  let settingsOpens = 0, selected = null, hasForm = false;
  const context = load({
    toast: text => toasts.push(text),
    settingsModal: async () => { settingsOpens++; hasForm = true; },
    selectSettingsTab: value => { selected = value; },
    window: { aster: {} },
    document: { querySelector: selector => ({ '#modal': modal, '#settings-form': hasForm ? {} : null, '#settings-tab-modules': tab })[selector] || null },
  });
  await context.openModuleUpdates();
  assert.deepEqual(toasts, ['tr:Сначала завершите работу с открытым окном']); assert.equal(settingsOpens, 0);
  modal.open = false; context.modalBusy = true;
  await context.openModuleUpdates();
  assert.equal(settingsOpens, 0); assert.equal(toasts.length, 2);
  context.modalBusy = false;
  await context.openModuleUpdates();
  assert.equal(settingsOpens, 1); assert.equal(selected, tab); assert.equal(tab.focused, true);
  await context.openModuleUpdates();
  assert.equal(settingsOpens, 1);
});

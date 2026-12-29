const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const M = require('../desktop/modules.cjs');
const example = require('../examples/modules/sandbox-demo/module.json');
test('module API rejects unsupported contracts, paths, origins and privilege declarations', () => {
  assert.equal(M.manifest(example).type, 'hybrid');
  for (const change of [{ apiVersion: 2 }, { main: '../outside.js' }, { permissions: ['sendMail'] }, { networkOrigins: ['http://example.test'] }, { main: '/absolute.js' }, { nodeIntegration: true }, { id: '../escape' }, { views: [{ id: 'bad', title: 'Bad', file: '../bad.html', slot: 'panel' }] }, { views: [{ id: 'bad', title: 'Bad', file: 'panel.html', slot: 'unknown' }] }, { views: [{ id: 'bad', title: 'Bad', file: 'panel.html', slot: 'day', height: 99 }] }, { views: [{ id: 'bad', title: 'Bad', file: 'panel.html', slot: 'day', height: 501 }] }]) assert.throws(() => M.manifest({ ...example, ...change }));
  const day = M.manifest({ ...example, permissions: [...example.permissions, 'notifications'], views: [{ id: 'today', title: 'Today', file: 'panel.html', slot: 'day' }] });
  assert.equal(day.views[0].height, 220);
  assert.equal(M.manifest({ ...example, permissions: [...example.permissions, 'notifications'] }).permissions.includes('notifications'), true);
  assert.match(M.permissionSummary(['notifications'], null), /Системные уведомления/);
  assert.match(M.permissionSummary(['mail.draft'], null), /Черновик письма-напоминания/);
  for (const feature of ['day.views', 'workspace.views', 'notifications.show', 'network.basic-auth', 'network.origin-grants-any', 'mail.draft']) assert.ok(M.features.includes(feature));
  const workspace = M.manifest({ ...example, views: [{ id: 'work', title: 'Work', file: 'panel.html', slot: 'workspace' }] });
  assert.equal(workspace.views[0].height, 220);
  assert.equal(M.manifest({ ...example, permissions: [...example.permissions, 'mail.draft'] }).permissions.includes('mail.draft'), true);
  for (const optionalOrigins of [[{ domain: '*', includeSubdomains: true }], [{ domain: 'example.test', includeSubdomains: true }]]) assert.deepEqual(M.manifest({ ...example, permissions: [...example.permissions, 'network'], optionalOrigins }).optionalOrigins, optionalOrigins);
  for (const rule of [{ domain: '*', includeSubdomains: false }, { domain: '*.*', includeSubdomains: true }, { domain: '*.example.test', includeSubdomains: true }, { domain: '*', extra: true, includeSubdomains: true }]) assert.throws(() => M.manifest({ ...example, permissions: [...example.permissions, 'network'], optionalOrigins: [rule] }));
  assert.throws(() => M.manifest({ ...example, permissions: [...example.permissions, 'network'], optionalOrigins: [{ domain: '*', includeSubdomains: true }, { domain: '*', includeSubdomains: true }] }));
  assert.throws(() => M.recordDirectory('/test', { id: '../x', version: '1.0.0', digest: 'a'.repeat(64) }));
  assert.throws(() => M.bounded({ text: 'x'.repeat(65536) }));
});
test('installation snapshots self-contained resources, rejects symlinks and detects changed code', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-modules-unit-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const bundle = await M.readPackage(path.join(__dirname, '../examples/modules/sandbox-demo'));
  await M.installPackage(directory, bundle);
  const record = { id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest };
  const installed = M.recordDirectory(directory, record);
  assert.equal((await M.readPackage(installed)).digest, bundle.digest);
  await fs.appendFile(path.join(installed, 'main.js'), '\n// changed');
  assert.notEqual((await M.readPackage(installed)).digest, bundle.digest);
  await fs.unlink(path.join(installed, 'panel.css'));
  await fs.symlink(path.join(installed, 'main.js'), path.join(installed, 'panel.css'));
  await assert.rejects(M.readPackage(installed));
});
test('module network broker isolates credentials, refuses undeclared destinations and never retries writes', async () => {
  let options, request;
  const net = { request(value) { options = value; request = Object.assign(new EventEmitter(), { headers: {}, setHeader(key, value) { this.headers[key] = value; }, end() {}, abort() { this.aborted = true; } }); return request; } };
  const definition = { permissions: ['network'], networkOrigins: ['https://video.example.test'] }, isolatedSession = {};
  assert.throws(() => M.requestJSON(net, isolatedSession, definition, { url: 'https://elsewhere.example.test' }, new AbortController().signal));
  assert.throws(() => M.requestJSON(net, isolatedSession, definition, { url: 'http://video.example.test' }, new AbortController().signal));
  const pending = M.requestJSON(net, isolatedSession, definition, { url: 'https://video.example.test/room', method: 'POST', bearer: 'fictional' }, new AbortController().signal);
  assert.equal(options.session, isolatedSession); assert.equal(options.credentials, 'omit'); assert.equal(options.useSessionCookies, false);
  assert.equal(request.headers.Authorization, 'Bearer fictional');
  request.emit('close');
  const response = Object.assign(new EventEmitter(), { statusCode: 200 }); request.emit('response', response); response.emit('data', Buffer.from('{"ok":true}')); response.emit('end');
  assert.deepEqual(await pending, { ok: true });
  const redirected = M.requestJSON(net, isolatedSession, definition, { url: 'https://video.example.test/room', method: 'POST' }, new AbortController().signal);
  request.emit('redirect', 302, 'GET', 'https://elsewhere.example.test');
  await assert.rejects(redirected, /неизвестен/); assert.equal(request.aborted, true);
  const controller = new AbortController();
  const abandoned = M.requestJSON(net, isolatedSession, definition, { url: 'https://video.example.test/room' }, controller.signal); controller.abort();
  await assert.rejects(abandoned, /неизвестен/);
});
test('module network broker sends a Basic header only for valid credentials and never combines them with bearer or a session token', async () => {
  let options, request;
  const net = { request(value) { options = value; request = Object.assign(new EventEmitter(), { headers: {}, setHeader(key, value) { this.headers[key] = value; }, end() {}, abort() { this.aborted = true; } }); return request; } };
  const definition = { permissions: ['network'], networkOrigins: ['https://jira.example.test'] }, signal = new AbortController().signal;
  const pending = M.requestJSON(net, {}, definition, { url: 'https://jira.example.test/rest/api/3/myself', basic: { username: 'fictional@example.test', password: 'fictional-token' } }, signal);
  assert.equal(options.credentials, 'omit'); assert.equal(options.useSessionCookies, false);
  assert.equal(request.headers.Authorization, `Basic ${Buffer.from('fictional@example.test:fictional-token').toString('base64')}`);
  const response = Object.assign(new EventEmitter(), { statusCode: 200 }); request.emit('response', response); response.emit('data', Buffer.from('{"accountId":"one"}')); response.emit('end');
  assert.deepEqual(await pending, { accountId: 'one' });
  let calls = 0;
  const failingNet = { request() { calls++; assert.fail('Invalid credentials must not reach the network'); } };
  for (const basic of [null, {}, { username: 'a' }, { username: '', password: 'b' }, { username: 1, password: 'b' }, { username: 'a', password: 'b\nc' }, { username: 'a\rb', password: 'c' }, { username: 'a:b', password: 'c' }, { username: 'a', password: 'b', extra: 'c' }, { username: 'a'.repeat(4097), password: 'b' }, ['a', 'b'], 'a:b'])
    assert.throws(() => M.requestJSON(failingNet, {}, definition, { url: 'https://jira.example.test/rest/api/3/myself', basic }, signal));
  assert.throws(() => M.requestJSON(failingNet, {}, definition, { url: 'https://jira.example.test/rest/api/3/myself', bearer: 'fictional', basic: { username: 'a', password: 'b' } }, signal));
  assert.equal(calls, 0);
  let ended = 0, aborted = 0;
  const sessionNet = { request() { return Object.assign(new EventEmitter(), { headers: {}, setHeader() {}, end() { ended++; }, abort() { aborted++; } }); } };
  const sessionAuth = { ...definition, permissions: [...definition.permissions, 'auth.session'], authentication: { type: 'browser-token', origins: ['https://jira.example.test'], identityOrigins: [], capture: { storage: 'localStorage', key: 'login', tokenPath: ['token'], expiresAtPath: ['until'] }, authorization: { scheme: 'Bearer' } } };
  const reject = M.requestJSON(sessionNet, {}, sessionAuth, { url: 'https://jira.example.test/rest/api/3/myself', basic: { username: 'a', password: 'b' } }, signal, 'fictional-token');
  await assert.rejects(reject); assert.equal(ended, 0); assert.equal(aborted, 1);
});
test('module host routes ui.openExternal only with the ui permission', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const digest = 'd'.repeat(64), seen = [];
  const active = { sessionId: 'one', signal: new AbortController().signal, records: [{ id: 'denied', version: '1.0.0', digest, enabled: true, data: {} }, { id: 'allowed', version: '1.0.0', digest, enabled: true, data: {} }] };
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => active, sdk: async (entry, method, input, context) => { seen.push({ id: entry.id, method, input, context }); return true; } });
  for (const id of ['denied', 'allowed']) {
    const manifest = M.manifest({ ...example, id, permissions: id === 'allowed' ? example.permissions : example.permissions.filter(name => name !== 'ui') });
    const entry = { id, sessionId: 'one', retired: false, context: {}, calls: 0, bundle: { manifest, digest } };
    host.entries.set(id, entry);
    const sender = { mainFrame: {} }; host.senders.set(sender, { entry, role: 'view' });
    const event = { sender, senderFrame: sender.mainFrame };
    if (id === 'denied') await assert.rejects(host.receive(event, 'ui.openExternal', { url: 'https://jira.example.test/browse/FIC-1' }), error => error.code === 'permission-denied');
    else assert.equal(await host.receive(event, 'ui.openExternal', { url: 'https://jira.example.test/browse/FIC-1' }), true);
  }
  assert.equal(seen.length, 1);
});
test('module host routes notifications.show only with the notifications permission', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const digest = 'd'.repeat(64), seen = [];
  const active = { sessionId: 'one', signal: new AbortController().signal, records: [{ id: 'denied', version: '1.0.0', digest, enabled: true, data: {} }, { id: 'allowed', version: '1.0.0', digest, enabled: true, data: {} }] };
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => active, sdk: async (entry, method, input, context) => { seen.push({ id: entry.id, method, input, context }); return { shown: true }; } });
  for (const id of ['denied', 'allowed']) {
    const manifest = M.manifest({ ...example, id, permissions: id === 'allowed' ? [...example.permissions, 'notifications'] : example.permissions });
    const entry = { id, sessionId: 'one', retired: false, context: { draft: null, editorId: 'editor' }, calls: 0, bundle: { manifest, digest } };
    host.entries.set(id, entry);
    const sender = { mainFrame: {} }; host.senders.set(sender, { entry, role: 'view' });
    const event = { sender, senderFrame: sender.mainFrame };
    if (id === 'denied') await assert.rejects(host.receive(event, 'notifications.show', { title: 'Move ABC-1', body: 'Tomorrow' }), error => error.code === 'permission-denied');
    else assert.deepEqual(await host.receive(event, 'notifications.show', { title: 'Move ABC-1', body: 'Tomorrow' }), { shown: true });
  }
  assert.equal(seen.length, 1); assert.equal(seen[0].id, 'allowed'); assert.equal(seen[0].method, 'notifications.show'); assert.deepEqual(seen[0].input, { title: 'Move ABC-1', body: 'Tomorrow' });
});
test('module host routes mail.composeDraft only with the mail.draft permission', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const digest = 'd'.repeat(64), seen = [];
  const active = { sessionId: 'one', signal: new AbortController().signal, records: [{ id: 'denied', version: '1.0.0', digest, enabled: true, data: {} }, { id: 'allowed', version: '1.0.0', digest, enabled: true, data: {} }] };
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => active, sdk: async (entry, method, input, context) => { seen.push({ id: entry.id, method, input, context }); return true; } });
  for (const id of ['denied', 'allowed']) {
    const manifest = M.manifest({ ...example, id, permissions: id === 'allowed' ? [...example.permissions, 'mail.draft'] : example.permissions });
    const entry = { id, sessionId: 'one', retired: false, context: null, calls: 0, bundle: { manifest, digest } };
    host.entries.set(id, entry);
    const sender = { mainFrame: {} }; host.senders.set(sender, { entry, role: 'view' });
    const event = { sender, senderFrame: sender.mainFrame };
    const input = { to: 'teammate@example.test', subject: 'Overdue ABC-1', text: 'Please check ABC-1.' };
    if (id === 'denied') await assert.rejects(host.receive(event, 'mail.composeDraft', input), error => error.code === 'permission-denied');
    else assert.equal(await host.receive(event, 'mail.composeDraft', input), true);
  }
  assert.equal(seen.length, 1); assert.equal(seen[0].id, 'allowed'); assert.equal(seen[0].method, 'mail.composeDraft'); assert.deepEqual(seen[0].input, { to: 'teammate@example.test', subject: 'Overdue ABC-1', text: 'Please check ABC-1.' });
});
test('module notifications validate, deduplicate, rate-limit, stay private and navigate only for the current module session', async () => {
  const vm = require('node:vm'), source = await fs.readFile(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
  const shown = [], revealed = [];
  class FakeNotification { static isSupported() { return true; } constructor(options) { this.options = options; this.handlers = {}; shown.push(this); } on(event, handler) { this.handlers[event] = handler; } show() {} close() { this.handlers.close?.(); } }
  let hidden = false, now = 1000000, moduleSession = 'one';
  const context = vm.createContext({ tr: value => value, Notification: FakeNotification, privacyHidden: () => hidden, notificationSettings: { sounds: false }, activeNotifications: new Set(), client: { syncId: 'alice' }, reveal: navigation => revealed.push(navigation), lastPollError: '', process: { platform: 'linux' }, desktopAppearance: {}, iconPath: 'icon', moduleHost: { current: () => { if (moduleSession === 'retired') throw new Error('retired'); return { sessionId: moduleSession }; } }, now: () => now });
  context.Date = { now: () => context.now() };
  vm.runInContext(source.slice(source.indexOf('function notify('), source.indexOf('async function pollMailReminders(')), context);
  for (const input of [undefined, {}, { title: 'Move ABC-1' }, { body: 'Tomorrow' }, { title: '   ', body: 'Tomorrow' }, { title: 'Move ABC-1', body: '' }, { title: 'x'.repeat(121), body: 'Tomorrow' }, { title: 'Move ABC-1', body: 'y'.repeat(401) }, { title: 'Move\nABC-1', body: 'Tomorrow' }, { title: 'Move ABC-1', body: 'To\u0000morrow' }, { title: 1, body: 'Tomorrow' }])
    assert.throws(() => context.moduleAlert(input, 'one', 'jira'));
  assert.equal(shown.length, 0);
  assert.deepEqual({ ...context.moduleAlert({ title: 'Move ABC-1', body: 'Tomorrow' }, 'one', 'jira') }, { shown: true });
  assert.equal(shown.length, 1); assert.equal(shown[0].options.body, 'Tomorrow');
  assert.equal(shown[0].asterNavigation.dayModule, 'jira'); assert.equal(shown[0].asterNavigation.view, 'mail');
  now += 1000;
  assert.deepEqual({ ...context.moduleAlert({ title: 'Move ABC-1', body: 'Tomorrow' }, 'one', 'jira') }, { shown: false });
  assert.equal(shown.length, 1);
  shown[0].handlers.click(); assert.equal(revealed.length, 1); assert.equal(revealed[0].dayModule, 'jira');
  moduleSession = 'two'; shown[0].handlers.click(); assert.equal(revealed.length, 1, 'A stale module session does not navigate');
  moduleSession = 'retired'; shown[0].handlers.click(); assert.equal(revealed.length, 1, 'A retired module session does not navigate');
  moduleSession = 'one';
  hidden = true; assert.deepEqual({ ...context.moduleAlert({ title: 'Move ABC-2', body: 'Tomorrow' }, 'one', 'jira') }, { shown: false });
  assert.equal(context.activeNotifications.size, 1, 'Privacy hides module alerts without queueing them');
  hidden = false; assert.equal(shown.length, 1, 'A suppressed module notification is not replayed');
  for (let index = 0; index < 6; index++) context.moduleAlert({ title: `Move ${index}`, body: 'Tomorrow' }, 'one', 'jira');
  assert.equal(shown.length, 6);
  assert.deepEqual({ ...context.moduleAlert({ title: 'Move burst', body: 'Tomorrow' }, 'one', 'jira') }, { shown: false });
  assert.equal(shown.length, 6, 'Burst limit stops extra alerts');
  context.moduleAlert({ title: 'Move ABC-1', body: 'Tomorrow' }, 'two', 'jira');
  assert.equal(shown.length, 7, 'A new module session gets its own deduplication and burst window');
  context.forgetModuleAlerts('jira');
  assert.equal(context.activeNotifications.size, 0, 'Disabling a module closes its alerts');
  now += 1000;
  assert.deepEqual({ ...context.moduleAlert({ title: 'Move ABC-1', body: 'Tomorrow' }, 'two', 'jira') }, { shown: true });
  assert.equal(shown.length, 8);
  assert.match(source, /if \(method === 'notifications\.show'\) return moduleAlert\(input, entry\.sessionId, entry\.id\);/);
  assert.match(source, /if \(disabledId\) forgetModuleAlerts\(disabledId\);/);
  assert.match(source, /stopped: id => forgetModuleAlerts\(id\),/);
  assert.match(source, /forgetModuleAlerts\(\);\r?\n\s*const results = await Promise\.allSettled\(\[localStore\.clear\(\)/);
  assert.match(source, /for \(const n of activeNotifications\) n\.close\(\); activeNotifications\.clear\(\);\r?\n\s*moduleAlerts\.clear\(\);/);
});
test('module host rejects foreign frames, retired accounts and undeclared host methods', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const manifest = M.manifest(example), digest = 'a'.repeat(64);
  const ipcMain = { handle() {}, on() {} }, active = { sessionId: 'one', signal: new AbortController().signal, records: [{ id: manifest.id, version: manifest.version, digest, enabled: true }] };
  let current = active, sdkCalls = 0;
  const host = new ModuleHost({ electron: { ipcMain }, scope: () => current, sdk: () => { sdkCalls++; }, save: async () => {} });
  const sender = { mainFrame: {} }, entry = { id: manifest.id, sessionId: 'one', retired: false, calls: 0, bundle: { manifest, digest } };
  host.entries.set(entry.id, entry);
  host.senders.set(sender, { entry, role: 'view' });
  await assert.rejects(host.receive({ sender, senderFrame: {} }, 'storage.get', {}), /Untrusted/);
  await assert.rejects(host.receive({ sender, senderFrame: sender.mainFrame }, 'mail.send', {}), /разрешений/);
  await assert.rejects(host.receive({ sender, senderFrame: sender.mainFrame }, 'calendar.list', {}), /разрешений/);
  assert.equal(sdkCalls, 0);
  current = { ...active, sessionId: 'two' };
  await assert.rejects(host.receive({ sender, senderFrame: sender.mainFrame }, 'storage.get', {}), /Сессия/);
});
test('module event delivery cannot turn a successful Exchange write into an error or replay it', async () => {
  const vm = require('node:vm'), source = await fs.readFile(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
  for (const newline of ['\n', '\r\n']) {
    const checkout = source.replace(/\r?\n/g, newline);
    const start = checkout.search(/      let value;\r?\n      if \(operation === 'contentImages'\)/);
    const end = checkout.indexOf('    } catch (error) { return { ok: false, error: errorMessage(error, { operation, debug: debugErrors })', start);
    assert.ok(start >= 0 && end > start, 'The fixture must exercise the real operation handler');
    let writes = 0, polls = 0;
    const client = { createEvent: async () => { writes++; return { id: 'fictional-meeting' }; } };
    const context = vm.createContext({ tr: value => value, activeClient: client, client, operation: 'createEvent', data: {}, composeEntry: null, moduleHost: { publish() { throw new Error('Broken module'); } }, pollNotifications() { polls++; } });
    const result = await vm.runInContext(`(async () => {${checkout.slice(start, end)}})()`, context);
    assert.equal(result.ok, true); assert.equal(result.value.id, 'fictional-meeting'); assert.equal(writes, 1); assert.equal(polls, 1);
  }
});
test('event delivery excludes runtimes whose package is no longer the enabled version', () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const manifest = M.manifest({ ...example, permissions: ['events'] }), digest = 'a'.repeat(64);
  const record = { id: manifest.id, version: manifest.version, digest, enabled: true };
  const active = { sessionId: 'one', signal: new AbortController().signal, records: [record] };
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => active });
  const received = [], sender = { isDestroyed: () => false, send: (_channel, value) => received.push(value) };
  const entry = { id: manifest.id, sessionId: 'one', bundle: { manifest, digest } };
  host.entries.set(entry.id, entry);
  host.senders.set(sender, { entry, role: 'runtime' });
  host.publish('calendar.changed', { operation: 'createEvent' });
  record.digest = 'b'.repeat(64);
  host.publish('calendar.changed', { operation: 'updateEvent' });
  assert.deepEqual(received, [{ topic: 'calendar.changed', data: { operation: 'createEvent' } }]);
});
test('module preload bounds messages before IPC and never exposes generic IPC or host errors', async () => {
  const vm = require('node:vm'), listeners = {}, sent = [];
  let api;
  const context = vm.createContext({ window: {}, require: () => ({ contextBridge: { exposeInMainWorld(_name, value) { context.window.asterModuleTransport = value; } }, ipcRenderer: {
    on(name, callback) { listeners[name] = callback; }, removeListener() {},
    async invoke(...args) { sent.push(args); return { ok: false, error: 'Rejected', code: 'permission-denied' }; }, send(...args) { sent.push(args); },
  } }) });
  vm.runInContext(await fs.readFile(path.join(__dirname, '../desktop/module-preload.cjs'), 'utf8'), context);
  vm.runInContext(await fs.readFile(path.join(__dirname, '../src/module-bridge.js'), 'utf8'), context); api = context.window.asterModule;
  await assert.rejects(api.call('storage.set', { text: 'x'.repeat(70000) }), /too large/); assert.equal(sent.length, 0);
  await assert.rejects(api.call('calendar.list'), { code: 'permission-denied' }); assert.equal(sent.length, 1);
  assert.equal(api.invoke, undefined); assert.equal(api.send, undefined);
  api.onCommand(async () => ({ text: 'x'.repeat(70000) }));
  await listeners['aster-module-command']({}, { id: 'one', command: 'oversized' });
  assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), ['aster-module-reply', { id: 'one', error: true }]);
});
test('module draft suggestions ignore old accounts and editors, preserve existing content on cancel and never submit', async () => {
  const vm = require('node:vm'), source = await fs.readFile(path.join(__dirname, '../src/modules-ui.js'), 'utf8');
  const form = { dataset: { moduleEditor: 'editor-one' }, elements: { location: { value: 'Existing location' } } };
  let dirty = 0, confirm = false, opens = 0;
  const context = vm.createContext({ tr: value => value, connectedModules: [{ id: 'example', enabled: true }], state: { account: { sessionId: 'one' } },
    modalBusy: false, confirmDiscardChanges: () => true, eventModal() { opens++; }, confirm: () => confirm, document: { querySelector: () => form }, markModalDirty() { dirty++; } });
  vm.runInContext(source.slice(source.indexOf('function receiveModuleAction('), source.indexOf('async function syncModuleMounts(')), context);
  const data = { sessionId: 'one', id: 'example', method: 'meeting.patchDraft', editorId: 'editor-one', input: { location: 'New location' } };
  context.receiveModuleAction({ ...data, sessionId: 'old' }); context.receiveModuleAction({ ...data, editorId: 'old' }); context.receiveModuleAction(data);
  assert.equal(form.elements.location.value, 'Existing location'); assert.equal(dirty, 0);
  confirm = true; context.receiveModuleAction(data); assert.equal(form.elements.location.value, 'New location'); assert.equal(dirty, 1);
  context.modalBusy = true; context.receiveModuleAction({ ...data, method: 'meeting.openDraft' }); assert.equal(opens, 0);
  form.dataset.editing = 'true'; context.receiveModuleAction({ ...data, input: { location: 'Must not edit a saved event' } }); assert.equal(form.elements.location.value, 'New location');
});
test('module reminder drafts open the standard compose dialog only for the current module session and never send', async () => {
  const vm = require('node:vm'), source = await fs.readFile(path.join(__dirname, '../src/modules-ui.js'), 'utf8');
  const composed = [];
  let discard = true;
  const context = vm.createContext({ tr: value => value, connectedModules: [{ id: 'example', enabled: true }, { id: 'other', enabled: true }], state: { account: { sessionId: 'one' } },
    modalBusy: false, confirmDiscardChanges: () => discard, compose(...args) { composed.push(args); } });
  vm.runInContext(source.slice(source.indexOf('function receiveModuleAction('), source.indexOf('async function syncModuleMounts(')), context);
  const data = { sessionId: 'one', id: 'example', method: 'mail.composeDraft', input: { to: 'teammate@example.test', subject: 'Overdue ABC-1', text: 'Please check ABC-1.' } };
  context.receiveModuleAction({ ...data, sessionId: 'old' }); context.receiveModuleAction({ ...data, id: 'other', sessionId: 'two' }); context.receiveModuleAction({ ...data, id: 'missing' });
  assert.equal(composed.length, 0);
  context.modalBusy = true; context.receiveModuleAction(data); assert.equal(composed.length, 0);
  context.modalBusy = false; discard = false; context.receiveModuleAction(data); assert.equal(composed.length, 0);
  discard = true; context.receiveModuleAction(data);
  assert.deepEqual(JSON.parse(JSON.stringify(composed)), [['new', null, null, { recipients: { to: 'teammate@example.test', cc: '', bcc: '' }, subject: 'Overdue ABC-1', text: 'Please check ABC-1.' }]]);
});
test('detached composers never invoke module UI IPC in their background timer', async () => {
  const vm = require('node:vm'); let calls = 0;
  const context = vm.createContext({ setInterval() {}, isComposeWindow: true, state: { account: { sessionId: 'compose' } }, window: { aster: {} }, api: async () => { calls++; } });
  vm.runInContext(await fs.readFile(path.join(__dirname, '../src/modules-ui.js'), 'utf8'), context);
  await context.syncModuleMounts(); context.unmountModuleViews(); assert.equal(calls, 0);
});
test('a module enable overtaken by an account switch cannot stop a new account module or save settings', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const record = { id: 'example', version: '1.0.0', digest: 'a'.repeat(64), enabled: false, data: {} };
  let active = { sessionId: 'one', signal: new AbortController().signal, records: [record] }, stops = 0, saves = 0;
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => active, save: async () => { saves++; } });
  host.bundle = async () => { active = { ...active, sessionId: 'two' }; return {}; };
  host.stop = () => { stops++; };
  await assert.rejects(host.configure('example', true), /Сессия/); assert.equal(stops, 0); assert.equal(saves, 0); assert.equal(record.enabled, false);
});
test('module storage is namespaced and secrets never enter the catalog', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const record = id => ({ id, version: '1.0.0', digest: 'a'.repeat(64), enabled: true, data: { secret: `${id}-private-key` } });
  const active = { sessionId: 'one', signal: new AbortController().signal, records: [record('first'), record('second')] };
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => active, save: async value => { active.records = value; } });
  host.bundle = async record => ({ manifest: { ...example, id: record.id }, digest: record.digest });
  const sender = { mainFrame: {} }, entry = { id: 'first', sessionId: 'one', calls: 0, bundle: await host.bundle(active.records[0]) };
  host.entries.set(entry.id, entry);
  host.senders.set(sender, { entry, role: 'view' });
  const event = { sender, senderFrame: sender.mainFrame };
  assert.deepEqual(await host.receive(event, 'storage.get', {}), { secret: 'first-private-key' });
  await host.receive(event, 'storage.set', { id: 'second', data: 'attempted overwrite' });
  assert.equal(active.records[1].data.secret, 'second-private-key');
  assert.doesNotMatch(JSON.stringify(await host.catalog()), /private-key|attempted overwrite/);
});
test('a delayed renderer crash from an old module instance cannot stop its replacement', () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => null });
  const old = { id: 'example', retired: true }, replacement = { id: 'example' };
  const contents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, setWebRTCIPHandlingPolicy() {} });
  let stopped = 0; host.stop = () => { stopped++; };
  host.entries.set('example', replacement); host.protect(contents, old, 'runtime'); contents.emit('render-process-gone');
  assert.equal(stopped, 0); assert.equal(host.entries.get('example'), replacement);
});

test('prepared packages are reused without replacement on Windows and corrupted copies remain rejected', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-modules-reuse-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const bundle = await M.readPackage(path.join(__dirname, '../examples/modules/sandbox-demo'));
  await M.installPackage(directory, bundle);
  const installed = M.recordDirectory(directory, { id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest });
  // Windows returns EPERM when rename targets an existing package directory.
  const denied = Object.assign(new Error('Fictional Windows rename denial'), { code: 'EPERM' });
  const rename = t.mock.method(fs, 'rename', async () => { throw denied; });
  await M.installPackage(directory, bundle);
  assert.equal(rename.mock.callCount(), 0);
  assert.equal((await M.readPackage(installed)).digest, bundle.digest);
  await fs.appendFile(path.join(installed, 'main.js'), '\n// changed');
  await assert.rejects(M.installPackage(directory, bundle));
  assert.equal(rename.mock.callCount(), 0);
  await assert.rejects(M.installPackage(path.join(directory, 'new'), bundle), error => error === denied);
  t.mock.restoreAll();
  const concurrent = path.join(directory, 'concurrent');
  await Promise.all([M.installPackage(concurrent, bundle), M.installPackage(concurrent, bundle)]);
  assert.equal((await M.readPackage(M.recordDirectory(concurrent, { id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest }))).digest, bundle.digest);
});

test('module proxy setup waits for Chromium configuration and rejects direct or fallback routes', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => null });
  host.denyProxy = async () => 12345;
  for (const route of ['PROXY 127.0.0.1:12345', 'DIRECT', '', 'PROXY 127.0.0.1:12345; DIRECT']) {
    const calls = [];
    const isolated = {
      async setProxy(config) { assert.equal(config.mode, 'fixed_servers'); assert.equal(config.proxyBypassRules, '<-loopback>'); calls.push('set'); },
      async forceReloadProxyConfig() { calls.push('reload'); },
      async resolveProxy() { assert.deepEqual(calls, ['set', 'reload']); return route; }
    };
    if (route === 'PROXY 127.0.0.1:12345') await host.configureProxy(isolated);
    else await assert.rejects(host.configureProxy(isolated), /Module proxy policy unavailable/);
  }
});

test('an explicit module action may append a room link while preserving the existing agenda without a replacement prompt', async () => {
  const vm = require('node:vm'), source = await fs.readFile(path.join(__dirname, '../src/modules-ui.js'), 'utf8');
  const form = { dataset: { moduleEditor: 'editor' }, elements: { body: { value: 'Keep this agenda' }, location: { value: '' } } };
  let dirty = false;
  const context = vm.createContext({ tr: value => value, connectedModules: [{ id: 'example', enabled: true, sessionId: 'module-session' }], state: { account: null }, document: { querySelector: () => form }, confirm() { assert.fail('Appending the requested link does not replace the agenda'); }, markModalDirty() { dirty = true; } });
  vm.runInContext(source.slice(source.indexOf('function receiveModuleAction('), source.indexOf('async function syncModuleMounts(')), context);
  context.receiveModuleAction({ sessionId: 'module-session', id: 'example', method: 'meeting.patchDraft', editorId: 'editor', input: { body: 'Keep this agenda\n\nJoin: https://room.example.test/one', location: 'https://room.example.test/one' } });
  assert.equal(form.elements.location.value, 'https://room.example.test/one'); assert.equal(dirty, true);
  form.dataset.editing = 'true'; dirty = false;
  context.receiveModuleAction({ sessionId: 'module-session', id: 'example', method: 'meeting.patchDraft', editorId: 'editor', input: { location: 'https://room.example.test/two' } });
  assert.equal(dirty, false); assert.equal(form.elements.location.value, 'https://room.example.test/one');
});
test('module host reports concurrency overflow as rate-limit and distinguishes user gestures from command context', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const manifest = M.manifest({ ...example, permissions: [...example.permissions, 'network', 'auth.session', 'calendar.read'], networkOrigins: ['https://127.0.0.1', 'https://localhost'], authentication: { type: 'browser-token', origins: ['https://127.0.0.1'], identityOrigins: ['https://identity.example.test'], capture: { storage: 'localStorage', key: 'fictional', tokenPath: ['token'], expiresAtPath: ['until'] }, authorization: { scheme: 'Bearer' } } });
  const digest = 'b'.repeat(64);
  const record = { id: manifest.id, version: manifest.version, digest, enabled: true, data: {}, originGrants: [] };
  const active = { sessionId: 'one', signal: new AbortController().signal, records: [record] };
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} }, dialog: { showMessageBox: async () => assert.fail('No prompt expected for declared origins') } }, scope: () => active, save: async value => { active.records = value; }, sdk: async () => 'ok' });
  const sender = { mainFrame: {} };
  const entry = { id: manifest.id, sessionId: 'one', retired: false, context: {}, userGesture: false, calls: 0, bundle: { manifest, digest } };
  host.entries.set(entry.id, entry);
  host.senders.set(sender, { entry, role: 'runtime' });
  const event = { sender, senderFrame: sender.mainFrame };
  await assert.rejects(host.receive(event, 'network.requestOrigin', { origin: 'https://127.0.0.1' }), /User action required/);
  await assert.rejects(host.receive(event, 'auth.signOut', {}), /User action required/);
  entry.userGesture = true;
  assert.deepEqual(await host.receive(event, 'network.requestOrigin', { origin: 'https://127.0.0.1' }), { granted: true, origin: 'https://127.0.0.1' });
  assert.deepEqual(await host.receive(event, 'network.requestOrigin', { origin: 'https://localhost' }), { granted: true, origin: 'https://localhost' });
  entry.userGesture = false;
  const held = [];
  host.sdk = (entry, method, input, context) => new Promise(resolve => held.push({ entry, context, resolve }));
  const inflight = Array.from({ length: 32 }, () => host.receive(event, 'calendar.list', {}));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(held.length, 32);
  await assert.rejects(host.receive(event, 'calendar.list', {}), error => error.code === 'rate-limit');
  for (const item of held) item.resolve('ok');
  assert.deepEqual(await Promise.all(inflight), Array(32).fill('ok'));
  assert.equal(entry.calls, 0);
});
test('a module view command cannot satisfy the user gesture gate with mount context alone', async () => {
  const { ModuleHost } = require('../desktop/module-host.cjs');
  const manifest = M.manifest({ ...example, permissions: [...example.permissions, 'network', 'auth.session'], networkOrigins: ['https://rooms.example.test'], authentication: { type: 'browser-token', origins: ['https://rooms.example.test'], identityOrigins: [], capture: { storage: 'localStorage', key: 'fictional', tokenPath: ['token'], expiresAtPath: ['until'] }, authorization: { scheme: 'Bearer' } } });
  const digest = 'c'.repeat(64);
  const active = { sessionId: 'one', signal: new AbortController().signal, records: [{ id: manifest.id, version: manifest.version, digest, enabled: true }] };
  const commands = [];
  const host = new ModuleHost({ electron: { ipcMain: { handle() {}, on() {} } }, scope: () => active, save: async () => {}, sdk: async () => 'ok' });
  const entry = { id: manifest.id, sessionId: 'one', retired: false, context: null, userGesture: false, calls: 0, channel: 'c'.repeat(64), bundle: { manifest, digest }, controller: new AbortController(), session: { clearStorageData: async () => {} }, network: { clearStorageData: async () => {}, closeAllConnections: async () => {} }, window: { webContents: { send: (_channel, request) => commands.push(request) }, isDestroyed: () => false, destroy() {} } };
  entry.ready = Promise.resolve();
  host.entries.set(entry.id, entry);
  const viewSender = { mainFrame: {} };
  host.senders.set(viewSender, { entry, role: 'view', context: { editorId: 'editor-1', draft: {} } });
  const viewEvent = { sender: viewSender, senderFrame: viewSender.mainFrame };
  const runtimeSender = { mainFrame: {} };
  host.senders.set(runtimeSender, { entry, role: 'runtime' });
  const runtimeEvent = { sender: runtimeSender, senderFrame: runtimeSender.mainFrame };
  const running = host.receive(viewEvent, 'command', { command: manifest.commands[0].id, input: {} }).catch(error => error);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(commands.length, 1);
  assert.equal(entry.context !== null, true);
  assert.equal(entry.userGesture, false);
  await assert.rejects(host.receive(runtimeEvent, 'network.requestOrigin', { origin: 'https://rooms.example.test' }), /User action required/);
  await assert.rejects(host.receive(runtimeEvent, 'auth.signOut', {}), /User action required/);
  host.stop(entry.id);
  const stopped = await running;
  assert.equal(stopped.message, 'Модуль остановлен');
});

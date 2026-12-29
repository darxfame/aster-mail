const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const M = require('../desktop/modules.cjs');
const { ModuleProfile } = require('../desktop/module-profile.cjs');
const { ModuleHost } = require('../desktop/module-host.cjs');
// Fictional encryption adapter: LocalStore's actual safeStorage integration has separate checks.
const encryption = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value).toString('base64'), decryptString: value => Buffer.from(value.toString(), 'base64').toString() };

test('installed packages expose settings without Exchange and keep their own encrypted profile across sessions', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-module-profile-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const packages = path.join(root, 'packages'), directory = path.join(root, 'profile');
  const bundle = await M.readPackage(path.join(__dirname, '../examples/modules/sandbox-demo'));
  await M.installPackage(packages, bundle);
  const profile = new ModuleProfile(directory, packages, encryption, () => [{ id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest, enabled: true, data: { preference: 'legacy-service-setting' } }]); await profile.initialize();
  const host = new ModuleHost({ directory: packages, electron: { ipcMain: { handle() {}, on() {} } }, scope: () => profile.scope(), save: (records, sessionId) => profile.save(records, sessionId) });
  const [item] = await host.catalog();
  assert.equal(item.id, bundle.manifest.id); assert.equal(item.enabled, true); assert.ok(item.views.some(view => view.slot === 'panel'));
  assert.equal(profile.scope().records[0].data.preference, 'legacy-service-setting');
  assert.ok(!JSON.stringify(item).includes('legacy-service-setting'));
  const session = profile.scope();
  await host.update(records => { records[0].data = { token: 'fictional-service-token' }; });
  assert.ok(!(await fs.readFile(path.join(directory, 'local-data.enc'), 'utf8')).includes('fictional-service-token'));
  profile.retire(); assert.equal(session.signal.aborted, true); assert.notEqual(profile.scope().sessionId, session.sessionId);
  await assert.rejects(profile.save([], session.sessionId), /Сессия/);
  const restored = new ModuleProfile(directory, packages, encryption); await restored.initialize();
  assert.equal(restored.scope().records[0].data.token, 'fictional-service-token');
  await restored.clear();
  const empty = new ModuleProfile(directory, packages, encryption); await empty.initialize();
  assert.deepEqual(empty.scope().records, []); // Leftover package copies must not undo an explicit reset.
});

test('empty module browsing needs no encryption prompt; invalid legacy packages never run', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-module-empty-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const packages = path.join(root, 'packages'), profile = new ModuleProfile(path.join(root, 'profile'), packages, { isEncryptionAvailable() { assert.fail('No secrets or writes before installation'); } });
  await profile.initialize(); assert.deepEqual(profile.scope().records, []);
  const bundle = await M.readPackage(path.join(__dirname, '../examples/modules/sandbox-demo'));
  await M.installPackage(packages, bundle);
  await fs.appendFile(path.join(M.recordDirectory(packages, { id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest }), 'main.js'), '// tampered');
  const invalid = new ModuleProfile(path.join(root, 'invalid-profile'), packages, encryption, () => [
    { id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest, enabled: true },
  ]);
  await invalid.initialize();
  assert.deepEqual(invalid.scope().records, []);
});

test('a package copy conveys no grant and prelogin browsing preserves deferred legacy migration', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-module-migrate-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bundle = await M.readPackage(path.join(__dirname, '../examples/modules/sandbox-demo'));
  const packages = path.join(root, 'packages');
  await M.installPackage(packages, bundle);
  let legacy = null;
  const directory = path.join(root, 'profile');
  const profile = new ModuleProfile(directory, packages, encryption, () => legacy);
  await profile.initialize();
  assert.deepEqual(profile.scope().records, []);

  const files = new Map(bundle.files);
  files.set('module.json', Buffer.from(JSON.stringify({ ...bundle.manifest, id: 'example.prelogin' })));
  const standalone = M.fromFiles(files);
  const host = new ModuleHost({ directory: packages, electron: { ipcMain: { handle() {}, on() {} } }, scope: () => profile.scope(), save: (records, sessionId) => profile.save(records, sessionId) });
  await host.install(standalone, true);
  assert.deepEqual(profile.scope().records.map(record => record.id), [standalone.manifest.id]);

  legacy = [{ id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest, enabled: false, data: { setting: 'legacy-value' } }];
  const restored = new ModuleProfile(directory, packages, encryption, () => legacy);
  await Promise.all([restored.initialize(), restored.initialize()]);
  const [installed, migrated] = restored.scope().records;
  assert.equal(installed.id, standalone.manifest.id);
  assert.equal(installed.enabled, true);
  assert.equal(migrated.enabled, false);
  assert.equal(migrated.data.setting, 'legacy-value');
});

test('removing and reinstalling a module cannot resurrect its server, secrets or legacy settings', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-module-remove-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bundle = await M.readPackage(path.join(__dirname, '../examples/modules/sandbox-demo'));
  const packages = path.join(root, 'packages'), directory = path.join(root, 'profile');
  const legacy = () => [{ id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest, enabled: true, data: { server: 'https://service.example.test', apiKey: 'fictional-key' } }];
  await M.installPackage(packages, bundle);
  const profile = new ModuleProfile(directory, packages, encryption, legacy); await profile.initialize();
  const makeHost = profile => new ModuleHost({ directory: packages, electron: { ipcMain: { handle() {}, on() {} } }, scope: () => profile.scope(), save: (records, sessionId) => profile.save(records, sessionId) });
  await makeHost(profile).remove(bundle.manifest.id);
  const restored = new ModuleProfile(directory, packages, encryption, legacy); await restored.initialize();
  assert.deepEqual(restored.scope().records, []);
  await makeHost(restored).install(bundle, true);
  assert.deepEqual(restored.scope().records[0].data, {}); assert.equal(restored.scope().records[0].auth, undefined);
});

test('module external links require an approved origin and explicit confirmation', async () => {
  const vm = require('node:vm'), source = await fs.readFile(require.resolve('../desktop/main.cjs'), 'utf8');
  const start = source.indexOf('      const active = client;', source.indexOf('    sdk: async'));
  const end = source.indexOf("      throw new Error('Unsupported module API');", start) + "      throw new Error('Unsupported module API');".length;
  const opened = [], dialogs = [];
  let alive = true, destroyed = false, response = 1, origins = ['https://jira.example.test'];
  const entry = { id: 'fictional', sessionId: 'module-profile', bundle: { manifest: { views: [] } } };
  const context = vm.createContext({ entry, client: null, method: 'ui.openExternal', context: {}, tr: value => value, moduleHost: { current() { if (!alive) throw new Error('Сессия аккаунта завершена'); }, definition: () => ({ networkOrigins: origins }) }, window: { isDestroyed: () => destroyed, webContents: { send() {} } }, dialog: { showMessageBox: async (win, options) => { dialogs.push(options); return { response }; } }, shell: { openExternal: async url => { opened.push(url); } }, URL, require });
  const run = input => { context.input = input; return vm.runInContext(`(async()=>{${source.slice(start, end)}})()`, context); };
  assert.equal(await run({ url: 'https://jira.example.test/browse/FIC-1' }), true);
  assert.deepEqual(opened, ['https://jira.example.test/browse/FIC-1']);
  assert.equal(dialogs.length, 1); assert.equal(dialogs[0].message, 'Открыть ссылку в браузере?'); assert.deepEqual([...dialogs[0].buttons], ['Отмена', 'Открыть']);
  response = 0; assert.equal(await run({ url: 'https://jira.example.test/browse/FIC-2' }), false);
  assert.equal(opened.length, 1);
  // Direct calls from a mounted view (day card, workspace) have no command context.
  context.context = null; response = 1;
  assert.equal(await run({ url: 'https://jira.example.test/browse/FIC-3' }), true); assert.equal(opened.length, 2);
  destroyed = true; await assert.rejects(run({ url: 'https://jira.example.test/browse/FIC-4' }), /открытого интерфейса/); destroyed = false;
  for (const input of [null, {}, { url: 7 }, { url: 'not a url' }, { url: 'http://jira.example.test/browse/FIC-1' }, { url: 'javascript:alert(1)' }, { url: 'file:///etc/passwd' }, { url: 'https://user:secret@jira.example.test/browse/FIC-1' }, { url: 'https://jira.example.test/' + 'a'.repeat(2000) }, { url: 'https://evil.example.test/browse/FIC-1' }])
    await assert.rejects(run(input), /Неподдерживаемая ссылка|Адрес сервиса не разрешён модулем/);
  assert.equal(dialogs.length, 3);
  origins = [];
  await assert.rejects(run({ url: 'https://jira.example.test/browse/FIC-1' }), /Адрес сервиса не разрешён модулем/);
  origins = ['https://jira.example.test']; alive = false;
  await assert.rejects(run({ url: 'https://jira.example.test/browse/FIC-1' }), /Сессия аккаунта завершена/);
});

test('standalone modules get UI context but cannot call Exchange SDK operations before login', async () => {
  const vm = require('node:vm'), source = await fs.readFile(require.resolve('../desktop/main.cjs'), 'utf8');
  const start = source.indexOf('      const active = client;', source.indexOf('    sdk: async'));
  const end = source.indexOf("      throw new Error('Unsupported module API');", start) + "      throw new Error('Unsupported module API');".length;
  const sent = [], entry = { id: 'fictional', sessionId: 'module-profile', bundle: { manifest: { views: [{ id: 'settings' }] } } };
  const context = vm.createContext({ entry, client: null, input: { view: 'settings' }, context: {}, moduleHost: { current() {} }, tr: value => value, i18n: { language: 'ru' }, notificationSettings: {}, window: { webContents: { send: (...args) => sent.push(args) } }, require: name => name === '../src/time.js' ? require('../src/time.js') : M });
  for (const method of ['calendar.list', 'meeting.openDraft', 'meeting.getDraft', 'meeting.patchDraft']) {
    context.method = method; await assert.rejects(vm.runInContext(`(async()=>{${source.slice(start, end)}})()`, context), /подключите аккаунт/);
  }
  context.method = 'ui.openView'; await vm.runInContext(`(async()=>{${source.slice(start, end)}})()`, context);
  assert.equal(sent[0][1].sessionId, 'module-profile');
});

test('module reminder drafts are validated in main and only open a prefilled compose action', async () => {
  const vm = require('node:vm'), source = await fs.readFile(require.resolve('../desktop/main.cjs'), 'utf8');
  const start = source.indexOf('      const active = client;', source.indexOf('    sdk: async'));
  const end = source.indexOf("      throw new Error('Unsupported module API');", start) + "      throw new Error('Unsupported module API');".length;
  const sent = [];
  let alive = true, destroyed = false;
  const entry = { id: 'fictional', sessionId: 'module-profile', bundle: { manifest: { views: [] } } };
  const context = vm.createContext({ entry, client: null, method: 'mail.composeDraft', context: null, tr: value => value, moduleHost: { current() { if (!alive) throw new Error('Сессия аккаунта завершена'); } }, window: { isDestroyed: () => destroyed, webContents: { send: (...args) => sent.push(args) } }, require });
  const run = input => { context.input = input; return vm.runInContext(`(async()=>{${source.slice(start, end)}})()`, context); };
  const draft = { to: 'teammate@example.test', subject: 'Overdue ABC-1', text: 'Please check ABC-1.\nDue yesterday.' };
  for (const input of [null, {}, { to: 'teammate@example.test', subject: 'S' }, { ...draft, cc: 'other@example.test' }, { ...draft, to: 'not-an-email' }, { ...draft, to: 'a@example.test, b@example.test' }, { ...draft, to: 'a b@example.test' }, { ...draft, subject: 'Line\nbreak' }, { ...draft, subject: 'x'.repeat(501) }, { ...draft, text: '' }, { ...draft, text: 'x'.repeat(8001) }, { ...draft, text: 'bad\u0000text' }, { ...draft, text: 'bad\ttext' }])
    await assert.rejects(run(input), /Invalid mail draft/);
  assert.equal(sent.length, 0);
  assert.equal(await run(draft), true);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [['aster-module-action', { sessionId: 'module-profile', id: 'fictional', method: 'mail.composeDraft', input: draft }]]);
  alive = false; await assert.rejects(run(draft), /Сессия аккаунта завершена/);
  alive = true; destroyed = true; await assert.rejects(run(draft), /открытого интерфейса/); destroyed = false;
  const saved = context.window; context.window = undefined; await assert.rejects(run(draft), /открытого интерфейса/); context.window = saved;
  assert.equal(sent.length, 1);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../src/app.js'), 'utf8');

test('logout clears renderer corporate data, signatures, drafts, meetings and local preference copies', () => {
  const nodes = { '#search': { value: 'private query' }, '#people-search-suggestions': { replaceChildren() { this.cleared = true; } }, '#compose-recovery-open': { hidden: false }, '#modal': { open: true, close() { this.closed = true; } }, '#toast': { hidden: false } };
  const context = vm.createContext({ tr: value => value, i18n: { language: 'ru', setLanguage() {} }, updateTrayMenu() {},
    connectedModules: [{ id: 'private-module' }], loadModuleContributions: async () => {}, closeAttachmentPreview() {}, closeMailAttachmentPreview() {}, applyLanguage() {}, restoreMailListWidth() {}, applyInterfaceScale: async () => {}, showError() {}, window: { asterMailFind: { reset() { nodes.findCleared = true; } } },
    state: { account: { sessionId: 'old' }, generation: 1, mailViewKey: 'old-account-view', selected: { html: 'private mail' }, messages: ['private'], contacts: ['private'], events: ['private'], signature: 'private' },
    demoWaitingReplies: [{ id: 'old-wait' }], demoMailReminders: [{ id: 'old-reminder' }], localValues: { 'aster-signature': 'private' }, localSave: Promise.resolve(),
    localPreferences: { getItem: () => null },
    messageOpenSequence: 1, readingMessages: new Map([['mail', Promise.resolve()]]),
    mailSelection: new Set(['private-mail-id']), mailSelectionScope: 'old-account', expandedMailThreads: new Set(['private-thread']), mailThreadScope: 'old-account',
    serverSignature: { html: 'private' }, composeData: { body: 'private draft' }, activeMeeting: { body: 'private' }, meetingEdit: {}, meetingRequest: 1,
    moveRuleContext: {}, mailDrag: {}, mailPeopleChoices: ['private'], colleagueData: ['private'], directoryResults: ['private'], directoryRequest: 1, colleagueRequest: 1,
    document: { body: { classList: { toggle() {} } } }, $: key => nodes[key], renderMailAlerts() {}, renderSidebar() {}, refreshWaitingReplyCount: async () => {},
    clearTimeout, modalBusy: true, pendingMcpPreferences: { request: 'old-account' }, toastTimer: setTimeout(() => {}, 10000),
    resetMailRefreshState() { resets.refresh++; }, resetMailBatchState() { resets.batch++; }, cancelComposeRecovery() { resets.recovery++; }, cancelComposeSendDelay() { resets.delay++; },
  });
  const resets = { refresh: 0, batch: 0, recovery: 0, delay: 0 };
  vm.runInContext(source.slice(source.indexOf('function applyTheme()'), source.indexOf('let connectionState')), context);
  vm.runInContext(fs.readFileSync(require.resolve('../src/day-summary-ui.js'), 'utf8'), context);
  vm.runInContext('daySummary = { mail: { items: [{ preview: "private preview" }] }, calendar: { events: [{ title: "private meeting" }] } }', context);
  vm.runInContext(source.slice(source.indexOf('function applyAccount('), source.indexOf('async function boot()')), context);
  context.applyAccount(null);
  assert.equal(vm.runInContext('daySummary', context), null);
  assert.equal(context.state.mailViewKey, null);
  assert.equal(context.modalBusy, false); assert.equal(context.pendingMcpPreferences, null);
  assert.equal(resets.refresh, 1); assert.equal(resets.batch, 1); assert.equal(resets.recovery, 1); assert.equal(resets.delay, 1);
  assert.equal(nodes['#modal'].closed, true); assert.equal(nodes['#toast'].hidden, true); assert.equal(context.toastTimer, undefined);
  assert.equal(nodes['#compose-recovery-open'].hidden, true);
  assert.equal(nodes.findCleared, true); assert.equal(context.connectedModules.length, 0);
  assert.equal(context.state.account, null); assert.equal(context.state.signature, ''); assert.equal(context.state.selected, null);
  for (const key of ['messages', 'contacts', 'events', 'folders']) assert.equal(context.state[key].length, 0);
  for (const key of ['serverSignature', 'composeData', 'activeMeeting', 'meetingEdit', 'moveRuleContext', 'mailDrag']) assert.equal(context[key], null);
  assert.equal(context.demoWaitingReplies.length, 0); assert.equal(context.demoMailReminders.length, 0);
  assert.equal(context.readingMessages.size, 0); assert.equal(Object.keys(context.localValues).length, 0);
  assert.equal(context.mailSelection.size, 0); assert.equal(context.mailSelectionScope, '');
  assert.equal(nodes['#search'].value, ''); assert.equal(nodes['#people-search-suggestions'].cleared, true);
  assert.equal(context.notificationPreferences.preview, true);
  context.localPreferences.getItem = key => context.localValues[key] ?? null;
  context.applyAccount({ server: 'https://mail.example.com', username: 'bob', sessionId: 'new', localData: { 'aster-signature': 'Bob signature' }, notifications: { preview: true } });
  assert.equal(context.state.signature, 'Bob signature'); assert.equal(context.notificationPreferences.preview, true);
  assert.equal(context.state.account.localData, undefined);
});

test('a renderer request carries its original session and discards late results after account switch', async () => {
  let complete, observed;
  const context = vm.createContext({ tr: value => value, i18n: { language: 'ru', setLanguage() {} }, updateTrayMenu() {},
    state: { account: { sessionId: 'alice' } }, mailWrites: 0, mailWriteEpoch: 0,
    window: { aster: { invoke: (operation, data) => { observed = { operation, data }; return new Promise(resolve => { complete = resolve; }); } } },
  });
  vm.runInContext(source.slice(source.indexOf('async function api('), source.indexOf('let pendingMailAlerts')), context);
  const pending = context.api('message', { id: 'private' });
  assert.equal(observed.data.sessionId, 'alice');
  context.state.account = { sessionId: 'bob' }; complete({ ok: true, value: { html: 'Alice private mail' } });
  await assert.rejects(pending, /Сессия аккаунта завершена/);
});

test('a superseded login cannot publish a client or credentials after another account connects', async () => {
  const mainSource = fs.readFileSync(require.resolve('../desktop/main.cjs'), 'utf8');
  const attempts = [], sessions = [], saved = [], hints = [];
  class FakeClient {
    constructor(account, transport, cookieToken, clearCookies) {
      this.account = account; this.transport = transport; this.cookieToken = cookieToken; this.clearCookies = clearCookies;
      this.mailCache = { clear() {} }; this.photoCache = new Map(); attempts.push(this);
    }
    authenticate() { return new Promise(resolve => { this.finish = resolve; }); }
  }
  const context = vm.createContext({ app: { getVersion: () => '0.2.83-test' }, WaitingReplies: require('../desktop/waiting-replies.cjs').WaitingReplies, MailReminders: require('../desktop/mail-reminders.cjs').MailReminders, tr: value => value, i18n: { language: 'ru', setLanguage() {} }, updateTrayMenu() {},
    mcpBridge: undefined, moduleHost: undefined, moduleProfile: undefined, composeWindows: undefined, OWAClient: FakeClient, client: null, connection: null, account: null, accountEpoch: 0, connectAttempt: 0, activeServerWrites: 0, quitting: false, resettingLocalData: false, disconnecting: false, AbortController,
    attachmentPreviews: undefined, attachmentFiles: { clear: async () => {} },
    crypto: require('node:crypto'), normalizeServer: value => new URL(value).origin,
    session: { fromPartition: id => { const value = { id, clearStorageData: async () => {}, cookies: { get: async () => [{ value: id }] } }; sessions.push(value); return value; } },
    createTransport: (_net, account, session, signal) => Object.assign(() => {}, { account, session, signal }), net: {}, fetchContentImage() {},
    localStore: { saveLoginHint: async (account, guard) => { guard(); hints.push(account.username); }, requireEncryption() {}, load: async (_owner, guard) => { guard(); return {}; }, saveCredentials: async (account, guard) => { guard(); saved.push(account.username); }, removeCredentials: async guard => guard() },
    dismissedMeetings: new Set(), refreshPrivacy: async () => {}, mailAlerts: [], publishMailAlerts() {}, NotificationTracker: class {}, preferences: () => ({ preview: false }), refreshWidget() {}, activeNotifications: new Set(), moduleAlerts: new Map(), pollNotifications() {}, registerPrivacyShortcut() {}, mcpAccess: { retire() {} },
  });
  vm.runInContext(mainSource.slice(mainSource.indexOf('function retireAccount('), mainSource.indexOf('\nconst methods')), context);
  const first = context.connect({ server: 'https://mail.example.com', username: 'alice', password: 'fictional-A' }, true);
  await new Promise(resolve => setImmediate(resolve));
  const second = context.connect({ server: 'https://mail.example.com', username: 'bob', password: 'fictional-B' }, true);
  await new Promise(resolve => setImmediate(resolve));
  attempts[1].finish(); const connected = await second;
  attempts[0].finish(); await assert.rejects(first, /Сессия аккаунта завершена/);
  assert.equal(context.client.account.username, 'bob'); assert.equal(connected.username, 'bob');
  assert.equal(connected.useEws, false);
  context.activeServerWrites = 1;
  await assert.rejects(context.connect({ server: 'https://mail.example.com', username: 'bob', password: 'fictional-B', useEws: true }, false), /Дождитесь завершения/);
  context.activeServerWrites = 0;
  assert.equal(context.client.account.username, 'bob');
  assert.deepEqual(hints, ['bob']); assert.deepEqual(saved, ['bob']); assert.equal(attempts[0].transport.signal.aborted, true); assert.equal(attempts[0].account.password, '');
  assert.notEqual(attempts[0].transport.session.id, attempts[1].transport.session.id);
  assert.equal(await attempts[1].cookieToken(), sessions[2].id);
  assert.throws(() => attempts[0].clearCookies(), /Сессия аккаунта завершена/);
  // A delayed Keychain check must not resurrect an older login after a newer one.
  let finishEncryption;
  context.localStore.requireEncryption = () => new Promise(resolve => { finishEncryption = resolve; });
  const delayed = context.connect({ server: 'https://mail.example.com', username: 'charlie', password: 'fictional-C' }, true);
  const replacement = context.connect({ server: 'https://mail.example.com', username: 'dave', password: 'fictional-D', useEws: true }, false);
  await new Promise(resolve => setImmediate(resolve));
  attempts[2].finish(); assert.equal((await replacement).useEws, true);
  finishEncryption(); await assert.rejects(delayed, /Сессия аккаунта завершена/);
  assert.equal(context.client.account.username, 'dave'); assert.equal(attempts.length, 3);
});

test('recreated main windows restore the live account without reading credentials or reconnecting', async () => {
  const mainSource = fs.readFileSync(require.resolve('../desktop/main.cjs'), 'utf8');
  const block = mainSource.slice(mainSource.indexOf("      if (operation === 'restore')"), mainSource.indexOf("      if (operation === 'disconnect')"));
  let reads = 0;
  const context = vm.createContext({ tr: value => value, operation: 'restore', accountEpoch: 1,
    account: { server: 'https://mail.example.com', username: 'alice', password: 'never-expose' },
    client: { syncId: 'still-running' }, notificationSettings: { preview: false },
    quitting: false, resettingLocalData: false, moduleProfile: { store: { migrate: async () => { throw new Error('Fictional module profile failure'); } } },
    localStore: { data: { values: { 'aster-theme': 'dark' } }, migrate: async () => {}, loadCredentials: async () => { reads++; return null; } },
    connect() { throw new Error('Must not reconnect'); },
  });
  const run = () => vm.runInContext(`(async () => { ${block} })()`, context);
  const restored = (await run()).value;
  assert.equal(restored.sessionId, 'still-running'); assert.equal(restored.localData['aster-theme'], 'dark');
  assert.equal(restored.password, undefined); assert.equal(reads, 0);
  context.client = null; context.account = null;
  assert.equal((await run()).value, null); assert.equal(reads, 1);
});

test('IPC validation accepts renderer and MCP payloads and rejects invalid folder, contact, search and attachment fields', () => {
  const mainSource = fs.readFileSync(require.resolve('../desktop/main.cjs'), 'utf8');
  const block = mainSource.slice(mainSource.indexOf('function validate('), mainSource.indexOf('\napp.whenReady'));
  const context = vm.createContext({});
  vm.runInContext(block, context);
  const valid = [
    ['move', { ref: { id: 'm', changeKey: 'k' }, folder: 'archive', sessionId: 's' }],
    ['move', { ref: { id: 'm' }, folder: 'inbox' }],
    ['move', { ref: { id: 'm', changeKey: undefined }, folder: 'inbox' }],
    ['change', { ref: { id: 'm', changeKey: '' }, field: 'IsRead', value: true }],
    ['respond', { ref: { id: 'e' }, response: 'AcceptItem', sessionId: 's' }],
    ['contacts', { query: '', offset: 0 }],
    ['contacts', { query: 'Anna' }],
    ['createContact', { name: 'Anna', email: 'anna@example.test', company: '', phone: '' }],
    ['createContact', { name: 'Anna', email: 'anna@example.test' }],
    ['personPhoto', { email: 'anna@example.test' }],
    ['search', { kind: 'mail', query: '*', folder: 'inbox', offset: 0, sessionId: 's' }],
    ['search', { kind: 'calendar', query: 'meeting', offset: 0 }],
    ['search', { kind: 'contacts', query: 'anna' }],
    ['attachment', { id: 'file', name: 'report.doc' }],
    ['openAttachment', { id: 'file', ref: { id: 'm', changeKey: 'k' } }],
    ['eventImage', { ref: { id: 'e' }, id: 'img' }],
    ['composeAttachment', { action: 'close' }],
    ['composeAttachment', { action: 'open-or-preview', source: { id: 'm', changeKey: 'k' }, id: 'f' }],
    ['composeAttachment', { action: 'open', source: { id: 'e', kind: 'event' }, id: 'f' }],
    ['composeAttachment', { action: 'open', file: { name: 'a.txt', type: 'text/plain', content: 'eA==' } }],
    ['contentImages', { ref: { id: 'm' }, kind: 'message', allowRemote: true }],
    ['contentImages', { ref: { id: 'm' }, kind: 'message', inlineOnly: true }],
  ];
  for (const [operation, data] of valid) assert.doesNotThrow(() => context.validate(operation, data), `${operation} should accept ${JSON.stringify(data)}`);
  const invalid = [
    ['move', { ref: { id: 'm' }, folder: '' }], ['move', { ref: { id: 'm' }, folder: '   ' }], ['move', { ref: { id: 'm' }, folder: 'bad\x01folder' }], ['move', { ref: { id: 'm' }, folder: 5 }],
    ['move', { ref: { id: '' }, folder: 'inbox' }], ['move', { ref: {}, folder: 'inbox' }], ['change', { ref: { id: 'm', changeKey: 7 }, field: 'IsRead', value: true }],
    ['respond', { ref: { id: 'x'.repeat(16001) } }],
    ['contacts', { query: 'a'.repeat(1001) }], ['contacts', { query: 'a\nb' }], ['contacts', { query: 'x', offset: -1 }], ['contacts', { query: 'x', offset: 1.5 }],
    ['createContact', { name: ' ', email: 'anna@example.test' }], ['createContact', { name: 'Anna', email: 'a'.repeat(255) }], ['createContact', { name: 'Anna', email: 'anna@example.test', phone: 5 }],
    ['personPhoto', { email: 'a'.repeat(255) }], ['personPhoto', { email: '' }],
    ['search', { kind: 'bad', query: 'anna' }], ['search', { kind: 'mail', query: '   ' }], ['search', { query: 'x'.repeat(2001) }], ['search', { kind: 'mail', query: '*', folder: '' }],
    ['search', { kind: 'mail', query: '*', folder: 'bad\x1ffolder' }], ['search', { kind: 'calendar', query: 'meeting', offset: -1 }], ['search', { kind: 'contacts', query: 'anna', offset: 0.5 }],
    ['attachment', { id: 'file', name: '' }], ['attachment', { id: 'file', name: 'a'.repeat(501) }], ['attachment', { id: '', name: 'a.txt' }],
    ['openAttachment', { id: 'x'.repeat(16001), ref: { id: 'm' } }], ['openAttachment', { id: 'f', ref: { id: 'm', changeKey: 5 } }],
    ['eventImage', { ref: { id: 'e' }, id: '' }],
    ['composeAttachment', { action: 'delete' }], ['composeAttachment', { action: 'open' }], ['composeAttachment', { action: 'open', source: { id: '' }, id: 'f' }],
    ['composeAttachment', { action: 'open', source: { id: 'm', kind: 'message' }, id: 'f' }], ['composeAttachment', { action: 'open', file: { name: 'a.txt', content: 5 } }],
    ['composeAttachment', { action: 'open', file: { name: 'a'.repeat(256), content: 'eA==' } }],
    ['contentImages', { ref: { id: 'm' }, kind: 'other' }], ['contentImages', { ref: { id: 'm' }, allowRemote: 'yes' }],
  ];
  for (const [operation, data] of invalid) assert.throws(() => context.validate(operation, data), /Invalid/, `${operation} should reject ${JSON.stringify(data).slice(0, 80)}`);
});
test('main connects transports with the application version so the User-Agent stays current', () => {
  const mainSource = fs.readFileSync(require.resolve('../desktop/main.cjs'), 'utf8');
  assert.match(mainSource, /createTransport\(net, credentials, current\.session, current\.controller\.signal, app\.getVersion\(\)\)/);
});

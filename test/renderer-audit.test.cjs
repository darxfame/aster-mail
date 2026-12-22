const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const appSource = fs.readFileSync(require.resolve('../src/app.js'), 'utf8');
const mailSource = fs.readFileSync(require.resolve('../src/mail-ui.js'), 'utf8');
const batchSource = fs.readFileSync(require.resolve('../src/mail-batch.js'), 'utf8');
const sidebarSource = fs.readFileSync(require.resolve('../src/sidebar-ui.js'), 'utf8');
const modulesSource = fs.readFileSync(require.resolve('../src/modules-ui.js'), 'utf8');
const calendarSource = fs.readFileSync(require.resolve('../src/calendar-ui.js'), 'utf8');
const widgetSource = fs.readFileSync(require.resolve('../src/widget.js'), 'utf8');
const T = require('../src/time.js');
const S = require('../src/work-schedule.js');
const L = require('../src/calendar-layout.js');
const E = require('../src/events.js');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function loadViewFixture({ api }) {
  const workspace = { innerHTML: '' }, list = { id: 'messages' }, status = { textContent: '' };
  let rendered = 0, mounted = 0;
  const context = vm.createContext({
    closeMailAttachmentPreview() {}, watchPageEnds() {}, mountMailPaging() { mounted++; },
    structuredClone: value => JSON.parse(JSON.stringify(value)),
    window: { asterLoading: require('../src/loading-ui.js'), asterDemo: { messages: [] } },
    tr: value => value, calendarMode: () => 'week',
    state: { generation: 0, view: 'mail', folder: 'inbox', filter: 'all', query: '', account: { sessionId: 'alice' }, demo: false, messages: [], mailViewKey: null, mailLoading: 0 },
    $: selector => selector === '#workspace' ? workspace : selector === '#messages' ? list : selector === '#status' ? status : null,
    document: { body: { classList: { remove() {} } } },
    ready: () => true, welcome() {}, renderSidebar() {}, clearError() {}, icon: () => '', time: () => '',
    api, renderMail() { rendered++; }, refreshMailFolders: async () => [], showError() {}, preserveMailListPosition: () => () => {},
  });
  vm.runInContext(appSource.slice(appSource.indexOf('async function loadView('), appSource.indexOf('function filteredMessages(')), context);
  return { context, workspace, list, status, get rendered() { return rendered; }, get mounted() { return mounted; } };
}

test('mailViewKey carries account session and demo flag and prevents keeping another account list', async () => {
  const f = loadViewFixture({ api: async (operation, data) => {
    assert.equal(operation, 'messages');
    return { items: [{ id: `mail-${data.folder}` }], more: false };
  } });
  const state = f.context.state;
  await f.context.loadView();
  assert.equal(state.mailViewKey, JSON.stringify(['alice', false, 'inbox', '', 'all', null]));
  assert.equal(f.rendered, 1);

  // Another account with the old key still set: data from the previous account must not be kept.
  state.account = { sessionId: 'bob' };
  f.workspace.innerHTML = 'old letters of alice';
  await f.context.loadView();
  assert.equal(state.mailViewKey, JSON.stringify(['bob', false, 'inbox', '', 'all', null]));
  assert.equal(f.rendered, 2);

  // A connection error for another account replaces the stale list instead of keeping it paging.
  state.account = { sessionId: 'carol' };
  f.workspace.innerHTML = 'old letters of bob';
  const original = f.context.api;
  f.context.api = async () => { throw Object.assign(new Error('offline'), { connectionError: true }); };
  await f.context.loadView();
  assert.equal(f.mounted, 0);
  assert.equal(f.workspace.innerHTML, '<div class="loading">Ожидаем соединения с OWA…</div>');
  f.context.api = original;

  // The same session keeps the list and only reattaches paging on a transient error.
  f.context.api = original;
  await f.context.loadView();
  f.workspace.innerHTML = 'letters of carol';
  f.context.api = async () => { throw Object.assign(new Error('offline'), { connectionError: true }); };
  await f.context.loadView();
  assert.equal(f.mounted, 1);
  assert.equal(f.workspace.innerHTML, 'letters of carol');
  f.context.api = original;

  // Switching to demo mode with the same folder cannot reuse the live account list.
  state.account = null; state.demo = true;
  f.workspace.innerHTML = 'letters of carol';
  f.context.api = async () => assert.fail('Demo mode must not request the live server');
  await f.context.loadView();
  assert.equal(state.mailViewKey, JSON.stringify(['demo', true, 'inbox', '', 'all', null]));
  assert.notEqual(f.workspace.innerHTML, 'letters of carol');
});

test('planner discards results after an await when the account, demo mode or generation changes', async () => {
  const source = appSource;
  const pendingApi = deferred();
  const form = { elements: { start: { value: '2026-10-29T06:00' }, end: { value: '2026-10-29T07:00' }, attendees: { value: '' } } };
  const box = { innerHTML: '', isConnected: true }, button = {};
  let availabilityCalls = 0;
  const context = vm.createContext({
    state: { demo: false, account: { username: 'fictional' }, generation: 1 }, timeZone: 'UTC', T,
    window: { asterCalendar: { range: () => ({ start: new Date('2026-10-29T00:00:00Z'), end: new Date('2026-10-30T00:00:00Z') }) }, asterAvailability: require('../src/availability.js') },
    $: selector => selector === '#event-form' ? form : box, tr: value => value, esc: String,
    colleagues: () => [], dateFormat: () => '', time: () => '', errorText: error => error.message,
    availabilityLabel: () => ({ kind: 'unknown', text: '' }),
    fetchAvailability: async () => { availabilityCalls++; return []; },
    api: () => pendingApi.promise,
  });
  vm.runInContext(source.slice(source.indexOf('function plannerFingerprint('), source.indexOf('function renderContacts(')), context);
  for (const invalidate of [
    () => { context.state.generation++; },
    () => { context.state.account = { username: 'other' }; },
    () => { context.state.demo = true; },
  ]) {
    const preserve = { generation: context.state.generation, account: context.state.account, demo: context.state.demo };
    Object.assign(context.state, preserve);
    const next = deferred();
    context.api = () => next.promise;
    box.innerHTML = '';
    const running = context.runPlanner(button);
    await Promise.resolve();
    invalidate();
    next.resolve({ email: 'me@example.test' });
    await running;
    assert.equal(button.disabled, false);
    assert.ok(!box.innerHTML.includes('planner-verdict'), 'stale planner result must not be rendered');
    assert.equal(availabilityCalls, 0);
  }
  // A changed form fingerprint after the identity await also skips the availability check.
  box.innerHTML = ''; button.disabled = false;
  context.api = async () => ({ email: 'me@example.test' });
  form.elements.attendees.value = '';
  const originalFetch = context.fetchAvailability;
  context.fetchAvailability = async () => { assert.fail('Changed form must not continue to availability'); };
  const changed = context.runPlanner(button);
  form.elements.attendees.value = 'other@example.test';
  await changed;
  assert.equal(button.disabled, false);
  assert.ok(!box.innerHTML.includes('planner-verdict'));
  context.fetchAvailability = originalFetch;
  // A rejected identity from an obsolete generation does not paint an error into a new form.
  const failing = deferred(), boxNext = box, formNext = form;
  context.state.generation = 7; context.state.account = { username: 'fictional' }; context.state.demo = false;
  context.api = () => failing.promise;
  boxNext.innerHTML = '<p class="form-note">Проверяем календарь участников…</p>';
  const stale = context.runPlanner(button);
  context.state.generation++;
  failing.reject(new Error('offline'));
  await stale;
  assert.equal(boxNext.innerHTML, '<p class="form-note">Проверяем календарь участников…</p>');
  assert.equal(button.disabled, false);
  void formNext;
});

test('flag and importance toggle ignores late responses after navigation or account change', async () => {
  const context = vm.createContext({
    state: { account: { sessionId: 'alice' }, demo: false, generation: 1, filter: 'flagged', offset: 5, messages: [], selected: null },
    readingMessages: new Map(),
    api: async () => ({ changeKey: 'new' }),
    ref: message => ({ id: message.id, changeKey: message.changeKey }),
    window: { asterDemo: { messages: [] } },
    renderMessages() {}, renderReader() {},
  });
  vm.runInContext(mailSource.slice(mailSource.indexOf('async function toggleMailProperty('), mailSource.indexOf('let moveRuleContext;')), context);
  const message = { id: 'mail-1', changeKey: 'v1', flagged: true, importance: 'Normal' };
  context.state.messages = [message];
  let apiCalls = 0;
  for (const change of [
    () => { context.state.generation++; },
    () => { context.state.account = { sessionId: 'bob' }; },
    () => { context.state.messages = []; },
  ]) {
    Object.assign(context.state, { account: { sessionId: 'alice' }, generation: 1, messages: [message], offset: 5 });
    Object.assign(message, { changeKey: 'v1', flagged: true, importance: 'Normal' });
    let renders = 0;
    context.renderMessages = () => { renders++; };
    const pending = deferred();
    context.api = () => { apiCalls++; return pending.promise; };
    const running = context.toggleMailProperty('mail-1', 'Flag');
    await Promise.resolve();
    // `current()` is checked after the reading map await and after the server write; invalidate while pending.
    change();
    pending.resolve({ changeKey: 'v2' });
    await running;
    assert.equal(renders, 0);
    assert.equal(context.state.offset, 5);
    assert.equal(message.flagged, true);
    assert.equal(message.changeKey, 'v1');
  }
  assert.equal(apiCalls, 3);
  // A successful toggle on the current view still applies and renders.
  Object.assign(context.state, { account: { sessionId: 'alice' }, generation: 1, messages: [message], offset: 5 });
  Object.assign(message, { changeKey: 'v1', flagged: true, importance: 'Normal' });
  let renders = 0; context.renderMessages = () => { renders++; };
  context.api = async () => ({ changeKey: 'v2' });
  await context.toggleMailProperty('mail-1', 'Flag');
  assert.equal(message.flagged, false); assert.equal(message.changeKey, 'v2');
  assert.equal(context.state.offset, 4); assert.equal(renders, 1);
});

test('concurrent batch resets and navigation do not leak busy state or dispatch stale writes', async () => {
  const first = deferred(), second = deferred();
  let calls = 0;
  const state = { account: { sessionId: 'account' }, view: 'mail', folder: 'inbox', filter: 'all', query: '', generation: 1, messages: [{ id: 'mail-1', changeKey: 'ck' }] };
  const context = vm.createContext({
    errorText: require('../src/errors.js').message, tr: value => value, state, document: { addEventListener() {} }, readingMessages: new Map(),
    renderMessages() {}, ref: message => ({ id: message.id, changeKey: message.changeKey }),
    showError() {}, toast() {}, loadView: async () => {},
    api: async () => { calls++; return calls === 1 ? first.promise : second.promise; },
  });
  vm.runInContext(batchSource, context);
  vm.runInContext("mailSelection.add('mail-1')", context);
  const running = context.runMailBatch('trash');
  await Promise.resolve();
  assert.equal(vm.runInContext('mailBatchBusy', context), true);
  context.resetMailBatchState();
  assert.equal(vm.runInContext('mailBatchBusy', context), false);
  first.resolve({ results: [{ id: 'mail-1', status: 'done' }] });
  await running;
  assert.equal(calls, 1, 'the in-flight call may complete, but a reset must stop its post-processing');
  assert.equal(vm.runInContext('mailBatchBusy', context), false);

  // A reset allows a new batch while the old write is still pending; the old finally must not clear the new busy flag.
  let lates = [];
  context.renderMessages = () => lates.push(vm.runInContext('mailBatchBusy', context));
  vm.runInContext("mailSelection.add('mail-1')", context);
  calls = 0;
  const old = context.runMailBatch('archive');
  await Promise.resolve();
  context.resetMailBatchState();
  vm.runInContext("mailSelection.add('mail-1')", context);
  const fresh = context.runMailBatch('archive');
  await Promise.resolve();
  assert.equal(calls, 2);
  assert.equal(vm.runInContext('mailBatchBusy', context), true);
  first.resolve({ results: [{ id: 'mail-1', status: 'done' }] });
  await old;
  assert.equal(vm.runInContext('mailBatchBusy', context), true);
  second.resolve({ results: [{ id: 'mail-1', status: 'done' }] });
  await fresh;
  assert.equal(vm.runInContext('mailBatchBusy', context), false);
});

test('mini-expand stores the sidebar preference in shared preferences and updates renderer state', async () => {
  const calls = [];
  let rendered = 0;
  const context = vm.createContext({
    state: { week: 'old-day' }, sidebarCollapsed: true, compactSidebarExpanded: false, collapsedFolderBranches: new Set(),
    localPreferences: { setItem: (key, value) => calls.push([key, value]) },
    localStorage: { setItem: () => assert.fail('Legacy renderer storage must not be used') },
    window: { innerWidth: 800 }, renderSidebar() { rendered++; }, T, timeZone: 'UTC',
    calendarDate: value => `civil:${value}`, loadView: async () => { calls.push(['loadView']); },
  });
  vm.runInContext(sidebarSource.slice(sidebarSource.indexOf('async function handleSidebarAction('), sidebarSource.indexOf('let folderMenu')), context);
  await context.handleSidebarAction({ dataset: { action: 'mini-expand' } });
  assert.equal(context.sidebarCollapsed, false);
  assert.equal(context.compactSidebarExpanded, true);
  assert.deepEqual(calls, [['aster-sidebar-collapsed', 'false']]);
  assert.equal(rendered, 1);
  context.window.innerWidth = 1200;
  await context.handleSidebarAction({ dataset: { action: 'mini-expand' } });
  assert.equal(context.compactSidebarExpanded, false);
  await context.handleSidebarAction({ dataset: { action: 'mini-day', date: '2026-11-04' } });
  assert.equal(context.state.week, 'civil:2026-11-04');
  assert.deepEqual(calls.at(-1), ['loadView']);
});

test('folder tree unread counters ignore non-numeric or hostile values and clamp valid counts', () => {
  const folders = [
    { id: 'inbox-id', wellKnown: 'inbox', name: 'Inbox', unread: '12' },
    { id: 'custom-a', name: 'Alpha', unread: '"><img src=x onerror=alert(1)>' },
    { id: 'custom-b', name: 'Beta', unread: 57.9 },
    { id: 'custom-c', name: 'Gamma', unread: -3 },
  ];
  const context = vm.createContext({
    state: { view: 'mail', folder: 'inbox', demo: false, folders },
    systemFolders: [['inbox', 'Inbox', 'inbox']], collapsedFolderBranches: new Set(),
    window: { asterFolders: require('../src/folders.js') },
    esc: value => String(value).replace(/[<>&"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[char])),
    icon: () => '', tr: value => value,
  });
  vm.runInContext(sidebarSource.slice(sidebarSource.indexOf('function renderFolderTree('), sidebarSource.indexOf('function miniMonthHTML(')), context);
  const html = context.renderFolderTree();
  assert.match(html, /<span class="count">12<\/span>/);
  assert.match(html, /<span class="count">57<\/span>/);
  assert.equal((html.match(/class="count"/g) || []).length, 2);
  assert.doesNotMatch(html, /<img|onerror=alert/);
});

test('update progress attributes are clamped numbers rather than raw strings', () => {
  const source = fs.readFileSync(require.resolve('../src/updates-ui.js'), 'utf8');
  const dialog = { open: true }, status = {}, actions = {};
  const notes = { dataset: {}, contains: () => false, set innerHTML(_value) {}, replaceChildren() {} };
  const panel = { dataset: { installFlow: 'true' }, firstElementChild: status, children: [status, notes, actions], get innerHTML() { return status.innerHTML + actions.innerHTML; } };
  const context = vm.createContext({
    errorText: require('../src/errors.js').message,
    document: { visibilityState: 'visible', querySelector: selector => selector === '#modal' ? dialog : selector === '#updates-panel' ? panel : { classList: { toggle() {} } }, addEventListener() {} },
    window: { aster: {}, asterI18n: { locale: 'en-GB' }, addEventListener() {} },
    tr: value => value, bytes: value => `${value} B`, esc: value => String(value).replace(/[<>&"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[char])),
    modalBusy: false, modalDirty: false, modalSequence: 0, api: async () => assert.fail('Unexpected request'),
    modal() {}, toast() {}, clearTimeout() {}, setTimeout: callback => callback(),
  });
  vm.runInContext(source, context);
  const base = { installed: '0.1.24', status: 'downloading', autoCheck: true, available: { version: '0.1.25', size: 400 }, error: '', received: 100 };
  for (const [progress, expected] of [['"><img src=x onerror=alert(1)>', '0'], [250, '100'], [-5, '0'], [33.7, '33.7'], [Infinity, '0'], [NaN, '0']]) {
    context.receiveUpdate({ ...base, progress });
    const value = panel.innerHTML.match(/<progress max="100" value="([^"]*)"/);
    assert.ok(value, String(progress));
    assert.equal(value[1], expected);
    assert.doesNotMatch(panel.innerHTML, /<img|onerror=alert\(1\)>/);
  }
});

test('module buttons and view heights escape titles and clamp finite heights', () => {
  const esc = value => String(value).replace(/[<>&"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[char]));
  const buttonContext = vm.createContext({
    connectedModules: [{ id: 'm', enabled: true, error: null, commands: [{ id: 'c', slot: 'topbar', title: '<b>Module title</b>' }] }],
    esc, tr: value => `TR:${value}`,
  });
  vm.runInContext(modulesSource.slice(modulesSource.indexOf('function moduleButtons('), modulesSource.indexOf('function moduleViewSlot(')), buttonContext);
  const buttons = buttonContext.moduleButtons('topbar');
  assert.match(buttons, /&lt;b&gt;Module title&lt;\/b&gt;/);
  assert.doesNotMatch(buttons, /TR:|<b>/);
  const viewContext = vm.createContext({ esc });
  vm.runInContext(modulesSource.slice(modulesSource.indexOf('function moduleViewSlot('), modulesSource.indexOf('function moduleMeetingControls(')), viewContext);
  const item = { id: 'm' };
  const height = value => Number(viewContext.moduleViewSlot(item, { id: 'v', title: '<i>t</i>', height: value }).match(/style="height:(\d+)px"/)[1]);
  assert.equal(height('"><script>alert(1)</script>'), 220);
  assert.equal(height(undefined), 220);
  assert.equal(height(Infinity), 220);
  assert.equal(height(9999), 500);
  assert.equal(height(50), 100);
  assert.equal(height(333.6), 334);
  assert.match(viewContext.moduleViewSlot(item, { id: 'v', title: '<i>t</i>', height: 200 }), /&lt;i&gt;t&lt;\/i&gt;/);
});

function calendarTimelineFixture(workSchedule, nowISO) {
  const context = vm.createContext({
    T, timeZone: 'Europe/Berlin', notificationPreferences: { workSchedule }, state: { account: { username: 'me@example.test' } },
    window: { asterWorkSchedule: S, asterCalendarLayout: L, asterEvents: E },
    addDays: (value, days) => T.add(value, { days }, 'Europe/Berlin'),
    dayKey: value => T.wall(value, 'Europe/Berlin').slice(0, 10),
    dateFormat: () => '', civil: value => T.civil(value, 'Europe/Berlin'), calendarEvents: () => [], esc: value => String(value), tr: value => value, time: () => '',
    NodeDate: Date, now: nowISO ? Date.parse(nowISO) : Date.parse('2026-11-04T10:00:00Z'),
  });
  vm.runInContext(calendarSource.slice(calendarSource.indexOf('function timelineMarkup('), calendarSource.indexOf('function updateCurrentTime(')), context);
  return { context, markup: (day, schedule) => { context.notificationPreferences.workSchedule = schedule; return context.timelineMarkup(T.fromWall(`${day}T00:00`, 'Europe/Berlin', false), 'day', []); } };
}

test('calendar timeline uses wall-clock hour labels on DST transitions without duplicate or wrapped hours', () => {
  const { markup } = calendarTimelineFixture(null);
  const allDays = { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' };
  const parse = html => [...html.matchAll(/<div class="timeline-hour" style="top:([-\d.]+)px"><span>([\d:]+)<\/span><\/div>/g)].map(([, top, label]) => `${label}@${Number(top)}`);
  // Fall back: 02:00 occurs twice; wall-clock hours 00:00..23:00 appear once each, with the repeated hour 60px taller.
  assert.deepEqual(parse(markup('2026-10-25', allDays)), [
    '00:00@0', '01:00@60', '02:00@120', '03:00@240', '04:00@300', '05:00@360', '06:00@420', '07:00@480',
    '08:00@540', '09:00@600', '10:00@660', '11:00@720', '12:00@780', '13:00@840', '14:00@900', '15:00@960',
    '16:00@1020', '17:00@1080', '18:00@1140', '19:00@1200', '20:00@1260', '21:00@1320', '22:00@1380', '23:00@1440',
  ]);
  assert.match(markup('2026-10-25', allDays), /class="timeline-track" style="height:1499px"/);
  // Spring forward: 02:00 does not exist and is skipped instead of being labelled as the next hour.
  assert.deepEqual(parse(markup('2026-03-29', allDays)), [
    '00:00@0', '01:00@60', '03:00@120', '04:00@180', '05:00@240', '06:00@300', '07:00@360', '08:00@420',
    '09:00@480', '10:00@540', '11:00@600', '12:00@660', '13:00@720', '14:00@780', '15:00@840', '16:00@900',
    '17:00@960', '18:00@1020', '19:00@1080', '20:00@1140', '21:00@1200', '22:00@1260', '23:00@1320',
  ]);
  assert.deepEqual(parse(markup('2026-03-29', { ...allDays, end: '06:00' })), ['00:00@0', '01:00@60', '03:00@120', '04:00@180', '05:00@240']);
  assert.deepEqual(parse(markup('2026-10-25', { ...allDays, start: '02:00', end: '05:00' })), ['02:00@0', '03:00@120', '04:00@180']);
  assert.deepEqual(parse(markup('2026-11-04', { ...allDays, start: '09:00', end: '18:00' })), ['09:00@0', '10:00@60', '11:00@120', '12:00@180', '13:00@240', '14:00@300', '15:00@360', '16:00@420', '17:00@480']);
});

test('widget timeline uses the same wall-clock hours on DST transition days', () => {
  for (const [day, now, schedule, expected, height] of [
    ['2026-10-25', '2026-10-25T10:00:00Z', { days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '18:00' },
      ['09:00@0', '10:00@60', '11:00@120', '12:00@180', '13:00@240', '14:00@300', '15:00@360', '16:00@420', '17:00@480'], 540],
    ['2026-03-29', '2026-03-29T00:30:00Z', { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '06:00' },
      ['00:00@0', '01:00@60', '03:00@120', '04:00@180', '05:00@240'], 300],
    ['2026-10-25', '2026-10-24T22:10:00Z', { days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' },
      ['00:00@0', '01:00@60', '02:00@120', '03:00@240', '04:00@300', '05:00@360', '06:00@420', '07:00@480', '08:00@540', '09:00@600', '10:00@660', '11:00@720', '12:00@780', '13:00@840', '14:00@900', '15:00@960', '16:00@1020', '17:00@1080', '18:00@1140', '19:00@1200', '20:00@1260', '21:00@1320', '22:00@1380', '23:00@1440'], 1499],
  ]) {
    const stamp = Date.parse(now);
    const nodes = Object.fromEntries(['#connection', '#updated', '#error', '#meetings', '.day-scroll'].map(key => [key, { scrollTop: 0, hidden: false, textContent: '', innerHTML: '' }]));
    const context = vm.createContext({
      tr: value => value, Date: class extends Date { static now() { return stamp; } },
      window: { asterWorkSchedule: S, asterTime: T, asterEvents: E, asterCalendarLayout: L, asterThemeSdk: require('../src/theme-sdk.js'),
        asterI18n: { language: 'ru', setLanguage() {} }, asterWidget: { onUpdate() {}, state: () => new Promise(() => {}), action: async () => ({ ok: true }) } },
      document: { querySelector: key => nodes[key], body: { classList: { toggle() {} }, style: { removeProperty() {} } }, addEventListener() {} }, setInterval() {},
    });
    vm.runInContext(widgetSource, context);
    context.render({ connected: true, timeZone: 'Europe/Berlin', theme: 'light', lastPoll: new Date(stamp).toISOString(), events: [], calendarEvents: [], workSchedule: schedule });
    const html = nodes['#meetings'].innerHTML;
    const parsed = [...html.matchAll(/<div class="hour" style="top:([-\d.]+)px"><time>([\d:]+)<\/time><\/div>/g)].map(([, top, label]) => `${label}@${Number(top)}`);
    assert.deepEqual(parsed, expected, day);
    assert.match(html, new RegExp(`<div class="day-track" style="height:${height}px">`));
  }
});

const test = require('node:test');
test('mail search compares received dates in the configured time zone across DST boundaries', () => {
  const assert = require('node:assert/strict');
  const search = require('../src/mail-search.js');
  const date = '2026-03-29', criteria = { start: date, end: date };
  for (const [zone, before, first, last, after] of [
    ['Europe/Moscow', '2026-03-28T20:59:59Z', '2026-03-28T21:00:00Z', '2026-03-29T20:59:59Z', '2026-03-29T21:00:00Z'],
    ['Europe/Berlin', '2026-03-28T22:59:59Z', '2026-03-28T23:00:00Z', '2026-03-29T21:59:59Z', '2026-03-29T22:00:00Z'],
    ['America/Los_Angeles', '2026-03-29T06:59:59Z', '2026-03-29T07:00:00Z', '2026-03-30T06:59:59Z', '2026-03-30T07:00:00Z'],
  ]) {
    assert.deepEqual([before, first, last, after].map(date => search.matchesDate(date, criteria, zone)), [false, true, true, false]);
  }
  for (const stamp of ['2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z']) {
    assert.equal(search.matchesDate(stamp, { start: '2026-10-25', end: '2026-10-25' }, 'Europe/Berlin'), true);
  }
  assert.equal(search.query(criteria, { padDates: true }), 'received:03/27/2026..03/31/2026');
});
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { OWAClient } = require('../desktop/owa.cjs');
const source = fs.readFileSync(require.resolve('../src/mail-ui.js'), 'utf8');
const S = require('../src/mail-search.js');
function client(handler) {
  const calls = [];
  const value = new OWAClient({ server: 'https://mail.example.com', username: 'fictional', password: 'fictional' }, async (url, options) => {
    const body = JSON.parse(options.body).Body; calls.push({ url, body });
    return { status: 200, text: JSON.stringify({ Body: await handler(body) }) };
  }, async () => 'canary');
  value.canary = 'canary'; return { value, calls };
}
function renderer(extra = {}) {
  const context = vm.createContext({ tr: value => value, timeZone: 'UTC', state: {}, contactHistoryBody: () => '', mountContactHistory() {}, ...extra });
  vm.runInContext(source.slice(source.indexOf('function mailRecipientDetails(')), context);
  return context;
}
test('calendar and personal contact search use OWA FindItem AQS without a loaded calendar window or EWS', async () => {
  const { value, calls } = client(body => ({ RootFolder: { Items: body.ParentFolderIds[0].Id === 'calendar' ? [{ ItemId: { Id: 'event' }, Subject: 'Fictional event', Start: '2027-06-01T09:00:00Z', End: '2027-06-01T10:00:00Z', CalendarItemType: 'RecurringMaster' }] : [{ ItemId: { Id: 'contact' }, DisplayName: 'Fictional person', EmailAddresses: [{ Value: 'person@example.com' }] }], IncludesLastItemInRange: false, IndexedPagingOffset: body.Paging.Offset + 50 } }));
  const event = await value.search({ kind: 'calendar', query: 'budget', offset: 0 });
  assert.equal(event.items[0].start, '2027-06-01T09:00:00.000Z'); assert.equal(event.items[0].recurring, true);
  const contact = await value.search({ kind: 'contacts', query: 'person@example.com', offset: 50 });
  assert.equal(contact.items[0].email, 'person@example.com'); assert.equal(contact.nextOffset, 100);
  assert.equal(calls[0].body.QueryString.Value, 'budget'); assert.equal(calls[1].body.Paging.Offset, 50);
  assert.equal(calls.every(call => call.url.includes('/owa/service.svc')), true);
  assert.equal(calls.some(call => call.body.CalendarView || call.body.RangeStart), false);
});
test('invalid search kinds, offsets and stalled pages fail without silent partial success', async () => {
  const { value, calls } = client(() => ({ RootFolder: { Items: [], IncludesLastItemInRange: false } }));
  await assert.rejects(value.search({ kind: 'tasks', query: 'x' }), /тип/);
  await assert.rejects(value.search({ kind: 'calendar', query: 'x', offset: -1 }), /запрос/);
  assert.equal(calls.length, 0);
  await assert.rejects(value.search({ kind: 'calendar', query: 'x' }), /продвинул/);
});
test('mail filters compile bounded AQS with explicit US dates, quoted people and inclusive ranges', () => {
  assert.equal(S.query({ text: 'budget OR report', from: 'Alex Example', to: 'person@example.com', start: '2026-11-01', end: '2026-11-10', attachments: 'yes' }), '(budget OR report) AND from:"Alex Example" AND to:"person@example.com" AND received:11/01/2026..11/10/2026 AND hasattachment:true');
  assert.equal(S.query({ text: 'Иванов', folder: 'inbox' }), 'Иванов');
  assert.equal(S.query({ text: 'Иванов OR Петров' }), 'Иванов OR Петров');
  assert.equal(S.query({ folder: 'inbox' }), '*');
  assert.equal(S.query({ start: '2026-11-01', attachments: 'no' }), 'received:>=11/01/2026 AND hasattachment:false');
  assert.equal(S.query({ end: '2026-11-10' }), 'received:<=11/10/2026');
  for (const input of [{ from: 'a" OR from:b' }, { to: 'a\\b' }, { from: {} }, { start: '2026-02-30' }, { start: '2026-13-01' }, { start: '2026-11-10', end: '2026-11-01' }, { attachments: 'maybe' }, { text: 'x'.repeat(2001) }, { text: 'x'.repeat(1999), from: 'a' }]) assert.throws(() => S.query(input));
});
test('folder filters keep mail on the OWA search engine and isolate sessions by folder', async () => {
  const { value, calls } = client(body => {
    if (!Object.hasOwn(body, 'Query')) return {};
    const scope = body.SearchScope[0];
    const folder = scope.FolderScope.BaseFolderId.Id;
    assert.equal(scope.IsDeepTraversal, false);
    const sender = ['Confluence', 'from:"Confluence"'].includes(body.Query) ? 'Confluence' : body.Query === 'Иванов' ? 'Иванов' : null;
    assert.ok(sender, 'The query must reach ExecuteSearch with its original text or sender filter');
    return { SearchResults: { Items: [{ ItemId: { Id: folder + ':' + body.ResultRowOffset }, Subject: sender }] } };
  });
  const search = (criteria, offset = 0) => value.search({ kind: 'mail', query: S.query(criteria), folder: criteria.folder, offset });
  assert.equal((await search({ text: 'Confluence', folder: 'inbox' })).items[0].subject, 'Confluence');
  assert.equal((await search({ from: 'Confluence', folder: 'inbox' })).items[0].subject, 'Confluence');
  assert.equal((await search({ text: 'Иванов', folder: 'inbox' })).items[0].id, 'inbox:0');
  assert.equal((await search({ text: 'Иванов', folder: 'inbox' }, 50)).items[0].id, 'inbox:50');
  assert.equal((await search({ text: 'Иванов', folder: 'custom-folder' }, 50)).items[0].id, 'custom-folder:50');
  const runs = calls.filter(call => call.url.includes('action=ExecuteSearch'));
  assert.equal(runs.length, 5);
  assert.equal(runs[2].body.SearchSessionId, runs[3].body.SearchSessionId);
  assert.notEqual(runs[3].body.SearchSessionId, runs[4].body.SearchSessionId);
  const starts = calls.filter(call => call.url.includes('action=StartSearchSession'));
  assert.deepEqual(starts.map(call => call.body.SearchScope), [0, 1, 2, 4].map(index => runs[index].body.SearchScope));
  for (const folder of [{}, false, null, 0, ' ', 'x'.repeat(16001), 'folder\n']) {
    await assert.rejects(value.search({ kind: 'mail', query: 'report', folder }));
  }
});
test('a completed empty OWA search may omit the Items array', async () => {
  const { value } = client(() => ({ RootFolder: { TotalItemsInView: 0, IncludesLastItemInRange: true } }));
  assert.deepEqual(await value.search({ kind: 'mail', query: '*', folder: 'inbox' }),
    { items: [], more: false, nextOffset: 0 });
  const malformed = client(() => ({ RootFolder: { TotalItemsInView: 1, IncludesLastItemInRange: true } }));
  await assert.rejects(malformed.value.search({ kind: 'mail', query: '*', folder: 'inbox' }), /FindItem/);
});
test('folder-only search omits AQS and rejects stalled pages and access errors', async () => {
  const { value, calls } = client(() => ({ RootFolder: { Items: [], IncludesLastItemInRange: true } }));
  assert.equal((await value.search({ query: '*', folder: 'inbox' })).more, false);
  assert.equal(calls[0].body.QueryString, undefined);
  const stalled = client(() => ({ RootFolder: { Items: [], IncludesLastItemInRange: false, IndexedPagingOffset: 50 } }));
  await assert.rejects(stalled.value.search({ query: '*', folder: 'inbox' }), /продвинул/);
  const denied = client(() => ({ ResponseMessages: { Items: [{ ResponseCode: 'ErrorAccessDenied' }] } }));
  await assert.rejects(denied.value.search({ query: '*', folder: 'inbox' }), /ErrorAccessDenied/);
});
test('advanced filters search only mail and retain folder/unread/flag constraints on every page', async () => {
  const calls = [];
  const context = renderer({ api: async (_operation, data) => { calls.push(data); return { items: [], more: false }; } });
  await context.searchMailbox('from:"alex@example.com"', 'unread', 50, { folder: 'inbox' });
  assert.equal(calls.length, 1); assert.equal(calls[0].folder, 'inbox'); assert.equal(calls[0].offset, 50);
  assert.equal(calls[0].query, '(from:"alex@example.com") AND read:no');
  calls.length = 0;
  await context.searchMailbox('*', 'flagged', 0, { folder: 'inbox' });
  assert.equal(calls.length, 1); assert.equal(calls[0].query, 'isflagged:true');
});
test('date search skips filtered candidate pages without losing the raw Exchange offset', async () => {
  const calls = [];
  const context = renderer({ timeZone: 'Europe/Moscow', window: { asterMailSearch: S },
    api: async (_operation, data) => {
      calls.push(data);
      return data.offset ? { items: [{ date: '2026-03-28T21:00:00Z' }], nextOffset: 3, more: true } :
        { items: [{ date: '2026-03-28T20:59:59Z' }], nextOffset: 2, more: true };
    },
  });
  const criteria = { start: '2026-03-29', end: '2026-03-29', folder: 'inbox' };
  const page = await context.searchMailbox(S.query(criteria), 'unread', 0, criteria);
  assert.equal(page.items.length, 1);
  assert.equal(page.nextOffset, 3);
  assert.equal(page.more, true);
  assert.deepEqual(calls.map(call => call.offset), [0, 2]);
  assert.ok(calls.every(call => call.folder === 'inbox' && call.query === '(received:03/27/2026..03/31/2026) AND read:no'));
});
test('demo filters require the requested sender, To recipient, UTC day, folder and attachment state together', () => {
  const message = { from: { name: 'Alex', email: 'alex@example.com' }, to: [{ email: 'to@example.com' }], cc: [{ email: 'cc@example.com' }], folder: 'inbox', hasAttachments: true, date: '2026-11-10T23:59:59Z', subject: 'Budget', text: 'Report', attachments: [] };
  const criteria = { from: 'alex', to: 'to@example.com', folder: 'inbox', start: '2026-11-10', end: '2026-11-10', attachments: 'yes', text: 'report' };
  assert.equal(S.matches(message, criteria, 'UTC'), true);
  for (const patch of [{ to: 'cc@example.com' }, { from: 'other' }, { folder: 'sentitems' }, { end: '2026-11-09', start: '' }, { attachments: 'no' }]) assert.equal(S.matches(message, { ...criteria, ...patch }, 'UTC'), false);
  assert.equal(S.matches({ ...message, date: null }, criteria, 'UTC'), false);
});
test('one failed search source preserves other results and reports the failure; mail paging stays independent', async () => {
  const calls = [];
  const context = renderer({ api: async (_method, data) => {
    calls.push(data);
    if (data.kind === 'calendar') throw new Error('Calendar access denied');
    return { items: [{ id: data.kind }], more: false };
  } });
  const result = await context.searchMailbox('budget', 'all');
  assert.equal(result.items[0].id, 'mail'); assert.equal(result.related.contacts.items[0].id, 'contacts');
  assert.match(result.related.calendar.error, /access denied/); assert.equal(calls.length, 3);
  calls.length = 0;
  await context.searchMailbox('budget', 'all', 50);
  assert.equal(calls.length, 1); assert.equal(calls[0].kind, 'mail'); assert.equal(calls[0].offset, 50);
});
test('demo search finds body text, cc recipients and attachment names as well as standalone events and contacts', () => {
  const context = renderer({ window: {}, structuredClone });
  vm.runInContext(fs.readFileSync(require.resolve('../src/demo.js'), 'utf8'), context);
  for (const query of ['План проекта.pdf', 'irina.novikova@example.com', 'приоритетах']) assert.ok(context.demoMailSearch(query).items.length, query);
  const result = context.demoMailSearch('Анна');
  assert.ok(result.items.length); assert.ok(result.related.calendar.items.length); assert.ok(result.related.contacts.items.length);
});
test('contact directory results cannot repaint a closed dialog or overwrite another recipient with a similar name', async () => {
  let resolve, updates = 0;
  const dialog = { open: true }, fields = new Map();
  const context = renderer({ state: { account: {}, generation: 1, contacts: [], demo: false }, modalBusy: false, modalSequence: 0,
    colleagues: () => [], avatar: () => '', icon: () => '', esc: value => String(value),
    $: selector => selector === '#modal' ? dialog : { querySelector: selector => { updates++; if (!fields.has(selector)) fields.set(selector, {}); return fields.get(selector); } },
    api: () => new Promise(done => { resolve = done; }),
    modal() { context.modalSequence++; },
  });
  const pending = context.openContactCard({ name: 'Same Name', email: 'one@example.com' }, true);
  dialog.open = false; resolve({ items: [{ name: 'Same Name', email: 'other@example.com' }] }); await pending;
  assert.equal(updates, 0);
  dialog.open = true;
  const next = context.openContactCard({ name: 'Same Name', email: 'one@example.com' }, true);
  resolve({ items: [{ name: 'Same Name', email: 'other@example.com', company: 'Wrong company' }] }); await next;
  assert.equal(context.currentContactCard().person.email, 'one@example.com');
  assert.equal(context.currentContactCard().person.company, undefined);
  assert.doesNotMatch(fields.get('[data-contact-field="status"]').textContent, /Сведения из справочника/);
});

test('pending object pages are discarded after navigation or account retirement', async () => {
  let finish, renders = 0;
  const group = { items: [{ id: 'first' }], nextOffset: 50 };
  const state = { generation: 1, query: 'old', searchObjects: { calendar: group } };
  const context = renderer({ state, api: () => new Promise(resolve => { finish = resolve; }), renderMessages() { renders++; } });
  const pending = context.moreSearchObjects('calendar');
  state.generation++; state.query = 'new'; state.searchObjects = null;
  finish({ items: [{ id: 'stale' }], more: false }); await pending;
  assert.equal(state.searchObjects, null); assert.equal(renders, 0);
});
test('mail source failure is visible even when calendar search succeeds', async () => {
  const context = renderer({ api: async (_method, data) => {
    if (data.kind === 'mail') throw new Error('Mail search unavailable');
    return { items: [{ id: data.kind }], more: false };
  } });
  const result = await context.searchMailbox('budget', 'all');
  assert.equal(result.items.length, 0); assert.match(result.related.mail.error, /unavailable/);
  assert.equal(result.related.calendar.items[0].id, 'calendar');
});

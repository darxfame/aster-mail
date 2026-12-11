const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const P = require('../desktop/protocol.cjs');
const source = fs.readFileSync(require.resolve('../src/app.js'), 'utf8');
const functions = source.slice(source.indexOf('function applyMessageRead('), source.indexOf('function rsvpButtons('));
function reader(api) {
  const state = { generation: 1, folder: 'inbox', query: '', filter: 'unread', offset: 2, events: [], folders: [{ id: 'inbox-id', wellKnown: 'inbox', unread: 2 }], messages: ['a', 'b'].map(id => ({ id, read: false, changeKey: `key-${id}`, parentId: 'inbox-id' })) };
  const errors = [], nodes = { '#reader': { contains: () => false } };
  let focused;
  const context = vm.createContext({ closeMailAttachmentPreview() {}, window: { asterLoading: require('../src/loading-ui.js') }, errorText: require('../src/errors.js').message, tr: value => value, esc: value => value, state, api, messageOpenSequence: 0, readingMessages: new Map(), ref: m => ({ id: m.id, changeKey: m.changeKey }), document: { body: { classList: { add() {} } }, querySelectorAll: () => state.messages.map(message => ({ dataset: { id: message.id }, focus() { focused = message.id; } })) }, $: key => nodes[key] || {}, icon: () => '', clearError() { errors.length = 0; }, renderMail() { nodes['#reader'].innerHTML = 'Message list'; }, renderMessages() {}, renderReader() {}, renderSidebar() {}, showError: error => errors.push(error.message) });
  context.window.asterEvents = require('../src/events.js');
  context.window.asterMeetingConflicts = require('../src/meeting-conflicts.js');
  const meetingUI = fs.readFileSync(require.resolve('../src/meeting-ui.js'), 'utf8');
  vm.runInContext(meetingUI.slice(0, meetingUI.indexOf('function meetingConflictMarkup(')), context);
  vm.runInContext(functions, context);
  context.document.querySelector = () => null;
  context.toast = () => {};
  const mailUI = fs.readFileSync(require.resolve('../src/mail-ui.js'), 'utf8');
  vm.runInContext(mailUI.slice(mailUI.indexOf('const pendingReturnLater'), mailUI.indexOf('function navigateMailMessage(')), context);
  return { context, state, errors, nodes, get focused() { return focused; }, open: id => context.openMessage(id) };
}
test('back navigation remains available in failed and reconnecting reader states', async () => {
  for (const connectionError of [false, true]) {
    const r = reader(async () => { throw Object.assign(new Error('OWA GetItem: HTTP 404'), { connectionError }); });
    await r.open('a');
    assert.match(r.nodes['#reader'].innerHTML, /data-action="back-to-list"/);
    r.context.returnToMailList();
    assert.equal(r.state.selected, null); assert.equal(r.state.recoverMessage, null);
    assert.equal(r.errors.length, 0); assert.equal(r.focused, 'a');
  }
});
test('returning to the list while loading prevents a late message from opening or being marked read', async () => {
  let finish; const calls = [];
  const r = reader((operation) => { calls.push(operation); return new Promise(resolve => { finish = resolve; }); });
  const pending = r.open('a');
  assert.match(r.nodes['#reader'].innerHTML, /data-action="back-to-list"/);
  r.context.returnToMailList();
  finish({ id: 'a', read: false }); await pending;
  assert.deepEqual(calls, ['message']);
  assert.equal(r.nodes['#reader'].innerHTML, 'Message list'); assert.equal(r.state.selected, null);
});
test('opening mail marks the actual message read before loading meeting status', async () => {
  const calls = [];
  const r = reader(async (operation, data) => { calls.push([operation, data]); return operation === 'message' ? { ...r.state.messages.find(m => m.id === data.id), meeting: { id: 'meeting' } } : operation === 'change' ? { changeKey: 'fresh' } : {}; });
  await r.open('a');
  assert.deepEqual(calls.map(c => c[0]), ['message', 'change', 'eventDetails']);
  assert.equal(calls[1][1].ref.id, 'a'); assert.equal(calls[1][1].value, true);
  assert.equal(r.state.messages[0].read, true); assert.equal(r.state.folders[0].unread, 1);
  assert.equal(r.state.offset, 1); assert.equal(r.state.selected.changeKey, 'fresh');
});
test('switching while a meeting loads never marks the newly selected message with the old reference', { timeout: 5000 }, async () => {
  let finishEvent; const changes = [];
  const r = reader(async (operation, data) => {
    if (operation === 'message') return { ...r.state.messages.find(m => m.id === data.id), ...(data.id === 'a' ? { meeting: { id: 'meeting' } } : {}) };
    if (operation === 'eventDetails') return new Promise(resolve => { finishEvent = resolve; });
    changes.push(data.ref.id); return { changeKey: `updated-${data.ref.id}` };
  });
  const first = r.open('a');
  while (!finishEvent) await new Promise(resolve => setImmediate(resolve));
  await r.open('b'); finishEvent({ response: 'Accept' }); await first;
  assert.deepEqual(changes, ['a', 'b']); assert.equal(r.state.selected.id, 'b'); assert.equal(r.state.selected.read, true); assert.equal(r.state.folders[0].unread, 0);
});
test('failed mark-read preserves unread state and count and reports the failure', async () => {
  const r = reader(async (operation, data) => { if (operation === 'message') return { ...r.state.messages.find(m => m.id === data.id) }; throw new Error('offline'); });
  await r.open('a'); assert.equal(r.state.messages[0].read, false); assert.equal(r.state.folders[0].unread, 2); assert.match(r.errors[0], /не удалось отметить/);
});
test('server-read detail reconciles stale list and folder count without another mutation', async () => {
  const r = reader(async operation => { assert.equal(operation, 'message'); return { id: 'a', read: true }; });
  await r.open('a'); assert.equal(r.state.messages[0].read, true); assert.equal(r.state.folders[0].unread, 1);
  r.context.applyMessageRead(r.state.selected, true, 'inbox'); assert.equal(r.state.folders[0].unread, 1);
  r.context.applyMessageRead(r.state.selected, false, 'inbox'); assert.equal(r.state.folders[0].unread, 2);
});
test('unread folder requests filter on server before paging, including older unread items', () => {
  const body = P.findItems('inbox', 50, 'unread').Body;
  assert.equal(body.ViewFilter, 'Unread'); assert.equal(body.Paging.Offset, 50);
  assert.equal(P.findItems('inbox', 0, 'flagged').Body.ViewFilter, 'Flagged');
  assert.throws(() => P.findItems('inbox', 0, 'invalid'));
});
test('mail requests and normalizes the server conversation ID without guessing by subject', () => {
  assert.deepEqual(P.findItems('inbox').Body.ItemShape.AdditionalProperties, [P.property('ConversationId')]);
  assert.equal(P.findItems('contacts').Body.ItemShape.AdditionalProperties, undefined);
  const item = { ItemId: { Id: 'message' }, Subject: 'Same subject' };
  assert.equal(P.message({ ...item, ConversationId: { Id: 'exchange-thread' } }).conversationId, 'exchange-thread');
  assert.equal(P.message(item).conversationId, undefined);
});
test('signature numeric CR and LF entities become line breaks without decoding HTML markup in plain text', () => {
  const entry = (key, value) => `<DictionaryEntry><DictionaryKey><Value>${key}</Value></DictionaryKey><DictionaryValue><Value>${P.escapeXML(value)}</Value></DictionaryValue></DictionaryEntry>`;
  const raw = `&#xD;\nС уважением,&#xD;\nАнна.&#13;\n&#xD;\nПочта: example@example.com&#xA;Моб.: +7`;
  const data = P.parseSOAP(`<Envelope><ResponseCode>NoError</ResponseCode><Dictionary>${entry('signaturetext', raw)}${entry('signaturehtml', '<div>Анна</div>&#xD;\n<p>Почта</p>')}</Dictionary></Envelope>`);
  const result = P.signatureFromConfiguration(data);
  assert.equal(result.text, '\nС уважением,\nАнна.\n\nПочта: example@example.com\nМоб.: +7');
  assert.equal(result.html, '<div>Анна</div>\n<p>Почта</p>');
});
test('late mail rendering after navigating to contacts ignores removed DOM nodes', () => {
  const context = vm.createContext({ errorText: require('../src/errors.js').message, tr: value => value, state: { view: 'contacts', selected: { id: 'a' } }, $: () => null });
  for (const [start, end] of [['function renderMail()', 'function renderMessages()'], ['function renderMessages()', 'function applyMessageRead('], ['function renderReader()', 'function calendarEvents(']]) {
    const from = source.indexOf(start), to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from);
    vm.runInContext(source.slice(from, to), context);
  }
  assert.doesNotThrow(() => context.renderMessages()); assert.doesNotThrow(() => context.renderReader()); assert.doesNotThrow(() => context.renderMail());
});

test('rapid keyboard-style opens discard an older detail response without marking it read', async () => {
  const pending = new Map(), changes = [];
  const r = reader(async (operation, data) => {
    if (operation === 'message') return new Promise(resolve => pending.set(data.id, resolve));
    changes.push(data.ref.id); return { changeKey: 'fresh' };
  });
  const first = r.open('a'), second = r.open('b');
  pending.get('b')({ ...r.state.messages[1], text: 'latest' }); await second;
  pending.get('a')({ ...r.state.messages[0], text: 'stale' }); await first;
  assert.equal(r.state.selected.id, 'b'); assert.equal(r.state.selected.text, 'latest');
  assert.deepEqual(changes, ['b']); assert.equal(r.state.messages[0].read, false);
});

test('revisit later waits for mark-read, uses the fresh key and restores unread count and filter position', async () => {
  let finishRead; const calls = [];
  const r = reader(async (operation, data) => {
    if (operation === 'message') return { ...r.state.messages[0] };
    calls.push(data);
    return data.value ? new Promise(resolve => { finishRead = resolve; }) : { changeKey: 'unread-key' };
  });
  const opening = r.open('a');
  while (!finishRead) await new Promise(resolve => setImmediate(resolve));
  const button = { isConnected: true };
  const returning = r.context.returnToMessageLater(button);
  finishRead({ changeKey: 'read-key' }); await opening; await returning;
  assert.deepEqual(calls.map(call => call.value), [true, false]);
  assert.equal(calls[1].ref.changeKey, 'read-key');
  assert.equal(r.state.messages[0].read, false); assert.equal(r.state.messages[0].changeKey, 'unread-key');
  assert.equal(r.state.folders[0].unread, 2); assert.equal(r.state.offset, 2);
  assert.equal(r.state.selected, null); assert.equal(r.focused, 'a'); assert.equal(button.disabled, false);
});
test('revisit later never closes a newer reader or an open composer and never changes another account', async () => {
  for (const scenario of ['reader', 'composer', 'account', 'folder']) {
    let finish;
    const r = reader(async (operation, data) => operation === 'message' ? { ...r.state.messages.find(message => message.id === data.id), read: true } : new Promise(resolve => { finish = resolve; }));
    await r.open('a'); const message = r.state.selected;
    const returning = r.context.returnToMessageLater({ isConnected: true });
    if (scenario === 'reader') await r.open('b');
    if (scenario === 'composer') r.context.document.querySelector = () => ({});
    if (scenario === 'account') r.state.account = { sessionId: 'another-account' };
    if (scenario === 'folder') r.state.generation++;
    finish({ changeKey: 'unread-key' }); await returning;
    assert.notEqual(r.state.selected, null);
    assert.equal(r.state.selected.id, scenario === 'reader' ? 'b' : 'a');
    assert.equal(message.read, scenario === 'account' || scenario === 'folder');
  }
});
test('failed or duplicate revisit actions preserve the reader and do not retry the server write', async () => {
  let fail; const calls = [];
  const r = reader(async (operation, data) => {
    if (operation === 'message') return { ...r.state.messages[0], read: true };
    calls.push(data); return new Promise((_resolve, reject) => { fail = reject; });
  });
  await r.open('a'); const count = r.state.folders[0].unread;
  const first = r.context.returnToMessageLater({ isConnected: true });
  await r.context.returnToMessageLater({ isConnected: true });
  fail(new Error('Unknown write result')); await assert.rejects(first, /Unknown/);
  assert.equal(calls.length, 1); assert.equal(r.state.selected.id, 'a'); assert.equal(r.state.selected.read, true);
  assert.equal(r.state.folders[0].unread, count);
});

test('conversation summaries use the EWS conversation ID and retain cross-folder item references', async () => {
  const { OWAClient } = require('../desktop/owa.cjs');
  const client = new OWAClient({ useEws: true, server: 'https://mail.example.test' }, () => assert.fail('Unexpected network'));
  client.ews = async (operation, request) => {
    assert.equal(operation, 'GetConversationItems');
    assert.match(request, /<t:ConversationId Id="thread&amp;id"/);
    return { response: { ConversationNodes: { ConversationNode: { Items: { Message: [
      { ItemId: { '@_Id': 'one', '@_ChangeKey': 'key' }, ParentFolderId: { '@_Id': 'sent' }, Subject: 'Sent message', From: { Mailbox: { EmailAddress: 'example@example.test' } } },
      { ItemId: { '@_Id': 'one' } },
    ] } } } } };
  };
  const result = await client.conversation({ id: 'thread&id' });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].parentId, 'sent');
  assert.equal(result.items[0].changeKey, 'key');
  assert.equal(result.items[0].conversationId, 'thread&id');
  await assert.rejects(client.conversation({ id: '' }));
});

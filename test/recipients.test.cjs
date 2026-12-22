const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/recipients.js');
function renderer(name, lookup, savedColleagues = []) {
  const fs = require('node:fs'), vm = require('node:vm'), handlers = {}, timers = new Map();
  let timerId = 0, box;
  const input = {
    name, value: 'kept@example.com, Ирина, later@example.com', selectionStart: 22, isConnected: true,
    matches: selector => selector.includes(`#${input.form.id} input[name="${name}"]`),
    closest: () => ({ classList: { add() {} } }), after: value => { box = value; },
    setAttribute() {}, removeAttribute() {}, addEventListener() {}, focus() { document.activeElement = input; },
    setSelectionRange(value) { this.selectionStart = value; }, dispatchEvent(event) { handlers[event.type]?.({ target: input }); },
  };
  input.selectionStart = input.value.indexOf(', later');
  input.form = { id: ['attendees', 'optionalAttendees'].includes(name) ? 'event-form' : 'compose-form', elements: { [name]: input } };
  const document = { activeElement: input, addEventListener: (type, callback) => { handlers[type] = callback; },
    createElement: () => ({ hidden: true, innerHTML: '', setAttribute() {}, addEventListener() {},
      querySelectorAll() { return [...this.innerHTML.matchAll(/role="option" id="([^"]+)"/g)].map(match => ({ id: match[1], setAttribute() {}, scrollIntoView() {} })); } }),
  };
  const state = { demo: false, contacts: [], account: { server: 'https://mail.example.com', username: 'alice', sessionId: 'session-a' } };
  const context = vm.createContext({ errorText: require('../src/errors.js').message, window: {}, state, document, HTMLInputElement: Object, Event: class { constructor(type) { this.type = type; } },
    tr: value => value, esc: value => value, avatar: () => '', colleagues: () => savedColleagues, api: lookup,
    setTimeout: callback => { timers.set(++timerId, callback); return timerId; }, clearTimeout: id => timers.delete(id),
  });
  vm.runInContext(fs.readFileSync(require.resolve('../src/recipients.js'), 'utf8'), context);
  return { input, state, handlers, blur: () => { document.activeElement = null; }, get box() { return box; }, search: () => handlers.input({ target: input }),
    flush: async () => { const pending = [...timers.values()]; timers.clear(); await Promise.all(pending.map(callback => callback())); } };
}
test('live meeting and compose suggestions call Exchange and preserve surrounding recipients', async () => {
  for (const name of ['attendees', 'optionalAttendees', 'to', 'cc', 'bcc']) {
    const calls = [];
    const h = renderer(name, async (operation, data) => {
      calls.push([operation, data.query]);
      return { items: [{ name: 'Ирина', email: 'irina@example.com', source: 'directory' }] };
    });
    h.search(); await h.flush();
    assert.deepEqual(calls, [['contacts', 'Ирина']]);
    assert.match(h.box.innerHTML, /irina@example.com/);
    assert.doesNotMatch(h.box.innerHTML, /is not a function/);
    const key = value => h.handlers.keydown({ target: h.input, key: value, preventDefault() {} });
    key('ArrowDown'); key('Enter');
    assert.equal(h.input.value, 'kept@example.com, irina@example.com, later@example.com');
  }
});
test('colleagues keep their position and keyboard selection after Exchange returns', async () => {
  for (const role of ['attendees', 'optionalAttendees']) {
    const saved = [{ name: 'Ирина из коллег', email: 'irina@example.com' }];
    let finish;
    const h = renderer(role, () => new Promise(resolve => { finish = resolve; }), saved);
    h.state.contacts = [{ name: 'Ирина из контактов', email: 'contact@example.com' }];
    h.search();
    const pending = h.flush();
    assert.match(h.box.innerHTML, /Ирина из коллег.*Ирина из контактов/);
    const key = value => h.handlers.keydown({ target: h.input, key: value, preventDefault() {} });
    key('ArrowDown');
    finish({ items: [
      { name: 'Ирина из каталога', email: 'IRINA@example.com', source: 'directory' },
      ...Array.from({ length: 10 }, (_, i) => ({ name: `Ирина ${i}`, email: `directory${i}@example.com`, source: 'directory' })),
    ] });
    await pending;
    assert.match(h.box.innerHTML, /Ирина из коллег.*Ирина из контактов.*directory0@example.com/);
    assert.doesNotMatch(h.box.innerHTML, /Ирина из каталога/);
    assert.equal(h.box.querySelectorAll().length, 8);
    key('Enter');
    assert.equal(h.input.value, 'kept@example.com, irina@example.com, later@example.com');
  }
});
test('directory suggestions discard responses overtaken by typing or account-session changes', async () => {
  for (const change of ['query', 'session']) {
    let complete;
    const h = renderer('attendees', () => new Promise(resolve => { complete = resolve; }));
    h.search(); const pending = h.flush();
    if (change === 'query') { h.input.value = 'Другое'; h.input.selectionStart = h.input.value.length; h.search(); }
    else h.state.account.sessionId = 'session-b';
    complete({ items: [{ name: 'Old result', email: 'old@example.com' }] }); await pending;
    assert.doesNotMatch(h.box.innerHTML, /old@example.com/);
  }
});
test('choosing an attendee in the other role moves it and preserves surrounding addresses', async () => {
  for (const name of ['attendees', 'optionalAttendees']) {
    const h = renderer(name, async () => ({ items: [] }));
    h.state.contacts = [{ name: 'Ирина', email: 'irina@example.com' }];
    let changes = 0;
    const otherName = name === 'attendees' ? 'optionalAttendees' : 'attendees';
    const other = { name: otherName, value: 'before@example.com; IRINA@example.com, after@example.com', dispatchEvent() { changes++; } };
    h.input.form.elements[otherName] = other;
    h.search(); await h.flush();
    assert.match(h.box.innerHTML, /irina@example.com/);
    for (const key of ['ArrowDown', 'Enter']) h.handlers.keydown({ target: h.input, key, preventDefault() {} });
    assert.equal(h.input.value, 'kept@example.com, irina@example.com, later@example.com');
    assert.equal(other.value, 'before@example.com, after@example.com');
    assert.equal(changes, 1);
  }
});
test('search finds manually entered attendees in the other role and respects locked lists', async () => {
  const h = renderer('attendees', async () => ({ items: [] }));
  h.input.value = 'irina'; h.input.selectionStart = 5;
  const other = { name: 'optionalAttendees', value: 'irina@example.com', disabled: false };
  h.input.form.elements.optionalAttendees = other;
  h.search(); await h.flush(); assert.match(h.box.innerHTML, /irina@example.com/);
  other.disabled = true;
  h.search(); await h.flush(); assert.doesNotMatch(h.box.innerHTML, /irina@example.com/);
});
test('participant suggestions match Latin email prefixes and Russian names and exclude duplicates', () => {
  const anna = { name: 'Анна', email: 'anna@example.com' };
  assert.deepEqual(R.matches([anna, anna, { name: 'Ann', email: 'bad-address' }], 'an'), [anna]);
  assert.deepEqual(R.matches([anna], 'ан'), [anna]);
  assert.deepEqual(R.matches([anna], 'AN', ['ANNA@example.com']), []);
});
test('colleague tags match suggestions and stay visible without changing the name label', async () => {
  const tagged = { name: 'Анна', email: 'anna@example.com', tags: ['Руководитель продукта', 'Москва'] };
  assert.deepEqual(R.matches([tagged], 'руковод'), [tagged]);
  assert.deepEqual(R.matches([tagged], 'МОСК'), [tagged]);
  assert.deepEqual(R.matches([tagged], 'дизайнер'), []);
  const h = renderer('to', async () => ({ items: [] }), [tagged]);
  h.input.value = 'руковод'; h.input.selectionStart = 7;
  h.search(); await h.flush();
  assert.match(h.box.innerHTML, /<strong>Анна<\/strong>/);
  assert.match(h.box.innerHTML, /Руководитель продукта · Москва/);
});
test('programmatic changes to an unfocused role hide its suggestions', async () => {
  const h = renderer('optionalAttendees', async () => ({ items: [] }));
  h.search(); assert.equal(h.box.hidden, false);
  h.blur(); h.search(); await h.flush();
  assert.equal(h.box.hidden, true);
});
test('choosing a participant replaces only the current address and preserves surrounding recipients', () => {
  assert.deepEqual(R.replace('an', 2, 'anna@example.com'), { value: 'anna@example.com, ', cursor: 18 });
  const value = 'first@example.com, an, last@example.com';
  const cursor = value.indexOf('an,') + 2;
  assert.equal(R.token(value, cursor).query, 'an');
  assert.equal(R.replace(value, cursor, 'anna@example.com').value, 'first@example.com, anna@example.com, last@example.com');
});
test('reply-all retains other original To recipients and never adds blind recipients', () => {
  const message = {
    from: { email: ' boss@example.com ' },
    to: [{ email: 'ME@example.com' }, { email: 'anna@example.com' }, { email: 'BOSS@example.com' }, { email: 'ANNA@example.com' }, { email: 'me@login.example.com' }],
    cc: [{ email: 'Anna@example.com' }, { email: 'bob@example.com' }, { email: 'me@example.com' }],
    bcc: [{ email: 'private@example.com' }],
  };
  assert.deepEqual(R.reply(message, ['me@example.com', 'me@login.example.com'], true), { to: 'boss@example.com, anna@example.com', cc: 'bob@example.com' });
  assert.deepEqual(R.reply(message, ['me@example.com', 'me@login.example.com']), { to: 'boss@example.com', cc: '' });
});

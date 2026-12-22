const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../src/mail-ui.js'), 'utf8');
function fixture() {
  const listeners = {}, saved = [], attributes = {}, css = {};
  const separator = { previousElementSibling: { clientWidth: 340 }, setPointerCapture() {}, setAttribute: (key, value) => { attributes[key] = value; }, getAttribute: key => attributes[key], matches: () => true };
  const state = { generation: 1, account: {} }, workspace = { clientWidth: 1200 };
  const context = vm.createContext({ state, window: { aster: {} }, document: { documentElement: { style: { setProperty() {} } } }, interfaceScale: 1,
    $: selector => selector === '#workspace' ? workspace : { open: false },
    localPreferences: { getItem: () => '600', setItem: (...args) => saved.push(args) },
    document: { body: { classList: { toggle() {}, add() {}, remove() {} } }, documentElement: { style: { setProperty: (key, value) => { css[key] = value; } } }, querySelector: () => separator, addEventListener: (name, callback) => { listeners[name] = callback; } },
  });
  vm.runInContext(source.slice(source.indexOf('let preferredMailListWidth =')), context);
  context.installMailLayout();
  return { context, listeners, state, workspace, separator, attributes, saved, css };
}
test('list width fits the reader, restores its account preference and supports keyboard resizing', () => {
  const f = fixture();
  assert.equal(f.context.clampMailListWidth(900, 1200), 720);
  assert.equal(f.context.clampMailListWidth(720, 800), 414);
  assert.equal(f.context.clampMailListWidth(-50, 1200), 260);
  f.context.restoreMailListWidth(); assert.equal(f.attributes['aria-valuenow'], '600');
  f.listeners.keydown({ target: f.separator, key: 'ArrowRight', preventDefault() {} });
  assert.equal(f.css['--mail-list-width'], '620px'); assert.deepEqual(f.saved[0], ['aster-mail-list-width', '620']);
});
test('dragging resizes without persisting every pixel and retirement never saves a previous account width', () => {
  const f = fixture(), event = { button: 0, pointerId: 1, clientX: 340, target: { closest: () => f.separator }, preventDefault() {} };
  f.listeners.pointerdown(event); f.listeners.pointermove({ pointerId: 1, clientX: 460 });
  assert.equal(f.css['--mail-list-width'], '460px'); assert.equal(f.saved.length, 0);
  f.state.generation++; f.state.account = {};
  f.listeners.pointerup({ pointerId: 1, type: 'pointerup' }); assert.equal(f.saved.length, 0);
});
test('interface scale validates bounds and uses native zoom without changing message formatting', async () => {
  const app = fs.readFileSync(require.resolve('../src/app.js'), 'utf8');
  const calls = [], saved = [];
  const context = vm.createContext({ window: { aster: {} }, document: { documentElement: { style: { setProperty() {} } } }, tr: value => value, api: async (...args) => calls.push(args), localPreferences: { setItem: (...args) => saved.push(args) } });
  vm.runInContext(app.slice(app.indexOf('let interfaceScale ='), app.indexOf('let toastTimer,')), context);
  await context.applyInterfaceScale('1.25');
  assert.equal(calls[0][0], 'setInterfaceScale'); assert.equal(calls[0][1].scale, 1.25);
  assert.deepEqual(saved, [['aster-interface-scale', '1.25']]);
  for (const scale of [0, 4, NaN]) await assert.rejects(context.applyInterfaceScale(scale));
  assert.equal(calls.length, 1);
});

test('attachments render as a default-collapsed disclosure with a count and never open by themselves', () => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const context = vm.createContext({ tr: value => value, esc, bytes: value => `${value} B` });
  vm.runInContext(source.slice(source.indexOf('function mailAttachments('), source.indexOf('let closeMailAttachmentPreview')), context);
  const html = context.mailAttachments({ attachments: [{ id: '1', name: 'notes.txt', size: 12 }, { id: '2', name: 'image.png', size: 100 }] });
  assert.match(html, /^<section class="mail-attachments-top" aria-label="Вложения письма"><details class="mail-attachments-disclosure"><summary><span>Вложения · 2<\/span><\/summary><div class="mail-attachment-list">/);
  assert.equal(/<details[^>]*\bopen\b/.test(html), false);
  assert.equal((html.match(/<article class="mail-attachment">/g) || []).length, 2);
  assert.equal(context.mailAttachments({ attachments: [] }), '');
});

test('reader actions collapse by available width or height and preserve a manually opened menu', () => {
  const actions = { dataset: {}, open: true };
  let collapsed;
  const toolbar = { clientWidth: 700, scrollWidth: 640, classList: { toggle: (name, value) => { assert.equal(name, 'compact-actions'); collapsed = value; } }, querySelector: () => actions };
  const context = vm.createContext({ window: { innerHeight: 800 }, document: { querySelectorAll: () => [], querySelector: () => toolbar } });
  vm.runInContext(source.slice(source.indexOf('function applyReaderDensity('), source.indexOf('function renderSignaturePreview(')), context);
  context.applyReaderDensity(); assert.equal(collapsed, false); assert.equal(actions.open, true);
  toolbar.clientWidth = 400; context.applyReaderDensity(); assert.equal(collapsed, true); assert.equal(actions.open, false);
  actions.open = true; context.applyReaderDensity(); assert.equal(actions.open, true);
  toolbar.clientWidth = 700; context.applyReaderDensity(); assert.equal(collapsed, false);
  context.window.innerHeight = 450; context.applyReaderDensity(); assert.equal(collapsed, true); assert.equal(actions.open, false);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const errorsSource = fs.readFileSync(require.resolve('../src/errors.js'), 'utf8');
const appSource = fs.readFileSync(require.resolve('../src/app.js'), 'utf8');
const htmlSource = fs.readFileSync(require.resolve('../src/index.html'), 'utf8');
const airSource = fs.readFileSync(require.resolve('../src/air.css'), 'utf8');

test('sidebar scrollbar thumb hides while the pointer rests over the sidebar', () => {
  const block = airSource.slice(airSource.indexOf('@media (forced-colors: none) {'), airSource.indexOf('::-webkit-scrollbar { width: 8px; height: 8px; }'));
  assert.doesNotMatch(block, /\.sidebar:hover\s+\.sidebar-scroll/, 'hovering the sidebar must not pin the thumb');
  assert.doesNotMatch(block, /\.sidebar-scroll:hover::-webkit-scrollbar-thumb/, 'hovering the scroll pane must not pin the thumb');
  assert.match(block, /\.sidebar-scroll::-webkit-scrollbar-thumb\s*\{\s*background:\s*transparent;/);
  assert.match(block, /\.sidebar-scroll:focus-visible::-webkit-scrollbar-thumb/);
  assert.match(block, /\.sidebar-scroll:has\(:focus-visible\)::-webkit-scrollbar-thumb/);
  assert.match(block, /\.sidebar-scroll\.is-scrolling::-webkit-scrollbar-thumb/);
  assert.match(block, /\.sidebar-scroll\s*\{[^}]*padding-inline-end:\s*6px/);
  const listener = appSource.slice(appSource.indexOf("const sidebarScroll = $('#sidebar .sidebar-scroll')"), appSource.indexOf("document.body.classList.toggle('navigation-sidebar'"));
  assert.match(listener, /classList\.add\('is-scrolling'\)/);
  assert.match(listener, /setTimeout\(\(\) => sidebarScroll\.classList\.remove\('is-scrolling'\), 700\)/);
});

test('closing settings persists the seen marker once and only after a first-open dialog', () => {
  const writes = [];
  let onClose;
  const context = vm.createContext({
    tr: value => value, window: {}, document: { addEventListener() {} },
    $: selector => selector === '#modal' ? { open: false, addEventListener: (_name, callback) => { onClose = callback; } } : null,
    confirm: () => true, closeAttachmentPreview() {}, composeData: undefined, modalBusy: false, pendingMcpPreferences: null, resumeConnectionReads() {}, watchPageEnds() {},
    localPreferences: { setItem: (key, value) => writes.push([key, value]), getItem: () => null }
  });
  vm.runInContext(`let modalDirty = false, settingsSeenPending = true;\nconst SETTINGS_SEEN_VERSION = 'polish-ui-audit';\nfunction setModalDirty(value) { modalDirty = value; }\n`, context);
  vm.runInContext(appSource.slice(appSource.indexOf("$('#modal').addEventListener('close'"), appSource.indexOf("document.addEventListener('click', event => {", appSource.indexOf("$('#modal').addEventListener('close'"))), context);
  onClose();
  assert.deepEqual(writes, [['aster-settings-seen', 'polish-ui-audit']]);
  onClose();
  assert.deepEqual(writes, [['aster-settings-seen', 'polish-ui-audit']], 'a later close does not rewrite the marker');
  context.settingsSeenPending = false;
  onClose();
  assert.equal(writes.length, 1, 'a dialog that was already seen does not rewrite the preference');
});

test('colleague tags are trimmed, deduplicated case-insensitively and bounded', () => {
  const start = appSource.indexOf('const colleagueTagLimit = 12'), end = appSource.indexOf('function colleagueTags(list)');
  const context = vm.createContext({});
  vm.runInContext(appSource.slice(start, end), context);
  assert.deepEqual([...context.normalizeColleagueTags('  Руководитель ,  москва\nМОСКВА ; , ведущий   аналитик ')], ['Руководитель', 'москва', 'ведущий аналитик']);
  assert.deepEqual([...context.normalizeColleagueTags(['Дизайнер', ' дизайнер ', 'UI'])], ['Дизайнер', 'UI']);
  assert.deepEqual([...context.normalizeColleagueTags(null)], []);
  assert.equal(context.normalizeColleagueTags(Array.from({ length: 20 }, (_, i) => 'Тег ' + i)).length, 12);
  assert.equal(context.normalizeColleagueTags(['x'.repeat(80)])[0].length, 40);
  assert.deepEqual([...context.normalizeColleagueTags(['строка\nс переносом'])], ['строка с переносом']);
});
test('sidebar edge control exposes toggle semantics without separator claims', () => {
  const tag = htmlSource.match(/<div id="sidebar-resize"[^>]*>/)?.[0] || '';
  assert.match(tag, /role="button"/);
  assert.match(tag, /aria-controls="sidebar"/);
  assert.match(tag, /aria-expanded="true"/);
  assert.match(tag, /aria-label="Свернуть боковую панель"/);
  assert.doesNotMatch(tag, /aria-valuenow|aria-valuemin|aria-valuemax/);
  assert.doesNotMatch(tag, /role="separator"/);
  const toggle = appSource.slice(appSource.indexOf('function toggleSidebarEdge()'), appSource.indexOf("sidebarResize.addEventListener('pointerdown'"));
  assert.match(toggle, /sidebarCollapsed = !document\.body\.classList\.contains\('sidebar-collapsed'\)/);
  assert.match(toggle, /localPreferences\.setItem\('aster-sidebar-collapsed', String\(sidebarCollapsed\)\)/);
  assert.match(toggle, /renderSidebar\(\)/);
  const keys = appSource.slice(appSource.indexOf("sidebarResize.addEventListener('keydown'"), appSource.indexOf("sidebarResize.addEventListener('keydown'") + 800);
  assert.match(keys, /event\.key === 'Enter' \|\| event\.key === ' '/);
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) assert.ok(keys.includes(`'${key}'`), key);
  assert.ok(keys.includes("['ArrowLeft', 'ArrowRight', 'Home', 'End']"));
});

test('compose dialog stores expand state only on explicit toggle and auto-expands short or zoomed windows without saving', () => {
  const start = appSource.indexOf('  const autoExpanded = !isComposeWindow');
  const end = appSource.indexOf("  $('#modal .modal-header').insertBefore(expand");
  assert.ok(start > 0 && end > start, 'compose expand block is present');
  const slice = appSource.slice(start, end);
  const run = ({ isComposeWindow = false, innerHeight = 800, scale = 1, stored = null } = {}) => {
    const writes = [], classes = new Set(['compose-dialog']);
    const button = { attrs: {}, textContent: '', type: '', className: '', setAttribute(name, value) { this.attrs[name] = value; }, addEventListener(name, callback) { this[`on${name}`] = callback; } };
    const header = { insertBefore() {} };
    const modal = { classList: { toggle(name, force) { const on = force === undefined ? !classes.has(name) : force; if (on) classes.add(name); else classes.delete(name); return on; }, contains: name => classes.has(name) }, open: true };
    const context = vm.createContext({ tr: value => value, isComposeWindow, interfaceScale: scale, window: { innerHeight, aster: {} },
      localPreferences: { getItem: key => key === 'aster-compose-expanded' ? stored : null, setItem: (key, value) => writes.push([key, value]) },
      $: selector => selector === '#modal' ? modal : header, document: { createElement: () => button } });
    vm.runInContext(slice, context);
    return { classes, button, writes };
  };
  const wide = run({ innerHeight: 800, scale: 1 });
  assert.equal(wide.classes.has('compose-expanded'), false);
  assert.equal(wide.button.textContent, 'Развернуть окно');
  assert.equal(wide.button.attrs['aria-pressed'], 'false');
  wide.button.onclick();
  assert.equal(wide.classes.has('compose-expanded'), true);
  assert.equal(wide.button.textContent, 'Свернуть окно');
  assert.deepEqual(wide.writes, [['aster-compose-expanded', 'true']]);
  wide.button.onclick();
  assert.equal(wide.classes.has('compose-expanded'), false);
  assert.deepEqual(wide.writes, [['aster-compose-expanded', 'true'], ['aster-compose-expanded', 'false']]);

  const restored = run({ innerHeight: 800, scale: 1, stored: 'true' });
  assert.equal(restored.classes.has('compose-expanded'), true, 'a stored expand preference is restored on reopen');
  assert.equal(restored.button.textContent, 'Свернуть окно');
  const short = run({ innerHeight: 640, scale: 1 });
  assert.equal(short.classes.has('compose-expanded'), true, 'short windows auto-expand');
  assert.deepEqual(short.writes, [], 'auto-expand must not write the preference');
  const zoomed = run({ innerHeight: 800, scale: 2 });
  assert.equal(zoomed.classes.has('compose-expanded'), true, '200% scale auto-expands');
  assert.deepEqual(zoomed.writes, [], 'auto-expand must not write the preference');
  const detached = run({ isComposeWindow: true, innerHeight: 640, scale: 2, stored: 'true' });
  assert.equal(detached.classes.has('compose-expanded'), false, 'detached compose windows keep their own sizing');
  detached.button.onclick();
  assert.equal(detached.classes.has('compose-expanded'), true);
  assert.deepEqual(detached.writes, [], 'detached windows never write the main-window preference');
});

test('errors module records a failed script resource and classifies native errors', () => {
  let listener;
  const context = vm.createContext({ window: { addEventListener(type, callback, capture) { if (type === 'error' && capture === true) listener = callback; }, asterI18n: { text: value => value } } });
  vm.runInContext(errorsSource, context);
  const errors = context.window.asterErrors;
  assert.equal(typeof listener, 'function', 'the browser build listens for resource errors in the capture phase');
  assert.equal(errors.resourceFailed(), false);
  listener({ target: { tagName: 'IMG' } });
  assert.equal(errors.resourceFailed(), false, 'a non-script resource is not tracked');
  listener({ target: { tagName: 'SCRIPT', src: 'http://127.0.0.1/src/demo.js' } });
  assert.equal(errors.resourceFailed(), true, 'a script that failed to load is recorded');
  assert.equal(errors.isNative(new TypeError("Cannot read properties of undefined (reading 'folders')")), true);
  assert.equal(errors.isNative(new ReferenceError('syncMailSelection is not defined')), true);
  assert.equal(errors.isNative(new Error('OWA GetItem: HTTP 404')), false);
  assert.equal(errors.isNative(new Error('Укажите логин и пароль')), false);
});

test('showError ignores native failures caused by a failed resource only without a connected account', () => {
  const banner = { hidden: true, textContent: '' }, status = { textContent: '' };
  const window = { asterErrors: { resourceFailed: () => true, isNative: error => /^(TypeError|ReferenceError)$/.test(error.name) } };
  const context = vm.createContext({ tr: value => value, errorText: error => error.message, state: { account: null, demo: true }, connectionState: { status: 'disconnected' },
    $: selector => ({ '#error': banner, '#status': status })[selector], renderConnection() {} });
  context.window = window;
  vm.runInContext(appSource.slice(appSource.indexOf('function showError('), appSource.indexOf('function modal(')), context);
  context.showError(new TypeError("Cannot read properties of undefined (reading 'folders')"));
  assert.equal(banner.hidden, true, 'a broken script during demo boot does not raise the generic banner');
  context.showError(new Error('Демоизображение недоступно'));
  assert.equal(banner.hidden, false, 'a non-native error is still shown');
  assert.equal(banner.textContent, 'Демоизображение недоступно');
  banner.hidden = true;
  context.state.account = { sessionId: 'fictional' }; context.state.demo = false;
  context.showError(new TypeError("Cannot read properties of undefined (reading 'folders')"));
  assert.equal(banner.hidden, false, 'a connected account keeps reporting errors through showError');
  banner.hidden = true;
  context.state.account = null; context.state.demo = false;
  context.window = { aster: {}, asterErrors: window.asterErrors };
  context.showError(new TypeError("Cannot read properties of undefined (reading 'folders')"));
  assert.equal(banner.hidden, false, 'the desktop app without an account keeps reporting errors through showError');
});

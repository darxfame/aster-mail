const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function loadWithElectron(fakeElectron) {
  const electronPath = require.resolve('electron');
  const previous = require.cache[electronPath];
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fakeElectron };
  const modulePath = path.join(__dirname, '../desktop/svg-preview.cjs');
  delete require.cache[require.resolve(modulePath)];
  const restore = () => { if (previous) require.cache[electronPath] = previous; else delete require.cache[electronPath]; };
  try {
    const loaded = require(modulePath);
    return { ...loaded, restore };
  } catch (error) {
    restore();
    throw error;
  }
}

function fixture() {
  const created = [], state = { png: '' };
  class FakeWindow {
    constructor(options) {
      this.options = options;
      this.webContents = {
        handlers: {},
        setWindowOpenHandler: handler => { this.webContents.handlers.open = handler; },
        on: (event, handler) => { this.webContents.handlers[event] = handler; },
        executeJavaScript: code => { this.script = code; return Promise.resolve(state.png); },
      };
      this.loadedURL = null;
      this.destroyed = false;
      created.push(this);
    }
    loadURL(url) { this.loadedURL = url; return Promise.resolve(); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
  }
  const loaded = loadWithElectron({ BrowserWindow: FakeWindow });
  return {
    rasterizeSvg: loaded.rasterizeSvg,
    restore: loaded.restore,
    state,
    created,
    signal: new AbortController().signal,
    image: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  };
}

test('SVG preview rasterizes only in an isolated, script-free image window and destroys it afterwards', async () => {
  const f = fixture();
  try {
    f.state.png = 'iVBORw0KGgo=';
    const result = await f.rasterizeSvg(f.image, f.signal);
    assert.deepEqual(result, { ContentType: 'image/png', Content: 'iVBORw0KGgo=' });
    assert.equal(f.created.length, 1);
    const window = f.created[0];
    assert.equal(window.options.show, false);
    assert.deepEqual(window.options.webPreferences, { partition: 'aster-svg-preview', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false });
    assert.deepEqual(window.webContents.handlers.open(), { action: 'deny' });
    const navigation = { prevented: false, preventDefault() { this.prevented = true; } };
    window.webContents.handlers['will-navigate'](navigation);
    assert.equal(navigation.prevented, true);
    assert.match(window.loadedURL, /^data:text\/html,/);
    assert.match(decodeURIComponent(window.loadedURL), /default-src 'none'; img-src data:/);
    assert.match(window.script, /new Image\(\)/);
    assert.match(window.script, /data:image\/svg\+xml;base64,/);
    assert.match(window.script, /toDataURL\('image\/png'\)/);
    assert.equal(window.destroyed, true);
  } finally { f.restore(); }
});

test('SVG preview enforces the size limit, aborts and cleans up on cancellation, and rejects empty or broken renders', async () => {
  const f = fixture();
  try {
    await assert.rejects(f.rasterizeSvg(Buffer.alloc(256 * 1024 + 1), f.signal), /лимит/);
    assert.equal(f.created.length, 0);
    const cancelled = new AbortController(); cancelled.abort(new Error('cancelled'));
    await assert.rejects(f.rasterizeSvg(f.image, cancelled.signal), /cancelled/);
    assert.equal(f.created.length, 0);
    const controller = new AbortController();
    const pending = f.rasterizeSvg(f.image, controller.signal);
    controller.abort(new Error('stopped'));
    await assert.rejects(pending, /stopped/);
    assert.equal(f.created.at(-1).destroyed, true);
    const empty = fixture();
    await assert.rejects(empty.rasterizeSvg(empty.image, empty.signal), /Повреждённый|Corrupted/);
    assert.equal(empty.created.at(-1).destroyed, true);
  } finally { f.restore(); }
});

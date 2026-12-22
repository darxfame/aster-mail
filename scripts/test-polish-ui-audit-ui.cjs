const { app, BrowserWindow, session } = require('electron');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

// Fictional demo data only: verifies settings search, seen markers and compose expand in the real renderer.
async function main() {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-polish-audit-'));
  app.setPath('userData', profile);
  app.on('window-all-closed', () => {});
  await app.whenReady();
  const window = new BrowserWindow({ show: false, width: 1280, height: 800, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const run = code => window.webContents.executeJavaScript(code);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  try {
    await window.loadFile(path.join(__dirname, '../src/index.html'));
    await run(`applyLanguage('ru'); document.querySelector('[data-action="demo"]').click()`);
    await wait(600);

    // First open shows "Что нового" and the "Новое" markers; closing persists the seen marker.
    await run(`document.querySelector('[data-action="settings"]').click()`);
    await wait(250);
    const fresh = await run(`(() => ({
      whatsNew: document.querySelector('.settings-whats-new')?.textContent.includes('Что нового'),
      badges: [...document.querySelectorAll('.settings-new')].length,
      search: !!document.querySelector('#settings-search'),
      status: document.querySelector('#settings-search-status')?.hidden,
      picker: !!document.querySelector('.settings-section-picker')
    }))()`);
    assert.equal(fresh.whatsNew, true);
    assert.ok(fresh.badges > 0);
    assert.equal(fresh.search, true);
    assert.equal(fresh.status, true);
    assert.equal(fresh.picker, true);
    // Walking through sections acknowledges their "Новое" markers without reopening the dialog.
    const walking = await run(`(() => {
      const tabs = [...document.querySelectorAll('.settings-tabs [role="tab"]')];
      const before = document.querySelectorAll('.settings-new').length;
      for (const tab of tabs) tab.click();
      return { before, after: document.querySelectorAll('.settings-new').length, whatsNew: !!document.querySelector('.settings-whats-new') };
    })()`);
    assert.ok(walking.before > 0);
    assert.equal(walking.after, 0, 'visiting every section clears the new-setting markers');
    assert.equal(walking.whatsNew, true, 'the what-is-new note stays until the dialog is closed');
    await run(`document.querySelector('#settings-tab-general').click(); setModalDirty(false); document.querySelector('#modal').close();`);
    await wait(150);
    const persisted = await run(`localPreferences.getItem('aster-settings-seen')`);
    assert.equal(persisted, 'polish-ui-audit');
    await run(`document.querySelector('[data-action="settings"]').click()`);
    await wait(250);
    const seen = await run(`({ whatsNew: !!document.querySelector('.settings-whats-new'), badges: document.querySelectorAll('.settings-new').length })`);
    assert.equal(seen.whatsNew, false);
    assert.equal(seen.badges, 0);

    // Search narrows sections and fields, highlights the match, switches the active tab, and clears on Escape.
    await run(`(() => { const input = document.querySelector('#settings-search'); input.value = 'звук'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await wait(250);
    const sound = await run(`(() => ({
      status: document.querySelector('#settings-search-status').textContent,
      tabs: [...document.querySelectorAll('.settings-tabs [role="tab"]')].filter(tab => !tab.hidden).map(tab => tab.id),
      selected: document.querySelector('.settings-tabs [role="tab"][aria-selected="true"]')?.id,
      marks: [...document.querySelectorAll('mark.settings-match')].map(mark => mark.textContent),
      options: [...document.querySelectorAll('.settings-section-picker option')].filter(option => !option.hidden).length,
      panelVisible: !document.querySelector('#settings-panel-notifications').hidden
    }))()`);
    assert.equal(sound.status, 'Найдено настроек: 2');
    assert.deepEqual(sound.tabs, ['settings-tab-notifications']);
    assert.equal(sound.selected, 'settings-tab-notifications');
    assert.ok(sound.marks.some(mark => mark === 'Звук'));
    assert.equal(sound.options, 1);
    assert.equal(sound.panelVisible, true);

    await run(`(() => { const input = document.querySelector('#settings-search'); input.value = 'рабочие дни'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await wait(250);
    const work = await run(`(() => ({
      status: document.querySelector('#settings-search-status').textContent,
      tabs: [...document.querySelectorAll('.settings-tabs [role="tab"]')].filter(tab => !tab.hidden).map(tab => tab.id),
      selected: document.querySelector('.settings-tabs [role="tab"][aria-selected="true"]')?.id,
      marks: [...document.querySelectorAll('mark.settings-match')].map(mark => mark.textContent)
    }))()`);
    assert.equal(work.status, 'Найдено настроек: 1');
    assert.deepEqual(work.tabs, ['settings-tab-general']);
    assert.equal(work.selected, 'settings-tab-general');
    assert.deepEqual(work.marks, ['Рабочие дни']);

    await run(`(() => { const input = document.querySelector('#settings-search'); input.value = 'новое'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await wait(250);
    const empty = await run(`(() => ({
      status: document.querySelector('#settings-search-status').textContent,
      tabs: [...document.querySelectorAll('.settings-tabs [role="tab"]')].filter(tab => !tab.hidden).length,
      options: [...document.querySelectorAll('.settings-section-picker option')].filter(option => !option.hidden).length,
      marks: document.querySelectorAll('mark.settings-match').length
    }))()`);
    assert.equal(empty.status, 'Ничего не найдено.');
    assert.equal(empty.tabs, 8, 'an empty result keeps every section reachable');
    assert.equal(empty.options, 8);
    assert.equal(empty.marks, 0);

    await run(`document.querySelector('#settings-search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await wait(100);
    const cleared = await run(`(() => ({
      value: document.querySelector('#settings-search').value,
      status: document.querySelector('#settings-search-status').hidden,
      tabs: [...document.querySelectorAll('.settings-tabs [role="tab"]')].filter(tab => !tab.hidden).length,
      marks: document.querySelectorAll('mark.settings-match').length,
      focused: document.activeElement?.id,
      title: document.querySelector('#settings-panel-general .settings-section-title').textContent
    }))()`);
    assert.equal(cleared.value, '');
    assert.equal(cleared.status, true);
    assert.equal(cleared.tabs, 8);
    assert.equal(cleared.marks, 0);
    assert.equal(cleared.focused, 'settings-search');
    assert.equal(cleared.title, 'Оформление и навигация');
    await run(`setModalDirty(false); document.querySelector('#modal').close();`);
    await wait(150);

    // Compose expand: explicit toggle persists; a short window auto-expands without writing the preference.
    await run(`document.querySelector('[data-action="compose"]').click()`);
    await wait(350);
    const initial = await run(`(() => { const button = [...document.querySelectorAll('.compose-dialog .modal-header > .secondary')].find(item => item.getAttribute('aria-pressed')); return { expanded: document.querySelector('#modal').classList.contains('compose-expanded'), pressed: button?.getAttribute('aria-pressed'), text: button?.textContent, preference: localPreferences.getItem('aster-compose-expanded') }; })()`);
    assert.equal(initial.expanded, false);
    assert.equal(initial.pressed, 'false');
    assert.equal(initial.text, 'Развернуть окно');
    assert.equal(initial.preference, null);
    await run(`[...document.querySelectorAll('.compose-dialog .modal-header > .secondary')].find(item => item.getAttribute('aria-pressed')).click()`);
    await wait(120);
    const toggled = await run(`(() => { const button = [...document.querySelectorAll('.compose-dialog .modal-header > .secondary')].find(item => item.getAttribute('aria-pressed')); return { expanded: document.querySelector('#modal').classList.contains('compose-expanded'), pressed: button.getAttribute('aria-pressed'), text: button.textContent, preference: localPreferences.getItem('aster-compose-expanded') }; })()`);
    assert.equal(toggled.expanded, true);
    assert.equal(toggled.pressed, 'true');
    assert.equal(toggled.text, 'Свернуть окно');
    assert.equal(toggled.preference, 'true');
    await run(`setModalDirty(false); document.querySelector('#modal').close();`);
    await wait(150);
    await run(`document.querySelector('[data-action="compose"]').click()`);
    await wait(350);
    assert.equal(await run(`document.querySelector('#modal').classList.contains('compose-expanded')`), true, 'the stored expanded preference is restored');
    await run(`setModalDirty(false); document.querySelector('#modal').close(); localPreferences.setItem('aster-compose-expanded', 'false');`);
    await wait(150);
    // Simulate a short window: reopening auto-expands without overwriting the stored preference.
    await run(`Object.defineProperty(window, 'innerHeight', { configurable: true, value: 640 }); document.querySelector('[data-action="compose"]').click()`);
    await wait(350);
    const shortWindow = await run(`({ expanded: document.querySelector('#modal').classList.contains('compose-expanded'), preference: localPreferences.getItem('aster-compose-expanded') })`);
    assert.equal(shortWindow.expanded, true, 'short windows auto-expand the compose dialog');
    assert.equal(shortWindow.preference, 'false', 'auto-expand must not write the stored preference');
    await run(`Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 }); setModalDirty(false); document.querySelector('#modal').close();`);
    await wait(150);
    await run(`document.querySelector('[data-action="compose"]').click()`);
    await wait(350);
    assert.equal(await run(`document.querySelector('#modal').classList.contains('compose-expanded')`), false, 'restoring a tall window returns to the stored compact state');
    await run(`setModalDirty(false); document.querySelector('#modal').close();`);
    await wait(100);
  } finally {
    window.destroy();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(error => {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
  // A single script that fails to load in the browser preview demo must not raise the generic error banner.
  const root = path.resolve(__dirname, '..');
  const port = await freePort();
  const preview = spawn(process.execPath, [path.join(root, 'scripts/preview.cjs')], { cwd: root, env: { ...process.env, ASTER_PREVIEW_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('preview server did not start')), 8000);
      preview.stdout.on('data', chunk => { if (String(chunk).includes('Aster UI preview')) { clearTimeout(timer); resolve(); } });
      preview.once('exit', code => { clearTimeout(timer); reject(new Error(`preview server exited with ${code}`)); });
    });
    const partition = session.fromPartition('aster-polish-audit-failed-script-' + Date.now());
    const failed = [];
    partition.webRequest.onBeforeRequest({ urls: [`http://127.0.0.1:${port}/*`] }, (details, callback) => {
      if (details.url.endsWith('/src/demo.js')) { failed.push(details.url); callback({ cancel: true }); } else callback({});
    });
    const previewWindow = new BrowserWindow({ show: false, width: 1280, height: 800, useContentSize: true, webPreferences: { session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    try {
      await previewWindow.loadURL(`http://127.0.0.1:${port}/src/index.html`);
      await new Promise(resolve => setTimeout(resolve, 300));
      await previewWindow.webContents.executeJavaScript(`document.querySelector('[data-action="demo"]').click()`);
      await new Promise(resolve => setTimeout(resolve, 450));
      assert.equal(failed.length, 1, 'the demo script request was cancelled');
      const state = await previewWindow.webContents.executeJavaScript(`({ banner: !document.querySelector('#error').hidden, status: document.querySelector('#status').textContent, workspace: document.querySelector('#workspace').textContent })`);
      assert.equal(state.banner, false, 'a failed resource during demo boot must not show the generic error banner');
      assert.doesNotMatch(state.status, /Не удалось завершить операцию/);
      assert.doesNotMatch(state.workspace, /В приложении произошла ошибка/);
    } finally {
      previewWindow.destroy();
    }
  } finally {
    preview.kill();
  }
}

main().then(() => app.exit(0), error => { console.error(error); app.exit(1); });

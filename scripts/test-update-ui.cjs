// Actual renderer, isolated profile and fictional update data. No mailbox or installs.
if (!process.versions.electron) {
  // Chromium holds profile files until the entire Electron process has exited.
  const fs = require('node:fs/promises');
  (async () => {
    const profile = await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(), 'aster-update-ui-'));
    try {
      const child = require('node:child_process').spawn(require('electron'), [__filename, profile], { stdio: 'inherit' });
      process.exitCode = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', code => resolve(code ?? 1));
      });
    } finally {
      await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  })().catch(error => { console.error(error); process.exitCode = 1; });
  return;
}
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = process.argv[2];
app.setPath('userData', profile); app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: 1280, height: 900, show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    await window.loadFile(path.join(root, 'src/index.html'));
    await window.webContents.executeJavaScript(`(async () => {
      window.asterI18n.setLanguage('ru');
      const notes = ['## Что нового', '', '- **Жирный** пункт и \`код\`', '- Ссылка [сайт](https://example.com/)', '- <script>alert(1)</script>', '- <img src=x onerror=alert(1)>', '', ...Array.from({ length: 100 }, (_, index) => '- Вымышленное изменение ' + (index + 1))].join('\\n');
      const value = { installed:'0.0.1', status:'available', autoCheck:true, available:{version:'0.0.2', restart:true, notes}, error:'' };
      window.aster = { invoke: async () => ({ ok:true, value }) };
      receiveUpdate(value); await updatesModal();
    })()`);
    const footer = await window.webContents.executeJavaScript(`(() => {
      const recovery = document.querySelector('#compose-recovery-open');
      const updates = document.querySelector('.statusbar [data-action=updates]');
      recovery.hidden = false;
      return { recovery: recovery.textContent, updates: updates.textContent };
    })()`);
    assert.deepEqual(footer, { recovery: 'Локальные черновики', updates: '0.0.1 · Обновление' });
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(await window.webContents.executeJavaScript(`(() => {
      const dialog=document.querySelector('#modal'), button=dialog.querySelector('[data-update="installUpdate"]');
      return dialog.open && Boolean(button) && button.textContent.includes('Обновить и перезапустить') && dialog.scrollWidth<=dialog.clientWidth+1;
    })()`), true);
    assert.equal(await window.webContents.executeJavaScript(`(() => {
      try {
        const dialog = document.querySelector('#modal'), notes = document.querySelector('.update-notes'), body = notes.querySelector('.update-notes-body');
        if (!notes || notes.open) throw new Error('Release notes should be collapsed by default');
        if (notes.querySelector('summary').textContent !== 'Что нового в 0.0.2') throw new Error('Unexpected notes heading: ' + notes.querySelector('summary').textContent);
        if (body.querySelectorAll('h2').length !== 1 || body.querySelector('h2').textContent !== 'Что нового') throw new Error('Heading was not rendered');
        if (body.querySelector('strong')?.textContent !== 'Жирный') throw new Error('Bold text was not rendered');
        if (body.querySelector('code')?.textContent !== 'код') throw new Error('Inline code was not rendered');
        const link = body.querySelector('button.update-link');
        if (!link || link.dataset.update !== 'open-link' || link.dataset.url !== 'https://example.com/' || link.textContent !== 'сайт') throw new Error('Safe link was not rendered');
        if (body.querySelectorAll('li').length !== 104) throw new Error('List items were not rendered: ' + body.querySelectorAll('li').length);
        if (body.querySelector('script, img, iframe')) throw new Error('Release notes injected raw HTML');
        if (!body.textContent.includes('<script>alert(1)</script>') || !body.textContent.includes('<img src=x onerror=alert(1)>')) throw new Error('Raw HTML source was not kept as visible text');
        if (body.textContent.includes('**') || body.textContent.includes('](')) throw new Error('Markdown syntax leaked into notes');
        if (!(body.scrollHeight > body.clientHeight) || getComputedStyle(body).maxHeight !== '260px') throw new Error('Notes body is not a bounded scroll area');
        if (dialog.scrollWidth > dialog.clientWidth + 1) throw new Error('Update dialog overflows horizontally');
      } catch (error) { return error.message; }
    })()`), undefined);
    assert.equal(await window.webContents.executeJavaScript(`(async () => {
      try {
        const calls = [], original = window.aster.invoke;
        window.aster.invoke = async (operation, data) => { if (operation === 'openLink') calls.push({ operation, url: data.url }); return { ok: true, value: updateSnapshot }; };
        document.querySelector('.update-notes summary').click();
        document.querySelector('.update-notes .update-link').click();
        await new Promise(resolve => setTimeout(resolve, 0));
        window.aster.invoke = original;
        if (calls.length !== 1 || calls[0].operation !== 'openLink' || calls[0].url !== 'https://example.com/') throw new Error('Release note link was not routed through openLink: ' + JSON.stringify(calls));
        document.querySelector('.update-notes').open = false;
      } catch (error) { return error.message; }
    })()`), undefined);
    assert.equal(await window.webContents.executeJavaScript(`(() => {
      try {
        const initial = structuredClone(updateSnapshot);
        for (const automaticPrompt of [false, true]) {
          if (automaticPrompt) {
            document.querySelector('#modal').close();
            promptedUpdateVersions.clear();
            enableUpdatePrompts();
            if (!document.querySelector('#updates-panel').dataset.installFlow) throw new Error('Automatic update prompt did not open');
          }
          for (const snapshot of [
            { status: 'available' }, { status: 'checking' }, { status: 'downloading' },
            { status: 'paused' }, { status: 'ready' }, { status: 'ready', installing: true },
            { status: 'ready', staged: true }, { status: 'downloading', retryAt: Date.now() + 1000 },
            { status: 'available', error: 'Fictional update failure' },
          ]) {
            const notes = document.querySelector('.update-notes');
            notes.open = true;
            const body = notes.querySelector('.update-notes-body');
            body.scrollTop = 135;
            if (body.scrollTop !== 135) throw new Error('Long release notes are not scrollable');
            notes.querySelector('summary').focus();
            receiveUpdate({ ...initial, ...snapshot, progress: 35, received: 350 });
            if (!document.querySelector('.update-notes').open) throw new Error('Release notes collapsed during ' + JSON.stringify(snapshot));
            if (document.querySelector('.update-notes .update-notes-body').scrollTop !== 135) throw new Error('Release notes lost scroll position during ' + snapshot.status);
            if (document.querySelector('.update-notes .update-notes-body') !== body) throw new Error('Release notes scroll area was replaced');
            if (document.activeElement !== document.querySelector('.update-notes summary')) throw new Error('Release notes lost keyboard focus');
            document.querySelector('.update-notes').open = false;
            receiveUpdate({ ...initial, ...snapshot, progress: 40, received: 400 });
            if (document.querySelector('.update-notes').open) throw new Error('Manually closed notes reopened');
          }
          receiveUpdate({ ...initial, status: 'downloading', progress: 41 });
          document.querySelector('.update-notes').open = true;
          const body = document.querySelector('.update-notes-body');
          if (!body.querySelector('h2') || body.querySelectorAll('li').length !== 104) throw new Error('Release notes did not render as Markdown');
          body.focus();
          body.scrollTop = 200;
          for (const progress of [42, 43, 44]) receiveUpdate({ ...initial, status: 'downloading', progress });
          if (document.activeElement !== body || body.scrollTop !== 200) throw new Error('Progress update disrupted keyboard scrolling');
          document.querySelector('.update-notes').open = true;
          receiveUpdate({ ...initial, available: { ...initial.available, version: '0.0.3' } });
          if (document.querySelector('.update-notes').open) throw new Error('New release inherited old disclosure state');
          if (document.querySelector('.update-notes-body') === body) throw new Error('New release reused old notes body');
          if (document.querySelector('.update-notes summary').textContent !== 'Что нового в 0.0.3') throw new Error('New release heading was not updated');
          receiveUpdate(initial);
        }
        receiveUpdate({ installed: '0.0.3', status: 'current', autoCheck: true, available: null, latestRelease: { version: '0.0.3', notes: initial.available.notes }, error: '' });
        const latest = document.querySelector('.update-notes');
        if (!latest || latest.open) throw new Error('Latest release notes should appear collapsed after updating');
        if (latest.querySelector('summary').textContent !== 'Что изменилось в 0.0.3') throw new Error('Post-update notes heading is wrong: ' + latest.querySelector('summary').textContent);
        if (latest.querySelector('.update-notes-body').querySelectorAll('li').length !== 104) throw new Error('Post-update notes did not render');
        if (!document.querySelector('#updates-panel').textContent.includes('последний релиз 0.0.3')) throw new Error('Post-update status did not name the latest release');
        if (document.querySelector('[data-update="downloadUpdate"], [data-update="installUpdate"]')) throw new Error('Post-update notes offered an update');
        receiveUpdate(initial);
        const restored = document.querySelector('.update-notes');
        if (!restored || restored.querySelector('summary').textContent !== 'Что нового в 0.0.2') throw new Error('Restoring the available update did not restore its notes');
        restored.open = true;
      } catch (error) { return error.message; }
    })()`), undefined);
    window.setSize(520, 820);
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(await window.webContents.executeJavaScript(`(() => {
      try {
        const dialog = document.querySelector('#modal'), notes = document.querySelector('.update-notes'), body = notes.querySelector('.update-notes-body');
        notes.open = true;
        if (dialog.scrollWidth > dialog.clientWidth + 1) throw new Error('Narrow dialog overflows horizontally: ' + dialog.scrollWidth + ' > ' + dialog.clientWidth);
        if (body.scrollWidth > body.clientWidth + 1) throw new Error('Narrow notes overflow horizontally: ' + body.scrollWidth + ' > ' + body.clientWidth);
        const box = dialog.getBoundingClientRect();
        if (box.right > innerWidth + 1 || box.left < -1) throw new Error('Narrow dialog leaves the viewport');
        if (getComputedStyle(notes.querySelector('summary')).color !== 'rgb(108, 82, 200)') throw new Error('Light theme token was not applied to notes');
      } catch (error) { return error.message; }
    })()`), undefined);
    window.setSize(1280, 900);
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(await window.webContents.executeJavaScript(`(() => {
      try {
        document.body.classList.add('dark');
        const summary = document.querySelector('.update-notes summary');
        if (getComputedStyle(summary).color !== 'rgb(187, 164, 244)') throw new Error('Dark theme token was not applied to notes');
      } catch (error) { return error.message; }
    })()`), undefined);
    await fs.mkdir(path.join(root, 'release'), { recursive: true });
    await fs.writeFile(path.join(root, 'release/update-dark-ui.png'), (await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript('document.body.classList.remove("dark")');
    assert.equal(await window.webContents.executeJavaScript(`(async () => {
      try {
        const initial = structuredClone(updateSnapshot);
        window.fixtureCheckRequests = 0;
        window.aster.invoke = async operation => {
          if (operation === 'checkUpdates') fixtureCheckRequests++;
          return { ok: true, value: updateSnapshot };
        };
        receiveUpdate({ ...initial, checkRetryAt: Date.now() + 200 });
        const button = document.querySelector('[data-update=checkUpdates]');
        if (!button.disabled) throw new Error('Repeated check is not disabled');
        button.click();
        if (fixtureCheckRequests) throw new Error('Disabled check made a request');
        if (!document.querySelector('#updates-panel').textContent.includes('Повторная проверка доступна после')) throw new Error('Missing retry time');
        await new Promise(resolve => setTimeout(resolve, 350));
        if (document.querySelector('[data-update=checkUpdates]').disabled) throw new Error('Check did not unlock after cooldown');
        if (!document.querySelector('.update-notes').open) throw new Error('Cooldown collapsed release notes');
        document.querySelector('[data-update=checkUpdates]').click();
        await new Promise(resolve => setTimeout(resolve, 0));
        if (fixtureCheckRequests !== 1) throw new Error('Unlocked check did not make exactly one request');
        receiveUpdate({ ...initial, error: 'GitHub: HTTP 403' });
        const error = document.querySelector('#updates-panel [role=alert]').textContent;
        if (!error.includes('GitHub') || error.includes('администратор')) throw new Error('GitHub refusal was confused with mailbox access');
        receiveUpdate(initial);
      } catch (error) { return error.message; }
    })()`), undefined);
    await window.webContents.executeJavaScript(`document.querySelector('.update-notes').open = true`);
    await new Promise(resolve => setTimeout(resolve, 100));
    await fs.writeFile(path.join(root, 'release/update-restart-ui.png'), (await window.webContents.capturePage()).toPNG());
    console.log('PASS: update dialogs render escaped Markdown links, keep scroll/focus/disclosure across progress, pause, retry and install, show persisted latest release notes after updating, and route links through openLink; version changes, narrow layout, themes, cooldown and GitHub errors work');
  } finally { window.destroy(); }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });

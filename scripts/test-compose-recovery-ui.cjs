// Real windows and IPC, with a fictional account and a test-only encryption provider.
const { app, BrowserWindow, safeStorage } = require('electron');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { OWAClient } = require('../desktop/owa.cjs');

const profile = process.argv[2];
app.setPath('userData', profile);
const key = crypto.randomBytes(32);
safeStorage.isEncryptionAvailable = () => true;
safeStorage.encryptString = value => {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
};
safeStorage.decryptString = bytes => {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
};

const writes = [], reads = [];
OWAClient.prototype.authenticate = async function () { this.canary = 'fictional'; };
OWAClient.prototype.folders = async () => [];
OWAClient.prototype.calendar = async () => [];
OWAClient.prototype.call = async () => ({ Body: {} });
OWAClient.prototype.messages = async ({ folder }) => {
  reads.push(folder);
  if (folder === 'drafts') return { items: [{ id: 'server-draft' }] };
  if (folder === 'sentitems') return { items: [{ id: 'possible-copy', subject: 'Fictional subject', date: new Date().toISOString(), to: [{ email: 'recipient@example.test' }] }] };
  return { items: [] };
};
OWAClient.prototype.requestSOAP = async (action, xml) => {
  writes.push(action);
  if (action === 'CreateItem') {
    assert.match(xml, /MessageDisposition="SaveOnly"/);
    return { ItemId: { '@_Id': 'server-draft', '@_ChangeKey': 'created' } };
  }
  if (action === 'CreateAttachment') {
    assert.match(xml, /<t:IsInline>true<\/t:IsInline>/);
    assert.match(xml, /note.txt/);
    return { AttachmentId: { '@_RootItemId': 'server-draft', '@_RootItemChangeKey': 'with-files' } };
  }
  assert.equal(action, 'SendItem');
  assert.match(xml, /ChangeKey="with-files"/);
  throw new Error('Fictional response lost');
};
require('../desktop/main.cjs');

async function waitFor(check) {
  for (let attempt = 0; attempt < 250; attempt++) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for compose recovery');
}

app.whenReady().then(async () => {
  let code = 0;
  try {
    const window = await waitFor(() => BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('/src/index.html') && !item.webContents.isLoading()));
    const js = code => window.webContents.executeJavaScript(code);
    // The welcome screen renders before boot() finishes restore; a late restore would re-apply the account and reset the composer.
    await waitFor(() => js('Boolean(document.querySelector("[data-action=demo]")) && updatePromptsReady === true'));
    await js(`(async () => {
      const connected = await api('connect', { server: 'https://mail.example.test', username: 'fictional', password: 'fictional', remember: false, useEws: true });
      applyAccount(connected); await loadView(); await compose();
      const form = document.querySelector('#compose-form'), body = document.querySelector('#compose-body');
      form.elements.to.value = 'recipient@example.test';
      form.elements.subject.value = 'Fictional subject';
      body.textContent = 'Fictional body'; body.focus();
      getSelection().selectAllChildren(body); getSelection().collapseToEnd();
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=';
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], 'inline.png', { type: 'image/png' }));
      body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      addComposeFiles([new File(['fictional attachment'], 'note.txt', { type: 'text/plain' })]);
    })()`);
    const id = await js('composeData.recoveryId');
    await waitFor(async () => {
      const recovery = await js('({ saved: composeRecovery.saved, status: composeRecovery.status.textContent })');
      if (recovery.status) assert.ok(recovery.saved, recovery.status);
      return recovery.saved;
    });
    const detachment = await js(`(async () => {
      await detachCompose('new');
      return { open: document.querySelector('#modal').open,
        error: document.querySelector('#compose-form [role=alert]')?.textContent };
    })()`);
    assert.equal(detachment.open, false, detachment.error || 'The source editor did not transfer to a separate window');
    const first = await waitFor(() => BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('#compose') && item.isVisible()));
    await waitFor(() => first.webContents.executeJavaScript('Boolean(composeRecovery.saved)'));
    assert.equal(await first.webContents.executeJavaScript('composeData.recoveryId'), id);
    first.webContents.forcefullyCrashRenderer();
    await waitFor(() => first.isDestroyed());
    await js('showComposeRecovery(true)');
    await js(`openRecoveredCompose(${JSON.stringify(id)})`);
    const restored = await waitFor(() => BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('#compose') && item.isVisible()));
    const child = code => restored.webContents.executeJavaScript(code);
    assert.equal(await child('composeData.recoveryId'), id);
    assert.equal((await child("window.aster.invoke('listComposeRecovery', { sessionId: state.account.sessionId })")).ok, false);
    const unrelated = crypto.randomUUID();
    assert.equal((await child(`window.aster.invoke('removeComposeRecovery', { id: ${JSON.stringify(unrelated)}, sessionId: state.account.sessionId })`)).ok, false);
    assert.equal(await child('composeData.attachments[0].text()'), 'fictional attachment');
    await waitFor(() => child('document.querySelector("#compose-body img")?.naturalWidth === 1'));
    assert.match(await child('document.querySelector("#compose-body").innerText'), /Fictional body/);
    await child('sendCompose(false)');
    assert.deepEqual(writes, ['CreateItem', 'CreateAttachment', 'SendItem']);
    assert.equal(await child('composeRecovery.check.hidden'), false);
    await child('checkComposeOutcome(composeRecovery)');
    assert.equal(await child(`composeRecovery.result.textContent.includes(tr('В «Отправленных» есть похожие письма. Исход не подтверждён.'))`), true);
    assert.equal(await child(`composeRecovery.result.textContent.includes(tr('Исходный серверный черновик всё ещё в «Черновиках».'))`), true);
    assert.ok(reads.includes('sentitems') && reads.includes('drafts'));
    assert.deepEqual(writes, ['CreateItem', 'CreateAttachment', 'SendItem']);
    await child('sendCompose(true)');
    assert.deepEqual(writes, ['CreateItem', 'CreateAttachment', 'SendItem', 'CreateItem', 'CreateAttachment']);
    await waitFor(() => restored.isDestroyed());
    assert.ok(!(await fs.readdir(profile)).some(name => name.startsWith('compose-recovery-')));
    console.log('PASS: encrypted autosave, detached renderer crash/recovery, files and inline image, read-only outcome check, cleanup after confirmed save.');
  } catch (error) { console.error(error); code = 1; }
  finally {
    process.send?.(code);
    app.exit(code);
  }
});

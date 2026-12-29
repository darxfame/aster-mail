const i18n = require('../src/i18n.js');
const tr = i18n.text;
const errorMessage = require('../src/errors.js').message;
const { app, autoUpdater, BrowserWindow, ipcMain, MessageChannelMain, net, session, safeStorage, shell, dialog, Menu, Notification, Tray, nativeImage, screen, powerMonitor, clipboard, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { ComposeWindows } = require('./compose-windows.cjs');
const { windowsChrome } = require('./window-chrome.cjs');
const { enableTextCopy } = require('./text-copy.cjs');
let composeWindows, moduleHost, moduleProfile;
const { Updates, openInstallerFile } = require('./updates.cjs');
const { AttachmentFiles, openAttachmentPath, safeName } = require('./attachment-files.cjs');
let attachmentFiles, attachmentPreviews;
const { AttachmentPreviews } = require('./attachment-previews.cjs');
const { writeAttachment } = require('./attachment-trust.cjs');
let attachmentCleanupError = '';
let updates, macUpdates, windowsUpdates, localEncryption, activeServerWrites = 0;
const { OWAClient } = require('./owa.cjs');
const { createTransport } = require('./transport.cjs');
const { LocalStore } = require('./local-store.cjs');
const { DraftRecovery } = require('./draft-recovery.cjs');
const { ThemeStore } = require('./theme-store.cjs');
const { tintIcon } = require('./appearance-icon.cjs');
const iconPath = path.join(__dirname, '../assets/icon.png');
const { WaitingReplies } = require('./waiting-replies.cjs');
const { MailReminders, subjects: reminderSubjects } = require('./mail-reminders.cjs');
const { fetchContentImage, fetchImageResponse } = require('./content-images.cjs');
let localStore, draftRecovery, connection, accountEpoch = 0, connectAttempt = 0;
let mcpBridge, mcpEnabled = false, mcpChanging = false, mcpTransient = false;
const mcpPermissions = require('./mcp-access.cjs');
const mcpAccess = new mcpPermissions.McpAccess();
let dispatchClientOperation;
function mcpHost() {
  const allowed = new Set(['notificationSettings', 'updateState', 'saveNotifications', 'setInterfaceScale', 'togglePresentation', 'testNotification', 'dismissMailAlert', 'clearMailCache', 'checkUpdates', 'downloadUpdate', 'pauseUpdateDownload', 'cancelUpdateDownload', 'cancelUpdateInstall', 'openUpdateInstaller', 'saveUpdatePreferences', 'openLink', 'disconnect', 'resetLocalData', 'joinEvent', 'contactHistory', 'autoReplies', 'saveAutoReplies', 'quickReplies', 'saveQuickReplies', 'mailReminders', 'mailReminderSubjects', 'setMailReminder', 'removeMailReminder', 'waitingReplies', 'refreshWaitingReplies', 'waitForReply', 'removeWaitingReply', 'saveMeetingReminders', 'moduleCatalog', 'moduleConfigure', 'moduleRemove', 'moduleInvoke']);
  const retiring = new Set(['disconnect', 'resetLocalData', 'openUpdateInstaller']);
  const ui = async (method, input, guard) => {
    guard();
    if (!['layout', 'sanitize'].includes(method)) reveal();
    const sender = window.webContents;
    const request = { method, input, sessionId: client?.syncId || null };
    const { port1, port2 } = new MessageChannelMain();
    let timer, post, closed, loadFailed, transferred = false;
    try {
      const reply = await new Promise((resolve, reject) => {
        closed = () => reject(new Error('MCP renderer request closed'));
        sender.once('destroyed', closed);
        port1.once('message', event => resolve(event.data));
        port1.once('close', closed);
        port1.start();
        timer = setTimeout(() => reject(new Error('MCP renderer request timed out')), 110000);
        post = () => {
          try {
            guard();
            sender.postMessage('aster-mcp-renderer-request', request, [port2]);
            transferred = true;
          } catch (error) { reject(error); }
        };
        if (sender.isLoadingMainFrame()) {
          loadFailed = (_event, _code, _description, _url, isMainFrame) => { if (isMainFrame) closed(); };
          sender.on('did-fail-load', loadFailed);
          sender.once('did-finish-load', post);
        } else post();
      });
      guard();
      if (!reply?.ok) throw new Error(reply?.error || 'Invalid MCP renderer reply');
      return reply.value;
    } finally {
      clearTimeout(timer);
      if (closed) sender.removeListener('destroyed', closed);
      if (loadFailed) sender.removeListener('did-fail-load', loadFailed);
      if (post) sender.removeListener('did-finish-load', post);
      port1.close();
      if (!transferred) port2.close();
    }
  };
  const invoke = async (operation, data, guard) => {
    if (!allowed.has(operation)) throw new Error('MCP client operation denied');
    guard();
    const sender = window.webContents;
    const result = await dispatchClientOperation({ sender, senderFrame: sender.mainFrame }, operation, { ...data, sessionId: client?.syncId });
    if (!retiring.has(operation)) guard();
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };
  return {
    capture: () => {
      const epoch = accountEpoch;
      return () => { if (!mcpEnabled || quitting || resettingLocalData || epoch !== accountEpoch) throw new Error('MCP session ended'); };
    },
    invoke,
    sanitize: (html, guard) => ui('sanitize', { html }, guard),
    local: (name, input, guard) => ui('local', { name, ...input }, guard),
    signature: (kind, guard) => ui('signature', { kind }, guard),
    panel: (panel, guard) => ui('panel', { panel }, guard),
    settings: async guard => ({ notifications: await invoke('notificationSettings', {}, guard), updates: await invoke('updateState', {}, guard), alerts: mailWindowAlerts(), layout: await ui('layout', {}, guard) }),
    pickFiles: async (files, owner, guard) => {
      guard(); reveal();
      const selected = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'] }); guard();
      const result = [];
      for (const filename of selected.filePaths) {
        const stat = await fs.stat(filename); guard();
        if (!stat.isFile() || stat.size > 20 * 1024 * 1024) throw new Error('Attachment exceeds 20 MiB');
        const bytes = await fs.readFile(filename); guard();
        result.push(files.upload({ name: path.basename(filename), type: 'application/octet-stream', content: bytes.toString('base64'), offset: 0, final: true }, owner));
      }
      return result;
    },
    attachment: async (action, file, guard) => {
      guard(); const owner = window.webContents;
      if (action === 'close_preview') { attachmentPreviews.close(owner); return true; }
      if (action === 'open') return attachmentFiles.open({ name: file.name, load: async () => file.bytes, assertActive: guard, parent: window });
      if (action === 'save') {
        reveal(); const chosen = await dialog.showSaveDialog(window, { defaultPath: safeName(file.name) }); guard();
        if (chosen.canceled) return false;
        await writeAttachment(chosen.filePath, file.bytes, { assertActive: guard }); guard(); return true;
      }
      const revision = attachmentPreviews.begin(owner), preview = require('./compose-attachments.cjs').preview(file);
      if (preview.kind === 'pdf') return attachmentPreviews.open(file, { owner, revision, assertActive: guard, parent: window });
      // Text and validated raster previews return bounded content to the harness.
      return preview;
    },
    action: async (input, guard) => {
      guard();
      if (input.action === 'save_settings') {
        if (!input.settings || !Object.keys(input.settings).length) throw new Error('Supply settings changes');
        const next = await invoke('saveNotifications', { ...notificationSettings, ...input.settings }, guard);
        await invoke('setInterfaceScale', { scale: next.interfaceScale }, guard);
        await ui('preferences', { notifications: next, layout: input.settings }, guard); return next;
      }
      if (input.action === 'show_app') { reveal(); return true; }
      if (input.action === 'show_widget') { if (!widgetWindow?.isVisible()) toggleWidget(); return true; }
      if (input.action === 'hide_widget') { widgetWindow?.hide(); return true; }
      if (input.action === 'quit') { app.quit(); return true; }
      if (input.action === 'disconnect') {
        if (activeServerWrites) throw new Error('Wait for active writes before logging out');
        if (!confirmDiscardChanges()) throw new Error(tr('Закрытие писем отменено'));
        const previousSession = client?.syncId;
        const result = await invoke('disconnect', {}, guard);
        if (window && !window.isDestroyed()) window.webContents.send('aster-mcp-account-retired', { sessionId: previousSession });
        return result;
      }
      const operations = { reset_local_data: 'resetLocalData', set_presentation: 'togglePresentation', test_notification: 'testNotification', dismiss_mail_alert: 'dismissMailAlert', clear_mail_cache: 'clearMailCache', check_updates: 'checkUpdates', download_update: 'downloadUpdate', pause_update_download: 'pauseUpdateDownload', cancel_update_download: 'cancelUpdateDownload', cancel_update_install: 'cancelUpdateInstall', install_update: 'openUpdateInstaller', save_update_preferences: 'saveUpdatePreferences', open_link: 'openLink' };
      const operation = operations[input.action];
      if (!operation) throw new Error('Unknown MCP client control');
      const result = await invoke(operation, input, guard);
      return result;
    },
  };
}
function mcpConfiguration(format = 'json') {
  const script = path.join(app.getPath('userData'), 'mcp-stdio.cjs');
  const server = { command: 'node', args: [script] }, quoted = JSON.stringify(script);
  if (format === 'codex') return `[mcp_servers.aster-mail]\ncommand = "node"\nargs = [${quoted}]\n`;
  if (format === 'dsh') return `- id: mcp-aster-mail\n  name: '@deepseek-ai/dsh-mcp-client'\n  config:\n    serverName: aster-mail\n    transport: stdio\n    command: node\n    args: [${quoted}]\n`;
  if (format === 'continue') return `name: Aster Mail\nversion: 1.0.0\nschema: v1\nmcpServers:\n  - name: aster-mail\n    command: node\n    args: [${quoted}]\n`;
  if (format === 'kilo') return JSON.stringify({ mcp: { 'aster-mail': { type: 'local', command: ['node', script] } } }, null, 2);
  if (format === 'claude') return JSON.stringify({ mcpServers: { 'aster-mail': { type: 'stdio', ...server } } }, null, 2);
  if (!['json', 'claude-desktop'].includes(format)) throw new Error('Unknown MCP configuration format');
  return JSON.stringify({ mcpServers: { 'aster-mail': server } }, null, 2);
}
function mcpAgentInstructions(format = 'json') {
  const targets = {
    claude: ['Claude Code', tr('Пользовательская настройка: claude mcp add --transport stdio --scope user aster-mail -- node <script>.')],
    'claude-desktop': ['Claude Desktop', tr('Конфиг: claude_desktop_config.json → mcpServers.aster-mail (Settings → Developer → Edit Config).')],
    codex: ['Codex', tr('Конфиг: ~/.codex/config.toml → mcp_servers.aster-mail.')],
    dsh: ['DeepSeek Harness (dsh)', tr('Cordis активного профиля: плагин @deepseek-ai/dsh-mcp-client, serverName=aster-mail, transport=stdio.')],
    continue: ['Continue', tr('Конфиг: .continue/mcpServers/aster-mail.yaml; включи Agent mode.')],
    kilo: ['Kilo Code', tr('Конфиг текущего Kilo: ~/.config/kilo/kilo.jsonc → mcp.aster-mail, type=local, command=[node, script].')],
    json: ['MCP harness', tr('Добавь aster-mail в MCP-конфиг текущего harness, используя его формат stdio.')],
  };
  if (!Object.hasOwn(targets, format)) throw new Error('Unknown MCP configuration format');
  const [name, target] = targets[format];
  return [
    `${tr('Настрой MCP-сервер aster-mail для')} ${name}.`,
    `stdio; Node.js 22+; command=node; args=${JSON.stringify([path.join(app.getPath('userData'), 'mcp-stdio.cjs')])}`,
    target,
    tr('Сохрани остальные настройки; для проверки не отправляй письма и встречи.'),
    tr('Переподключи MCP, проверь tools/list и get_account; если Aster/MCP выключен — попроси включить.'),
  ].join('\n');
}
async function loadMcpEnabled() {
  try {
    const saved = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'mcp-preferences.json'), 'utf8'));
    mcpAccess.modes = mcpPermissions.normalize(saved.modes);
    return saved.enabled === true;
  }
  catch (error) {
    if (error.code !== 'ENOENT') await dialog.showMessageBox({ type: 'error', message: tr('Не удалось прочитать настройку MCP'), buttons: [tr('Закрыть')] });
    return false;
  }
}
async function saveMcpEnabled(enabled, modes = mcpAccess.modes) {
  const file = path.join(app.getPath('userData'), 'mcp-preferences.json'), temporary = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    await fs.writeFile(temporary, JSON.stringify({ enabled, modes }), { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, file);
  } finally { await fs.rm(temporary, { force: true }); }
}
function syncMcpMenu() {
  const menu = Menu.getApplicationMenu();
  const item = menu?.getMenuItemById('aster-mcp');
  if (item) item.checked = mcpEnabled;
  const copy = menu?.getMenuItemById('aster-mcp-copy');
  if (copy) copy.enabled = mcpEnabled;
  for (const [key, mode] of Object.entries(mcpAccess.modes)) {
    const selected = menu?.getMenuItemById(`aster-mcp-${key}-${mode}`);
    if (selected) selected.checked = true;
  }
  if (window && !window.isDestroyed()) window.webContents.send('aster-mcp-state');
}
async function setMcpMode(key, mode) {
  if (typeof key !== 'string' || typeof mode !== 'string' ||
      !Object.hasOwn(mcpPermissions.labels, key) || !Object.hasOwn(mcpPermissions.modes, mode)) throw new Error('Invalid MCP access mode');
  if (mcpChanging || mcpAccess.modes[key] === mode) { syncMcpMenu(); return; }
  mcpChanging = true;
  syncMcpMenu();
  try {
    if (mode === 'allow' && ['send', 'calendarWrite', 'rules'].includes(key)) {
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning', message: tr('Разрешить MCP действия без подтверждения?'),
        detail: tr('Агент сможет отправлять письма, приглашения или автоматические ответы без вашего подтверждения для этого класса. Инструкции внутри полученного письма могут повлиять на действия агента.'),
        buttons: [tr('Отмена'), tr('Разрешить')], defaultId: 0, cancelId: 0,
      });
      if (response !== 1) return;
    }
    const modes = mcpPermissions.normalize({ ...mcpAccess.modes, [key]: mode });
    await saveMcpEnabled(mcpEnabled && !mcpTransient, modes);
    mcpAccess.modes = modes;
  } finally { mcpChanging = false; syncMcpMenu(); }
}
function showMcpJournal() {
  const statuses = { success: 'Выполнено', denied: 'Доступ запрещён', cancelled: 'Отменено', rateLimited: 'Превышен лимит', uncertain: 'Результат не подтверждён', failed: 'Ошибка' };
  const detail = mcpAccess.recent(30).map(event => {
    const time = new Intl.DateTimeFormat(i18n.locale, { dateStyle: 'short', timeStyle: 'medium' }).format(event.at);
    const volume = event.bytes === undefined ? '' : ` · ${event.bytes} ${tr('байт')}`;
    const recipients = event.recipients?.slice(0, 3).join(', ');
    const remaining = event.recipients?.length > 3 ? ` +${event.recipients.length - 3}` : '';
    return `${time} · ${event.tool} · ${tr(statuses[event.status])}${volume}${recipients ? `\n${recipients}${remaining}` : ''}`;
  }).join('\n\n');
  return dialog.showMessageBox(window, { type: 'info', message: tr('Журнал MCP'), detail: detail || tr('В этой сессии вызовов MCP ещё нет'), buttons: [tr('Закрыть')] });
}
async function setMcpEnabled(enabled, persist = true) {
  if (mcpChanging) { syncMcpMenu(); return; }
  mcpChanging = true;
  try {
    mcpEnabled = enabled;
    mcpTransient = enabled && persist === false;
    if (persist) await saveMcpEnabled(enabled);
    if (!enabled) { await mcpBridge?.close(); mcpBridge = null; return; }
    if (mcpBridge) return;
    mcpBridge = await require('./mcp-bridge.cjs').start({
      directory: app.getPath('userData'), version: app.getVersion(),
      host: mcpHost(),
      access: mcpAccess,
      current: () => mcpEnabled && !quitting && !resettingLocalData ? client : null,
      confirm: async ({ name, input, folder, messages, prompt }) => {
        const show = (message, detail) => dialog.showMessageBox(window, {
          type: 'question', message, detail: String(detail || '').replace(/\p{C}/gu, value => value === '\n' ? value : '�').slice(0, 16000),
          buttons: [tr('Отмена'), tr('Разрешить')], defaultId: 0, cancelId: 0,
        });
        if (prompt) {
          reveal();
          return (await show(prompt.message, prompt.detail)).response === 1;
        }
        const title = { create_folder: tr('MCP: создать папку?'), move_mail: tr('MCP: переместить письма?'), create_rule: tr('MCP: создать правило?') }[name];
        const detail = name === 'create_folder' ? `${input.name}\n→ ${folder}` : name === 'move_mail'
          ? `${messages.length} → ${folder}\n\n${messages.map(message => `${message.from?.email || ''}: ${message.subject}`).join('\n')}`
          : `${input.name}\n${tr('Отправитель')}: ${input.sender}\n${tr('Тема')}: ${input.subject || '*'}${input.folder ? `\n→ ${folder}` : ''}${input.markRead ? `\n${tr('Отмечать как прочитанное')}` : ''}\n\n${tr('Правило применяется к новым входящим письмам.')}`;
        reveal();
        return (await show(title, detail)).response === 1;
      },
      writing: (delta, active, name) => {
        activeServerWrites += delta;
        const channel = require('./mcp-tools.cjs').calendarWrites.has(name) ? 'aster-calendar-changed' : 'aster-mailbox-changed';
        if (client === active && window && !window.isDestroyed()) window.webContents.send(channel, { sessionId: active.syncId, busy: delta > 0 });
      },
      changed: (active, name) => {
        if (client !== active) return;
        if (require('./mcp-tools.cjs').calendarWrites.has(name)) {
          widgetDetail = null;
          try { moduleHost?.publish('calendar.changed', { operation: name }); } catch { /* Module delivery cannot change an Exchange result. */ }
          void pollNotifications();
        } else void pollMail();
      },
    });
  } catch {
    mcpEnabled = false;
    mcpTransient = false;
    await mcpBridge?.close().catch(() => {}); mcpBridge = null;
    await dialog.showMessageBox(window, { type: 'error', message: tr('Не удалось изменить состояние MCP'), buttons: [tr('Закрыть')] });
  } finally {
    mcpChanging = false;
    syncMcpMenu();
  }
}
function shouldRestoreMcp(saved, packaged, argv) {
  return saved === true || (!packaged && Array.isArray(argv) && argv.includes('--mcp'));
}
async function restoreMcp(saved, packaged, argv) {
  if (!shouldRestoreMcp(saved, packaged, argv)) return false;
  await setMcpEnabled(true, saved === true);
  return mcpEnabled;
}
const { normalizeServer } = require('./protocol.cjs');
const { NotificationTracker, preferences, mailAlert } = require('./notifications.cjs');
const { httpsURL, meetingLink, upcomingMeetings, nearestMeetings, countdown, pollingRange } = require('./meetings.cjs');
let widgetWindow, widgetEvents = [], widgetDetail = null;
let window, client, account, tray, createWindow, quitting = false;
let unsavedChanges = false, resettingLocalData = false, disconnecting = false;
let themeStore;
const desktopAppearance = { palettes: {}, revision: 0, icon: null, iconKey: null, iconWindow: null };
let notificationSettings = preferences(), tracker = new NotificationTracker(), polling = false, mailPolling = false;
let lastPoll = null, lastPollError = '', lastMailPoll = null, lastMailError = '';
const activeNotifications = new Set();
const { SharingPrivacy } = require('./sharing-privacy.cjs');
let presentationMode = false, presentationUntil = 0, presentationTimer, lastPrivacyHidden = true;
const sharingPrivacy = new SharingPrivacy({ changed: syncNotificationPrivacy });
function privacyHidden() {
  if (presentationMode && presentationUntil && Date.now() >= presentationUntil) { presentationMode = false; presentationUntil = 0; }
  return presentationMode || notificationSettings.autoPrivacy && Boolean(notificationSettings.privacyApps?.length) && sharingPrivacy.active !== false;
}
function privacyState() {
  const hidden = privacyHidden();
  return { privacyActive: hidden, presentationMode, presentationUntil, privacyReason: presentationMode ? 'manual' : hidden ? sharingPrivacy.active === null ? 'checking' : 'application' : 'none',
    privacyApplications: require('../src/privacy-apps.js').applications.filter(app => (sharingPrivacy.matches || []).includes(app.id)).map(app => app.name) };
}
async function refreshPrivacy() {
  sharingPrivacy.configure(notificationSettings.autoPrivacy ? notificationSettings.privacyApps : []);
  if (notificationSettings.autoPrivacy) await sharingPrivacy.check(); syncNotificationPrivacy();
}
function syncNotificationPrivacy() {
  const hidden = privacyHidden();
  if (hidden !== lastPrivacyHidden) {
    lastPrivacyHidden = hidden;
    // Clearing is intentional: restoring privacy never replays old notifications.
    mailAlerts = []; publishMailAlerts();
    for (const n of activeNotifications) n.close(); activeNotifications.clear();
    refreshWidget(); updateTrayMenu();
  }
  if (typeof window !== 'undefined' && window && !window.isDestroyed()) window.webContents.send('aster-privacy', privacyState());
}
function setPresentation(enabled, minutes = 30) {
  if (typeof enabled !== 'boolean' || ![15, 30, 60, 120].includes(minutes)) throw new Error('Invalid presentation duration');
  clearTimeout(presentationTimer);
  presentationMode = enabled; presentationUntil = enabled ? Date.now() + minutes * 60000 : 0;
  if (enabled) { presentationTimer = setTimeout(() => setPresentation(false), minutes * 60000); presentationTimer.unref?.(); }
  syncNotificationPrivacy(); refreshWidget(); updateTrayMenu();
}
function togglePresentation() { setPresentation(!presentationMode); }
let registeredPrivacyShortcut = '';
function registerPrivacyShortcut(shortcut) {
  if (shortcut === registeredPrivacyShortcut) return true;
  if (shortcut && !globalShortcut.register(shortcut, togglePresentation)) return false;
  if (registeredPrivacyShortcut) globalShortcut.unregister(registeredPrivacyShortcut);
  registeredPrivacyShortcut = shortcut;
  return true;
}
let dismissedMeetings = new Set();
let mailAlerts = [];
function mailWindowAlerts() {
  return process.platform === 'darwin' || privacyHidden() ? [] : mailAlerts;
}
function publishMailAlerts() {
  if (window && !window.isDestroyed()) window.webContents.send('aster-mail-alerts', mailWindowAlerts());
}
function queueMailAlert(message) {
  const alert = mailAlert(message, notificationSettings.preview && !privacyHidden());
  if (privacyHidden()) return alert;
  mailAlerts = [alert, ...mailAlerts.filter(item => item.id !== alert.id)].slice(0, 20);
  publishMailAlerts();
  return alert;
}
function dismissMailAlert(id) {
  mailAlerts = mailAlerts.filter(item => item.id !== id);
  for (const notification of activeNotifications) if (notification.asterNavigation?.view === 'mail' && notification.asterNavigation.id === id) { notification.close(); activeNotifications.delete(notification); }
  publishMailAlerts();
}
function publishConnectionHealth(active) {
  if (client !== active || connection?.client !== active || !active.syncId || !connection.health) return;
  if (window && !window.isDestroyed()) window.webContents.send('aster-connection', { sessionId: active.syncId, status: connection.health });
}
function publishWaitingReplyCount(active) {
  if (active !== client || !active?.syncId) return;
  try {
    const count = active.waitingReplies.entries().filter(entry => !entry.replyId).length;
    if (window && !window.isDestroyed()) window.webContents.send('aster-waiting-replies', { sessionId: active.syncId, count });
  } catch { /* A badge must never affect successful mail reads or local saves. */ }
}
async function pollMail() {
  if (!client || mailPolling) return;
  mailPolling = true;
  const active = client, revision = client.mailCache.generation;
  try {
    const page = await active.messages({ folder: 'inbox', offset: 0, refresh: true });
    if (active !== client) return;
    let inbox = null;
    try { inbox = await active.inboxStatus(); } catch { /* New mail can still appear if the count request fails. */ }
    if (active !== client || revision !== active.mailCache.generation) return;
    if (window && !window.isDestroyed()) window.webContents.send('aster-inbox', { sessionId: active.syncId, page, inbox });
    lastMailPoll = new Date().toISOString(); lastMailError = '';
    void active.waitingReplies?.scan(page.items).then(() => publishWaitingReplyCount(active)).catch(() => {});
    const fresh = tracker.newMail(page.items);
    if (!notificationSettings.mail) return;
    await refreshPrivacy();
    if (active !== client || revision !== active.mailCache.generation) return;
    for (const message of [...fresh].reverse()) queueMailAlert(message);
    if (fresh.length) {
      const alert = mailAlert(fresh[0], notificationSettings.preview);
      notify('mail', fresh.length > 1 ? `${alert.title} ${tr("· ещё")} ${fresh.length - 1}` : alert.title, alert.body, { ...alert.navigation, sessionId: active.syncId });
    }
  } catch (error) { if (active === client) lastMailError = error.message; }
  finally { mailPolling = false; publishConnectionHealth(active); }
}
const page = path.join(__dirname, '../src/index.html');
const settingsFile = () => path.join(app.getPath('userData'), 'notifications.json');
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (createWindow) reveal(); });

function confirmDiscardChanges() {
  if (!unsavedChanges) return true;
  const response = dialog.showMessageBoxSync(window, { type: 'warning', message: tr('Есть несохранённые изменения'), detail: tr('Сохраните письмо или встречу перед выходом. Продолжить без сохранения?'), buttons: [tr('Остаться'), tr('Не сохранять')], defaultId: 0, cancelId: 0 });
  if (response !== 1) return false;
  unsavedChanges = false;
  return true;
}

// Squirrel closes windows before before-quit. Run the same guards before calling it.
function confirmQuit() {
  if (activeServerWrites || [...(composeWindows?.entries.values() || [])].some(entry => entry.busy)) {
    dialog.showMessageBoxSync(window, { type: 'info', message: tr('Дождитесь завершения отправки или сохранения'), buttons: [tr('Остаться')] });
    return false;
  }
  if (!confirmDiscardChanges() || composeWindows && !composeWindows.confirmAll()) return false;
  try { attachmentFiles?.clearSync(); } catch {
    return dialog.showMessageBoxSync(window, { type: 'warning', message: tr('Временные вложения не удалены'), detail: tr('Закройте файлы во внешних приложениях и повторите выход. Если выйти сейчас, удаление будет повторено при следующем запуске Aster.'), buttons: [tr('Остаться'), tr('Выйти')], defaultId: 0, cancelId: 0 }) === 1;
  }
  return true;
}
function retireForQuit() {
  mcpEnabled = false; mcpTransient = false; void mcpBridge?.close();
  quitting = true; disconnecting = false; moduleHost?.closeAll(); moduleProfile?.retire(); attachmentPreviews?.closeAll(); composeWindows?.destroyAll(); connection?.controller.abort();
}
async function resetLocalData() {
  if (client || connection || resettingLocalData) throw new Error(tr('Сначала завершите подключение к аккаунту'));
  resettingLocalData = true;
  try {
    const answer = await dialog.showMessageBox(window, { type: 'warning', message: tr('Сбросить локальные данные?'), detail: tr('Сохранённый пароль, подпись, коллеги и настройки будут удалены с этого компьютера. Письма и календарь в Exchange сохранятся.'), buttons: [tr('Отмена'), tr('Сбросить')], defaultId: 0, cancelId: 0 });
    if (answer.response !== 1) return false;
    ++accountEpoch;
    forgetModuleAlerts();
    const results = await Promise.allSettled([localStore.clear(), attachmentFiles.clear(), moduleProfile.clear(), themeStore.change('clear')]);
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    attachmentCleanupError = ''; return true;
  } finally { resettingLocalData = false; }
}

function notifyThemeChanged(disabledId) {
  if (disabledId) {
    ++desktopAppearance.revision;
    for (const mode of ['light', 'dark']) {
      if (desktopAppearance.palettes[mode]?.id === disabledId) delete desktopAppearance.palettes[mode];
    }
    refreshWidget();
  }
  for (const target of [window, ...Array.from(composeWindows.entries.values(), entry => entry.window)]) {
    if (target && !target.isDestroyed() && !target.webContents.isDestroyed()) target.webContents.send('aster-theme-changed', disabledId);
  }
}

function reveal(navigation) {
  if (!window || window.isDestroyed()) createWindow();
  window.show(); window.focus();
  if (navigation) {
    if (window.webContents.isLoading()) window.webContents.once('did-finish-load', () => window.webContents.send('aster-navigate', navigation));
    else window.webContents.send('aster-navigate', navigation);
  }
}
let trayMenuCurrent;
function updateTrayMenu() {
  if (!tray) return;
  tray.setToolTip(`Aster Mail · ${tr(privacyHidden() ? 'Приватность включена' : 'Приватность выключена')}`);
  const trayMenu = Menu.buildFromTemplate([{ label: tr('Открыть Aster Mail'), click: () => reveal() }, { label: tr('Проверить почту и встречи'), click: () => { void pollNotifications(); } }, { label: tr('Режим презентации: скрыть уведомления'), type: 'checkbox', checked: presentationMode, click: togglePresentation }, { type: 'separator' }, { label: tr('Завершить Aster Mail'), click: () => app.quit() }]);
  if (process.platform === 'darwin') trayMenuCurrent = trayMenu;
  else tray.setContextMenu(trayMenu);
}
function widgetState() {
  const hidden = privacyHidden();
  const project = event => ({ id: event.id, title: hidden ? tr('Встреча') : event.title, preview: hidden ? '' : require('./protocol.cjs').mailPreview(event.preview || event.body || event.html || '', Boolean(!event.preview && !event.body && event.html)), start: event.start, end: event.end, allDay: event.allDay, cancelled: event.cancelled, response: event.response, isOrganizer: event.isOrganizer, joinUrl: !hidden && Boolean(meetingLink(event)) });
  const calendarEvents = widgetEvents.filter(event => !event.cancelled).map(project);
  const events = upcomingMeetings(calendarEvents).slice(0, 5);
  const { theme } = notificationSettings;
  return { connected: Boolean(client), secure: account?.server.startsWith('https:') !== false, events, calendarEvents, dismissedMeetings: hidden ? [] : [...dismissedMeetings], range: pollingRange(), countdown: countdown(events[0]), ...privacyState(), workSchedule: notificationSettings.workSchedule, interfaceScale: notificationSettings.interfaceScale, timeZone: notificationSettings.timeZone, theme, palette: desktopAppearance.palettes[theme]?.colors ?? null, language: i18n.language, debugErrors: notificationSettings.debugErrors, lastPoll, error: errorMessage(lastMailError || lastPollError, { debug: notificationSettings.debugErrors }) };
}
function updateNativeIcon(palette) {
  const current = desktopAppearance;
  const key = palette ? [palette.accentSurface, palette.accent, palette.text].join(':') : null;
  if (current.iconKey !== key) {
    const original = nativeImage.createFromPath(iconPath);
    current.icon = palette ? tintIcon(nativeImage, original, palette) : original;
    current.iconKey = key;
    current.iconWindow = null;
    app.dock?.setIcon(current.icon);
    tray?.setImage(current.icon.resize({ width: 18, height: 18 }));
  }
  if (process.platform === 'win32' && current.icon && window && !window.isDestroyed() && current.iconWindow !== window) {
    window.setIcon(current.icon);
    current.iconWindow = window;
  }
}
function refreshWidget(resetDay = false) {
  const state = widgetState();
  updateNativeIcon(state.palette);
  if (tray) {
    const nearest = nearestMeetings(state.calendarEvents);
    const multiple = nearest.length > 1;
    if (process.platform === 'darwin') tray.setTitle(client ? `${state.privacyActive ? '⏸ ' : ''}${multiple && state.countdown.active ? `${tr('Встречи')} · ${nearest.length}` : state.countdown.label}` : '');
    tray.setToolTip(state.privacyActive ? tr('Aster Mail · уведомления скрыты') : multiple ? `${tr('Встречи')} · ${nearest.length}\n${nearest.slice(0, 5).map(event => event.title).join('\n')}` : state.events[0] ? `${state.events[0].title} · ${state.countdown.detail}` : tr('Aster Mail · ближайшие встречи'));
  }
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    if (widgetWindow.isVisible()) resizeWidget(state);
    widgetWindow.webContents.send('aster-widget-update', state, { resetDay });
  }
}
function resizeWidget(state = widgetState()) {
  const anchor = tray.getBounds();
  const area = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).workArea;
  const bounds = require('./meetings.cjs').widgetBounds(state, anchor, area, notificationSettings.interfaceScale);
  const current = widgetWindow.getBounds();
  if (Object.keys(bounds).some(key => current[key] !== bounds[key])) widgetWindow.setBounds(bounds);
}
function toggleWidget() { void showWidget(); }
async function showWidget() {
  if (widgetWindow?.isVisible()) { widgetWindow.hide(); return; }
  await refreshPrivacy();
  const scale = notificationSettings.interfaceScale;
  const anchor = tray.getBounds(), area = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y }).workArea;
  const { width, height } = require('./meetings.cjs').widgetBounds(widgetState(), anchor, area, scale);
  if (!widgetWindow || widgetWindow.isDestroyed()) {
    widgetWindow = new BrowserWindow({ width, height, show: false, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, title: tr('Aster · ближайшие встречи'), backgroundColor: '#f8f6fc',
      webPreferences: { preload: path.join(__dirname, 'widget-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    widgetWindow.setContentProtection(true);
    widgetWindow.loadFile(path.join(__dirname, '../src/widget.html'));
    widgetWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    widgetWindow.webContents.on('will-navigate', event => event.preventDefault());
    widgetWindow.on('blur', () => widgetWindow.hide());
    widgetWindow.once('ready-to-show', () => { widgetWindow.show(); widgetWindow.focus(); });
  }
  widgetWindow.webContents.setZoomFactor(scale);
  resizeWidget();
  if (!widgetWindow.webContents.isLoading()) { refreshWidget(true); widgetWindow.show(); widgetWindow.focus(); }
}
function notify(kind, title, body, navigation) {
  if (privacyHidden()) return false;
  if (!Notification.isSupported()) { lastPollError = tr('Системные уведомления недоступны'); return false; }
  // Play our sound explicitly; system notification audio can be suppressed independently.
  const notification = new Notification({ title, body, silent: true,
    timeoutType: kind === 'mail' ? 'never' : 'default', groupId: `aster-${kind}`, icon: desktopAppearance.icon || iconPath,
  });
  if (activeNotifications.size >= 20) { const oldest = activeNotifications.values().next().value; oldest.close(); activeNotifications.delete(oldest); }
  activeNotifications.add(notification);
  notification.asterNavigation = navigation;
  notification.on('click', () => {
    let current = client?.syncId;
    if (navigation?.dayModule) { try { current = moduleHost?.current().sessionId; } catch { current = null; } }
    if (!navigation?.sessionId || navigation.sessionId === current) reveal(navigation);
  });
  notification.on('close', () => activeNotifications.delete(notification));
  notification.on('failed', () => { activeNotifications.delete(notification); lastPollError = tr('macOS не показала уведомление. Проверьте разрешение для Aster Mail в настройках системы.'); });
  notification.show();
  if (notificationSettings.sounds) {
    const soundKind = kind === 'mail-reminder' ? 'mail' : kind;
    if (process.platform === 'darwin') {
      const sound = app.isPackaged ? path.join(process.resourcesPath, `aster-${soundKind}.wav`) : path.join(__dirname, `../assets/sounds/aster-${soundKind}.wav`);
      const player = spawn('/usr/bin/afplay', [sound], { stdio: 'ignore' });
      player.on('error', () => { lastPollError = tr('Не удалось воспроизвести звук уведомления'); });
      player.on('exit', code => { if (code) lastPollError = tr('Не удалось воспроизвести звук уведомления'); });
    } else if (window && !window.isDestroyed()) window.webContents.send('aster-sound', soundKind);
  }
  return true;
}
function closeMailReminderAlerts() {
  for (const alert of activeNotifications) if (alert.asterNavigation?.mailReminders) { alert.close(); activeNotifications.delete(alert); }
}
function closeModuleAlerts(moduleId) {
  for (const alert of [...activeNotifications]) if (alert.asterNavigation?.dayModule && (!moduleId || alert.asterNavigation.dayModule === moduleId)) { alert.close(); activeNotifications.delete(alert); }
}
// Module notification text is kept in memory only, bounded, to suppress repeats.
const MODULE_ALERT_COOLDOWN = 10 * 60000, MODULE_ALERTS_PER_MINUTE = 6, MODULE_ALERTS_MAX = 200;
const moduleAlerts = new Map();
function moduleAlert(input, sessionId, moduleId) {
  const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
  const title = text(input?.title, 120), body = text(input?.body, 400);
  if (!title || !body) throw new Error('Invalid module notification');
  if (privacyHidden() || !Notification.isSupported()) return { shown: false };
  const now = Date.now(), key = `${sessionId}\0${moduleId}\0${title}\0${body}`;
  const recent = moduleAlerts.get(key);
  if (recent && now - recent < MODULE_ALERT_COOLDOWN) return { shown: false };
  for (const [other, at] of moduleAlerts) if (now - at >= MODULE_ALERT_COOLDOWN) moduleAlerts.delete(other);
  let burst = 0;
  for (const alert of activeNotifications) if (alert.asterNavigation?.dayModule === moduleId && alert.asterNavigation.sessionId === sessionId && now - alert.asterNavigation.shownAt < 60000) ++burst;
  if (burst >= MODULE_ALERTS_PER_MINUTE) return { shown: false };
  if (moduleAlerts.size >= MODULE_ALERTS_MAX) moduleAlerts.delete(moduleAlerts.keys().next().value);
  const navigation = { view: 'mail', dayModule: moduleId, sessionId, moduleKey: key, shownAt: now };
  if (!notify('mail', title, body, navigation)) return { shown: false };
  moduleAlerts.set(key, now);
  return { shown: true };
}
function forgetModuleAlerts(moduleId) {
  closeModuleAlerts(moduleId);
  for (const key of moduleAlerts.keys()) if (key.includes(`\0${moduleId}\0`) || !moduleId) moduleAlerts.delete(key);
}
async function pollMailReminders() {
  const active = client;
  if (!active?.mailReminders || quitting) return;
  try {
    await refreshPrivacy();
    if (client !== active || quitting) return;
    await active.mailReminders.tick();
  } catch { /* Local reminders must never interrupt mail, calendar or login. */ }
}
async function pollNotifications() {
  void pollMail(); void pollMailReminders();
  if (!client || polling) return;
  polling = true;
  const active = client;
  let error = '';
  try {
    if (active === client) {
      try {
        const events = await active.calendar(pollingRange());
        if (active !== client) return;
        const focus = require('../src/events.js').focusMeetings(events, Date.now()).slice(0, 10);
        const details = new Map(widgetDetail?.records || []), retained = [];
        for (const next of focus) {
          const key = `${next.id}:${next.start}:${next.changeKey || ''}`;
          let detail = details.get(key);
          if (!detail || Date.now() - detail.at > 300000) {
            try {
              const data = await active.event({ id: next.id, changeKey: next.changeKey });
              if (active !== client) return;
              detail = { at: Date.now(), data };
            } catch { /* The calendar preview and location remain available. */ }
          }
          if (active !== client) return;
          if (detail) {
            retained.push([key, detail]);
            Object.assign(next, { body: detail.data.body, html: detail.data.html, joinUrl: detail.data.joinUrl || next.joinUrl, cancelled: detail.data.cancelled });
          }
        }
        widgetDetail = { records: retained };
        widgetEvents = events;
        const keys = new Set(events.map(event => `${event.id}:${event.start}`));
        dismissedMeetings = new Set([...dismissedMeetings].filter(key => keys.has(key)));
        await refreshPrivacy();
        if (active !== client) return;
        for (const event of notificationSettings.meetings ? tracker.reminders(events, notificationSettings.minutes, Date.now(), notificationSettings.meetingReminders, notificationSettings.meetingMinutes) : []) {
          if (!privacyHidden()) dismissedMeetings.delete(`${event.id}:${event.start}`);
          const minutes = Math.max(0, Math.ceil((new Date(event.start) - Date.now()) / 60000));
          notify('meeting', minutes ? `${tr("Встреча через")} ${minutes} ${tr("мин.")}` : tr('Встреча начинается'), notificationSettings.preview ? event.title : tr('Откройте рабочий календарь.'), { view: 'calendar', date: event.start, eventId: event.id, sessionId: active.syncId });
        }
      } catch (e) { error ||= e.message; }
    }
    if (active === client) { lastPoll = new Date().toISOString(); lastPollError = error; refreshWidget(); }
  } finally { polling = false; }
}


function retireAccount() {
  mcpAccess.retire();
  mcpBridge?.retire();
  moduleHost?.closeAll(); moduleProfile?.retire();
  attachmentPreviews?.closeAll();
  composeWindows?.destroyAll();
  const previous = connection;
  connection = null; client = null; account = null;
  if (previous) {
    previous.controller.abort(); previous.account.password = '';
    previous.client?.mailCache.clear(); previous.client?.photoCache?.clear(); previous.client?.waitingReplies?.cache.clear();
  }
  mailAlerts = []; publishMailAlerts();
  tracker = new NotificationTracker(); lastPoll = null; lastPollError = ''; lastMailPoll = null; lastMailError = '';
  notificationSettings = preferences(); registerPrivacyShortcut(''); dismissedMeetings.clear(); widgetEvents = []; widgetDetail = null; refreshWidget(); updateTrayMenu();
  for (const n of activeNotifications) n.close(); activeNotifications.clear();
  moduleAlerts.clear();
  return Promise.all([attachmentFiles?.clear(), ...(previous ? [previous.session.clearStorageData(), previous.images.clearStorageData()] : [])]);
}
async function connect(data, remember, restoring = false) {
  if (resettingLocalData) throw new Error(tr('Дождитесь завершения сброса локальных данных'));
  if (disconnecting) throw new Error(tr('Дождитесь завершения отправки или сохранения'));
  if (typeof data.username !== 'string' || !data.username.trim() || typeof data.password !== 'string' || !data.password) throw new Error(tr('Укажите логин и пароль'));
  const credentials = { server: normalizeServer(data.server), username: data.username.trim(), password: data.password, useEws: data.useEws === true };
  const attempt = ++connectAttempt, startingEpoch = accountEpoch;
  if (remember) await localStore.requireEncryption();
  if (attempt !== connectAttempt || startingEpoch !== accountEpoch || resettingLocalData || quitting) throw new Error(tr('Сессия аккаунта завершена'));
  if (activeServerWrites) throw new Error(tr('Дождитесь завершения отправки или сохранения'));
  if (composeWindows && !composeWindows.confirmAll()) throw new Error(tr('Закрытие писем отменено'));
  const epoch = ++accountEpoch;
  const retired = retireAccount();
  const current = { account: credentials, controller: new AbortController(),
    session: session.fromPartition(`aster-${crypto.randomUUID()}`, { cache: false }),
    images: session.fromPartition(`aster-images-${crypto.randomUUID()}`, { cache: false }) };
  connection = current; account = credentials;
  const assertCurrent = () => { if (epoch !== accountEpoch || connection !== current) throw new Error(tr('Сессия аккаунта завершена')); };
  const transport = createTransport(net, credentials, current.session, current.controller.signal, app.getVersion());
  const candidate = new OWAClient(credentials, transport,
    async () => { assertCurrent(); return (await current.session.cookies.get({ url: `${credentials.server}/owa/`, name: 'X-OWA-CANARY' }))[0]?.value; },
    () => { assertCurrent(); return current.session.clearStorageData({ storages: ['cookies'] }); },
    (url, allowed) => fetchContentImage(url, credentials.server, { fetch: (url, options) => fetchImageResponse(url, options, current.images, net) }, current.controller.signal, allowed));
  current.client = candidate;
  candidate.onConnectionState = status => {
    if (client !== candidate || !candidate.syncId || current.health === status) return;
    current.health = status;
    if (window && !window.isDestroyed()) window.webContents.send('aster-connection', { sessionId: candidate.syncId, status });
  };
  try {
    await retired; assertCurrent();
    await candidate.authenticate(); assertCurrent();
    const saved = await localStore.load(`${credentials.server}|${credentials.username.toLowerCase()}`, assertCurrent); assertCurrent();
    if (remember) await localStore.saveCredentials(credentials, assertCurrent);
    else if (!restoring) await localStore.removeCredentials(assertCurrent);
    await localStore.saveLoginHint(credentials, assertCurrent);
    assertCurrent();
    candidate.syncId = crypto.randomUUID(); client = candidate;
    candidate.waitingReplies = new WaitingReplies(candidate, localStore, () => { if (client !== candidate || quitting || current.controller.signal.aborted) throw new Error(tr('Сессия аккаунта завершена')); });
    candidate.mailReminders = new MailReminders(localStore, {
      guard: () => { if (client !== candidate || quitting || current.controller.signal.aborted) throw new Error(tr('Сессия аккаунта завершена')); },
      available: () => !privacyHidden() && Notification.isSupported(),
      deliver: count => {
        if (client !== candidate || quitting || privacyHidden()) return false;
        try { return notify('mail-reminder', tr('Напоминание о письме'), count === 1 ? tr('Пора вернуться к письму. Откройте список напоминаний в Aster.') : `${tr('Писем к напоминанию:')} ${count}. ${tr('Откройте список напоминаний в Aster.')}`, { view: 'mail', mailReminders: true, sessionId: candidate.syncId }); }
        catch { return false; }
      },
    });
    notificationSettings = preferences({ ...saved.notifications, language: saved.notifications?.language || i18n.language });
    registerPrivacyShortcut(notificationSettings.privacyShortcut);
    i18n.setLanguage(notificationSettings.language);
    updateTrayMenu();
    await refreshPrivacy(); refreshWidget(); void pollNotifications();
    return { server: credentials.server, username: credentials.username, useEws: credentials.useEws, sessionId: candidate.syncId, localData: saved.values || {}, notifications: notificationSettings };
  } catch (error) {
    if (connection === current) { ++accountEpoch; await retireAccount(); }
    throw error;
  }
}

async function installModuleBundle(bundle, guard) {
  guard();
  const source = bundle.source ? `${bundle.source.repository}\ncommit: ${bundle.source.commit}\n${bundle.source.directory}` : tr('Локальный пакет');
  const answer = await dialog.showMessageBox(window, { type: 'question', message: tr('Подключить модуль?'), detail: `${bundle.manifest.name} ${bundle.manifest.version}\n${source}\nSHA-256: ${bundle.digest}\n${require('./modules.cjs').grantSummary(bundle.manifest)}\n${tr('Модуль будет доступен сразу после установки.')}`, buttons: [tr('Отмена'), tr('Подключить модуль')], defaultId: 0, cancelId: 0 });
  guard();
  if (answer.response !== 1) return;
  await moduleHost.install(bundle, true, bundle.digest);
  guard();
}

const methods = new Set(['mailBatch', 'editDraft', 'folderOperation', 'identity', 'clearMailCache', 'folders', 'messages', 'search', 'message', 'conversation', 'change', 'move', 'send', 'draft', 'calendar', 'event', 'createEvent', 'respond', 'contacts', 'createContact', 'signature', 'personPhoto', 'mailRules', 'changeMailRule', 'createMailRule', 'availability', 'eventDetails', 'eventConflicts', 'meetingProposal', 'updateEvent', 'removeEvent', 'eventMessage', 'eventImage', 'contentImages']);
const serverWrites = new Set(['send', 'draft', 'editDraft', 'mailBatch', 'folderOperation', 'change', 'move', 'createEvent', 'updateEvent', 'removeEvent', 'eventMessage', 'respond', 'createContact', 'createMailRule', 'changeMailRule', 'saveAutoReplies']);
function validate(operation, data) {
  if (!data || typeof data !== 'object' || JSON.stringify(data).length > 30_000_000) throw new Error('Invalid request');
  if (['message', 'event', 'eventDetails', 'meetingProposal', 'joinEvent'].includes(operation) && (typeof data.id !== 'string' || data.id.length > 16000)) throw new Error('Invalid item reference');
  if (['change', 'move', 'respond'].includes(operation) && (typeof data.ref?.id !== 'string' || !data.ref.id || data.ref.id.length > 16000)) throw new Error('Invalid item reference');
  if (['change', 'move', 'respond'].includes(operation) && data.ref.changeKey !== undefined && (typeof data.ref.changeKey !== 'string' || data.ref.changeKey.length > 16000)) throw new Error('Invalid item reference');
  if ((['editDraft', 'updateEvent', 'removeEvent', 'eventMessage', 'eventImage', 'contentImages'].includes(operation) || operation === 'eventConflicts' && data.ref !== undefined) && (typeof data.ref?.id !== 'string' || !data.ref.id || data.ref.id.length > 16000)) throw new Error('Invalid content reference');
  if (operation === 'eventConflicts' && data.ref === undefined && [data.start, data.end].some(value => typeof value !== 'string' || value.length > 40 || !Number.isFinite(Date.parse(value)))) throw new Error('Invalid meeting interval');
  if (data.scope !== undefined && !['single', 'series'].includes(data.scope)) throw new Error('Invalid meeting scope');
  if (operation === 'change' && (data.field === 'Importance' ? !['High', 'Normal'].includes(data.value) : typeof data.value !== 'boolean')) throw new Error('Invalid value');
  if (operation === 'messages' && (typeof data.folder !== 'string' || !Number.isInteger(data.offset || 0) || (data.offset || 0) < 0)) throw new Error('Invalid folder or offset');
  const folderName = value => typeof value === 'string' && value.length <= 16000 && !/[\u0000-\u001f]/.test(value) && Boolean(value.trim());
  const textField = (value, limit) => typeof value === 'string' && value.length <= limit && !/[\u0000-\u001f]/.test(value);
  if (operation === 'move' && !folderName(data.folder)) throw new Error('Invalid folder');
  if (operation === 'contacts' && ((data.query !== undefined && !textField(data.query, 1000)) || (data.offset !== undefined && (!Number.isSafeInteger(data.offset) || data.offset < 0)))) throw new Error('Invalid contact query');
  if (operation === 'createContact' && (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 2000 || typeof data.email !== 'string' || data.email.length > 254 || (data.company !== undefined && !textField(data.company, 2000)) || (data.phone !== undefined && !textField(data.phone, 200)))) throw new Error('Invalid contact');
  if (operation === 'personPhoto' && (typeof data.email !== 'string' || !data.email || data.email.length > 254)) throw new Error('Invalid person email');
  if (operation === 'search' && ((data.kind !== undefined && !['mail', 'calendar', 'contacts'].includes(data.kind)) || typeof data.query !== 'string' || !data.query.trim() || data.query.length > 2000 || (data.offset !== undefined && (!Number.isSafeInteger(data.offset) || data.offset < 0)) || (data.folder !== undefined && !folderName(data.folder)))) throw new Error('Invalid search request');
  if (operation === 'attachment' && (typeof data.id !== 'string' || !data.id || data.id.length > 16000 || typeof data.name !== 'string' || !data.name || data.name.length > 500)) throw new Error('Invalid attachment');
  if (operation === 'openAttachment' && (typeof data.id !== 'string' || !data.id || data.id.length > 16000 || typeof data.ref?.id !== 'string' || !data.ref.id || data.ref.id.length > 16000 || (data.ref.changeKey !== undefined && (typeof data.ref.changeKey !== 'string' || data.ref.changeKey.length > 16000)))) throw new Error('Invalid attachment');
  if (operation === 'eventImage' && (typeof data.id !== 'string' || !data.id || data.id.length > 16000)) throw new Error('Invalid attachment');
  if (operation === 'composeAttachment') {
    const source = data.source, file = data.file;
    if (!['open-or-preview', 'open', 'close'].includes(data.action)) throw new Error('Invalid attachment action');
    if (data.action !== 'close' && !file && !(source && typeof data.id === 'string' && data.id && data.id.length <= 16000)) throw new Error('Invalid attachment');
    if (source !== undefined && (typeof source !== 'object' || !source || typeof source.id !== 'string' || !source.id || source.id.length > 16000 || (source.changeKey !== undefined && (typeof source.changeKey !== 'string' || source.changeKey.length > 16000)) || (source.kind !== undefined && source.kind !== 'event'))) throw new Error('Invalid attachment source');
    if (data.id !== undefined && (typeof data.id !== 'string' || !data.id || data.id.length > 16000)) throw new Error('Invalid attachment');
    if (file !== undefined && (typeof file !== 'object' || !file || typeof file.name !== 'string' || !file.name || file.name.length > 255 || typeof file.content !== 'string' || (file.type !== undefined && (typeof file.type !== 'string' || file.type.length > 200)))) throw new Error('Invalid attachment file');
  }
  if (operation === 'contentImages' && ((data.kind !== undefined && !['message', 'event'].includes(data.kind)) || (data.allowRemote !== undefined && typeof data.allowRemote !== 'boolean') || (data.inlineOnly !== undefined && typeof data.inlineOnly !== 'boolean'))) throw new Error('Invalid content options');
}
app.whenReady().then(async () => {
  app.setAppUserModelId('app.astermail.desktop');
  localEncryption = process.platform === 'darwin' && app.isPackaged
    ? new (require('./keychain.cjs').KeychainEncryption)({ resourcesPath: process.resourcesPath, legacy: safeStorage })
    : safeStorage;
  const { ModuleHost } = require('./module-host.cjs');
  const packages = path.join(app.getPath('userData'), 'modules');
  moduleProfile = new (require('./module-profile.cjs').ModuleProfile)(path.join(app.getPath('userData'), 'module-profile'), packages, localEncryption, () => client ? localStore.data.modules || [] : null);
  moduleHost = new ModuleHost({ electron: require('electron'), directory: packages,
    scope: () => connection && !client ? null : moduleProfile.scope(),
    save: (records, sessionId) => moduleProfile.save(records, sessionId),
    stopped: id => forgetModuleAlerts(id),
    sdk: async (entry, method, input, context) => {
      const active = client;
      const guard = () => { moduleHost.current(entry); if (client !== active) throw new Error(tr('Сессия аккаунта завершена')); };
      guard();
      if (method === 'calendar.list') {
        if (!active) throw new Error(tr('Сначала подключите аккаунт OWA'));
        const start = Date.parse(input.start), end = Date.parse(input.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 31 * 86400000) throw new Error('Invalid calendar range');
        const events = await active.calendar({ start: new Date(start).toISOString(), end: new Date(end).toISOString() }); guard();
        return require('./modules.cjs').bounded({ items: events.slice(0, 200).map(event => ({ id: event.id, title: event.title, start: event.start, end: event.end, allDay: event.allDay })), truncated: events.length > 200, complete: false }, 65536);
      }
      if (method === 'ui.context') return { language: i18n.language, theme: notificationSettings.theme, timeZone: require('../src/time.js').zone(notificationSettings.timeZone), interfaceScale: notificationSettings.interfaceScale };
      if (method === 'notifications.show') return moduleAlert(input, entry.sessionId, entry.id);
      if (method === 'ui.openView') {
        if (!context) throw new Error(tr('Действие модуля требует открытого интерфейса'));
        if (!entry.bundle.manifest.views.some(view => view.id === input.view)) throw new Error('Unknown module view');
        guard(); window?.webContents.send('aster-module-action', { sessionId: entry.sessionId, id: entry.id, method, input }); return true;
      }
      if (method === 'mail.composeDraft') {
        // Opens a draft only; the user presses Send. No context gate so day-view cards can call it.
        const oneLine = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
        if (!input || typeof input !== 'object' || Object.keys(input).some(key => !['to', 'subject', 'text'].includes(key)) ||
            !oneLine(input.to, 254) || !/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(input.to) || !oneLine(input.subject, 500) ||
            typeof input.text !== 'string' || input.text.trim() === '' || input.text.length > 8000 || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(input.text)) throw new Error('Invalid mail draft');
        guard();
        if (!window || window.isDestroyed()) throw new Error(tr('Действие модуля требует открытого интерфейса'));
        window.webContents.send('aster-module-action', { sessionId: entry.sessionId, id: entry.id, method, input });
        return true;
      }
      if (method === 'ui.openExternal') {
        let url;
        if (!input || typeof input.url !== 'string' || input.url.length > 2000) throw new Error(tr('Неподдерживаемая ссылка'));
        try { url = new URL(input.url); } catch { throw new Error(tr('Неподдерживаемая ссылка')); }
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error(tr('Неподдерживаемая ссылка'));
        guard();
        if (!moduleHost.definition(entry).networkOrigins.includes(url.origin)) throw new Error(tr('Адрес сервиса не разрешён модулем'));
        // No context gate so day-view and workspace cards can call it; the native dialog needs the main window only.
        if (!window || window.isDestroyed()) throw new Error(tr('Действие модуля требует открытого интерфейса'));
        const answer = await dialog.showMessageBox(window, { type: 'question', message: tr('Открыть ссылку в браузере?'), detail: url.href.slice(0, 1500), buttons: [tr('Отмена'), tr('Открыть')], defaultId: 0, cancelId: 0 });
        guard();
        if (!window || window.isDestroyed()) throw new Error(tr('Действие модуля требует открытого интерфейса'));
        if (answer.response === 1) await shell.openExternal(url.href);
        return answer.response === 1;
      }
      if (!active) throw new Error(tr('Сначала подключите аккаунт OWA'));
      if (!context || !window || window.isDestroyed()) throw new Error(tr('Действие модуля требует открытого интерфейса'));
      if (method === 'meeting.getDraft' && context.editorId && context.draft) return require('./modules.cjs').bounded(context.draft);
      if (method === 'meeting.openDraft' && context.editorId) throw new Error('Use patchDraft for the active editor');
      if (method === 'meeting.openDraft' || method === 'meeting.patchDraft' && typeof context.editorId === 'string') {
        if (Object.keys(input).some(key => !['title', 'location', 'body', 'start', 'end'].includes(key)) || Object.values(input).some(value => typeof value !== 'string' || value.length > 8000)) throw new Error('Invalid meeting draft');
        for (const key of ['start', 'end']) if (input[key] !== undefined && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/.test(input[key]) || !Number.isFinite(Date.parse(input[key])))) throw new Error('Invalid meeting instant');
        if (input.start && input.end && Date.parse(input.end) <= Date.parse(input.start)) throw new Error('Invalid meeting interval');
        guard(); window.webContents.send('aster-module-action', { sessionId: entry.sessionId, id: entry.id, method, editorId: context.editorId, input }); return true;
      }
      throw new Error('Unsupported module API');
    },
  });

  attachmentPreviews = new AttachmentPreviews({ BrowserWindow, session });
  attachmentFiles = new AttachmentFiles(path.join(app.getPath('userData'), 'opened-attachments'),
    (file, context) => openAttachmentPath(file, { ...context, app, shell, dialog }));
  try { await attachmentFiles.clear(); } catch (error) { attachmentCleanupError = error.message; }
  updates = new Updates({ directory: path.join(app.getPath('userData'), 'updates'), installed: app.getVersion(),
    // Node fetch has no access to Electron OWA cookies and supports manual redirects.
    fetch: (url, options) => globalThis.fetch(url, options),
    open: async (file, signal, asset, handle) => {
      if (!asset.restart) return openInstallerFile(file, shell, { signal });
      if (windowsUpdates) { await windowsUpdates.install(file, signal); return ''; }
      if (!macUpdates) throw new Error(tr('Обновление с перезапуском доступно в установленном приложении'));
      await macUpdates.install(handle, asset, signal);
      return '';
    },
    changed: value => { if (window && !window.isDestroyed()) window.webContents.send('aster-update', value); },
  });
  if (process.platform === 'win32' && app.isPackaged) {
    windowsUpdates = new (require('./windows-updates.cjs').WindowsUpdates)({
      prepare: () => { if (!confirmQuit()) return false; quitting = true; return true; },
      cancelled: () => { quitting = false; },
      quit: () => { retireForQuit(); app.quit(); },
    });
  }
  if (process.platform === 'darwin' && app.isPackaged) {
    const { MacUpdates, applicationPath } = require('./mac-updates.cjs');
    macUpdates = new MacUpdates({ autoUpdater, appPath: applicationPath(process.resourcesPath),
      staged: () => updates.publish({ staged: true, status: 'ready' }),
      restart: signal => {
        signal.throwIfAborted();
        if (!confirmQuit()) return;
        signal.throwIfAborted();
        // Prevent new writes and close guards from asking twice after approval.
        retireForQuit(); autoUpdater.quitAndInstall();
      },
    });
  }
  await updates.initialize();
  localStore = new LocalStore(app.getPath('userData'), localEncryption);
  draftRecovery = new DraftRecovery(localStore);
  themeStore = new ThemeStore(path.join(app.getPath('userData'), 'themes.json'));
  await fs.rm(settingsFile(), { force: true }); // Remove legacy plaintext notification settings.
  const savedMcp = await loadMcpEnabled();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ label: 'Aster Mail', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'quit' }] }] : []),
    { role: 'editMenu' }, ...(app.isPackaged ? [] : [{ role: 'viewMenu' }]), { role: 'windowMenu' },
    { label: 'MCP', submenu: [
      { id: 'aster-mcp', label: tr('Доступ агента к почте и календарю'), type: 'checkbox', checked: false, click: item => { void setMcpEnabled(item.checked); } },
      { label: tr('Разрешения MCP'), submenu: Object.entries(mcpPermissions.labels).map(([key, label]) => ({
        label: tr(label),
        submenu: Object.entries(mcpPermissions.modes).map(([mode, label]) => ({
          id: `aster-mcp-${key}-${mode}`, label: tr(label), type: 'radio', checked: mcpAccess.modes[key] === mode,
          click: () => { void setMcpMode(key, mode).catch(() => dialog.showMessageBox(window, { type: 'error', message: tr('Не удалось сохранить разрешения MCP'), buttons: [tr('Закрыть')] })); },
        })),
      })) },
      { id: 'aster-mcp-journal', label: tr('Журнал MCP'), click: () => { void showMcpJournal(); } },
      { id: 'aster-mcp-copy', label: tr('Скопировать конфигурацию MCP'), enabled: false, click: () => clipboard.writeText(mcpConfiguration()) },
      { id: 'aster-mcp-help', label: tr('Как подключить агента · инструкция'), click: () => { reveal(); window.webContents.send('aster-mcp-help'); } },
    ] },
  ]));
  composeWindows = new ComposeWindows({ BrowserWindow, dialog, page, tr });
  createWindow = () => {
    const { width, height } = screen.getPrimaryDisplay().workArea;
    window = new BrowserWindow({ width: Math.min(1440, width), height: Math.min(940, height), minWidth: Math.min(760, width), minHeight: Math.min(540, height), title: 'Aster Mail',
      backgroundColor: '#f7f8fb', ...windowsChrome(notificationSettings.theme),
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 22, y: 12 } } : {}),
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    enableTextCopy(window, tr);
    window.loadFile(page);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-prevent-unload', event => { if (quitting || confirmDiscardChanges()) event.preventDefault(); });
    window.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    window.on('close', event => {
      if (!quitting && client) { event.preventDefault(); window.hide(); }
    });
  };
  ipcMain.on('aster-unsaved-changes', (event, value) => {
    const composeEntry = composeWindows.entries.get(event.sender);
    if (composeEntry && event.senderFrame === event.sender.mainFrame && typeof value === 'boolean') composeEntry.dirty = value;
    if (event.sender === window?.webContents && event.senderFrame === window.webContents.mainFrame && typeof value === 'boolean') unsavedChanges = value;
  });
  ipcMain.handle('aster', dispatchClientOperation = async (event, operation, data, gestureRequested) => {
    let composeEntry, composeWrite = false, serverWrite = false;
    const debugErrors = notificationSettings.debugErrors;
    const mainFrameSender = event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame;
    event.userGesture = mainFrameSender && gestureRequested === true;
    try {
      if (composeWindows.entries.has(event.sender)) composeEntry = composeWindows.authorize(event.sender, event.senderFrame, operation, data?.sessionId);
      else if (!mainFrameSender) throw new Error('Untrusted IPC sender');
      validate(operation, data);
      if (quitting) throw new Error(tr('Приложение завершает работу'));
      serverWrite = serverWrites.has(operation) && !(operation === 'editDraft' && data.action === 'read');
      if (serverWrite && disconnecting) throw new Error(tr('Дождитесь завершения отправки или сохранения'));
      if (serverWrite) activeServerWrites++;
      if (composeEntry) {
        if (!composeEntry.demo && (!client || client.syncId !== composeEntry.sessionId)) throw new Error(tr('Сессия аккаунта завершена'));
        if (operation === 'contentImages' && data.kind === 'event' && composeEntry.eventSourceId !== data.ref.id) throw new Error('Invalid content reference');
        if (operation === 'composeContext') return { ok: true, value: composeEntry.context };
        if (operation === 'composeReady') { composeEntry.ready(); return { ok: true, value: true }; }
        if (operation === 'closeCompose') { if (!composeEntry.busy) composeEntry.window.close(); return { ok: true, value: true }; }
        if (['send', 'draft'].includes(operation) || operation === 'editDraft' && data.action !== 'read') {
          if (composeEntry.busy) throw new Error('Compose operation in progress');
          composeEntry.busy = true; composeWrite = true;
        }
      }
      if (operation === 'detachCompose') {
        if (!data.snapshot || !['new', 'reply', 'reply-all', 'forward', 'draft'].includes(data.snapshot.mode) || !data.snapshot.data || !Array.isArray(data.snapshot.files)) throw new Error('Invalid compose context');
        if (!data.demo && (!client || data.sessionId !== client.syncId)) throw new Error(tr('Сессия аккаунта завершена'));
        return { ok: true, value: await composeWindows.create({ snapshot: data.snapshot, demo: data.demo === true, account: data.demo ? null : { server: account.server, username: account.username, useEws: account.useEws, sessionId: client.syncId }, preferences: data.preferences, language: i18n.language }, window.webContents.getZoomFactor()) };
      }
      if (['listComposeRecovery', 'readComposeRecovery', 'saveComposeRecovery', 'removeComposeRecovery', 'checkSendOutcome'].includes(operation)) {
        const active = client;
        const guard = () => {
          if (!active || active !== client || active.syncId !== data.sessionId || quitting ||
              composeEntry && (!composeWindows.entries.has(event.sender) || data.id !== composeEntry.recoveryId)) throw new Error(tr('Сессия аккаунта завершена'));
        };
        guard();
        const detached = id => [...composeWindows.entries.values()].some(entry => entry.recoveryId === id);
        if (operation === 'listComposeRecovery') return { ok: true, value: (await draftRecovery.list(guard)).filter(item => !detached(item.id)) };
        if (operation === 'readComposeRecovery') {
          if (detached(data.id)) throw new Error(tr('Этот черновик уже открыт в отдельном окне'));
          return { ok: true, value: await draftRecovery.read(data.id, guard) };
        }
        if (operation === 'checkSendOutcome') return { ok: true, value: await require('./send-outcome.cjs').check(active, data.outcome || {}, guard) };
        if (!composeEntry && detached(data.id)) throw new Error(tr('Этот черновик уже открыт в отдельном окне'));
        if (operation === 'saveComposeRecovery') return { ok: true, value: await draftRecovery.save(data.id, data.snapshot, guard) };
        await draftRecovery.remove(data.id, guard);
        return { ok: true, value: true };
      }
      if (operation === 'themePreferences') {
        const epoch = accountEpoch;
        const guard = () => {
          if (resettingLocalData || epoch !== accountEpoch || connection && !client ||
              (client && !composeEntry?.demo ? data.sessionId !== client.syncId : data.sessionId)) {
            throw new Error(tr('Сессия аккаунта завершена'));
          }
        };
        if (Object.keys(data).some(key => !['selected', 'sessionId'].includes(key)) ||
            composeEntry && data.selected !== undefined) throw new Error('Invalid theme preferences request');
        guard();
        const appearanceRevision = composeEntry ? null : ++desktopAppearance.revision;
        await moduleProfile.initialize(guard);
        const catalog = await moduleHost.catalog(); guard();
        const available = () => {
          const enabled = moduleHost.records().filter(record => record.enabled);
          return catalog.filter(item => item.type === 'theme' && item.enabled &&
            enabled.some(record => record.id === item.id && record.digest === item.digest));
        };
        const valid = (themes, mode, id) => id === null || themes.some(theme => theme.palette.base === mode && theme.id === id);
        if (data.selected !== undefined) {
          const { light, dark } = data.selected || {};
          const validateSelection = () => {
            guard();
            const themes = available();
            if (!valid(themes, 'light', light) || !valid(themes, 'dark', dark)) throw Object.assign(new Error(tr('Выбранная палитра недоступна. Проверьте, включён ли модуль.')), { userFacing: true });
          };
          await themeStore.change('select', { light, dark }, validateSelection); guard();
          notifyThemeChanged();
        }
        const { light, dark } = await themeStore.read(); guard();
        const themes = available();
        const selected = { light: valid(themes, 'light', light) ? light : null, dark: valid(themes, 'dark', dark) ? dark : null };
        if (appearanceRevision === desktopAppearance.revision) {
          desktopAppearance.palettes = Object.fromEntries(themes.filter(({ id, palette }) => selected[palette.base] === id)
            .map(({ id, palette }) => [palette.base, { id, colors: palette.colors }]));
          refreshWidget();
        }
        return { ok: true, value: {
          themes: themes.map(({ id, name, palette }) => ({ id, name, ...palette })),
          selected,
        } };
      }
      if (operation === 'setWindowTheme') {
        if (!['light', 'dark'].includes(data.theme)) throw new Error('Invalid window theme');
        const chrome = windowsChrome(data.theme);
        if (chrome.titleBarOverlay) (composeEntry?.window || window).setTitleBarOverlay(chrome.titleBarOverlay);
        return { ok: true, value: true };
      }
      if (operation === 'setInterfaceScale') {
        if (typeof data.scale !== 'number' || !Number.isFinite(data.scale) || data.scale < 0.8 || data.scale > 2) throw new Error('Invalid interface scale');
        window.webContents.setZoomFactor(data.scale);
        if (process.platform === 'darwin') window.setWindowButtonPosition({ x: Math.round(22 * data.scale), y: Math.round(19 * data.scale - 7) });
        for (const entry of composeWindows.entries.values()) entry.window.webContents.setZoomFactor(data.scale);
        notificationSettings.interfaceScale = data.scale;
        if (widgetWindow && !widgetWindow.isDestroyed()) widgetWindow.webContents.setZoomFactor(data.scale);
        refreshWidget();
        return { ok: true, value: data.scale };
      }
      if (operation === 'setLanguage') {
        if (!['ru', 'en'].includes(data.language)) throw new Error('Invalid language');
        const active = connection;
        if (client && data.sessionId !== client.syncId) throw new Error(tr('Сессия аккаунта завершена'));
        const next = preferences({ ...notificationSettings, language: data.language });
        if (active) await localStore.save({ notifications: next }, () => { if (connection !== active) throw new Error(tr('Сессия аккаунта завершена')); });
        if (connection !== active) throw new Error(tr('Сессия аккаунта завершена'));
        notificationSettings = next;
        i18n.setLanguage(next.language); updateTrayMenu(); refreshWidget();
        return { ok: true, value: i18n.language };
      }
      if (operation === 'resetLocalData') {
        const cleared = await resetLocalData();
        if (cleared) {
          ++desktopAppearance.revision;
          desktopAppearance.palettes = {};
          refreshWidget();
          notifyThemeChanged();
        }
        return { ok: true, value: cleared };
      }
      if (operation === 'mcpState') return { ok: true, value: { enabled: mcpEnabled, changing: mcpChanging, configuration: mcpConfiguration(data.format), instructions: mcpAgentInstructions(data.format),
        access: Object.entries(mcpPermissions.labels).map(([key, label]) => ({ key, label, mode: mcpAccess.modes[key] })) } };
      if (operation === 'setMcpMode') { await setMcpMode(data.key, data.mode); return { ok: true }; }
      if (operation === 'showMcpJournal') { await showMcpJournal(); return { ok: true }; }
      if (operation === 'setMcpEnabled') {
        if (typeof data.enabled !== 'boolean') throw new Error('Invalid MCP setting');
        await setMcpEnabled(data.enabled);
        return { ok: true, value: mcpEnabled };
      }
      if (operation === 'copyMcpConfiguration') {
        if (data.instructions !== undefined && typeof data.instructions !== 'boolean') throw new Error('Invalid MCP copy mode');
        if ((!mcpEnabled || mcpChanging) && !data.instructions) throw new Error(tr('Сначала включите MCP'));
        clipboard.writeText(data.instructions ? mcpAgentInstructions(data.format) : mcpConfiguration(data.format)); return { ok: true, value: true };
      }
      if (operation === 'updateState') return { ok: true, value: updates.snapshot() };
      if (operation === 'checkUpdates') return { ok: true, value: await updates.check({ manual: true }) };
      if (operation === 'downloadUpdate') return { ok: true, value: await updates.download() };
      if (operation === 'pauseUpdateDownload') return { ok: true, value: await updates.pauseDownload() };
      if (operation === 'cancelUpdateDownload') return { ok: true, value: await updates.cancelDownload() };
      if (operation === 'cancelUpdateInstall') return { ok: true, value: updates.cancelInstall() };
      if (operation === 'openUpdateInstaller') return { ok: true, value: await updates.openInstaller() };
      if (operation === 'saveUpdatePreferences') {
        const value = await updates.preferences(data.autoCheck);
        if (app.isPackaged && data.autoCheck) void updates.checkAutomatically();
        return { ok: true, value };
      }
      if (operation === 'mailAlerts') return { ok: true, value: mailWindowAlerts() };
      if (operation === 'dismissMailAlert') { dismissMailAlert(data.id); return { ok: true, value: true }; }
      if (operation === 'notificationSettings') return { ok: true, value: { ...notificationSettings, privacyShortcutUnavailable: notificationSettings.privacyShortcut !== registeredPrivacyShortcut, lastPoll, lastMailPoll, error: errorMessage(attachmentCleanupError || lastMailError || lastPollError, { debug: notificationSettings.debugErrors }), supported: Notification.isSupported(), ...privacyState() } };
      if (operation === 'togglePresentation') { setPresentation(data.enabled ?? !presentationMode, data.minutes ?? 30); return { ok: true, value: privacyState() }; }
      if (operation === 'saveNotifications') {
        require('../src/work-schedule.js').normalize(data.workSchedule, true);
        require('../src/time.js').zone(data.timeZone);
        const { domains } = require('./content-images.cjs');
        data = { ...data, imageAllow: domains(data.imageAllow ?? notificationSettings.imageAllow), imageDeny: domains(data.imageDeny ?? notificationSettings.imageDeny) };
        const before = notificationSettings, next = preferences({ ...data, blockExternalImages: data.blockExternalImages ?? before.blockExternalImages, privacyShortcut: data.privacyShortcut ?? before.privacyShortcut, meetingReminders: notificationSettings.meetingReminders });
        const previousShortcut = registeredPrivacyShortcut;
        const active = connection;
        if (client) {
          if (data.sessionId !== client.syncId) throw new Error(tr('Сессия аккаунта завершена'));
        }
        if (!registerPrivacyShortcut(next.privacyShortcut)) throw new Error(tr('Сочетание для режима приватности уже занято'));
        try {
          if (client) await localStore.save({ notifications: next }, () => { if (connection !== active) throw new Error(tr('Сессия аккаунта завершена')); });
          if (connection !== active) throw new Error(tr('Сессия аккаунта завершена'));
        } catch (error) {
          if (connection === active && registeredPrivacyShortcut === next.privacyShortcut) registerPrivacyShortcut(previousShortcut);
          throw error;
        }
        notificationSettings = next;
        i18n.setLanguage(next.language); updateTrayMenu();
        if (!before.mail && notificationSettings.mail) { tracker.mailSeen.clear(); tracker.baseline = null; }
        if (!notificationSettings.preview || !notificationSettings.mail) {
          mailAlerts = []; publishMailAlerts();
          for (const n of activeNotifications) n.close(); activeNotifications.clear();
        }
        await refreshPrivacy(); refreshWidget(); return { ok: true, value: notificationSettings };
      }
      if (operation === 'testNotification') {
        if (!['mail', 'meeting'].includes(data.kind)) throw new Error('Invalid sound');
        if (data.kind === 'mail') {
          const alert = queueMailAlert({ id: 'test-mail', from: { name: tr('Анна Новикова · проверка') }, subject: tr('Материалы к встрече'), preview: tr('Добрый день! Отправляю документы для обсуждения завтра.') });
          notify('mail', alert.title, alert.body, { view: 'mail' });
        } else notify('meeting', tr('Встреча через 15 минут · проверка'), tr('Тестовое уведомление Aster Mail. Данные Exchange не использовались.'), { view: 'calendar' });
        return { ok: true, value: true };
      }
      if (operation === 'connect') return { ok: true, value: await connect(data, Boolean(data.remember)) };
      if (operation === 'loginHint') {
        const epoch = accountEpoch;
        return { ok: true, value: await localStore.loadLoginHint(() => { if (epoch !== accountEpoch) throw new Error(tr('Сессия аккаунта завершена')); }) };
      }
      if (operation === 'restore') {
        if (client && account) return { ok: true, value: { server: account.server, username: account.username, useEws: account.useEws, sessionId: client.syncId, localData: localStore.data.values || {}, notifications: notificationSettings } };
        const epoch = accountEpoch;
        const guard = () => { if (epoch !== accountEpoch || quitting || resettingLocalData) throw new Error(tr('Сессия аккаунта завершена')); };
        await Promise.allSettled([localStore.migrate(guard), moduleProfile.store.migrate(guard)]);
        guard();
        const saved = await localStore.loadCredentials(() => { if (epoch !== accountEpoch) throw new Error(tr('Сессия аккаунта завершена')); });
        if (!saved) return { ok: true, value: null };
        return { ok: true, value: await connect(saved, false, true) };
      }
      if (operation === 'disconnect') {
        if (client && data.sessionId !== client.syncId) throw new Error(tr('Сессия аккаунта завершена'));
        if (disconnecting) throw new Error(tr('Дождитесь завершения отправки или сохранения'));
        if (activeServerWrites) throw new Error(tr('Дождитесь завершения отправки или сохранения'));
        if (!composeWindows.confirmAll()) throw new Error(tr('Закрытие писем отменено'));
        disconnecting = true;
        ++accountEpoch;
        try {
          const retired = retireAccount();
          const results = await Promise.allSettled([retired, localStore.clear(), window.webContents.session.clearStorageData({ storages: ['localstorage', 'indexdb', 'cachestorage'] })]);
          const failure = results.find(result => result.status === 'rejected');
          if (failure) throw failure.reason;
          return { ok: true, value: true };
        } finally { disconnecting = false; }
      }
      if (operation === 'openLink') {
        const url = new URL(data.url);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error(tr('Неподдерживаемая ссылка'));
        const answer = await dialog.showMessageBox(window, { type: 'question', message: tr('Открыть ссылку в браузере?'), detail: url.href.slice(0, 1500), buttons: [tr('Отмена'), tr('Открыть')], defaultId: 0, cancelId: 0 });
        if (answer.response === 1) await shell.openExternal(url.href);
        return { ok: true, value: true };
      }
      if (operation === 'composeAttachment') {
        if (!['open-or-preview', 'open', 'close'].includes(data.action)) throw new Error('Invalid attachment action');
        const active = client, epoch = accountEpoch;
        const sender = event.sender;
        let previewRevision;
        const assertActive = () => {
          if (epoch !== accountEpoch || client !== active || sender.isDestroyed() || composeEntry && !composeWindows.entries.has(sender)) throw new Error(tr('Сессия аккаунта завершена'));
          if (active ? data.sessionId !== active.syncId : data.source || composeEntry && !composeEntry.demo) throw new Error(tr('Сессия аккаунта завершена'));
          if (previewRevision !== undefined) attachmentPreviews.assertCurrent(sender, previewRevision);
        };
        assertActive();
        if (data.action === 'close') { attachmentPreviews.close(sender); return { ok: true, value: true }; }
        const revision = previewRevision = attachmentPreviews.begin(sender);
        const C = require('./compose-attachments.cjs');
        const sources = composeEntry ? composeEntry.attachmentSources : new Set([data.source?.id].filter(Boolean));
        const file = await C.resolve(data, { client: active, sources, assertActive, allowEvents: !composeEntry || composeEntry.eventSourceId === data.source?.id }); assertActive();
        const parent = composeEntry?.window || window;
        const open = () => attachmentFiles.open({ name: file.name, load: async () => file.bytes, assertActive, parent });
        if (data.action === 'open-or-preview') {
          const result = C.preview(file);
          if (result.kind === 'pdf') return { ok: true, value: await attachmentPreviews.open(file, { owner: sender, revision, assertActive, parent }) };
          if (result.kind === 'external') await open();
          return { ok: true, value: result };
        }
        return { ok: true, value: await open() };
      }
      if (operation === 'moduleAuthorCatalog') return { ok: true, value: await require('./module-catalog.cjs').browse({ net, session }, event.sender, path.join(app.getPath('userData'), 'modules')) };
      if (operation === 'moduleInstallApproved') {
        const active = client, epoch = accountEpoch, sender = event.sender;
        const controller = new AbortController(), cancel = () => controller.abort();
        const guard = () => {
          if (controller.signal.aborted || resettingLocalData || client !== active || accountEpoch !== epoch || sender.isDestroyed() || active && data.sessionId !== active.syncId || !active && (connection || data.sessionId)) throw new Error(tr('Сессия аккаунта завершена'));
        };
        guard(); await moduleProfile.initialize(guard);
        sender.once('destroyed', cancel);
        connection?.controller.signal.addEventListener('abort', cancel, { once: true });
        const accountSignal = connection?.controller.signal;
        const Github = require('./module-github.cjs'), Catalog = require('./module-catalog.cjs');
        const isolated = session.fromPartition(`aster-module-catalog-${crypto.randomUUID()}`, { cache: false });
        try {
          const read = (url, limit, signal) => Github.getBytes(net, isolated, url, limit, signal);
          const installed = await Catalog.install(data, read, controller.signal, { install: async bundle => {
            guard();
            const result = await moduleHost.install(bundle, true, bundle.digest);
            guard();
            return result;
          } }, guard);
          if (installed !== false) notifyThemeChanged();
          return { ok: true, value: installed !== false };
        } finally {
          sender.removeListener('destroyed', cancel); accountSignal?.removeEventListener('abort', cancel);
          await Promise.allSettled([isolated.closeAllConnections(), isolated.clearStorageData()]);
        }
      }
      const activeClient = client;
      if (activeClient ? data.sessionId !== activeClient.syncId : data.sessionId) throw new Error(tr('Сессия аккаунта завершена'));
      if (['moduleCatalog', 'moduleImport', 'moduleImportGitHub', 'moduleConfigure', 'moduleRemove', 'moduleInvoke', 'moduleMounts'].includes(operation)) {
        const epoch = accountEpoch, guard = () => { if (client !== activeClient || epoch !== accountEpoch || resettingLocalData || connection && !client) throw new Error(tr('Сессия аккаунта завершена')); };
        guard(); await moduleProfile.initialize(guard);
        if (operation === 'moduleImport') {
          const selected = await dialog.showOpenDialog(window, { title: tr('Подключить модуль'), properties: ['openDirectory'] }); guard();
          if (!selected.canceled && selected.filePaths.length === 1) {
            const bundle = await require('./modules.cjs').readPackage(selected.filePaths[0]); guard();
            await installModuleBundle(bundle, guard);
            notifyThemeChanged();
          }
        }
        if (operation === 'moduleImportGitHub') {
          const Github = require('./module-github.cjs');
          const isolated = session.fromPartition(`aster-module-install-${crypto.randomUUID()}`, { cache: false });
          try {
            const bundle = await Github.load({ url: data.url, ref: data.ref, directory: data.directory }, (url, limit, signal) => Github.getBytes(net, isolated, url, limit, signal), moduleHost.current().signal);
            guard(); await installModuleBundle(bundle, guard);
            notifyThemeChanged();
          } finally { await Promise.allSettled([isolated.closeAllConnections(), isolated.clearStorageData()]); }
        }
        if (operation === 'moduleConfigure' || operation === 'moduleRemove') {
          let disabledId;
          try {
            if (operation === 'moduleConfigure') await moduleHost.configure(data.id, data.enabled);
            else await moduleHost.remove(data.id);
            if (operation === 'moduleRemove' || data.enabled === false) {
              disabledId = data.id;
              await themeStore.change('remove', data.id).catch(() => {});
            }
          } finally {
            if (disabledId) forgetModuleAlerts(disabledId);
            notifyThemeChanged(disabledId);
          }
        }
        if (operation === 'moduleInvoke') {
          const value = await moduleHost.invoke(data.id, data.command, data.input || {}, data.editorId ? { editorId: data.editorId, draft: data.draft || null } : {}, { userGesture: event.userGesture === true }); guard(); return { ok: true, value };
        }
        if (operation === 'moduleMounts') { await moduleHost.mounts(window, data.views); guard(); return { ok: true, value: true }; }
        guard(); const catalog = await moduleHost.catalog(); guard();
        return { ok: true, value: catalog.map(item => ({ ...item, sessionId: moduleHost.current().sessionId })) };
      }
      if (!client) throw new Error(tr('Сначала подключите аккаунт OWA'));
      if (operation === 'contactHistory') {
        const guard = () => { if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена')); };
        const value = await require('./contact-history.cjs').read(activeClient, data, guard); guard();
        return { ok: true, value };
      }
      if (['mailReminders', 'mailReminderSubjects', 'setMailReminder', 'removeMailReminder'].includes(operation)) {
        const reminders = activeClient.mailReminders;
        if (operation === 'setMailReminder') { const value = await reminders.set(data); closeMailReminderAlerts(); return { ok: true, value }; }
        if (operation === 'removeMailReminder') { await reminders.remove(data); closeMailReminderAlerts(); return { ok: true, value: true }; }
        const entries = reminders.entries();
        if (operation === 'mailReminderSubjects') {
          let titles = [], error = '';
          try { titles = await reminderSubjects(activeClient, entries); }
          catch (failure) { error = errorMessage(failure, { operation: 'mailReminderSubjects' }); }
          if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
          return { ok: true, value: { titles, error } };
        }
        return { ok: true, value: { entries, error: reminders.error, supported: Notification.isSupported(), privacyActive: privacyHidden() } };
      }
      if (['waitingReplies', 'waitingRepliesCount', 'refreshWaitingReplies', 'waitForReply', 'removeWaitingReply'].includes(operation)) {
        const waiting = activeClient.waitingReplies;
        if (operation === 'waitingRepliesCount') return { ok: true, value: waiting.entries().filter(entry => !entry.replyId).length };
        if (operation === 'waitForReply') { await waiting.track(data); publishWaitingReplyCount(activeClient); return { ok: true, value: true }; }
        if (operation === 'removeWaitingReply') { await waiting.remove(data); publishWaitingReplyCount(activeClient); return { ok: true, value: true }; }
        if (operation === 'refreshWaitingReplies') {
          const page = await activeClient.messages({ folder: 'inbox', offset: 0, refresh: true });
          if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
          await waiting.scan(page.items, { refresh: true });
        }
        const value = await waiting.list();
        if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
        return { ok: true, value };
      }
      if (['quickReplies', 'saveQuickReplies'].includes(operation)) {
        const normalize = require('../src/quick-replies.js').normalize;
        if (operation === 'saveQuickReplies') {
          const replies = normalize(data.replies);
          if (activeClient.quickRepliesSaving || data.revision !== (activeClient.quickRepliesRevision || 0)) throw new Error(tr('Шаблоны изменились в другом окне. Обновите список перед сохранением.'));
          activeClient.quickRepliesSaving = true;
          try {
            await localStore.save({ quickReplies: replies }, () => { if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена')); });
            if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
            activeClient.quickRepliesRevision = (activeClient.quickRepliesRevision || 0) + 1;
          } finally { activeClient.quickRepliesSaving = false; }
        }
        return { ok: true, value: { replies: normalize(localStore.data.quickReplies || []), revision: activeClient.quickRepliesRevision || 0 } };
      }
      if (['autoReplies', 'saveAutoReplies'].includes(operation)) {
        const guard = () => { if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена')); };
        const replies = require('./auto-replies.cjs');
        return { ok: true, value: await (operation === 'autoReplies' ? replies.read(activeClient, guard) : replies.save(activeClient, data, guard)) };
      }
      if (operation === 'saveMeetingReminders') {
        const normalized = require('./notifications.cjs').meetingReminders([{ id: data.ref?.id, start: data.start, minutes: data.minutes }]);
        if (normalized.length !== 1 || typeof data.custom !== 'boolean') throw new Error(tr('Некорректное напоминание'));
        // Local schedules target an exact occurrence; changed/cancelled events are
        // filtered by the next poll. Saving must not require a network read.
        const entry = normalized[0];
        const remaining = notificationSettings.meetingReminders.filter(value => value.id !== entry.id || value.start !== entry.start);
        const next = preferences({ ...notificationSettings, meetingReminders: data.custom ? [...remaining, entry] : remaining });
        await localStore.save({ notifications: next }, () => { if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена')); });
        if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
        notificationSettings = next;
        return { ok: true, value: next.meetingReminders };
      }
      if (operation === 'saveLocalData') {
        const active = connection;
        await localStore.save({ values: data.values }, () => { if (connection !== active) throw new Error(tr('Сессия аккаунта завершена')); });
        return { ok: true, value: true };
      }
      if (operation === 'joinEvent') {
        const event = await activeClient.eventDetails(data);
        if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
        const url = meetingLink(event);
        if (!url || event.cancelled) throw new Error(tr('Ссылка на созвон недоступна'));
        await moduleHost.openMeeting(url); return { ok: true, value: true };
      }
      if (operation === 'openAttachment') {
        if (typeof data.id !== 'string' || data.id.length > 16000 || typeof data.ref?.id !== 'string' || data.ref.id.length > 16000) throw new Error('Invalid attachment');
        const assertActive = () => { if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена')); };
        const message = await activeClient.message({ ...data.ref, refresh: true }); assertActive();
        const file = message.attachments.find(file => file.id === data.id);
        if (!file) throw new Error(tr('Вложение не найдено в письме. Обновите письмо.'));
        return { ok: true, value: await attachmentFiles.open({ name: file.name, load: () => activeClient.attachment(file.id), assertActive, parent: window }) };
      }
      if (operation === 'attachment') {
        if (typeof data.id !== 'string' || typeof data.name !== 'string') throw new Error('Invalid attachment');
        const result = await dialog.showSaveDialog(window, { defaultPath: safeName(data.name) });
        if (!result.canceled) {
          const bytes = await activeClient.attachment(data.id);
          if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
          await writeAttachment(result.filePath, bytes, { assertActive: () => { if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена')); } });
        }
        return { ok: true, value: !result.canceled };
      }
      if (operation === 'clearMailCache') { client.mailCache.clear(); return { ok: true, value: true }; }
      if (!methods.has(operation)) throw new Error('Unknown operation');
      let value;
      if (operation === 'contentImages') {
        let allowRemote = false;
        if (data.allowRemote === true && !data.inlineOnly) {
          const permission = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender) || window, {
            type: 'question', message: tr('Показать внешние изображения'),
            detail: tr('Загрузка сообщит серверам изображений ваш IP-адрес. Разрешить загрузку для этого письма или события?'),
            buttons: [tr('Отмена'), tr('Показать')], defaultId: 0, cancelId: 0,
          });
          if (client !== activeClient || event.sender.isDestroyed() || composeEntry && !composeWindows.entries.has(event.sender)) throw new Error(tr('Сессия аккаунта завершена'));
          allowRemote = permission.response === 1;
        }
        const images = await activeClient.contentImages({ ...data, allowRemote }, notificationSettings);
        value = { ...images, ...(allowRemote ? { confirmedRemote: true } : {}) };
      } else if (operation === 'signature') value = await activeClient.signature(data, notificationSettings);
      else value = await activeClient[operation](data);
      if (client !== activeClient) throw new Error(tr('Сессия аккаунта завершена'));
      if (composeEntry && ['send', 'draft', 'editDraft'].includes(operation) && window && !window.isDestroyed()) window.webContents.send('aster-compose-saved');
      if (['respond', 'createEvent', 'updateEvent', 'removeEvent', 'eventMessage'].includes(operation)) {
        try { moduleHost.publish('calendar.changed', { operation }); } catch { /* Module delivery cannot change a successful Exchange write. */ }
        widgetDetail = null; void pollNotifications();
      }
      return { ok: true, value };
    } catch (error) { return { ok: false, error: errorMessage(error, { operation, debug: debugErrors }), userFacing: true, connectionError: error.connectionError === true, sendOutcome: error.sendOutcome }; }
    finally { if (composeWrite) composeEntry.busy = false; if (serverWrite) activeServerWrites--; }
  });
  createWindow();
  if (shouldRestoreMcp(savedMcp, app.isPackaged, process.argv)) void restoreMcp(savedMcp, app.isPackaged, process.argv);
  ipcMain.handle('aster-widget', async (event, operation, data) => {
    try {
      if (!widgetWindow || event.sender !== widgetWindow.webContents || event.senderFrame !== widgetWindow.webContents.mainFrame) throw new Error('Untrusted widget sender');
      if (operation === 'state') return { ok: true, value: widgetState() };
      if (operation === 'app') { widgetWindow.hide(); reveal(); return { ok: true }; }
      if (operation === 'presentation') { setPresentation(data?.id !== 'off', data?.id === 'off' ? 30 : Number(data?.id || 30)); return { ok: true }; }
      if (privacyHidden()) throw new Error(tr('Уведомления скрыты'));
      const meeting = widgetEvents.find(item => item.id === data?.id && !item.cancelled);
      if (!meeting) throw new Error(tr('Встреча больше не доступна. Дождитесь обновления календаря.'));
      if (operation === 'dismiss') {
        for (const notification of activeNotifications) if (notification.asterNavigation?.eventId === meeting.id) { notification.close(); activeNotifications.delete(notification); }
        dismissedMeetings.add(`${meeting.id}:${meeting.start}`);
        if (dismissedMeetings.size > 200) dismissedMeetings.delete(dismissedMeetings.values().next().value);
        refreshWidget();
      } else if (operation === 'open') {
        widgetWindow.hide(); reveal({ view: 'calendar', date: meeting.start, eventId: meeting.id });
      } else if (operation === 'join') {
        if (['Decline', 'Declined'].includes(meeting.response)) throw new Error(tr('Встреча отклонена. Измените ответ в карточке встречи.'));
        const url = httpsURL(meetingLink(meeting));
        if (!url) throw new Error(tr('Ссылка на созвон не найдена. Откройте карточку встречи.'));
        widgetWindow.hide(); await moduleHost.openMeeting(url);
      } else throw new Error('Unknown widget operation');
      return { ok: true };
    } catch (error) { return { ok: false, error: errorMessage(error, { operation, debug: notificationSettings.debugErrors }), userFacing: true }; }
  });
  const image = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
  tray = new Tray(image); tray.setToolTip(tr('Aster Mail · почта и встречи'));
  updateTrayMenu();
  if (process.platform === 'darwin') tray.on('right-click', () => tray.popUpContextMenu(trayMenuCurrent));
  tray.on('click', toggleWidget);
  refreshWidget();
  const attachmentTimer = setInterval(() => { attachmentFiles.cleanupExpired().then(() => { attachmentCleanupError = ''; }, error => { attachmentCleanupError = error.message; }); }, 60000); attachmentTimer.unref();
  const privacyTimer = setInterval(() => { void refreshPrivacy(); }, 2000); privacyTimer.unref();
  void refreshPrivacy();
  const widgetTimer = setInterval(refreshWidget, 15000); widgetTimer.unref();
  const mailTimer = setInterval(() => { void pollMail(); void pollMailReminders(); }, 15000); mailTimer.unref();
  powerMonitor.on('resume', () => { sharingPrivacy.active = null; syncNotificationPrivacy(); void refreshPrivacy(); void pollNotifications(); if (app.isPackaged) void updates.checkAutomatically(); });
  const timer = setInterval(() => { void pollNotifications(); }, 60000); timer.unref();
  if (app.isPackaged) {
    void updates.checkAutomatically();
    const updateTimer = setInterval(() => { void updates.checkAutomatically(); }, 60000); updateTimer.unref();
  }
  app.on('activate', () => { reveal(); void pollNotifications(); if (app.isPackaged) void updates.checkAutomatically(); });
});
app.on('before-quit', event => {
  if (quitting) return;
  if (!confirmQuit()) { event.preventDefault(); return; }
  retireForQuit();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => { registerPrivacyShortcut(''); localEncryption?.close?.(); try { attachmentFiles?.clearSync(); } catch { /* The user has acknowledged locked copies before quitting; retry at startup. */ } });

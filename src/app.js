/* global DOMPurify */
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
function initials(name) {
  const words = String(name ?? '').normalize('NFC').split(/\s+/);
  if (words.some(word => word.includes('@'))) return '';
  return words.flatMap(word => word.match(/\p{L}/u) || []).slice(0, 2).join('').toUpperCase();
}
function avatar(name, tone = 0, email = '') {
  const label = initials(name);
  const identity = (email || name || '').trim().toLowerCase();
  if (identity) {
    tone = 0;
    for (const char of identity) tone = (tone * 31 + char.codePointAt(0)) % 5;
  }
  return `<span class="avatar tone-${tone % 5}" aria-hidden="true" ${email ? `data-person-email="${esc(email)}"` : ''}>${label ? esc(label) : icon('people')}</span>`;
}
// Discard legacy plaintext preferences instead of importing unscoped corporate data.
for (const key of Object.keys(window.localStorage)) if (key.startsWith('aster-') && key !== 'aster-language') window.localStorage.removeItem(key);
let localValues = {}, localSave = Promise.resolve(), loginHint = null;
let pendingMcpPreferences = null;
window.asterMcpUI = async request => {
  const account = state.account;
  const guard = () => { if ((state.account?.sessionId || null) !== request.sessionId || state.account !== account) throw new Error(tr('Сессия аккаунта завершена')); };
  guard();
  const { method, input } = request;
  if (method === 'sanitize') {
    const doc = window.asterRichContent.sanitize(input.html, { images: true });
    for (const image of doc.querySelectorAll('img')) if (!/^cid:[a-z0-9@._+%=-]{1,500}$/i.test(image.getAttribute('src') || '')) image.remove();
    return doc.body.innerHTML;
  }
  if (method === 'layout') return { navigationPlacement, calendarView: calendarPreference, sidebarHidden: sidebarCollapsed, mailListWidth: preferredMailListWidth };
  if (method === 'signature') {
    if (!syncSignature) return state.signature ? { text: state.signature } : null;
    const signature = await getServerSignature(); guard();
    if (!(input.kind === 'new' ? signature.autoAddSignature : signature.autoAddSignatureOnReply)) return null;
    if (Object.keys(signature.errors || {}).length) throw new Error(tr('Не удалось загрузить картинки подписи. Обновите подпись в настройках или отключите синхронизацию перед отправкой.'));
    const doc = new DOMParser().parseFromString(signature.html || '', 'text/html'), attachments = [];
    for (const image of doc.querySelectorAll('img')) {
      const match = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(image.getAttribute('src') || '');
      if (!match) throw new Error(tr('Изображение подписи не загружено'));
      const contentId = `aster-mcp-${crypto.randomUUID()}@aster.local`;
      attachments.push({ name: `signature-${attachments.length}.${match[1].split('/')[1]}`, type: match[1], content: match[2], inline: true, contentId });
      image.setAttribute('src', `cid:${contentId}`);
    }
    return { text: signature.text, html: doc.body.innerHTML, attachments };
  }
  if (method === 'preferences') {
    if ($('#modal').open || modalBusy) { pendingMcpPreferences = request; return { deferred: true }; }
    notificationPreferences = input.notifications; timeZone = input.notifications.timeZone;
    state.theme = input.notifications.theme; applyLanguage(input.notifications.language); applyTheme(); renderSidebar();
    const layout = input.layout || {};
    if (layout.navigationPlacement !== undefined) { navigationPlacement = layout.navigationPlacement; localPreferences.setItem('aster-navigation-placement-v2', navigationPlacement); renderSidebar(); }
    if (layout.calendarView !== undefined) { calendarPreference = layout.calendarView; localPreferences.setItem('aster-calendar-view', calendarPreference); }
    if (layout.sidebarHidden !== undefined) { sidebarCollapsed = layout.sidebarHidden; compactSidebarExpanded = !sidebarCollapsed; localPreferences.setItem('aster-sidebar-collapsed', String(sidebarCollapsed)); renderSidebar(); }
    if (layout.mailListWidth !== undefined) { preferredMailListWidth = layout.mailListWidth; localPreferences.setItem('aster-mail-list-width', String(preferredMailListWidth)); applyMailListWidth(); }
    await localSave; guard();
    invalidateDaySummary();
    if (state.view === 'calendar') await loadView();
    return true;
  }
  if (method === 'local') {
    if (!state.account || state.demo) throw new Error(tr('Сначала подключите аккаунт OWA'));
    await localSave; guard();
    if (input.name === 'get_signature') {
      let server = null, serverError = '';
      try { server = await api('signature'); } catch (error) { serverError = errorText(error); }
      guard(); return { signature: state.signature, sync: syncSignature, server, serverError };
    }
    if (input.name === 'set_signature') {
      state.signature = input.signature; syncSignature = input.sync;
      localPreferences.setItem('aster-signature', input.signature); localPreferences.setItem('aster-signature-sync', String(input.sync));
    } else if (input.name === 'get_colleagues') return colleagues().map(({ name, email, company, tags }) => ({ name, email, company, tags }));
    else if (input.name === 'set_colleagues') await saveColleagues(input.people);
    else throw new Error('Unknown local MCP action');
    await localSave; guard();
    return true;
  }
  if (method !== 'panel') throw new Error('Unknown MCP UI operation');
  if ($('#modal').open || modalBusy) throw new Error(tr('Завершите работу с открытым окном перед действием MCP.'));
  const settingsPanels = ['settings', 'modules', 'account', 'signature', 'auto-replies', 'rules', 'notifications'];
  if (settingsPanels.includes(input.panel)) {
    await settingsModal(); guard();
    if (input.panel !== 'settings') document.querySelector(`#settings-tab-${input.panel}`)?.click();
  } else if (input.panel === 'updates') await updatesModal();
  else if (input.panel === 'compose' || input.panel === 'quick-replies') {
    await compose(); guard();
    if (input.panel === 'quick-replies') document.querySelector('.quick-replies').open = true;
  } else if (input.panel === 'meeting') eventModal();
  else if (input.panel === 'contact') contactModal();
  else if (input.panel === 'directory') directoryModal();
  else if (input.panel === 'waiting-replies') await waitingRepliesModal();
  else if (input.panel === 'mail-reminders') await mailRemindersModal();
  else throw new Error('Unknown MCP panel');
  guard(); return { opened: input.panel };
};
window.aster?.onMcpRendererRequest?.(window.asterMcpUI);
const localPreferences = {
  getItem: key => localValues[key] ?? null,
  setItem(key, value) { localPreferences.setItems({ [key]: value }); },
  setItems(values) {
    for (const [key, value] of Object.entries(values)) localValues[key] = String(value);
    if (!state.account || state.demo) return;
    localSave = api('saveLocalData', { values: { ...localValues } });
    localSave.catch(showError);
  },
};
const T = window.asterTime;
let timeZone = localPreferences.getItem('aster-time-zone') || 'system';
try { T.zone(timeZone); } catch { timeZone = 'system'; }
const dateFormat = (value, options) => value && Number.isFinite(new Date(value).getTime()) ? T.format(value, options, timeZone) : '';
const time = value => dateFormat(value, { hour: '2-digit', minute: '2-digit' });
const dayKey = value => T.wall(value, timeZone).slice(0, 10);
const civil = value => T.civil(value, timeZone);
const addDays = (value, days) => T.add(value, { days }, timeZone);
const calendarDate = value => T.fromWall(`${value}T00:00`, timeZone, false);
const bytes = n => n > 1048576 ? `${(n / 1048576).toFixed(1)} ${tr("МБ")}` : `${Math.max(1, Math.round(n / 1024))} ${tr("КБ")}`;
const ref = value => ({ id: value.id, changeKey: value.changeKey });
const systemFolderNames = [
  ['inbox', 'Входящие', 'inbox'], ['sentitems', 'Отправленные', 'send'], ['drafts', 'Черновики', 'file'],
  ['archive', 'Архив', 'archive'], ['deleteditems', 'Корзина', 'trash'], ['junkemail', 'Нежелательная почта', 'shield'],
];
const systemFolders = systemFolderNames.map(([id, name, symbol]) => [id, tr(name), symbol]);
function applyLanguage(value) {
  window.asterI18n.setLanguage(value);
  try { localStorage.setItem('aster-language', window.asterI18n.language); } catch { /* Storage may be disabled. */ }
  systemFolders.forEach((folder, index) => { folder[1] = tr(systemFolderNames[index][1]); });
  if (typeof renderModuleUpdateIndicator === 'function') renderModuleUpdateIndicator();
}

const state = { demo: false, account: null, view: 'mail', folder: 'inbox', folders: [], messages: [], selected: null, waitingRepliesCount: 0, filter: 'all', query: '', more: false, offset: 0, week: new Date(), events: [], contacts: [], generation: 0, signature: localPreferences.getItem('aster-signature') || '', theme: localPreferences.getItem('aster-theme') || 'light' };
const isComposeWindow = window.location.hash === '#compose';
let interfaceScale = 1;
async function applyInterfaceScale(value, save = true) {
  const scale = Number(value);
  if (!Number.isFinite(scale) || scale < 0.8 || scale > 2) throw new Error(tr('Выберите масштаб от 80% до 200%'));
  if (window.aster) await api('setInterfaceScale', { scale });
  else {
    document.documentElement.style.zoom = String(scale);
    document.documentElement.style.setProperty('--viewport-width', `${100 / scale}vw`);
    document.documentElement.style.setProperty('--viewport-height', `${100 / scale}dvh`);
    document.querySelector('.app-shell').style.height = `${100 / scale}vh`;
  }
  document.documentElement.style.setProperty('--interface-scale', String(scale));
  interfaceScale = scale;
  if (save) localPreferences.setItem('aster-interface-scale', String(scale));
}
let toastTimer, composeData, modalBusy = false;
let settingsSearchState = null, settingsSeenPending = false;
let messageOpenSequence = 0;
let composeSequence = 0, modalSequence = 0;
const readingMessages = new Map();
let calendarPreference = localPreferences.getItem('aster-calendar-view') || 'auto';
let renderedCalendarMode;
// Only an explicit choice in the current settings restores bottom navigation.
let navigationPlacement = localPreferences.getItem('aster-navigation-placement-v2') === 'bottom' ? 'bottom' : 'sidebar';
const calendarMode = () => window.asterCalendar.mode(calendarPreference, $('#workspace').clientWidth);
const calendarRange = () => window.asterCalendar.range(state.week, calendarMode(), timeZone);
let syncSignature = localPreferences.getItem('aster-signature-sync') === 'true';
let serverSignature = null;
let compactSidebarExpanded = false, narrowSidebar = window.innerWidth <= 900;
let sidebarCollapsed = localPreferences.getItem('aster-sidebar-collapsed') === 'true';
document.body.classList.toggle('desktop', Boolean(window.aster));
document.body.classList.toggle('mac', window.aster?.platform === 'darwin');
document.body.classList.toggle('windows', window.aster?.platform === 'win32');
async function getServerSignature() {
  const signatureAccount = state.account;
  const value = state.demo ? { html: tr('<p>С уважением,<br><b>Команда Aster</b></p>'), text: tr('С уважением,\nКоманда Aster'), autoAddSignature: true, autoAddSignatureOnReply: true } : await api('signature');
  if (state.account !== signatureAccount) throw new Error(tr('Сессия аккаунта завершена'));
  if (state.demo) { value.html += '<img src="cid:demo-logo" alt="Aster" width="48" height="48">'; value.images = (await demoContentImages(value.html)).images; }
  const signatureDoc = new DOMParser().parseFromString(value.html || '', 'text/html');
  signatureDoc.querySelectorAll('img').forEach(img => { const src = img.getAttribute('src'); if (value.images?.[src]) img.setAttribute('src', value.images[src]); else { img.removeAttribute('src'); img.alt = tr('Изображение подписи недоступно'); } });
  const html = DOMPurify.sanitize(signatureDoc.body.innerHTML, { FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'video', 'audio', 'svg', 'math'] });
  let text = value.text || '';
  if (!text && html) {
    const document = new DOMParser().parseFromString(DOMPurify.sanitize(html, { FORBID_TAGS: ['img'] }), 'text/html');
    document.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
    document.querySelectorAll('p,div,tr,li').forEach(el => el.append('\n'));
    text = document.body.textContent.trim();
  }
  serverSignature = { ...value, html, text, images: Object.fromEntries(Object.values(value.images || {}).map(src => [src, src])) };
  return serverSignature;
}
async function refreshSignatureField() {
  const form = $('#settings-form'); if (!form) return;
  const input = form.elements.signature, checkbox = form.elements.syncSignature, status = $('#signature-status');
  input.readOnly = checkbox.checked;
  if (!checkbox.checked) { input.value = state.signature; status.textContent = tr('Используется локальная подпись.'); $('#signature-preview')?.replaceChildren(); return; }
  status.textContent = tr('Загружаем подпись из OWA…');
  try {
    const signature = await getServerSignature();
    if (!$('#settings-form') || !checkbox.checked) return;
    input.value = signature.text;
    renderSignaturePreview($('#signature-preview'), signature);
    status.textContent = signature.text || signature.html ? tr('Подпись загружена из OWA. Форматирование сохранится при отправке; настройки OWA для новых писем и ответов учитываются.') : tr('На сервере сохранена пустая подпись.');
  } catch (error) {
    // A failed read must not silently disable the user's signature preference.
    status.textContent = `${tr("Не удалось получить подпись:")} ${errorText(error)}`;
  }
}
let notificationPreferences = { mail: true, meetings: true, sounds: true, minutes: 15, preview: true, mailTextPreview: true };
function playSound(kind) {
  if (!['mail', 'meeting'].includes(kind)) return;
  const audio = new Audio(`../assets/sounds/aster-${kind}.wav`);
  audio.volume = 0.65;
  audio.play().catch(() => toast(tr('Звук заблокирован системой. Проверьте настройки звука и уведомлений.')));
}
function applyTheme() {
  const palette = themePreferences.themes.find(theme => theme.base === state.theme && theme.id === themePreferences.selected[state.theme]);
  const base = state.theme;
  document.body.classList.toggle('dark', base === 'dark');
  window.asterThemeSdk?.apply(document.body, palette?.colors);
  if (window.aster?.platform === 'win32') void api('setWindowTheme', { theme: base }).catch(showError);
}
let themePreferences = { themes: [], selected: { light: null, dark: null } }, themeRequest = 0;
function paletteFields(preferences = themePreferences.selected) {
  return ['light', 'dark'].map(mode => {
    const themes = themePreferences.themes.filter(theme => theme.base === mode);
    if (!themes.length) return '';
    const selected = preferences[mode];
    return `<label class="field"><span>${mode === 'light' ? tr('Светлая палитра') : tr('Тёмная палитра')}</span><select name="${mode}Palette">
      <option value="">${tr('Стандартная палитра')}</option>
      ${themes.map(theme => `<option value="${esc(theme.id)}" ${theme.id === selected ? 'selected' : ''}>${esc(theme.name)}</option>`).join('')}
    </select></label>`;
  }).join('');
}
function applyThemePreferences(snapshot) {
  const changed = JSON.stringify(snapshot.themes) !== JSON.stringify(themePreferences.themes);
  themePreferences = snapshot;
  applyTheme();
  const fields = $('[data-theme-palettes]');
  if (changed && fields) {
    const form = fields.closest('form'), focused = fields.contains(document.activeElement) && document.activeElement.name;
    fields.innerHTML = paletteFields({
      light: form.elements.lightPalette?.value ?? snapshot.selected.light,
      dark: form.elements.darkPalette?.value ?? snapshot.selected.dark,
    });
    if (focused) (form.elements[focused] || form.elements.theme).focus({ preventScroll: true });
  }
}
async function syncThemePreferences(selected) {
  const request = ++themeRequest;
  const snapshot = await api('themePreferences', selected ? { selected } : {});
  if (request === themeRequest) applyThemePreferences(snapshot);
}
function receiveThemeChange(disabledId) {
  if (disabledId && themePreferences.themes.some(theme => theme.id === disabledId)) {
    const { light, dark } = themePreferences.selected;
    applyThemePreferences({
      themes: themePreferences.themes.filter(theme => theme.id !== disabledId),
      selected: { light: light === disabledId ? null : light, dark: dark === disabledId ? null : dark },
    });
  }
  void syncThemePreferences().catch(showError);
}
let connectionState = { status: 'disconnected' };
let mailWrites = 0, mailWriteEpoch = 0;
let agentMailSession = null;
function mailboxWriting() { return mailWrites || Boolean(agentMailSession && agentMailSession === state.account?.sessionId); }
async function api(operation, data = {}, options = {}) {
  if (!window.aster) throw new Error(tr('Подключение OWA доступно в настольном приложении. В браузере можно открыть деморежим.'));
  const writing = ['change','move','mailBatch','folderOperation','send','draft','createMailRule','changeMailRule','connect','disconnect'].includes(operation) || operation === 'editDraft' && data.action !== 'read';
  if (writing) { mailWrites++; mailWriteEpoch++; }
  try {
    const sessionId = state.account?.sessionId;
    const invoke = options.gesture === true && window.aster.invokeFromGesture ? window.aster.invokeFromGesture : window.aster.invoke;
    const result = await invoke(operation, { ...data, sessionId });
    if (!['connect', 'restore', 'disconnect'].includes(operation) && sessionId !== state.account?.sessionId) throw new Error(tr('Сессия аккаунта завершена'));
    if (!result.ok) throw Object.assign(new Error(result.error), { connectionError: result.connectionError === true, userFacing: result.userFacing === true, operation, sendOutcome: result.sendOutcome });
    return result.value;
  } finally { if (writing) mailWrites--; }

}
let pendingMailAlerts = [], expandedMailAlerts = false;
function renderMailAlerts(alerts) {
  pendingMailAlerts = alerts;
  let panel = $('#mail-alerts');
  if (!panel) { panel = document.createElement('section'); panel.id = 'mail-alerts'; panel.className = 'mail-alerts'; panel.setAttribute('aria-label', tr('Новые письма')); document.body.append(panel); }
  panel.hidden = !alerts.length;
  const focused = panel.contains?.(document.activeElement) ? { ...document.activeElement.dataset } : null;
  panel.innerHTML = (expandedMailAlerts ? alerts : alerts.slice(0, 3)).map(alert => `<article class="mail-alert"><div class="mail-alert-heading">${icon('mail')}<span>${tr("Новое письмо")}</span><button type="button" data-dismiss="${esc(alert.id)}" aria-label="${tr("Закрыть уведомление")}">×</button></div><button type="button" class="mail-alert-open" data-open="${esc(alert.id)}"><strong>${esc(alert.subject || alert.title)}</strong>${alert.date ? `<time>${esc(time(alert.date))}</time>` : ''}<small>${tr("Открыть письмо ↗")}</small></button></article>`).join('') + (alerts.length > 3 ? `<button type="button" class="secondary" data-alert-more>${expandedMailAlerts ? tr('Свернуть уведомления') : `${tr('Ещё уведомлений:')} ${alerts.length - 3}`}</button>` : '');
  if (focused) [...panel.querySelectorAll('button')].find(button => Object.entries(focused).every(([key, value]) => button.dataset[key] === value))?.focus({ preventScroll: true });
  panel.onclick = async event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.hasAttribute('data-alert-more')) { expandedMailAlerts = !expandedMailAlerts; renderMailAlerts(pendingMailAlerts); return; }
    const id = button.dataset.open || button.dataset.dismiss;
    try {
      if (button.dataset.open) {
        if (id === 'test-mail') { toast(tr('Это тестовое письмо')); }
        else {
          if ($('#modal').open) { toast(tr('Сначала завершите работу с открытым окном')); return; }
          state.view = 'mail'; state.folder = 'inbox'; state.filter = 'all'; state.query = ''; $('#search').value = '';
          await loadView();
          if (!state.messages.some(message => message.id === id)) state.messages.push(await api('message', { id }));
          await openMessage(id);
        }
      }
      if (window.aster) await api('dismissMailAlert', { id });
      else renderMailAlerts(pendingMailAlerts.filter(alert => alert.id !== id));
    } catch (error) { showError(error); }
  };
}
function toast(text) { $('#toast').textContent = text; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 5000); }
function errorText(error, operation = error?.operation || '') {
  return window.asterErrors.message(error, { operation, debug: notificationPreferences.debugErrors === true });
}
function showError(error) {
  if (error.connectionError && state.account) {
    if (connectionState.status !== 'auth-required') connectionState.status = 'reconnecting';
    renderConnection(); return;
  }
  if (ignorableResourceFailure(error)) return;
  $('#error').textContent = errorText(error); $('#error').hidden = false; $('#status').textContent = tr('Не удалось завершить операцию');
}
function ignorableResourceFailure(error) {
  // A single script that failed to load (browser preview or in-app demo) must not raise the generic error banner;
  // connected accounts and API errors keep the showError path.
  const errors = typeof window === 'undefined' ? null : window.asterErrors;
  const desktop = typeof window !== 'undefined' && Boolean(window.aster);
  return Boolean(errors?.resourceFailed?.() && errors.isNative?.(error) && typeof state !== 'undefined' && !state.account && (!desktop || state.demo));
}
function clearError() { $('#error').hidden = true; }
function renderConnection() {
  const node = $('#connection'); if (!node) return;
  const status = state.demo ? 'demo' : state.account ? connectionState.status : 'disconnected';
  const labels = { connected: 'Exchange · HTTPS', reconnecting: tr('Восстанавливаем связь'), 'auth-required': tr('Нужно войти'), disconnected: tr('Не подключено'), demo: tr('Деморежим') };
  const titles = { connected: tr('Соединение с OWA работает'), reconnecting: tr('Связь с OWA прервана. Проверяем автоматически каждые 15 секунд.'), 'auth-required': tr('Сервер отклонил авторизацию. Нажмите, чтобы подключить аккаунт заново.'), disconnected: tr('Подключить Exchange'), demo: tr('Вымышленные данные') };
  node.dataset.state = status; node.dataset.action = 'connection';
  node.innerHTML = `<i></i><span>${labels[status] || labels.disconnected}</span>`;
  node.title = titles[status] || titles.disconnected; node.setAttribute('aria-label', node.title);
}
function resumeConnectionReads() {
  if (connectionState.status !== 'connected' || $('#modal')?.open) return;
  if (state.recoverView === state.generation) {
    state.recoverView = null; state.recoverMessage = null; void loadView();
  } else if (state.recoverMessage?.generation === state.generation && state.selected?.id === state.recoverMessage.id) {
    const { id, generation, fromConversation } = state.recoverMessage; state.recoverMessage = null;
    // Recover the read only; never repeat a possibly accepted mark-read mutation.
    void openMessage(id, generation, { markRead: false, ...(fromConversation ? { fromConversation } : {}) });
  }
}
function receiveConnection(snapshot) {
  if (state.demo || !state.account?.sessionId || snapshot.sessionId !== state.account.sessionId || !['connected', 'reconnecting', 'auth-required'].includes(snapshot.status)) return;
  connectionState = snapshot; renderConnection();
  if (snapshot.status === 'connected') resumeConnectionReads();
}
function modal(title, description, body) {
  if (modalBusy) return;
  watchPageEnds($('#modal'));
  composeData?.editor?.dispose();
  if (typeof unmountModuleViews === 'function') unmountModuleViews();
  if (typeof closeAttachmentPreview === 'function') closeAttachmentPreview();
  modalSequence++;
  $('#modal').setAttribute('aria-label', title);
  $('#modal').ondragover = null; $('#modal').ondragleave = null; $('#modal').ondrop = null;
  $('#modal').classList.remove('compose-file-drop');
  delete $('#modal').dataset.eventId;
  delete $('#modal').dataset.meetingCard;
  $('#modal').classList.remove('meeting-dialog', 'meeting-edit-dialog', 'compose-dialog', 'compose-expanded', 'settings-dialog', 'meeting-create-dialog', 'mail-search-dialog');
  $('#modal').style.width = ''; $('#modal').style.height = '';
  $('#modal-content').innerHTML = `<div class="modal-header"><div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div><button type="button" class="icon-button" data-action="close" aria-label="${tr("Закрыть")}">${icon('close')}</button></div><div class="modal-body">${body}</div>`;
  if (!$('#modal').open) $('#modal').showModal();
}
function field(name, label, value = '', type = 'text', required = false) {
  return `<label class="field"><span>${esc(label)}</span><input name="${name}" type="${type}" value="${esc(value)}" ${required ? 'required' : ''}></label>`;
}
function textField(name, label, value = '', cls = '') { return `<label class="field"><span>${esc(label)}</span><textarea name="${name}" class="${cls}">${esc(value)}</textarea></label>`; }
function formError() { return '<div class="form-error" role="alert"></div>'; }
function ready() { return state.demo || state.account; }
async function openOwa(section) {
  if (!state.account || state.demo) return;
  return api('openLink', { url: window.asterServer.owaUrl(state.account.server, section) });
}
function renderSidebar() {
  const restoreFocus = preserveListFocus($('#sidebar'));
  const dock = $('.bottom-dock');
  const isMail = state.view === 'mail';
  const folderButtons = renderFolderTree();
  $('#sidebar').innerHTML = `<div class="wordmark"><span class="brand-star" aria-hidden="true">✳</span><span class="brand-text">aster<span> mail</span></span></div><button class="primary sidebar-compose" data-action="${state.view === 'calendar' ? 'new-event' : 'compose'}" aria-label="${state.view === 'calendar' ? tr('Создать встречу') : tr('Написать письмо')}" title="${state.view === 'calendar' ? tr('Создать встречу') : tr('Написать письмо')}">${icon('plus')}<span>${state.view === 'calendar' ? tr('Новая встреча') : tr('Написать письмо')}</span></button>
    <div class="sidebar-scroll">${state.view === 'calendar' ? miniMonthHTML() : `<div class="nav-caption">${tr("Почта")}</div><nav class="folder-list folder-tree" aria-label="${tr("Папки почты")}">${folderButtons}</nav>${state.account || state.demo ? `<button class="folder waiting-folder" data-action="waiting-replies" title="${tr('Жду ответа')}" aria-label="${tr('Жду ответа')}${state.waitingRepliesCount ? ` · ${state.waitingRepliesCount}` : ''}">${icon('clock')}<span class="folder-label">${tr('Жду ответа')}</span><span class="count" data-waiting-count ${state.waitingRepliesCount ? '' : 'hidden'}>${state.waitingRepliesCount || 0}</span></button><button class="folder waiting-folder" data-action="mail-reminders" title="${tr('Напоминания о письмах')}" aria-label="${tr('Напоминания о письмах')}">${icon('bell')}<span class="folder-label">${tr('Напоминания о письмах')}</span></button>` : ''}`}
    </div><div id="sidebar-dock"></div><button class="account-card" data-action="settings" title="${tr("Настройки аккаунта")}" aria-label="${tr("Настройки аккаунта")}">${avatar(state.demo ? 'Aster' : '')}<div class="account-info"><strong>${esc(state.account?.username || (state.demo ? tr('Демоаккаунт') : tr('Ваш аккаунт')))}</strong><small>${state.account ? esc(new URL(state.account.server).hostname) : state.demo ? tr('Вымышленные данные') : tr('Подключить Exchange')}</small></div></button>`;
  // The scrollable pane is recreated on each render, so bind its transient scrollbar class here.
  const sidebarScroll = $('#sidebar .sidebar-scroll');
  if (sidebarScroll) {
    let scrollTimer;
    sidebarScroll.addEventListener('scroll', () => {
      sidebarScroll.classList.add('is-scrolling');
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => sidebarScroll.classList.remove('is-scrolling'), 700);
    }, { passive: true });
  }
  document.body.classList.toggle('navigation-sidebar', navigationPlacement === 'sidebar');
  if (navigationPlacement === 'sidebar') $('#sidebar-dock').append(dock);
  else $('.statusbar').prepend(dock);
  if (typeof renderModuleTabs === 'function') renderModuleTabs();
  document.querySelectorAll('.view-tab').forEach(button => button.title = button.getAttribute('aria-label') || button.textContent.trim());
  document.querySelectorAll('.view-tab[data-view]').forEach(button => {
    button.classList.toggle('active', button.dataset.view === state.view);
    button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
  });
  const hidden = sidebarCollapsed || window.innerWidth <= 900 && !compactSidebarExpanded;
  document.body.classList.toggle('sidebar-collapsed', hidden);
  const toggle = $('#sidebar-toggle');
  toggle.setAttribute('aria-expanded', String(!hidden));
  toggle.title = hidden ? tr('Развернуть боковую панель') : tr('Свернуть боковую панель');
  toggle.setAttribute('aria-label', toggle.title);
  const edge = $('#sidebar-resize');
  edge.setAttribute('aria-expanded', String(!hidden));
  edge.title = hidden ? tr('Развернуть боковую панель') : tr('Свернуть боковую панель');
  edge.setAttribute('aria-label', edge.title);
  const create = $('#quick-create');
  const createAction = { mail: 'compose', calendar: 'new-event', contacts: 'new-contact' }[state.view];
  create.hidden = !createAction;
  if (createAction) {
    create.dataset.action = createAction;
    create.innerHTML = `${icon('plus')}<span>${{ mail: tr('Написать'), calendar: tr('Встреча'), contacts: tr('Контакт') }[state.view]}</span>`;
    create.setAttribute('aria-label', { mail: tr('Написать'), calendar: tr('Создать встречу'), contacts: tr('Новый контакт') }[state.view]);
  }
  document.body.classList.toggle('mail-view', isMail);
  $('#search').placeholder = { mail: tr('Поиск в папке'), calendar: tr('Поиск по календарю'), contacts: tr('Поиск людей в Exchange') }[state.view] || tr('Поиск');
  renderMailSearchControls();
  renderConnection();
  $('#demo-banner').hidden = !state.demo;
  restoreFocus();
}
function welcome() {
  $('#workspace').innerHTML = `<div class="welcome"><div class="hero-symbol">✳</div><div class="eyebrow">${tr("Пространство для важного")}</div><h1>${tr("Меньше шума.")}<br>${tr("Больше ясности.")}</h1><p>${tr("Почта, встречи и люди — в одном спокойном рабочем пространстве. Подключите корпоративный Exchange и начните свой день с Aster.")}</p><div class="welcome-actions"><button class="primary" data-action="connect">${icon('plus')}${tr("Подключить OWA")}</button><button class="secondary" data-action="demo">${tr("Посмотреть демо")} ${icon('chevron')}</button></div><div class="welcome-foot">${icon('shield')}${tr("Прямое подключение к вашему серверу · Без облака Aster")}</div></div>`;
  const tour = document.createElement('button');
  tour.type = 'button'; tour.className = 'secondary'; tour.dataset.action = 'welcome-tour';
  tour.textContent = tr('Краткий обзор Aster');
  $('.welcome-actions').append(tour);
}
function showWelcomeTour(step = 0) {
  const steps = [
    ['Подключение', 'Укажите HTTPS-адрес, который открывает OWA в браузере. Демо доступно без подключения.'],
    ['Ваш день', 'Откройте краткий обзор дня, чтобы увидеть встречи и важные действия.'],
    ['Быстрые действия', 'Откройте меню строки письма или отметьте несколько писем для общей операции.'],
    ['Приватность', 'Включайте режим презентации в окне Aster или в системном трее перед показом экрана.'],
  ];
  if (!steps[step]) return;
  const [title, body] = steps[step];
  modal(tr('Краткий обзор Aster'), `${step + 1} / ${steps.length}`, `<h3>${tr(title)}</h3><p>${tr(body)}</p><div class="modal-footer">
    <button class="secondary" type="button" data-action="close">${tr('Пропустить')}</button>
    ${step ? `<button class="secondary" type="button" data-action="welcome-tour" data-step="${step - 1}">${tr('Назад')}</button>` : ''}
    ${step + 1 < steps.length ? `<button class="primary" type="button" data-action="welcome-tour" data-step="${step + 1}">${tr('Далее')}</button>` : `<button class="primary" type="button" data-action="close">${tr('Готово')}</button>`}
  </div>`);
  $('#modal .primary')?.focus();
}
const pageObservers = new WeakMap();
function pageEnd(kind) {
  return `<div class="page-end" data-page-end="${kind}" aria-hidden="true"></div>`;
}
function watchPageEnds(scope, root, load) {
  pageObservers.get(scope)?.disconnect();
  pageObservers.delete(scope);
  const ends = root?.querySelectorAll('[data-page-end]');
  if (!ends?.length) return;
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && root.clientHeight && target.isConnected && pageObservers.get(scope) === observer) load(target.dataset.pageEnd);
    }
  }, { root, rootMargin: '0px 0px 600px' });
  pageObservers.set(scope, observer);
  ends.forEach(end => observer.observe(end));
}

async function appendViewPage() {
  const { generation, view, offset, query, filter, folder, account } = state;
  const mail = view === 'mail', list = $(mail ? '#messages' : '.contacts-view');
  if (!list || !state.more || state.demo || !account || state.pageLoading === generation || mail && (state.mailLoading || mailboxWriting())) return;
  state.pageLoading = generation;
  const key = mail ? 'messages' : 'contacts', existing = state[key], epoch = mailWriteEpoch;
  const criteria = state.mailSearch?.query === query ? state.mailSearch.criteria : null;
  const current = () => generation === state.generation && account === state.account && list.isConnected && offset === state.offset && existing === state[key] && (!mail || epoch === mailWriteEpoch && !mailboxWriting());
  try {
    const page = mail
      ? await (query ? searchMailbox(query, filter, offset, criteria) : api('messages', { folder, filter, offset }))
      : await api('contacts', { query, offset });
    if (!current()) return;
    const nextOffset = page.nextOffset ?? offset + page.items.length;
    state.offset = nextOffset;
    state.more = page.more && nextOffset > offset;
    const seen = new Set(existing.map(item => item.id));
    const added = page.items.filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    state[key] = [...existing, ...added];
    if (mail) {
      const restorePosition = preserveMailListPosition(list);
      renderMessages();
      restorePosition();
    } else {
      list.querySelector('.contacts-grid').insertAdjacentHTML('beforeend', contactCards(added, existing.length));
      mountContactsPaging(list);
    }
  } catch (error) { if (current()) showError(error); }
  finally { if (state.pageLoading === generation) state.pageLoading = null; }
}

async function loadView({ preserveMailPosition = false } = {}) {
  watchPageEnds($('#workspace'));
  state.dayOverviewOpen = false;
  closeMailAttachmentPreview();
  let moduleView = state.view.startsWith('module:') && typeof activeModuleView === 'function' ? activeModuleView() : null;
  if (state.view.startsWith('module:') && !moduleView) { state.view = 'mail'; moduleView = null; }
  renderSidebar(); clearError();
  const generation = ++state.generation;
  if (!ready()) return welcome();
  state.mailLoading = state.view === 'mail' ? generation : 0;
  const keepMail = state.view === 'mail' && state.mailViewKey === JSON.stringify([state.account?.sessionId || (state.demo ? 'demo' : ''), state.demo === true, state.folder, state.query, state.filter, state.mailSearch?.criteria.folder]) && Boolean($('#messages'));
  if (!keepMail && !moduleView) $('#workspace').innerHTML = window.asterLoading.markup(state.view, { mail: tr('Загружаем почту…'), calendar: tr('Загружаем календарь…'), contacts: tr('Загружаем контакты…') }[state.view], state.view === 'calendar' ? calendarMode() : undefined);
  $('#status').textContent = tr('Обновление…');
  try {
    if (state.view === 'mail') {
      const offset = 0;
      const criteria = state.mailSearch?.query === state.query ? state.mailSearch.criteria : null;
      const keepPosition = keepMail && preserveMailPosition;
      let result;
      if (state.demo) {
        if (criteria && state.query) {
          result = { items: structuredClone(window.asterDemo.messages.filter(message => window.asterMailSearch.matches(message, criteria, timeZone))), more: false };
          if (!criteria.folder && criteria.text && !criteria.from && !criteria.to && !criteria.start && !criteria.end && criteria.attachments === 'any') result.related = demoMailSearch(criteria.text).related;
        } else result = state.query ? demoMailSearch(state.query) : { items: structuredClone(window.asterDemo.messages.filter(message => message.folder === state.folder)), more: false };
      } else {
        const previousOffset = keepPosition ? state.offset : 0;
        const readPage = pageOffset => state.query ? searchMailbox(state.query, state.filter, pageOffset, criteria) : api('messages', { folder: state.folder, filter: state.filter, offset: pageOffset });
        result = await readPage(offset);
        let nextOffset = result.nextOffset ?? offset + result.items.length;
        while (generation === state.generation && result.more && nextOffset > offset && nextOffset < previousOffset) {
          const page = await readPage(nextOffset);
          const end = page.nextOffset ?? nextOffset + page.items.length;
          result = { ...result, items: [...result.items, ...page.items], more: page.more, nextOffset: end };
          if (end <= nextOffset) break;
          nextOffset = end;
        }
      }
      if (generation !== state.generation) return;
      // In the compact layout the list needs to be visible to measure its scroll position.
      if (keepPosition) document.body.classList.remove('reader-open');
      const restorePosition = keepPosition ? preserveMailListPosition($('#messages')) : null;
      if (state.filter !== 'all' && result.related) result.related = result.related.mail?.error ? { mail: result.related.mail } : null;
      state.messages = result.items; state.more = result.more; state.offset = Number.isSafeInteger(result.nextOffset) ? result.nextOffset : result.items.length;
      state.selected = null; state.searchObjects = state.query ? result.related || null : null;
      state.mailViewKey = JSON.stringify([state.account?.sessionId || (state.demo ? 'demo' : ''), state.demo === true, state.folder, state.query, state.filter, state.mailSearch?.criteria.folder]);
      renderMail();
      restorePosition?.();
      if (!state.demo && !state.query) void refreshMailFolders(generation);
    } else if (state.view === 'calendar') {
      const requestedMode = calendarMode();
      const { start, end } = window.asterCalendar.range(state.week, requestedMode, timeZone);
      const events = state.demo ? structuredClone(window.asterDemo.events).filter(e => new Date(e.start) < end && new Date(e.end) > start) : await api('calendar', { start: start.toISOString(), end: end.toISOString() });
      if (generation !== state.generation) return;
      if (requestedMode !== calendarMode()) return loadView();
      state.events = events; renderCalendar();
    } else if (moduleView) {
      $('#workspace').innerHTML = moduleWorkspaceMarkup(moduleView.item, moduleView.view);
    } else {
      const result = state.demo ? { items: structuredClone(state.query ? window.asterDemo.directory : window.asterDemo.contacts).filter(c => `${c.name} ${c.email} ${c.company} ${(c.tags || []).join(' ')}`.toLowerCase().includes(state.query.toLowerCase())), more: false } : await api('contacts', { query: state.query, offset: 0 });
      if (generation !== state.generation) return;
      state.contacts = result.items; state.more = result.more; state.offset = result.nextOffset ?? result.items.length;
      renderContacts(); void refreshColleagues();
    }
    if (generation === state.generation) $('#status').textContent = state.demo ? tr('Демо · изменения сохраняются только до перезапуска') : `${tr("Обновлено")} ${time(new Date())} ${tr("· Прямое подключение к Exchange")}`;
  } catch (error) {
    if (generation !== state.generation) return;
    showError(error);
    if (keepMail) mountMailPaging($('#messages'));
    if (error.connectionError) {
      state.recoverView = generation;
      if (!keepMail) $('#workspace').innerHTML = tr('<div class="loading">Ожидаем соединения с OWA…</div>');
      return;
    }
    if (!keepMail) $('#workspace').innerHTML = `<div class="empty">${icon('globe')}<h2>${tr("Не удалось загрузить данные")}</h2><p>${tr("Проверьте подключение и повторите запрос. Письма на сервере не затронуты.")}</p><button class="secondary" data-action="refresh">${icon('refresh')}${tr("Повторить")}</button></div>`;
  } finally { if (state.mailLoading === generation) state.mailLoading = 0; }
}
function filteredMessages() { return state.messages.filter(m => state.filter === 'all' || (state.filter === 'unread' ? !m.read : m.flagged)); }
function renderMail() {
  if (state.view !== 'mail') return;
  document.body.classList.toggle('reader-open', Boolean(state.selected || state.dayOverviewOpen));
  const title = state.query ? `${tr("Результаты поиска")}` : systemFolders.find(f => f[0] === state.folder)?.[1] || (state.demo ? window.asterDemo.folders : state.folders).find(f => f.id === state.folder)?.name || tr('Письма');
  $('#workspace').innerHTML = `<div class="mail-list ${state.query ? 'search-results-list' : ''}"><div class="list-heading"><div><h1 title="${esc(title)}">${esc(title)}</h1>${state.query ? `<small>${esc(`«${$('#search').value || activeMailSearch().from || activeMailSearch().to || tr('Фильтры поиска писем')}» · ${mailSearchScope()}`)}</small>` : ''}</div><div class="day-list-actions">${!state.query && state.folder === 'deleteditems' ? `<button type="button" class="icon-button" data-action="empty-trash" title="${tr('Очистить корзину')}" aria-label="${tr('Очистить корзину')}">${icon('trash')}</button>` : ''}${state.query ? `<button type="button" class="icon-button" data-action="clear-search-filters" title="${tr('Сбросить поиск')}" aria-label="${tr('Сбросить поиск')}">${icon('close')}</button>` : `<button type="button" class="icon-button" data-action="day-overview" title="${tr('Ваш день')}" aria-label="${tr('Ваш день')}">${icon('calendar')}</button>`}<span class="muted" id="mail-count">${filteredMessages().length}${state.more ? '+' : ''}</span></div></div><div class="list-filters">${[['all', state.query ? tr('Все объекты') : tr('Все')], ['unread', tr('Непрочитанные')], ['flagged', tr('Избранное')]].map(([id, text]) => `<button class="${state.filter === id ? 'active' : ''}" data-action="filter" data-filter="${id}" aria-pressed="${state.filter === id}" title="${text}">${text}</button>`).join('')}</div><div id="mail-batch-toolbar"></div><div class="messages" id="messages"></div></div><div class="mail-list-resize" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${tr('Ширина списка писем')}" aria-valuemin="260" aria-valuemax="720" aria-valuenow="340"></div><article class="reader" id="reader"></article>`;
  applyMailListWidth();
  renderMessages();
  if (state.selected) renderReader();
  else { renderDaySummary(); void refreshDaySummary(); }
}
function renderMessages() {
  if (state.view !== 'mail' || !$('#messages')) return;
  const restoreFocus = preserveListFocus($('#messages'));
  let previousDay = '';
  const items = filteredMessages();
  syncMailSelection(items);
  if ($('#mail-count')) $('#mail-count').textContent = `${items.length}${state.more ? '+' : ''}`;
  if (state.query && state.searchObjects) $('#messages').querySelectorAll('[data-search-kind]').forEach(element => {
    if (state.searchObjects[element.dataset.searchKind]) state.searchObjects[element.dataset.searchKind].expanded = element.open;
  });
  const related = renderSearchObjects();
  const searchSummary = state.query ? mailSearchSummary() : '';
  $('#messages').innerHTML = searchSummary + related + (related ? tr('<h3 class="search-mail-heading">Письма</h3>') : '') + (mailThreadRows(items).map(({ message: m, group, expanded, member }, i) => {
    const key = dayKey(m.date), label = key === dayKey(new Date()) ? tr('Сегодня') : dateFormat(m.date, { day: 'numeric', month: 'long' });
    const heading = !member && key !== previousDay ? `<div class="day-label">${esc(label)}</div>` : '';
    if (!member) previousDay = key;
    const thread = group ? `<button type="button" class="mail-thread-toggle" data-action="mail-thread" data-id="${esc(m.conversationId)}" aria-expanded="${expanded}">${icon('chevron')}${tr('Беседа')} · ${group.length}${group.some(item => !item.read) ? ' <i class="live-dot"></i>' : ''}</button>` : '';

    return `${heading}${thread}<div class="message-row ${member ? 'mail-thread-member' : ''} ${!m.read ? 'unread' : ''} ${state.selected?.id === m.id ? 'selected' : ''}" data-id="${esc(m.id)}"><input class="mail-select" type="checkbox" data-mail-select="${esc(m.id)}" ${mailSelection.size ? '' : 'hidden'} aria-label="${tr("Выбрать письмо:")} ${esc(m.subject)}" ${mailSelection.has(m.id) ? 'checked' : ''} ${mailBatchBusy ? 'disabled' : ''}><button draggable="false" class="message-open" title="${tr('Открыть соседнее письмо · ↑/↓')}" data-action="message" data-id="${esc(m.id)}" aria-label="${esc(`${m.read ? tr('Прочитано') : tr('Непрочитано')}. ${m.from.name || m.from.email}: ${m.subject}`)}">${!m.read ? '<i class="unread-dot"></i>' : ''}${avatar(m.from.name || m.from.email, i, m.from.email)}<div class="message-copy"><div class="row-top"><span class="sender">${esc(m.from.name || m.from.email || tr('Неизвестный отправитель'))}</span><time class="date">${esc(time(m.date))}</time></div><div class="subject">${esc(m.subject)}</div><div class="preview">${esc(m.preview || m.text || '')}</div>${m.hasAttachments || m.meeting ? `<div class="message-meta">${m.hasAttachments ? icon('clip') : ''}${m.meeting ? tr('<span class="tag">Приглашение</span>') : ''}</div>` : ''}</div></button><div class="message-quick-actions"><button class="icon-button ${m.flagged ? 'starred' : ''}" data-action="mail-star" data-id="${esc(m.id)}" aria-label="${m.flagged ? tr('Убрать из избранного') : tr('В избранное')}" title="${m.flagged ? tr('Убрать из избранного') : tr('В избранное')}" aria-pressed="${Boolean(m.flagged)}">${icon('star')}</button><button class="icon-button ${m.importance === 'High' ? 'important' : ''}" data-action="mail-important" data-id="${esc(m.id)}" aria-label="${m.importance === 'High' ? tr('Обычная важность') : tr('Пометить важным')}" title="${m.importance === 'High' ? tr('Обычная важность') : tr('Пометить важным')}" aria-pressed="${m.importance === 'High'}">${icon('important')}</button></div></div>`;
  }).join('') || `<div class="empty"><p>${state.filter === 'unread' ? tr('Непрочитанных писем нет') : state.filter === 'flagged' ? tr('Избранных писем нет') : state.query ? tr('Совпадений нет') : tr('Здесь пока нет писем')}</p></div>`);
  restoreFocus();
  renderMailBatchToolbar();
  const list = $('#messages');
  if (state.more) list.insertAdjacentHTML('beforeend', pageEnd('mail'));
  mountMailPaging(list);
}
function mountMailPaging(list) {
  const generation = state.generation;
  watchPageEnds($('#workspace'), list, kind => {
    if (generation !== state.generation || state.mailLoading || connectionState.status === 'auth-required') return;
    void (kind === 'mail' ? appendViewPage() : moreSearchObjects(kind));
  });
}
function applyMessageRead(message, read, folderKey) {
  if (typeof invalidateDaySummary === 'function') invalidateDaySummary();
  const summary = state.messages.find(item => item.id === message.id);
  const before = summary?.read ?? message.read;
  message.read = read;
  if (before !== read && summary && state.filter === 'unread') state.offset = Math.max(0, state.offset + (read ? -1 : 1));
  if (summary) Object.assign(summary, { read, changeKey: message.changeKey });
  if (state.selected?.id === message.id) Object.assign(state.selected, { read, changeKey: message.changeKey });
  if (state.demo) { const demo = window.asterDemo.messages.find(item => item.id === message.id); if (demo) demo.read = read; }
  if (before !== read && !state.demo) {
    const folder = state.folders.find(folder => message.parentId ? folder.id === message.parentId : folder.id === folderKey || folder.wellKnown === folderKey);
    if (folder) folder.unread = Math.max(0, (folder.unread || 0) + (read ? -1 : 1));
  }
}
async function markMessageRead(message, folderKey) {
  if (readingMessages.has(message.id)) return readingMessages.get(message.id);
  if (folderKey === 'drafts') return;
  if (message.read) { applyMessageRead(message, true, folderKey); return; }
  const pending = (async () => {
    if (!state.demo) {
      const updated = await api('change', { ref: ref(message), field: 'IsRead', value: true });
      message.changeKey = updated.changeKey || message.changeKey;
    }
    applyMessageRead(message, true, folderKey);
  })();
  readingMessages.set(message.id, pending);
  try { await pending; } finally { readingMessages.delete(message.id); }
}
function readerNotice(content) {
  return `<div class="reader-toolbar reader-notice-toolbar"><button class="secondary back-to-list" data-action="back-to-list">${icon('reply')}${tr('К письмам')}</button></div>${content}`;
}
function setReaderMarkup(markup, focusBack = false) {
  const reader = $('#reader');
  const restoreBack = reader.contains(document.activeElement) && document.activeElement.matches('.back-to-list');
  reader.innerHTML = markup;
  if (restoreBack || focusBack && !$('.mail-list').getClientRects().length) {
    reader.querySelector('.back-to-list')?.focus({ preventScroll: true });
  }
}
function returnToMailList() {
  closeMailAttachmentPreview();
  const id = state.selected?.id;
  ++messageOpenSequence; state.selected = null; state.recoverMessage = null; state.dayOverviewOpen = false;
  clearError(); renderMail();
  $('#status').textContent = tr('Письма');
  if (id) {
    const opener = [...document.querySelectorAll('#messages .message-open')].find(button => button.dataset.id === id);
    (opener || $('.list-filters [aria-pressed="true"]'))?.focus();
  }
}
async function openMessage(id, generation = state.generation, { markRead = true, focusBack = false, fromConversation } = {}) {
  const summary = state.messages.find(m => m.id === id) || fromConversation;
  if (!summary) return;
  state.dayOverviewOpen = false;
  closeMailAttachmentPreview();
  const sequence = ++messageOpenSequence, folderKey = state.query || fromConversation && !state.messages.some(message => message.id === id) ? null : state.folder;
  state.selected = summary;
  if (summary.conversationId && mailThreadsEnabled()) {
    const first = filteredMessages().find(message => message.conversationId === summary.conversationId);
    if (first && first !== summary) expandedMailThreads.add(summary.conversationId);
  }
  document.body.classList.add('reader-open'); renderMessages();
  setReaderMarkup(readerNotice(window.asterLoading.markup('reader', tr('Открываем письмо…'))), focusBack);
  try {
    const detail = state.demo ? structuredClone(summary) : await api('message', ref(summary));
    if (generation !== state.generation || sequence !== messageOpenSequence) return;
    state.recoverMessage = null;
    const selected = { ...summary, ...detail };
    state.selected = selected;
    const marking = !markRead || isDraftMessage(selected) ? Promise.resolve() : markMessageRead(selected, folderKey);
    renderReader();
    try { await marking; }
    catch (error) { showError(Object.assign(new Error(`${tr("Письмо открыто, но не удалось отметить его прочитанным:")} ${errorText(error)}`), { connectionError: error.connectionError === true, userFacing: true })); }
    if (generation !== state.generation || sequence !== messageOpenSequence) return;
    renderMessages(); renderSidebar(); renderReader();
    await loadReaderMeeting(selected, () => state.selected === selected && generation === state.generation && sequence === messageOpenSequence);
  } catch (error) {
    if (generation !== state.generation || sequence !== messageOpenSequence) return;
    showError(error);
    if (error.connectionError) { state.recoverMessage = { id, generation, ...(fromConversation ? { fromConversation } : {}) }; setReaderMarkup(readerNotice(`<div class="loading">${tr("Ожидаем соединения с OWA…")}</div>`)); return; }
    setReaderMarkup(readerNotice(`<div class="empty-state"><h2>${tr("Не удалось открыть письмо")}</h2><p>${esc(errorText(error))}</p><button class="secondary" data-action="retry-message" data-id="${esc(id)}">${tr("Повторить загрузку")}</button></div>`));
  }
}
async function loadReaderMeeting(selected, current, paint = renderReader) {
  if (selected.meetingResponse || selected.meetingProposal) return loadMeetingProposal(selected, current, paint);
  if (!selected.meeting || selected.meeting.cancelled) return;
  if (selected.meeting.id) {
    let meeting;
    try {
      meeting = state.demo ? window.asterDemo.events.find(e => e.id === selected.meeting.id)
        : await api(state.account?.useEws === true ? 'event' : 'eventDetails', ref(selected.meeting));
    } catch { /* The invitation can still display a previously verified response. */ }
    if (!current()) return;
    const cached = state.events.find(event => event.id === selected.meeting.id);
    const response = invitationResponse(meeting?.response, selected.meeting.response, cached?.response);
    const invitationUpdated = meeting ? selected.meeting.start !== meeting.start || selected.meeting.end !== meeting.end : selected.meeting.invitationUpdated;
    Object.assign(selected.meeting, { ...meeting, response, statusError: !response && !meeting?.isOrganizer, invitationUpdated });
  }
  if (!current()) return;
  paint();
  if (!canCheckInvitationConflicts(selected.meeting)) return;
  const result = await loadMeetingConflicts(selected.meeting);
  if (current()) { selected.meeting.conflicts = result; paint(); }
}
function isDraftMessage(message) {
  return message?.isDraft === true || message?.folder === 'drafts' || state.folder === 'drafts' && !state.query || state.folders.some(folder => folder.wellKnown === 'drafts' && (folder.id === message?.parentId || !state.query && folder.id === state.folder));
}
function rsvpButtons(id, changeKey, cancelled = false, response, isOrganizer = false, statusError = '') {
  if (cancelled) return tr('<p class="form-note" role="status">Встреча отменена организатором. Ответ не требуется.</p>');
  if (statusError) return `<p class="form-note" role="status">${tr("Не удалось загрузить ваш ответ. Обновите письмо.")}</p>`;
  if (response === undefined && !isOrganizer) return tr('<p class="form-note" role="status">Проверяем ваш ответ в календаре Exchange…</p>');
  const status = window.asterEvents.responseState({ response, isOrganizer });
  if (status === 'organizer') return tr('<p class="form-note">Вы организатор встречи.</p>');
  const current = { accepted: 'AcceptItem', tentative: 'TentativelyAcceptItem', declined: 'DeclineItem' }[status];
  const actions = [
    ['AcceptItem', tr('Принять и отправить ответ')],
    ['AcceptItem', tr('Принять без отправки ответа'), false],
    ['TentativelyAcceptItem', tr('Под вопросом')],
    ['DeclineItem', tr('Отклонить')],
  ];
  const buttons = actions.map(([value, name, sendResponse = true]) => {
    const selected = value === current, marked = selected && value !== 'AcceptItem';
    return `<button class="secondary" data-action="rsvp" data-response="${value}"${sendResponse ? '' : ' data-send-response="false"'} data-id="${esc(id)}" data-key="${esc(changeKey || '')}"${selected ? ' disabled' : ''}${marked ? ' aria-current="true"' : ''}>${name}${marked ? ' ✓' : ''}</button>`;
  }).join('');
  return `<div class="rsvp ${current ? 'rsvp-answered' : ''}">${current ? `<span class="rsvp-status">${esc(responseName(response))}</span><details class="rsvp-change"><summary>${tr("Изменить ответ")}</summary><div class="rsvp-menu">${buttons}</div></details>` : buttons}</div>`;
}

let demoImageData;
async function demoContentImages(html) {
  const images = {}, doc = new DOMParser().parseFromString(html || '', 'text/html');
  doc.querySelectorAll('img').forEach(img => { const src = img.getAttribute('src'); if (src?.startsWith('data:image/')) images[src] = src; });
  if (doc.querySelector('img[src="cid:demo-logo"]')) {
    demoImageData ||= new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height; canvas.getContext('2d').drawImage(img, 0, 0); resolve(canvas.toDataURL('image/png')); };
      img.onerror = () => reject(new Error(tr('Демоизображение недоступно'))); img.src = '../assets/icon.png';
    });
    images['cid:demo-logo'] = await demoImageData;
  }
  return { images, errors: {} };
}
function renderReader() {
  const m = state.selected;
  if (!m || state.view !== 'mail' || !$('#reader')) return;
  closeMailAttachmentPreview();
  setReaderMarkup(`<div class="reader-toolbar"><span class="privacy-note" role="img" aria-label="${tr("Картинки: встроенные и внешние · активное содержимое отключено")}" title="${tr("Картинки: встроенные и внешние · активное содержимое отключено")}">${icon('shield')}</span><button class="icon-button back-to-list" data-action="back-to-list" title="${tr("К письмам")}" aria-label="${tr("К письмам")}">${icon('reply')}</button><button type="button" class="icon-button" data-mail-find aria-label="${tr("Найти в письме")}" title="${tr("Найти в письме · Cmd/Ctrl+F")}">${icon('search')}</button>${m.conversationId && !isDraftMessage(m) && mailThreadsEnabled() ? `<button type="button" class="icon-button" data-action="mail-conversation" title="${tr('Вся беседа')}" aria-label="${tr('Вся беседа')}">${icon('mail')}</button>` : ''}<details class="reader-more-actions" open><summary aria-label="${tr('Дополнительные действия')}" title="${tr('Дополнительные действия')}">⋯</summary><div class="reader-mail-actions"><button class="icon-button" data-mail-move aria-label="${tr("Переместить в папку")}" title="${tr("Переместить в папку")}">${icon('folder')}</button><button class="icon-button" data-action="archive" title="${tr("В архив")}" aria-label="${tr("В архив")}">${icon('archive')}</button><button class="icon-button" data-action="delete" title="${tr("В корзину")}" aria-label="${tr("В корзину")}">${icon('trash')}</button><span class="toolbar-divider"></span><button class="icon-button ${m.flagged ? 'starred' : ''}" data-action="flag" title="${m.flagged ? tr('Убрать из избранного') : tr('В избранное')}" aria-label="${m.flagged ? tr('Убрать из избранного') : tr('В избранное')}">${icon('star')}</button><button class="icon-button ${m.importance === 'High' ? 'important' : ''}" data-action="important" title="${m.importance === 'High' ? tr('Обычная важность') : tr('Пометить важным')}" aria-label="${m.importance === 'High' ? tr('Обычная важность') : tr('Пометить важным')}">${icon('important')}</button>${!isDraftMessage(m) ? `<button type="button" class="icon-button" data-action="return-later" title="${tr("Пометить непрочитанным и закрыть письмо")}" aria-label="${tr("Пометить непрочитанным и закрыть письмо")}">${icon('mail')}</button><button type="button" class="icon-button" data-action="mail-to-meeting" title="${tr("Создать встречу из письма")}" aria-label="${tr("Создать встречу из письма")}">${icon('calendar')}</button>` : ''}${isSentMessage(m) ? `<button type="button" class="icon-button" data-action="wait-for-reply" title="${tr('Жду ответа')}" aria-label="${tr('Жду ответа')}${state.waitingRepliesCount ? ` · ${state.waitingRepliesCount}` : ''}">${icon('clock')}</button>` : ''}${!isDraftMessage(m) ? `<button type="button" class="icon-button" data-action="mail-reminder" title="${tr('Напомнить позже')}" aria-label="${tr('Напомнить позже')}">${icon('bell')}</button>` : ''}</div></details><div class="reader-replies" aria-label="${tr("Действия с письмом")}">${isDraftMessage(m) ? `<button class="icon-button" data-action="edit-draft" title="${tr("Продолжить черновик")}" aria-label="${tr("Продолжить черновик")}">${icon('file')}</button>` : `<button class="icon-button" data-action="reply" title="${tr("Ответить")}" aria-label="${tr("Ответить")}">${icon('reply')}</button><button class="icon-button" data-action="reply-all" title="${tr("Ответить всем")}" aria-label="${tr("Ответить всем")}">${icon('reply-all')}</button><button class="icon-button" data-action="forward" title="${tr("Переслать")}" aria-label="${tr("Переслать")}">${icon('send')}</button>`}</div><span class="reader-position">${state.messages.some(item => item.id === m.id) ? `${state.messages.findIndex(item => item.id === m.id) + 1} ${tr("из")} ${state.messages.length}` : tr('Беседа')}</span></div><div class="reader-scroll"><div class="reader-content">${m.meeting ? `<div class="eyebrow">${icon('calendar')}${tr("Приглашение на встречу")}</div>` : ''}<h2>${esc(m.subject)}</h2><div class="sender-detail">${avatar(m.from.name || m.from.email, 0, m.from.email)}<div><strong><button type="button" class="sender-person" data-action="open-mail-person" data-group="from" aria-label="${tr("Открыть контакт:")} ${esc(m.from.name || m.from.email)}">${esc(m.from.name || m.from.email)}</button></strong><small>${esc(m.from.email)}</small></div><time class="date">${esc(dateFormat(m.date, { day: 'numeric', month: 'long' }))}<br>${esc(time(m.date))}</time></div>${mailRecipientDetails(m)}${m.meeting ? `<div class="meeting-banner"><strong>${esc(m.meeting.location || tr('Встреча'))}</strong><p>${Number.isFinite(Date.parse(m.meeting.start)) && Number.isFinite(Date.parse(m.meeting.end)) ? `${esc(dateFormat(m.meeting.start, { day: 'numeric', month: 'long' }))} · ${esc(time(m.meeting.start))}–${esc(time(m.meeting.end))}` : tr('Время встречи недоступно')}</p>${canCheckInvitationConflicts(m.meeting) ? meetingConflictMarkup(m.meeting.conflicts, m.meeting) : ''}${m.meeting.invitationUpdated ? `<p class="form-note">${tr("Приглашение обновлено. Показано актуальное время.")}</p>` : ''}${m.meeting.id ? rsvpButtons(m.meeting.id, m.meeting.changeKey, m.meeting.cancelled, m.meeting.response, m.meeting.isOrganizer, m.meeting.statusError) : ''}</div>` : ''}${meetingProposalMarkup(m)}${mailAttachments(m)}<div id="message-body"></div></div></div>`);
  applyReaderDensity();
  if (m.html) {
    window.asterRichContent.render($('#message-body'), m.html, {
      dark: state.theme === 'dark', title: tr('Содержимое письма'),
      allowRemoteImages: state.demo ? undefined : false,
      loadImages: allowRemote => state.demo ? (m.contentImages ||= demoContentImages(m.html)) : api('contentImages', { ref: ref(m), kind: 'message', allowRemote }),
      openLink: url => window.aster ? api('openLink', { url }).catch(showError) : toast(`${tr("Демо: ссылка")} ${url}`),
    });
  } else $('#message-body').innerHTML = `<div class="plain-body">${esc(m.text || m.preview || tr('Нет текстового содержимого'))}</div>`;
  window.asterMailFind.mount($('#reader'), `${state.account?.sessionId || 'demo'}:${m.id}`);
}
function calendarEvents(events, day) {
  const next = addDays(day, 1);
  return events.filter(e => new Date(e.start) < next && new Date(e.end) > day).sort((a, b) => a.start.localeCompare(b.start));
}
function quarterMarkup(start, events) {
  return `<div class="quarter">${Array.from({ length: 3 }, (_, month) => {
    const first = T.add(start, { months: month }, timeZone);
    const offset = (civil(first).getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(civil(first).getUTCFullYear(), civil(first).getUTCMonth() + 1, 0)).getUTCDate();
    return `<section class="quarter-month"><h2>${esc(dateFormat(first, { month: 'long' }))}</h2><div class="month-grid">${[tr('Пн'), tr('Вт'), tr('Ср'), tr('Чт'), tr('Пт'), tr('Сб'), tr('Вс')].map(d => `<span class="weekday">${d}</span>`).join('')}${'<span></span>'.repeat(offset)}${Array.from({ length: count }, (_, i) => {
      const day = addDays(first, i);
      const daily = calendarEvents(events, day);
      const date = dayKey(day);
      return `<button class="month-day ${dayKey(day) === dayKey(new Date()) ? 'is-today' : ''} ${daily.length ? 'has-events' : ''}" data-action="calendar-day" data-date="${date}" aria-label="${esc(dateFormat(day, { day: 'numeric', month: 'long' }))}${tr(", встреч:")} ${daily.length}" title="${esc(daily.map(e => e.title).join(' · ') || tr('Нет встреч'))}"><span>${i + 1}</span><small>${daily.length || ''}</small></button>`;
    }).join('')}</div></section>`;
  }).join('')}</div>`;
}
function renderCalendar() {
  const previousScroll = document.querySelector('.timeline-scroll')?.scrollTop;
  const mode = calendarMode(); renderedCalendarMode = mode;
  const { start, end } = calendarRange();
  const events = state.events.filter(e => !state.query || `${e.title} ${e.location} ${e.preview}`.toLowerCase().includes(state.query.toLowerCase()));
  const title = mode === 'day' ? dateFormat(start, { day: 'numeric', month: 'long', year: 'numeric' }) : mode === 'quarter' ? `${Math.floor(civil(start).getUTCMonth() / 3) + 1}${tr("-й квартал ·")} ${civil(start).getUTCFullYear()}` : dateFormat(start, { month: 'long', year: 'numeric' });
  const period = mode === 'day' ? tr('день') : mode === 'quarter' ? tr('квартал') : tr('неделю');
  const grid = mode === 'quarter' ? quarterMarkup(start, events) : timelineMarkup(start, mode, events);
  $('#workspace').innerHTML = `<div class="calendar-view"><header class="calendar-heading"><h1>${esc(title)}</h1><div class="calendar-toolbar"><select id="calendar-mode" aria-label="${tr("Вид календаря")}">${[['auto', `${tr("Авто ·")} ${window.asterCalendar.mode('auto', $('#workspace').clientWidth) === 'day' ? tr('день') : tr('неделя')}`], ['day', tr('День')], ['week', tr('Неделя')], ['quarter', tr('Квартал')]].map(([value, label]) => `<option value="${value}" ${calendarPreference === value ? 'selected' : ''}>${label}</option>`).join('')}</select><button class="secondary" data-action="today">${tr("Сегодня")}</button><div class="calendar-arrows"><button class="icon-button flip" data-action="calendar-prev" aria-label="${mode === 'week' ? tr('Предыдущая неделя') : `${tr("Предыдущий")} ${period}`}">${icon('chevron')}</button><button class="icon-button" data-action="calendar-next" aria-label="${mode === 'week' ? tr('Следующая неделя') : `${tr("Следующий")} ${period}`}">${icon('chevron')}</button></div></div></header>${grid}<div class="calendar-legend" aria-label="${tr("Цвета встреч")}"><span class="pending">${tr("Без ответа / под вопросом")}</span><span class="accepted">${tr("Принято")}</span><span class="organized">${tr("Вы организатор")}</span><span class="declined">${tr("Отклонено")}</span></div><div class="calendar-caption"><span>${icon('clock')} ${esc(T.zone(timeZone))}</span><span>${events.length} ${tr("встреч за")} ${period}</span><span>${esc(dateFormat(start, { day: 'numeric', month: 'short' }))} — ${esc(dateFormat(new Date(end - 1), { day: 'numeric', month: 'short' }))}</span></div></div>`;
  restoreCalendarScroll(start, mode, previousScroll);
  renderModuleContributions();
}
function colleaguesKey() { return `aster-colleagues:${state.demo ? 'demo' : `${state.account?.server || ''}|${state.account?.username || ''}`}`; }
// Colleague tags are user-authored labels (role, team, city) kept in the encrypted local profile.
const colleagueTagLimit = 12, colleagueTagLength = 40;
function normalizeColleagueTags(value) {
  const list = (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;\n]/) : []).map(tag => typeof tag === 'string' ? tag.trim().replace(/\s+/g, ' ') : '').filter(Boolean);
  const seen = new Set(), tags = [];
  for (const tag of list) {
    const key = tag.toLocaleLowerCase('ru');
    if (seen.has(key)) continue;
    seen.add(key); tags.push(tag.slice(0, colleagueTagLength));
    if (tags.length >= colleagueTagLimit) break;
  }
  return tags;
}
function colleagueTags(list) {
  const tags = new Map((Array.isArray(list) ? list : []).map(c => [c.email.toLowerCase(), normalizeColleagueTags(c.tags)]));
  return c => tags.get(c.email.toLowerCase()) || [];
}
function colleagues() {
  try {
    const saved = JSON.parse(localPreferences.getItem(colleaguesKey()) || 'null');
    if (!Array.isArray(saved)) return state.demo ? window.asterDemo.contacts.slice(0, 4).map(c => ({ ...c, tags: normalizeColleagueTags(c.tags) })) : [];
    return saved.filter(c => c && typeof c.email === 'string' && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(c.email)).slice(0, 50).map(c => ({ ...c, tags: normalizeColleagueTags(c.tags) }));
  }
  catch { return []; }
}
let colleagueData = [], colleagueScope = '', colleagueUpdated = null, colleagueError = '', colleagueRequest = 0;
let directoryResults = [], directoryRequest = 0;
async function saveColleagues(list, teams = new Map(colleagues().map(c => [c.email.toLowerCase(), c.team])), tags = colleagueTags(colleagues())) {
  const key = colleaguesKey(), values = localValues, previous = values[key];
  const next = JSON.stringify(list.map(({ name, email, company, tags: personTags }) => {
    const value = personTags === undefined ? tags({ email }) : normalizeColleagueTags(personTags);
    return { name, email, company: company || '', team: teams.get(email.toLowerCase()) || undefined, tags: value.length ? value : undefined };
  }));
  localPreferences.setItem(key, next);
  try { await localSave; }
  catch (error) {
    if (localValues === values && values[key] === next) {
      if (previous === undefined) delete values[key];
      else values[key] = previous;
    }
    throw error;
  }
}
async function fetchAvailability(emails, start, end) {
  if (!state.demo) return api('availability', { emails: emails.join(','), start: start.toISOString(), end: end.toISOString() });
  return emails.map((email, i) => {
    if (email.toLowerCase() === 'you@example.com') {
      const blocks = window.asterDemo.events.filter(event => !event.cancelled && !['Decline', 'Declined'].includes(event.response) && Date.parse(event.start) < +end && Date.parse(event.end) > +start).map(event => {
        let type = event.showAs || 'Busy';
        if (type === 'WorkingElsewhere') type = 'Free';
        if (event.showAsKnown === false || !['Free', 'Tentative', 'Busy', 'OOF'].includes(type)) type = 'NoData';
        return { start: event.start, end: event.end, type };
      });
      return { email, start: start.toISOString(), end: end.toISOString(), blocks };
    }
    const busy = new Date(start); busy.setHours(11 + i, 0, 0, 0);
    const finish = new Date(+busy + 3600000);
    const now = Date.now();
    return { email, start: start.toISOString(), end: end.toISOString(), blocks: [{ start: busy.toISOString(), end: finish.toISOString(), type: i === 2 ? 'Tentative' : 'Busy' }, ...(i === 1 ? [{ start: new Date(now - 15 * 60000).toISOString(), end: new Date(now + 45 * 60000).toISOString(), type: 'Busy' }] : [])] };
  });
}
function availabilityLabel(person, at = Date.now()) {
  const status = window.asterAvailability.status(person, at);
  if (status.kind === 'unknown') return { ...status, text: tr('Нет данных') };
  const until = dateFormat(status.until, { ...(dayKey(status.until) !== dayKey(new Date(at)) ? { day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
  const remaining = Math.max(1, Math.ceil((Date.parse(status.until) - at) / 60000));
  const duration = remaining < 60 ? `${remaining} ${tr("мин")}` : `${Math.floor(remaining / 60)} ${tr("ч")}${remaining % 60 ? ` ${remaining % 60} ${tr("мин")}` : ''}`;
  const name = status.type === 'OOF' ? tr('Нет на месте') : status.type === 'Tentative' ? tr('Под вопросом') : tr('Занят');
  return { ...status, text: status.kind === 'free' ? `${status.horizon ? tr('Свободен · проверено до') : tr('Свободен до')} ${until}` : `${name} ${tr("до")} ${until} ${tr("· ещё")} ${duration}` };
}
function renderColleagues() {
  if (state.view !== 'contacts' || !$('#colleagues-list') || !$('#colleagues-count') || !$('#colleagues-updated')) return;
  const list = colleagues();
  if (colleagueScope !== colleaguesKey()) { colleagueData = []; colleagueUpdated = null; colleagueError = ''; }
  const rows = list.map(c => { const p = colleagueData.find(p => p.email.toLowerCase() === c.email.toLowerCase()); return { ...c, status: availabilityLabel(p) }; });
  $('#colleagues-count').textContent = `${rows.filter(c => c.status.kind === 'free').length} ${tr("из")} ${list.length} ${tr("свободны")}`;
  const restoreFocus = preserveListFocus($('#colleagues-list'));
  const rowHTML = c => `<div class="colleague-row"><button type="button" class="colleague-open" data-action="open-colleague" data-email="${esc(c.email)}">${avatar(c.name, 0, c.email)}<span class="colleague-name"><strong>${esc(c.name)}</strong><small>${esc(c.email)}</small>${c.tags.length ? `<span class="colleague-tags">${c.tags.map(tag => `<span class="colleague-tag">${esc(tag)}</span>`).join('')}</span>` : ''}</span></button><span class="availability ${c.status.kind}" title="${esc(c.status.text)}"><i></i>${esc(c.status.text)}</span><button class="icon-button" data-action="edit-colleague-tags" data-email="${esc(c.email)}" aria-label="${tr("Изменить теги:")} ${esc(c.name)}" title="${tr("Изменить теги")}">${icon('tag')}</button><button class="icon-button" data-action="plan-colleague" data-email="${esc(c.email)}" aria-label="${tr("Запланировать встречу:")} ${esc(c.name)}" title="${tr("Запланировать встречу")}">${icon('calendar')}</button><button class="icon-button" data-action="remove-colleague" data-email="${esc(c.email)}" aria-label="${tr("Убрать:")} ${esc(c.name)}" title="${tr("Убрать из коллег")}">${icon('close')}</button></div>`;
  $('#colleagues-list').innerHTML = colleagueTeamsHTML(rows, rowHTML) || tr('<p class="form-note">Добавьте людей из общего каталога Exchange кнопкой «+».</p>');
  const createTeam = $('[data-action="new-colleague-team"]');
  if (createTeam) createTeam.disabled = !list.length;
  restoreFocus();
  $('#colleagues-updated').textContent = colleagueError ? `${tr("Не удалось обновить:")} ${colleagueError}` : `${state.demo ? tr('Вымышленные статусы · ') : ''}${colleagueUpdated ? `${tr("Обновлено")} ${time(colleagueUpdated)} ${tr("· проверка раз в минуту")}` : list.length ? tr('Проверяем занятость…') : tr('Избранные коллеги хранятся на этом компьютере.')}`;
}
async function refreshColleagues() {
  const scope = colleaguesKey(), list = colleagues(), request = ++colleagueRequest;
  colleagueScope = scope; colleagueData = []; colleagueError = ''; renderColleagues();
  if (!list.length) return;
  const start = new Date(Math.floor(Date.now() / 900000) * 900000), end = new Date(+start + 3 * 86400000);
  try {
    const result = await fetchAvailability(list.map(c => c.email), start, end);
    if (request !== colleagueRequest || scope !== colleaguesKey()) return;
    colleagueData = result; colleagueUpdated = new Date();
  } catch (error) { if (request !== colleagueRequest || scope !== colleaguesKey()) return; colleagueData = []; colleagueError = errorText(error); }
  renderColleagues();
}
function directoryModal() {
  if (!ready()) return connectModal();
  modal(tr('Добавить коллег'), tr('Найдите человека в общем каталоге Exchange и закрепите его в списке.'), `<form id="directory-form"><label class="field"><span>${tr("Имя или email")}</span><input name="query" required minlength="2" autocomplete="off" placeholder="${tr("Начните с имени коллеги")}"></label><button class="primary" type="submit">${icon('search')}${tr("Найти в Exchange")}</button>${formError()}</form><div id="directory-results" class="directory-results"></div>`);
}
async function searchDirectory(form) {
  const request = ++directoryRequest, query = form.elements.query.value.trim();
  await submitForm(form, async () => {
    const result = state.demo ? { items: window.asterDemo.directory.filter(c => `${c.name} ${c.email}`.toLowerCase().includes(query.toLowerCase())) } : await api('contacts', { query });
    if (request !== directoryRequest || !$('#directory-results')) return;
    directoryResults = result.items.filter(c => c.email);
    $('#directory-results').innerHTML = directoryResults.map((c, i) => `<div class="directory-row">${avatar(c.name, 0, c.email)}<div><strong>${esc(c.name)}</strong><small>${esc(c.email)}</small></div><button class="secondary" data-action="add-colleague" data-index="${i}" ${colleagues().some(p => p.email.toLowerCase() === c.email.toLowerCase()) ? 'disabled' : ''}>${icon('plus')}${tr("Добавить")}</button></div>`).join('') || tr('<p class="form-note">По этому запросу людей с почтовым адресом не найдено.</p>');
  });
}
function plannerFingerprint(form) { return ['start', 'end', 'attendees'].map(name => form.elements[name].value).join('|'); }
async function runPlanner(button) {
  const form = $('#event-form'); if (!form) return;
  const box = $('#planner-results'), fingerprint = plannerFingerprint(form);
  const account = state.account, demo = state.demo, generation = state.generation;
  const current = () => state.account === account && state.demo === demo && state.generation === generation;
  let start, end;
  box.innerHTML = tr('<p class="form-note">Проверяем календарь участников…</p>'); button.disabled = true;
  try {
    start = T.fromWall(form.elements.start.value, timeZone); end = T.fromWall(form.elements.end.value, timeZone);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start || end - start > 86400000) throw new Error(tr('Укажите начало и окончание встречи в пределах суток.'));
    const emails = form.elements.attendees.value.split(/[,;\n]/).map(s => s.trim().toLowerCase()).filter(Boolean);
    const own = state.demo ? 'you@example.com' : (await api('identity')).email;
    if (!current() || !box.isConnected || plannerFingerprint(form) !== fingerprint) return;
    if (/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(own || '')) emails.push(own.toLowerCase());
    const unique = [...new Set(emails)];

    const from = window.asterCalendar.range(start, 'day', timeZone).start;
    const to = window.asterCalendar.range(end, 'day', timeZone).end;
    const people = unique.length ? await fetchAvailability(unique, from, to) : [];
    if (!unique.includes(own?.toLowerCase())) {
      people.push({ email: '__self__', start: from.toISOString(), end: to.toISOString(), blocks: [], error: tr('Нет полных данных занятости') });
    }
    if (!current() || !box.isConnected || !$('#event-form') || $('#event-form') !== form || plannerFingerprint(form) !== fingerprint) return;
    const duration = Math.ceil((end - start) / 60000);
    const free = window.asterAvailability.available(people, start, end);
    const suggestions = window.asterAvailability.suggestions(people, start, duration, Date.now(), timeZone);
    const unknown = people.some(p => window.asterAvailability.status(p, +start).kind === 'unknown');
    box.innerHTML = `<div class="planner-verdict ${free ? 'free' : 'busy'}">${free ? tr('Выбранное время свободно у всех проверенных участников') : unknown ? tr('Есть недоступные данные или пересечения — свободное время не подтверждено') : tr('Выбранное время пересекается с занятостью участников')}</div><div class="planner-people">${people.map(p => { const status = availabilityLabel(p, +start); return `<div><strong>${esc(colleagues().find(c => c.email.toLowerCase() === p.email.toLowerCase())?.name || (['__self__', own?.toLowerCase()].includes(p.email) ? tr('Вы') : p.email))}</strong><span class="availability ${status.kind}"><i></i>${esc(status.text)}</span></div>`; }).join('')}</div><h4>${tr("Общее свободное время ·")} ${esc(dateFormat(start, { day: 'numeric', month: 'long' }))}</h4><div class="planner-slots">${suggestions.map(slot => `<button type="button" class="secondary" data-action="planner-slot" data-start="${slot}" data-duration="${duration}">${esc(time(slot))}–${esc(time(new Date(Date.parse(slot) + duration * 60000)))}</button>`).join('') || tr('<p class="form-note">Общих интервалов с 09:00 до 18:00 не найдено. Выберите другой день или проверьте доступ к календарям.</p>')}</div><p class="form-note">${state.demo ? tr('Деморежим: занятость вымышлена. ') : ''}${tr("Проверка с шагом 15 минут, с учётом всей длительности встречи. Ваш календарь включён. Перед отправкой можно проверить время повторно.")}</p>`;
  } catch (error) { if (current() && box.isConnected && plannerFingerprint(form) === fingerprint) box.innerHTML = `<p class="form-error">${esc(errorText(error))}</p>`; }
  finally { button.disabled = false; }
}

function contactCards(contacts, offset = 0) {
  return contacts.map((c, i) => `<button class="contact-card" data-action="contact" data-id="${esc(c.id)}">${avatar(c.name, offset + i, c.email)}<strong>${esc(c.name)}</strong><p>${esc(c.company || tr('Контакт Exchange'))}</p><small>${esc(c.email || tr('Email не указан'))}</small></button>`).join('');
}
function mountContactsPaging(list) {
  list.querySelector('[data-page-end]')?.remove();
  if (state.more) list.insertAdjacentHTML('beforeend', pageEnd('contacts-view'));
  const generation = state.generation;
  watchPageEnds($('#workspace'), list, () => {
    if (generation === state.generation) void appendViewPage();
  });
}
function renderContacts() {
  if (state.view !== 'contacts') return;
  $('#workspace').innerHTML = `<div class="contacts-view"><div class="page-header"><div><h1>${state.query ? tr('Люди в Exchange') : tr('Ваши контакты')}</h1><p>${state.query ? `${tr("Результаты для «")}${esc(state.query)}»` : tr('Люди, с которыми вы создаёте важное.')}</p></div><div class="contact-actions"><button class="secondary" data-action="directory">${icon('people')}${tr("Общий каталог")}</button><button class="primary" data-action="new-contact">${icon('plus')}${tr("Новый контакт")}</button></div></div><section class="colleagues-panel"><header><h2>${icon('people')}${tr("Коллеги")}</h2><span id="colleagues-count"></span><button class="secondary" type="button" data-action="new-colleague-team">${icon('plus')}${tr('Новая команда')}</button><button class="icon-button" data-action="refresh-colleagues" aria-label="${tr("Обновить занятость")}" title="${tr("Обновить занятость")}">${icon('refresh')}</button><button class="icon-button" data-action="directory" aria-label="${tr("Добавить коллег")}" title="${tr("Добавить коллег")}">${icon('plus')}</button><button class="icon-button" data-action="toggle-colleagues" aria-label="${tr("Свернуть список коллег")}" aria-expanded="true">${icon('chevron')}</button></header><div id="colleagues-list"></div><p id="colleagues-updated" class="form-note"></p></section><div class="contacts-grid">${contactCards(state.contacts)}</div>${!state.contacts.length ? tr('<p class="form-note">Добавьте личный контакт или найдите коллегу в общем каталоге Exchange.</p>') : ''}</div>`;
  renderColleagues();
  mountContactsPaging($('.contacts-view'));
}
function connectModal({ compatibility = false } = {}) {
  compatibility &&= Boolean(state.account);
  const server = state.account?.server || loginHint?.server || '', protocol = 'https';
  const useEws = (state.account || loginHint)?.useEws === true;
  modal(tr('Подключить Exchange'), tr('Адрес и логин вашего корпоративного OWA.'), `<form id="connect-form"><div class="server-address"><label class="field"><span>${tr("Протокол")}</span><select name="protocol"><option value="https" ${protocol === 'https' ? 'selected' : ''}>HTTPS</option><option value="custom">${tr("Свой · полный URL")}</option></select></label>${field('server', tr('Адрес OWA-сервера'), server.replace(/^https?:\/\//, ''), 'text', true)}</div><p id="protocol-note" class="form-note"></p>${field('username', tr('Логин · name@company.ru или DOMAIN\\login'), state.account?.username || loginHint?.username || '', 'text', true)}${field('password', tr('Пароль'), '', 'password', true)}<label class="checkbox"><input name="remember" type="checkbox">${tr("Запомнить пароль в защищённом системном хранилище")}</label>${compatibility ? `<label class="checkbox"><input name="useEws" type="checkbox" ${useEws ? 'checked' : ''}>${tr('Использовать EWS для совместимости')}</label>` : ''}<p class="form-note">${tr("Поддерживаются формы OWA и NTLM на том же сервере. Если нужен VPN, подключите его до входа.")}</p><p class="form-note">${tr("Адрес, логин и настройки сохраняются зашифрованными. Пароль сохраняется только с этой галочкой; иначе после завершения приложения потребуется ввести его снова.")}${window.aster?.platform === 'darwin' ? ` ${tr('macOS может запросить Keychain для шифрования локального профиля даже без сохранения пароля Exchange.')}` : ''}</p>${formError()}${window.aster && !state.account ? tr('<button type="button" class="secondary" data-action="reset-local-data">Сбросить локальные настройки входа…</button>') : ''}<div class="modal-footer"><button type="button" class="secondary" data-action="demo">${tr("Посмотреть демо")}</button><button class="primary" type="submit">${tr("Подключиться")} ${icon('chevron')}</button></div></form>`);
  if (compatibility) {
    const { server, username, protocol } = $('#connect-form').elements;
    server.readOnly = true;
    username.readOnly = true;
    protocol.disabled = true;
  }
  refreshProtocolNote();
}
function refreshProtocolNote() {
  const form = $('#connect-form'); if (!form) return;
  const protocol = form.elements.protocol.value;
  form.elements.server.placeholder = protocol === 'custom' ? 'https://mail.company.ru:8443/owa/' : 'mail.company.ru';
  $('#protocol-note').textContent = tr('Разрешён только HTTPS с доверенным сертификатом. Можно указать домен, порт и /owa/.');
}

async function compose(mode = 'new', contact = null, snapshot = null, options = {}) {
  if (modalBusy) return;
  const request = ++composeSequence, generation = state.generation, modalVersion = modalSequence;
  if (!ready()) return connectModal();
  let m = snapshot ? snapshot.selected || snapshot.data.draftOriginal : options.message || state.selected;
  const meeting = snapshot?.data.meeting || options.meeting;
  const composeAccount = state.account, composeDemo = state.demo, draftMode = mode === 'draft';
  const current = () => request === composeSequence && generation === state.generation && modalVersion === modalSequence && composeAccount === state.account && composeDemo === state.demo && !modalBusy && (!options.current || options.current());
  if (draftMode) {
    if (!m || !isDraftMessage(m)) throw new Error(tr('Выберите черновик.'));
    m = snapshot ? m : state.demo ? structuredClone(m) : await api('editDraft', { action: 'read', ref: ref(m) });
  }
  if (!current()) return;
  const sent = options.sent === true || state.folder === 'sentitems' || state.folders.some(folder => folder.wellKnown === 'sentitems' && (folder.id === state.folder || folder.id === m?.parentId));
  let source = snapshot?.data.signature || null;
  let signatureNotice = '';
  if (!snapshot && !draftMode && syncSignature) {
    try { source = await getServerSignature(); }
    catch (error) {
      if (!current()) return;
      if (composeAccount?.useEws === true) throw error;
      signatureNotice = tr('Подпись из OWA не загрузилась.');
    }
  }
  const useServer = source && (mode === 'new' ? source.autoAddSignature : source.autoAddSignatureOnReply);
  const signatureText = draftMode || source ? '' : state.signature;
  if (!current()) return;
  if (draftMode && [...(m.to || []), ...(m.cc || []), ...(m.bcc || [])].some(person => !person.email)) throw new Error(tr('Черновик содержит получателя без SMTP-адреса. Откройте его в OWA, чтобы не потерять адресата.'));
  let recipients = draftMode ? { to: m.to.map(person => person.email).join(', '), cc: m.cc.map(person => person.email).join(', '), bcc: (m.bcc || []).map(person => person.email).join(', ') } : { to: contact?.email || '', cc: '', bcc: '' };
  if (options.recipients) recipients = options.recipients;
  else if (!snapshot && mode.startsWith('reply')) {
    const identity = state.demo ? { emails: ['you@example.com'] } : await api('identity');
    if (mode === 'reply-all' && !sent && !identity.emails.length) throw new Error(tr('OWA не вернул ваш почтовый адрес. Для «Ответить всем» подключитесь с основным email вместо DOMAIN\\login.'));
    recipients = window.asterRecipients.reply(m, identity.emails, mode === 'reply-all', sent);
  }
  if (!current()) return;
  if (snapshot) recipients = snapshot.fields;
  const prefix = mode === 'forward' ? 'Fwd: ' : 'Re: ';
  const meetingTitle = meeting && tr({ forward: 'Переслать встречу', 'reply-all': 'Ответить всем участникам', reply: 'Ответить организатору' }[mode]);
  const meetingScopeLabel = meeting && (meeting.scope === 'series' ? tr('весь ряд') : tr('выбранная встреча'));
  const description = meeting
    ? [m.subject, meetingScopeLabel, state.demo && tr('Деморежим: письмо не будет отправлено на сервер.')].filter(Boolean).join(' · ')
    : state.demo ? tr('Деморежим: письмо не будет отправлено на сервер.') : '';
  const transportNote = state.demo ? '' : `<p class="form-note compose-transport-note">${tr("Отправка через корпоративный Exchange по")} ${state.account?.server.startsWith('https:') ? 'HTTPS' : 'HTTP'}.</p>`;
  const meetingNote = meeting && (mode === 'forward'
    ? tr('Exchange перешлёт приглашение с исходной встречей и вложениями. Организатор может запретить пересылку.')
    : tr('Это письмо в обсуждении встречи. Ваш статус участия не изменится.'));
  const hasHistory = !draftMode && mode !== 'new' && m;
  const attachmentNote = [
    tr('Вложения до 20 МБ суммарно.'),
    hasHistory && tr('Предыдущая переписка будет включена в письмо.'),
    mode === 'forward' && tr('При пересылке исходные вложения сохраняются.'),
  ].filter(Boolean).join(' ');
  modal(meetingTitle || (draftMode ? tr('Продолжить черновик') : mode === 'forward' ? tr('Переслать письмо') : mode.startsWith('reply') ? tr('Ответить') : tr('Новое письмо')), description, `<form id="compose-form"><div class="compose-fields">${field('to', tr('Кому · адреса через запятую'), recipients.to)}${field('cc', tr('Копия'), recipients.cc)}${field('bcc', tr('Скрытая копия'), recipients.bcc || '')}${field('subject', tr('Тема'), draftMode ? m.subject : mode === 'new' ? (options.subject || '') : `${prefix}${m.subject.replace(/^(Re|Fwd):\s*/i, '')}`)}${meetingNote ? `<p class="form-note">${meetingNote}</p>` : ''}${meeting?.automaticRecipients ? `<p class="form-note">${tr('Если оставить поля адресатов пустыми, Exchange подставит получателей ответа.')}</p>` : ''}<div class="compose-message-area"><div class="compose-editor-field" id="compose-editor-field"></div>${hasHistory ? `<details class="compose-history"><summary>${tr("Предыдущая переписка ·")} ${esc(m.from?.name || m.from?.email || m.subject)}</summary><button type="button" class="secondary" id="edit-history">${tr("Редактировать")}</button><p class="form-note">${tr("При редактировании сохраняются текст и форматирование; изображения из цитаты не переносятся.")}</p><div id="compose-history-body"></div></details>` : ''}</div>${useServer ? tr('<p class="form-note">Подпись OWA добавится при отправке:</p><div id="compose-signature-preview"></div>') : ''}<label class="attachment-picker">${icon('clip')}<input id="files" type="file" multiple aria-label="${tr("Прикрепить файлы")}"><span>${tr("Или перетащите файлы в окно письма")}</span></label><div id="picked-files" class="picked-files"></div><p class="form-note">${attachmentNote}</p></div><div class="compose-footer">${transportNote}${formError()}<div class="modal-footer">${meeting && !isComposeWindow ? `<button type="button" class="secondary" data-action="meeting-return">${tr('Назад к карточке')}</button>` : ''}<button type="button" class="secondary" data-action="save-draft">${tr("Сохранить черновик")}</button><button class="primary" type="submit">${icon('send')}${tr("Отправить")}</button></div></div></form>`);
  $('#modal').classList.add('compose-dialog');
  if (state.demo) $('#modal .modal-header p')?.classList.add('compose-demo-notice');
  if (signatureNotice) toast(signatureNotice);
  composeData = { kind: draftMode ? 'new' : mode, reference: !draftMode && mode !== 'new' && m ? ref(m) : null, attachments: [], signature: useServer ? source : null, draftReference: draftMode ? ref(m) : null, draftOriginal: draftMode ? m : null };
  if (meeting) composeData.meeting = meeting;
  if (options.message) composeData.sourceMessage = m;
  if (snapshot) composeData = { ...snapshot.data, sourceMessage: snapshot.selected, attachments: snapshot.files.map(file => new File([Uint8Array.from(atob(file.content), c => c.charCodeAt(0))], file.name, { type: file.type })) };

  const autoExpanded = !isComposeWindow && (window.innerHeight < 700 || interfaceScale >= 1.5);
  const expanded = autoExpanded || (!isComposeWindow && localPreferences.getItem('aster-compose-expanded') === 'true');
  $('#modal').classList.toggle('compose-expanded', expanded);
  const expand = document.createElement('button');
  expand.type = 'button'; expand.className = 'secondary'; expand.textContent = tr(expanded ? 'Свернуть окно' : 'Развернуть окно');
  expand.setAttribute('aria-pressed', String(expanded));
  expand.addEventListener('click', () => {
    const next = $('#modal').classList.toggle('compose-expanded');
    expand.setAttribute('aria-pressed', String(next));
    expand.textContent = next ? tr('Свернуть окно') : tr('Развернуть окно');
    if (!isComposeWindow) localPreferences.setItem('aster-compose-expanded', String(next));
  });
  $('#modal .modal-header').insertBefore(expand, $('#modal .modal-header > button'));
  if (window.aster && !isComposeWindow) {
    const detach = document.createElement('button');
    detach.type = 'button'; detach.className = 'secondary'; detach.textContent = tr('В отдельное окно');
    detach.addEventListener('click', () => { void detachCompose(mode); });
    expand.before(detach);
  }
  const dialog = $('#modal');
  dialog.ondragover = event => {
    if (![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault(); event.dataTransfer.dropEffect = modalBusy ? 'none' : 'copy';
    if (!modalBusy) dialog.classList.add('compose-file-drop');
  };
  dialog.ondragleave = event => { if (!dialog.contains(event.relatedTarget)) dialog.classList.remove('compose-file-drop'); };
  dialog.ondrop = event => {
    if (![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault(); dialog.classList.remove('compose-file-drop');
    if (!modalBusy) addComposeFiles(event.dataTransfer.files);
  };

  composeData.editor = window.asterMailEditor.mount($('#compose-editor-field'), draftMode ? m.text || '' : `${options.text || ''}${signatureText ? `\n\n${signatureText}` : ''}`, {
    html: draftMode ? m.html || undefined : undefined, preserveCidImages: draftMode, pasteImages: true,
  });
  if (draftMode) {
    composeData.draftInitial = composeData.editor.read().bodyHtml;
    const note = document.createElement('p'); note.className = 'form-note';
    note.textContent = tr('Изменяется тот же серверный черновик. Подпись повторно не добавляется.');
    $('#picked-files').before(note);
  }
  if ((draftMode || mode === 'forward') && m) {
    for (const attachment of m.attachments || []) $('#picked-files').before(composeAttachmentCard(attachment, meeting ? { ...ref(m), kind: 'event' } : ref(m)));
  }
  if (useServer) renderSignaturePreview($('#compose-signature-preview'), source);
  if (!draftMode && mode !== 'new' && m) {
    const target = $('#compose-history-body');
    if (m.html) window.asterRichContent.render(target, m.html, { dark: state.theme === 'dark', title: tr('Предыдущая переписка'), allowRemoteImages: state.demo ? undefined : false, loadImages: allowRemote => state.demo ? (m.contentImages ||= demoContentImages(m.html)) : api('contentImages', { ref: ref(m), kind: meeting ? 'event' : 'message', allowRemote }), openLink: url => window.aster ? api('openLink', { url }).catch(showError) : toast(`${tr("Демо: ссылка")} ${url}`) });
    else target.textContent = m.text || m.preview || '';
    $('#edit-history').addEventListener('click', event => {
      markModalDirty();
      composeData.historyEditor = window.asterMailEditor.mount(target, m.text || m.preview || '', {
        id: 'compose-history-editor', label: tr('Предыдущая переписка'), html: m.html || undefined,
      });
      event.currentTarget.hidden = true;
    });

  }
  if (snapshot) {
    for (const name of ['to', 'cc', 'bcc', 'subject']) $('#compose-form').elements[name].value = snapshot.fields[name] || '';
    composeData.editor.dispose();
    composeData.editor = window.asterMailEditor.mount($('#compose-editor-field'), '', { html: snapshot.body.bodyHtml, preserveCidImages: draftMode, pasteImages: true, inlineImages: snapshot.inlineImages });
    if (snapshot.history && $('#edit-history')) {
      $('#edit-history').closest('details').open = true;
      $('#edit-history').click();
      composeData.historyEditor = window.asterMailEditor.mount($('#compose-history-body'), '', { id: 'compose-history-editor', label: tr('Предыдущая переписка'), html: snapshot.history.bodyHtml });
    }
    addComposeFiles([]);
  }
  if (draftMode && document.querySelector('#compose-body img[src^="cid:" i]')) {
    const editor = composeData.editor;
    const images = state.demo ? Promise.resolve(m.contentImages) : api('contentImages', { ref: ref(m), kind: 'message', inlineOnly: true });
    void images.then(result => {
      if (result?.images && composeData?.editor === editor && dialog.open) editor.showInlineImages(result.images);
    }).catch(() => {}); // The original CID remains in the draft if its preview is unavailable.
  }
  // File drops inside the script-free preview frame do not bubble to the dialog.
  window.asterRecipients.decorate($('#compose-form'), [...(snapshot?.recipientPeople || []), contact, m?.from, ...(m?.to || []), ...(m?.cc || []), ...(m?.bcc || [])]);
  if (snapshot?.pendingRecipients) for (const name of ['to', 'cc', 'bcc']) {
    const pending = $(`#participant-add-${name}`);
    if (pending) pending.value = snapshot.pendingRecipients[name] || '';
  }
  if ((mode === 'new' || meeting && mode === 'forward') && !snapshot && !recipients.to) $('#participant-add-to')?.focus({ preventScroll: true });
  else if (mode.startsWith('reply') && !snapshot) $('#compose-body')?.focus();
  mountQuickReplies($('#compose-form'), composeData);
  if (window.aster && state.account && !state.demo) mountComposeRecovery($('#compose-form'), mode, snapshot);
  if (options.text || options.subject) markModalDirty();
  for (const frame of $('#compose-form').querySelectorAll('iframe')) {
    frame.addEventListener('load', () => {
      frame.contentDocument?.addEventListener('dragover', dialog.ondragover);
      frame.contentDocument?.addEventListener('drop', dialog.ondrop);
    });
  }
}
function localDate(value) { return T.wall(value, timeZone).slice(0, 16); }
function eventModal(requestedStart) {
  if (!ready()) return connectModal();
  const start = requestedStart instanceof Date ? requestedStart : new Date(Math.ceil(Date.now() / 1800000) * 1800000), end = new Date(+start + 1800000);
  modal(tr('Новая встреча'), tr('Участники получат приглашения от вашего аккаунта Exchange.'), `<form id="event-form">${field('title', tr('Название встречи'), '', 'text', true)}<div class="meeting-times">${meetingTimeField('start', tr('Начало'))}${meetingTimeField('end', tr('Окончание'))}</div>${field('attendees', tr('Участники · email через запятую'))}<section class="planner"><h3>${icon('clock')}${tr("Помощник планирования")}</h3>${colleagues().length ? `<details><summary>${tr("Добавить избранных коллег")}</summary><div class="planner-favorites">${colleagues().map(c => `<label class="checkbox"><input type="checkbox" name="planner-person" value="${esc(c.email)}">${esc(c.name)}</label>`).join('')}</div></details>` : ''}<button type="button" class="secondary" data-action="planner-check">${icon('calendar')}${tr("Проверить занятость и найти время")}</button><div id="planner-results" aria-live="polite"></div></section>${field('location', tr('Место или ссылка на встречу'))}${moduleMeetingControls()}${textField('body', tr('Описание и повестка'))}<p class="form-note">${tr("Часовой пояс:")} ${esc(T.zone(timeZone))}${tr(". Без участников событие сохранится только в вашем календаре.")}</p>${formError()}<div class="modal-footer"><button class="primary" type="submit">${icon('calendar')}${tr("Создать и отправить приглашения")}</button></div></form>`);
  $('#modal').classList.add('meeting-create-dialog');
  const form = $('#event-form');
  setMeetingTime(form, 'start', localDate(start));
  setMeetingTime(form, 'end', localDate(end));
  form.addEventListener('input', readMeetingTime);
  form.elements.title.focus();
  renderModuleContributions();
}
function contactModal() {
  if (!ready()) return connectModal();
  modal(tr('Новый контакт'), tr('Сохранится в личных контактах Exchange.'), `<form id="contact-form">${field('name', tr('Имя'), '', 'text', true)}${field('email', 'Email', '', 'email', true)}${field('company', tr('Компания / команда'))}${field('phone', tr('Телефон'), '', 'tel')}${formError()}<div class="modal-footer"><button class="primary" type="submit">${tr("Сохранить контакт")}</button></div></form>`);
}
async function refreshMcpSettings() {
  const panel = $('#settings-panel-mcp');
  if (!panel) return;
  const format = panel.querySelector('[data-mcp-harness]').value;
  const guides = {
    claude: [tr('Claude Code: добавьте сервер из блока ниже в файл .mcp.json в корне проекта, сохранив остальные серверы. Перезапустите Claude Code, разрешите сервер проекта и проверьте подключение командой /mcp.'), 'https://code.claude.com/docs/en/mcp'],
    'claude-desktop': [tr('Claude Desktop: откройте Settings → Developer → Edit Config. Добавьте сервер из блока ниже в claude_desktop_config.json, сохранив остальные серверы, затем полностью перезапустите Claude Desktop.'), 'https://modelcontextprotocol.io/docs/develop/connect-local-servers'],
    codex: [tr('Codex (приложение, CLI, IDE): добавьте блок ниже в ~/.codex/config.toml, сохранив существующие настройки, и перезапустите MCP-подключение или Codex. В CLI проверить сервер можно командой codex mcp list.'), 'https://learn.chatgpt.com/docs/extend/mcp'],
    dsh: [tr('DeepSeek Harness (dsh): добавьте YAML-запись ниже в Cordis-конфигурацию нужного профиля и перезагрузите его. Это запись плагина dsh-mcp-client, а не mcpServers JSON. В Web/Desktop с MCP manager можно вместо этого добавить сервер в Settings: имя aster-mail, транспорт stdio, command node, args — путь из блока ниже.'), 'https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/mcp/mcp-client/README.md'],
    continue: [tr('Continue: создайте в проекте файл .continue/mcpServers/aster-mail.yaml и вставьте весь YAML ниже. Перезагрузите Continue и выберите Agent mode: MCP-инструменты работают в режиме агента.'), 'https://docs.continue.dev/customize/deep-dives/mcp'],
    kilo: [tr('Kilo Code: откройте Settings → MCP → Add Server → Local (stdio). Имя — aster-mail; команда — node; аргумент — путь из блока ниже. Для текущего Kilo CLI добавьте показанный блок mcp в ~/.config/kilo/kilo.jsonc, сохранив остальные настройки. В старых версиях с mcpServers выберите формат «Другой harness · JSON».'), 'https://kilo.ai/docs/automate/mcp/using-in-kilo-code'],
    json: [tr('Другой harness: добавьте сервер aster-mail из JSON ниже в его MCP-настройки. Транспорт — stdio, command — node, args — массив с путём к скрипту. Если формат настроек отличается, перенесите эти поля без изменения пути.'), 'https://modelcontextprotocol.io/docs/develop/connect-local-servers'],
  };
  const [guide, source] = guides[format];
  panel.querySelector('[data-mcp-guide]').textContent = guide;
  panel.querySelector('[data-mcp-source]').dataset.url = source;
  panel.querySelector('[data-mcp-config]').value = '';
  panel.querySelector('[data-mcp-instructions]').value = '';
  panel.querySelector('[data-action="mcp-copy"]').disabled = true;
  panel.querySelector('[data-action="mcp-copy-instructions"]').disabled = true;
  if (!window.aster) return;
  const status = await api('mcpState', { format });
  if ($('#settings-panel-mcp') !== panel || panel.querySelector('[data-mcp-harness]').value !== format) return;
  const toggle = panel.querySelector('[data-action="mcp-toggle"]');
  toggle.disabled = status.changing;
  toggle.dataset.enabled = String(status.enabled);
  toggle.textContent = status.enabled ? tr('Выключить MCP') : tr('Включить MCP');
  panel.querySelector('[data-action="mcp-copy"]').disabled = !status.enabled || status.changing;
  panel.querySelector('[data-mcp-status]').textContent = status.enabled ? tr('MCP включён') : tr('MCP выключен');
  const overview = panel.querySelector('[data-mcp-overview]');
  if (overview) overview.dataset.state = status.enabled ? 'on' : 'off';
  panel.querySelector('[data-mcp-config]').value = status.configuration;
  panel.querySelector('[data-mcp-instructions]').value = status.instructions;
  panel.querySelector('[data-action="mcp-copy-instructions"]').disabled = false;
  const permissions = panel.querySelector('[data-mcp-permissions]');
  const labels = [['deny', 'Запрещено'], ['confirm', 'С подтверждением'], ['allow', 'Разрешено']];
  if (!permissions.children.length) {
    permissions.innerHTML = (status.access || []).map(({ key, label }) => `<label class="mcp-permission"><span>${esc(tr(label))}</span><select data-mcp-mode="${esc(key)}">${labels.map(([mode, label]) => `<option value="${mode}">${tr(label)}</option>`).join('')}</select></label>`).join('');
  }
  for (const select of permissions.querySelectorAll('[data-mcp-mode]')) {
    select.value = status.access.find(({ key }) => key === select.dataset.mcpMode).mode;
    select.dataset.mode = select.value;
    select.disabled = status.changing;
  }
}
async function openMcpSettings() {
  if (!$('#settings-form')) {
    if ($('#modal').open || modalBusy) { toast(tr('Завершите работу с открытым окном перед действием MCP.')); return; }
    await settingsModal();
  }
  const tab = $('#settings-tab-mcp');
  selectSettingsTab(tab); tab.focus();
}
function selectSettingsTab(selected) {
  const form = selected.closest('form');
  const picker = form.querySelector('.settings-section-picker');
  if (picker) picker.value = selected.id;
  const panels = form.querySelector('.settings-panels');
  if (panels) panels.scrollTop = 0;
  const autoRepliesSave = form.querySelector('#auto-replies-save');
  const settingsSave = form.querySelector('.settings-footer [type="submit"]');
  const ruleSave = form.querySelector('[data-rule-save]');
  if (ruleSave) ruleSave.hidden = selected.id !== 'settings-tab-rules' || ruleSave.dataset.editing !== 'true';
  if (autoRepliesSave) autoRepliesSave.hidden = selected.id !== 'settings-tab-auto-replies';
  if (settingsSave) settingsSave.hidden = ['settings-tab-auto-replies', 'settings-tab-mcp', 'settings-tab-rules'].includes(selected.id);
  let activePanel = null;
  for (const tab of form.querySelectorAll('[role="tab"]')) {
    const active = tab === selected;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    const panel = form.querySelector(`#${tab.getAttribute('aria-controls')}`);
    panel.hidden = !active;
    if (active) activePanel = panel;
  }
  // Opening a section acknowledges its "Новое" markers for the rest of this dialog session.
  for (const node of [selected, activePanel]) {
    if (!node || typeof node.querySelectorAll !== 'function') continue;
    for (const badge of node.querySelectorAll('.settings-new')) badge.remove();
  }
  if (selected.id === 'settings-tab-signature' && form.elements.syncSignature.checked && !serverSignature) void refreshSignatureField();
  if (selected.id === 'settings-tab-rules' && !form.querySelector('#settings-panel-rules').dataset.loaded) { form.querySelector('#settings-panel-rules').dataset.loaded = 'true'; form.querySelector('[data-rules-load]').click(); }
  if (selected.id === 'settings-tab-mcp') void refreshMcpSettings().catch(showError);
}
async function settingsModal() {
  if (window.aster) notificationPreferences = await api('notificationSettings');
  const zones = [...new Set([T.zone(), T.zone(timeZone), 'UTC', ...Intl.supportedValuesOf('timeZone')])].sort();
  const p = notificationPreferences, work = window.asterWorkSchedule.normalize(p.workSchedule);
  const checkbox = (name, text, value) => `<label class="checkbox"><input type="checkbox" name="${name}" ${value ? 'checked' : ''}>${text}</label>`;
  const sections = [['general', tr('Общие')], ['mcp', tr('MCP · Агенты')], ['modules', tr('Модули')], ['signature', tr('Подпись')], ['auto-replies', tr('Автоответы')], ['rules', tr('Правила')], ['notifications', tr('Уведомления')], ['account', tr('Аккаунт')]];
  const freshSettings = localPreferences.getItem('aster-settings-seen') !== SETTINGS_SEEN_VERSION;
  settingsSeenPending = freshSettings;
  const newBadge = freshSettings ? ` <span class="settings-new">${tr('Новое')}</span>` : '';
  const newSection = id => ['mcp', 'modules', 'auto-replies', 'rules'].includes(id) ? newBadge : '';
  const whatsNew = freshSettings ? `<div class="settings-whats-new"><h3 class="settings-heading">${tr('Что нового')}</h3><p class="form-note">${tr('В последних версиях добавились MCP, автоответы, правила, рабочие дни и часы, раздел «Ваш день», настройка навигации, модули и обновления.')}</p></div>` : '';
  modal(tr('Настройки Aster'), '', `<form id="settings-form">
    <select class="settings-section-picker" aria-label="${tr("Разделы настроек")}">${sections.map(([id, label]) => `<option value="settings-tab-${id}">${label}</option>`).join('')}</select>
    <div class="settings-tabs" role="tablist" aria-label="${tr("Разделы настроек")}">
      ${sections.map(([id, label], index) => `<button type="button" id="settings-tab-${id}" role="tab" aria-controls="settings-panel-${id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-action="settings-tab">${label}${newSection(id)}</button>`).join('')}
    </div>
    <div id="settings-search-status" class="settings-search-status" role="status" hidden></div>
    <div class="settings-panels">
    <section id="settings-panel-general" role="tabpanel" aria-labelledby="settings-tab-general" tabindex="0">
    <h3 class="settings-section-title">${tr("Оформление и навигация")}</h3>
    <label class="field"><span>${tr('Язык интерфейса')}</span><select name="language"><option value="ru" ${window.asterI18n.language === 'ru' ? 'selected' : ''}>Русский</option><option value="en" ${window.asterI18n.language === 'en' ? 'selected' : ''}>English</option></select></label>
    <label class="field"><span>${tr("Оформление")}</span><select name="theme"><option value="light" ${state.theme === 'light' ? 'selected' : ''}>${tr("Светлое")}</option><option value="dark" ${state.theme === 'dark' ? 'selected' : ''}>${tr("Тёмное")}</option></select></label>
    <div data-theme-palettes>${paletteFields()}</div>
    <label class="field"><span>${tr('Масштаб интерфейса и текста')}</span><select name="interfaceScale">${[0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map(scale => `<option value="${scale}" ${interfaceScale === scale ? 'selected' : ''}>${Math.round(scale * 100)}%</option>`).join('')}</select></label>
    <p class="form-note">${tr('Масштаб увеличивает текст и элементы интерфейса. В узком окне письмо открывается отдельно от списка.')}</p>
    <h3 class="settings-heading">${tr('Письма')}</h3>
    <label class="field"><span>${tr('Отображение писем')}</span><select name="mailGrouping"><option value="messages">${tr('Отдельные письма')}</option><option value="threads" ${mailThreadsEnabled() ? 'selected' : ''}>${tr('Беседы')}</option></select></label>
    <label class="field"><span>${tr('Отмена отправки')}</span><select name="undoSendSeconds">${[0, 5, 10, 20, 30].map(seconds => `<option value="${seconds}" ${undoSendSeconds() === seconds ? 'selected' : ''}>${seconds ? `${seconds} ${tr('сек.')}` : tr('Выключена')}</option>`).join('')}</select></label>
    <p class="form-note">${tr('В течение выбранного времени письмо остаётся в редакторе и его отправку можно отменить.')}</p>
    <h3 class="settings-heading">${tr('Ваш день')}${newBadge}</h3>
    <div class="day-settings-options">${daySummarySections.map(([key, label]) => checkbox(`day-${key}`, tr(label), showDaySection(key))).join('')}</div>
    ${textField('dayNote', tr('Заметка на экране «Ваш день»'), daySummaryNote())}
    <h3 class="settings-heading">${tr("Дата и время")}</h3>
    <label class="field"><span>${tr("Часовой пояс")}</span><select name="timeZone"><option value="system" ${timeZone === 'system' ? 'selected' : ''}>${tr("Как на компьютере ·")} ${esc(T.zone())}</option>${zones.map(zone => `<option value="${esc(zone)}" ${timeZone === zone ? 'selected' : ''}>${esc(zone.replaceAll('_', ' '))}</option>`).join('')}</select></label>
    <p class="form-note">${tr("Пояс применяется к календарю, письмам, виджету и времени создания встреч. Отсчёт до встречи не зависит от пояса отображения. «Как на компьютере» следует системным настройкам.")}</p>
    <h3 class="settings-heading">${tr('Рабочие дни и часы')}${newBadge}</h3>
    <div class="work-days">${[[1, tr('Пн')], [2, tr('Вт')], [3, tr('Ср')], [4, tr('Чт')], [5, tr('Пт')], [6, tr('Сб')], [0, tr('Вс')]].map(([day, label]) => `<label><input type="checkbox" name="workDay" value="${day}" ${work.days.includes(day) ? 'checked' : ''}>${label}</label>`).join('')}</div>
    <div class="form-row"><label class="field"><span>${tr('Начало рабочего дня')}</span><input type="time" name="workStart" value="${work.start}" required></label><label class="field"><span>${tr('Конец рабочего дня')}</span><input type="time" name="workEnd" value="${work.end}" required></label></div>
    <p class="form-note">${tr('Расписание ограничено рабочими часами и расширяется для встреч вне них. В виджете сегодня видны последние два часа и оставшаяся часть дня. Часы заданы в выбранном часовом поясе; настройки Exchange не изменяются.')}</p>
    <h3 class="settings-heading">${tr("Навигация")}${newBadge}</h3>
    <label class="field"><span>${tr("Расположение меню")}</span><select name="navigationPlacement"><option value="sidebar" ${navigationPlacement === 'sidebar' ? 'selected' : ''}>${tr("Слева · под папками, над аккаунтом")}</option><option value="bottom" ${navigationPlacement === 'bottom' ? 'selected' : ''}>${tr("Внизу окна · горизонтальная панель")}</option></select></label>
    <button class="secondary" type="button" data-action="welcome-tour">${tr('Краткий обзор Aster')}</button>
    ${whatsNew}
    </section>
    <section id="settings-panel-modules" role="tabpanel" aria-labelledby="settings-tab-modules" tabindex="0" hidden>${moduleSettingsMarkup()}</section>
    <section id="settings-panel-mcp" role="tabpanel" aria-labelledby="settings-tab-mcp" tabindex="0" hidden>
    <h3 class="settings-section-title">${tr('Подключить AI-агента к Aster Mail')}</h3>
    <div class="mcp-overview" data-mcp-overview data-state="${window.aster ? 'loading' : 'unavailable'}">
      <div class="mcp-overview-text">
        <p class="mcp-status" data-mcp-status role="status">${window.aster ? tr('Загрузка…') : tr('MCP доступен в настольном приложении Aster Mail.')}</p>
        <p class="form-note">${tr('Агент на этом компьютере сможет искать письма, отправлять ответы, работать с папками, правилами и встречами через MCP.')}</p>
      </div>
      <button type="button" class="secondary mcp-toggle" data-action="mcp-toggle" disabled>${tr('Включить MCP')}</button>
    </div>
    ${window.aster ? `<details class="mcp-card mcp-disclosure">
      <summary>${tr('Разрешения MCP')}</summary>
      <p class="form-note">${tr('Выберите, что агенту разрешено делать сразу, а что — только после вашего подтверждения.')}</p>
      <div class="mcp-permissions" data-mcp-permissions></div>
      <div class="mcp-actions"><button type="button" class="secondary" data-action="mcp-journal">${tr('Журнал MCP')}</button></div>
    </details>` : ''}
    <h3 class="settings-heading">${tr('Как подключить')}</h3>
    <div class="mcp-flow">
      <div class="mcp-card mcp-step">
        <h4 class="mcp-step-title"><span class="mcp-step-number" aria-hidden="true">1</span>${tr('Ваш агент / harness')}</h4>
        <div class="field"><select data-mcp-harness aria-label="${tr('Ваш агент / harness')}">${[['claude', 'Claude Code'], ['claude-desktop', 'Claude Desktop'], ['codex', 'Codex'], ['dsh', 'DeepSeek Harness (dsh)'], ['continue', 'Continue'], ['kilo', 'Kilo Code'], ['json', tr('Другой harness · JSON')]].map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></div>
        <p class="form-note">${tr('Скопируйте 5 строк и вставьте в чат агента — он настроит подключение.')}</p>
        <div class="mcp-actions"><button type="button" class="primary" data-action="mcp-copy-instructions" disabled>${tr('Скопировать инструкцию для агента')}</button></div>
        <details class="mcp-subdetails"><summary>${tr('Текст задачи для агента')}</summary><label class="field"><span>${tr('Готовая задача для агента')}</span><textarea class="mcp-code" data-mcp-instructions rows="5" readonly spellcheck="false"></textarea></label></details>
      </div>
      <details class="mcp-card mcp-disclosure">
        <summary><span class="mcp-step-number" aria-hidden="true">2</span>${tr('Ручная настройка и конфигурация')}</summary>
        <p class="form-note" data-mcp-guide></p>
        <div class="mcp-actions">
          <button type="button" class="secondary" data-action="link" data-mcp-source>${tr('Официальная инструкция агента')}</button>
          <button type="button" class="secondary" data-action="mcp-copy" disabled>${tr('Скопировать конфигурацию MCP')}</button>
        </div>
        <label class="field"><span>${tr('Конфигурация для выбранного агента')}</span><textarea class="mcp-code" data-mcp-config rows="8" readonly spellcheck="false" aria-label="${tr('Конфигурация для выбранного агента')}"></textarea></label>
        <p class="form-note">${tr('Если node не найден, замените его полным путём к Node.js. Используйте путь к скрипту из конфигурации, не путь к приложению. После подключения попросите агента вызвать get_account и найти письмо от нужного отправителя.')}</p>
      </details>
      <details class="mcp-card mcp-disclosure">
        <summary><span class="mcp-step-number" aria-hidden="true">3</span>${tr('Требования и проверка подключения')}</summary>
        <ol class="form-note mcp-requirements">
          <li>${tr('Установите Node.js 22 или новее на этом компьютере. Команда node должна быть доступна вашему агенту.')}</li>
          <li>${tr('Включите MCP кнопкой выше и скопируйте конфигурацию. Aster Mail должен оставаться запущенным.')}</li>
          <li>${tr('В настройках агента добавьте MCP-сервер с транспортом stdio. Вставьте JSON или перенесите поля command и args в формат вашего harness. Если node не найден, укажите полный путь к нему.')}</li>
          <li>${tr('Подключите Exchange в Aster и перезапустите MCP-подключение в агенте. Попросите его найти письмо от нужного отправителя. Демо-почта через MCP недоступна.')}</li>
        </ol>
      </details>
    </div>
    <div class="mcp-footnotes">
      <p class="form-note">${tr('Выбранное состояние MCP сохраняется после перезапуска и обновления Aster. Доступ можно выключить здесь или в меню MCP.')}</p>
      <p class="form-note">${tr('Пароль Exchange агенту не передаётся. По умолчанию доступны состояние подключения и чтение почты, контактов и календаря.')}</p>
    </div>
    </section>
    <section id="settings-panel-rules" role="tabpanel" aria-labelledby="settings-tab-rules" tabindex="0" hidden>${mailRulesMarkup()}</section>
    <section id="settings-panel-auto-replies" role="tabpanel" aria-labelledby="settings-tab-auto-replies" tabindex="0" hidden>${autoRepliesMarkup()}</section>
    <section id="settings-panel-signature" role="tabpanel" aria-labelledby="settings-tab-signature" tabindex="0" hidden>
    <h3 class="settings-section-title">${tr("Подпись в письмах")}</h3>
    ${checkbox('syncSignature', tr('Использовать подпись из OWA'), syncSignature)}
    ${textField('signature', tr('Подпись для новых писем и ответов'), syncSignature ? serverSignature?.text || '' : state.signature)}
    <button class="secondary" type="button" data-action="refresh-signature">${tr("Обновить подпись из OWA")}</button>
    <div id="signature-preview"></div>
    <p id="signature-status" class="form-note" role="status">${tr("Подпись загружается с сервера при создании письма. Настройки сервера не изменяются.")}</p>
    </section>
    <section id="settings-panel-notifications" role="tabpanel" aria-labelledby="settings-tab-notifications" tabindex="0" hidden>
    <h3 class="settings-section-title">${tr("Уведомления и звуки")}</h3>
    ${checkbox('notifyMail', tr('Всплывающие уведомления о новых письмах'), p.mail)}
    ${checkbox('notifyMeetings', tr('Напоминания о встречах'), p.meetings)}
    <label class="field"><span>${tr("Интервал по умолчанию")}</span><select name="minutes">${[0, 5, 10, 15, 30].map(n => `<option value="${n}" ${p.minutes === n ? 'selected' : ''}>${n ? `${tr("За")} ${n} ${tr("минут")}` : tr('В момент начала')}</option>`).join('')}</select></label>
    ${checkbox('useMeetingMinutes', tr('Общие напоминания для всех встреч'), Array.isArray(p.meetingMinutes))}
    ${meetingReminderChoices('meetingMinute', p.meetingMinutes || [p.minutes], !Array.isArray(p.meetingMinutes))}
    <p class="form-note">${tr('Можно выбрать несколько интервалов. Индивидуальные напоминания встречи заменяют общие. Пустой выбор отключает общие напоминания. Без общей настройки используется напоминание Exchange или интервал по умолчанию.')}</p>
    ${checkbox('notifySounds', tr('Звук нового письма и отдельный звук встречи'), p.sounds)}
    ${checkbox('notifyPreview', tr('Показывать отправителя, тему и текст в уведомлениях'), p.preview)}
    ${checkbox('mailTextPreview', tr('Короткий текст письма в карточках трея'), p.mailTextPreview)}
    <label class="field"><span>${tr('Сочетание клавиш для режима приватности')}</span><select name="privacyShortcut">
      ${['', 'CommandOrControl+Alt+P', 'CommandOrControl+Shift+Alt+P'].map(key => `<option value="${key}" ${key === (p.privacyShortcut || '') ? 'selected' : ''}>${key ? key.replace('CommandOrControl', window.aster?.platform === 'darwin' ? '⌘' : 'Ctrl') : tr('Без сочетания')}</option>`).join('')}
    </select></label>
    ${p.privacyShortcutUnavailable ? `<p class="form-note">${tr('Сочетание для режима приватности уже занято')}</p>` : ''}
    ${checkbox('autoPrivacy', tr('Эвристика: скрывать уведомления при запуске выбранных приложений'), p.autoPrivacy !== false)}
    <div class="privacy-apps">${window.asterPrivacyApps.applications.map(app => `<label><input type="checkbox" name="privacyApp" value="${esc(app.id)}" ${(p.privacyApps || []).includes(app.id) ? 'checked' : ''}>${esc(app.name)}</label>`).join('')}</div>
    <p class="form-note">${tr('Содержимое скрывается, пока запущено выбранное приложение, даже без демонстрации экрана. Без выбранных приложений автоскрытие не включается.')}</p>
    ${checkbox('blockExternalImages', tr('Запрещать внешние изображения по умолчанию'), p.blockExternalImages === true)}
    <label class="field"><span>${tr('Разрешённые домены изображений')}</span><textarea name="imageAllow" rows="2">${esc((p.imageAllow || []).join('\n'))}</textarea></label>
    <label class="field"><span>${tr('Запрещённые домены изображений')}</span><textarea name="imageDeny" rows="2">${esc((p.imageDeny || []).join('\n'))}</textarea></label>
    <p class="form-note">${tr('Изображения по HTTPS загружаются автоматически. При запрете остаются доступны изображения с сервера OWA и из списка разрешённых доменов. Указывайте один домен на строку. Запрет домена действует и для поддоменов.')}</p>
    <label class="field"><span>${tr('Режим презентации на')}</span><select id="presentation-duration">${[15, 30, 60, 120].map(n => `<option value="${n}" ${n === 30 ? 'selected' : ''}>${n} ${tr('минут')}</option>`).join('')}</select></label>
    <p id="presentation-status" class="form-note" role="status"></p>
    <button type="button" class="secondary" data-action="presentation-mode" data-presentation-toggle role="switch" aria-checked="false">${tr('Переключить режим презентации')}</button>
    <div class="sound-tests"><button type="button" class="secondary" data-action="test-notification" data-kind="mail">${icon('mail')}${tr("Проверить письмо")}</button><button type="button" class="secondary" data-action="test-notification" data-kind="meeting">${icon('calendar')}${tr("Проверить встречу")}</button></div>
    <p class="form-note">${tr("Оригинальные звуки Aster — CC0: можно свободно использовать и изменять.")} ${window.aster ? tr('Проверка показывает баннер и воспроизводит звук. На macOS Aster играет звук напрямую, с обычной громкостью аудиовыхода.') : tr('В браузере проверяются звук и плашка с вымышленным письмом. Системные уведомления доступны в приложении.')}</p>
    <p class="form-note">${tr("Разрешите баннеры и звуки для Aster Mail в системных настройках macOS → Уведомления. Почта проверяется каждые 15 секунд независимо от календаря. На macOS используются системные уведомления без плашки внутри окна почты. Для постоянных системных уведомлений macOS выберите стиль «Предупреждения». После закрытия окна Aster остаётся в строке меню; после полного выхода и во время сна проверки не выполняются.")}</p>
    ${p.lastMailPoll ? `<p class="form-note">${tr("Последняя проверка почты:")} ${esc(time(p.lastMailPoll))}</p>` : ''}${p.lastPoll ? `<p class="form-note">${tr("Последняя проверка календаря:")} ${esc(time(p.lastPoll))}</p>` : ''}${p.error ? `<p class="form-error">${esc(p.error)}</p>` : ''}
    </section>
    <section id="settings-panel-account" role="tabpanel" aria-labelledby="settings-tab-account" tabindex="0" hidden>
    <h3 class="settings-section-title">${tr("Аккаунт Exchange")}</h3>
    <p class="form-note">${state.account ? `${tr("Аккаунт:")} ${esc(state.account.username)} · ${esc(state.account.server)}` : state.demo ? tr('Сейчас открыт демонстрационный аккаунт.') : tr('Аккаунт Exchange пока не подключён.')}</p>
    <button class="secondary ${state.account ? 'danger' : ''}" type="button" data-action="${state.account ? 'disconnect' : 'connect'}">${state.account ? tr('Выйти и удалить пароль') : tr('Подключить Exchange')}</button>
    ${state.account ? `<button class="secondary" type="button" data-action="connect-compatibility">${tr('Изменить режим подключения…')}</button>` : ''}
    <h3 class="settings-heading">${tr("Данные на компьютере")}${newBadge}</h3>
    <p class="form-note">${tr("Подпись, коллеги и настройки сохраняются зашифрованными и удаляются при выходе. Кэш почты хранится только в памяти текущей сессии (до 24 МиБ). При открытии вложения создаётся временная копия для системного приложения; при выходе из аккаунта или завершении Aster она удаляется. При выходе кэш очищается.")}</p>
    <h3 class="settings-heading">${tr("Приложение")}${newBadge}</h3>
    ${checkbox('debugErrors', tr('Debug errors · технические сведения об ошибках'), p.debugErrors)}
    <p class="form-note">${tr('По умолчанию показываются понятные сообщения. Этот флаг добавляет технические коды ошибок; содержимое писем и пароли не выводятся.')}</p>
    <button class="secondary" type="button" data-action="updates">${tr("Обновления Aster Mail")}</button>
    </section>
    </div>
    <div class="settings-footer">${formError()}<div class="modal-footer"><button class="secondary" type="button" data-action="close">${tr("Отмена")}</button><button type="button" class="primary" id="auto-replies-save" disabled hidden>${tr('Сохранить автоответы в Exchange')}</button><button type="button" class="primary" data-rule-save disabled hidden>${tr('Сохранить правило в Exchange')}</button><button class="primary" type="submit">${tr("Сохранить")}</button></div></div></form>`);
  $('#modal').classList.add('settings-dialog');
  setupSettingsSearch();
  $('.settings-panels')?.addEventListener('scroll', event => {
    const active = [...event.currentTarget.querySelectorAll('[role="tabpanel"]')].find(panel => !panel.hidden);
    if (active && typeof active.querySelectorAll === 'function') for (const badge of active.querySelectorAll('.settings-new')) badge.remove();
  }, { passive: true });
  $('.settings-section-picker').addEventListener('change', event => selectSettingsTab(document.getElementById(event.target.value)));
  receivePresentation(p);
  $('#settings-form').elements.dayNote.maxLength = 1000;
  setupAutoReplies($('#settings-panel-auto-replies'));
  setupMailRules($('#settings-panel-rules'));
  void refreshModuleList().catch(showError);
  $('#settings-form').addEventListener('keydown', event => {
    if (!event.target.matches('[role="tab"]')) return;
    const tabs = [...event.currentTarget.querySelectorAll('[role="tab"]:not([hidden])')];
    const index = tabs.indexOf(event.target);
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    selectSettingsTab(tabs[next]);
    tabs[next].focus();
  });
  if (syncSignature && serverSignature) renderSignaturePreview($('#signature-preview'), serverSignature);
}
const SETTINGS_SEEN_VERSION = 'polish-ui-audit';
function settingsSearchCandidates(form) {
  return [...form.querySelectorAll('.settings-panels .settings-section-title, .settings-panels .settings-heading, .settings-panels h4, .settings-panels summary, .settings-panels .field > span, .settings-panels label.checkbox, .settings-panels .work-days label, .settings-panels .day-settings-options label')]
    .filter(node => !node.classList.contains('settings-whats-new') && !node.closest('.settings-whats-new') && !node.closest('.rules-senders'));
}
function settingsUnwrapMarks(root) {
  for (const mark of root.querySelectorAll('mark.settings-match')) {
    const parent = mark.parentNode;
    parent.replaceChild(document.createTextNode(mark.textContent), mark);
    parent.normalize();
  }
}
function settingsTextOf(node) {
  let out = '';
  for (const child of node.childNodes) {
    if (child.nodeType === 3) out += child.nodeValue;
    else if (child.nodeType === 1 && !child.classList.contains('settings-new')) out += settingsTextOf(child);
  }
  return out;
}
function settingsHighlight(node, query) {
  if (!query) return false;
  let matched = false;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, { acceptNode: text => text.nodeValue.toLowerCase().includes(query) && !text.parentElement.closest('.settings-new, mark') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
  const texts = [];
  for (let text = walker.nextNode(); text; text = walker.nextNode()) texts.push(text);
  for (const text of texts) {
    const value = text.nodeValue, lower = value.toLowerCase();
    if (!lower.includes(query) || !text.parentNode) continue;
    const fragment = document.createDocumentFragment();
    let start = 0, index;
    while ((index = lower.indexOf(query, start)) >= 0) {
      if (index > start) fragment.append(value.slice(start, index));
      const mark = document.createElement('mark');
      mark.className = 'settings-match';
      mark.textContent = value.slice(index, index + query.length);
      fragment.append(mark);
      matched = true;
      start = index + query.length;
    }
    if (start < value.length) fragment.append(value.slice(start));
    text.parentNode.replaceChild(fragment, text);
  }
  return matched;
}
function settingsSearchSync(state) {
  const { form, input, status } = state;
  const query = input.value.trim().toLowerCase();
  const panels = form.querySelector('.settings-panels');
  const picker = form.querySelector('.settings-section-picker');
  const tabs = [...form.querySelectorAll('[role="tab"]')];
  settingsUnwrapMarks(panels);
  for (const tab of tabs) {
    settingsUnwrapMarks(tab);
    tab.hidden = false;
    tab.disabled = false;
  }
  for (const option of picker?.options || []) {
    option.hidden = false;
    option.disabled = false;
  }
  status.textContent = '';
  status.hidden = !query;
  if (!query) return;
  const hits = settingsSearchCandidates(form).filter(node => settingsTextOf(node).toLowerCase().includes(query));
  const tabMatches = new Map();
  let tabHits = 0;
  for (const tab of tabs) {
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    const matched = settingsTextOf(tab).toLowerCase().includes(query);
    tabMatches.set(tab, { panel, matched });
    if (matched) tabHits++;
  }
  const panelHits = new Map();
  for (const hit of hits) {
    const panel = hit.closest('[role="tabpanel"]');
    if (panel) panelHits.set(panel.id, (panelHits.get(panel.id) || 0) + 1);
  }
  const total = hits.length + tabHits;
  if (!total) {
    status.textContent = tr('Ничего не найдено.');
    return;
  }
  for (const hit of hits) settingsHighlight(hit, query);
  for (const [tab, info] of tabMatches) {
    if (info.matched) settingsHighlight(tab, query);
    if (!info.matched && !panelHits.get(info.panel?.id)) {
      tab.hidden = true;
      const option = picker?.querySelector(`option[value="${tab.id}"]`);
      if (option) option.hidden = true;
    }
  }
  for (const [tab, info] of tabMatches) {
    if (tab.hidden && tab.getAttribute('aria-selected') === 'true') {
      const first = [...tabMatches.keys()].find(item => !item.hidden);
      if (first) {
        selectSettingsTab(first);
        if (picker) picker.value = first.id;
      }
      break;
    }
  }
  status.textContent = `${tr('Найдено настроек:')} ${total}`;
}
function teardownSettingsSearch() {
  if (settingsSearchState?.timer) clearTimeout(settingsSearchState.timer);
  settingsSearchState?.observer?.disconnect();
  settingsSearchState = null;
}
function setupSettingsSearch() {
  teardownSettingsSearch();
  const form = $('#settings-form');
  if (!form) return;
  const input = document.createElement('input');
  input.type = 'search';
  input.id = 'settings-search';
  input.className = 'settings-search';
  input.placeholder = tr('Поиск по настройкам');
  input.setAttribute('aria-label', tr('Поиск по настройкам'));
  input.autocomplete = 'off';
  input.spellcheck = false;
  $('#modal .modal-header').insertBefore(input, $('#modal .modal-header > button'));
  const state = { form, input, status: form.querySelector('#settings-search-status'), timer: 0, observer: null, applying: false };
  state.run = () => {
    state.applying = true;
    try { settingsSearchSync(state); }
    finally { state.observer?.takeRecords(); state.applying = false; }
  };
  input.addEventListener('input', () => {
    clearTimeout(state.timer);
    state.timer = setTimeout(state.run, 100);
  });
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !input.value) return;
    event.preventDefault();
    event.stopPropagation();
    input.value = '';
    state.run();
    input.focus();
  });
  state.observer = new MutationObserver(() => {
    if (state.applying || !input.value.trim() || settingsSearchState !== state) return;
    clearTimeout(state.timer);
    state.timer = setTimeout(state.run, 100);
  });
  state.observer.observe(form.querySelector('.settings-panels'), { childList: true, subtree: true, characterData: true });
  settingsSearchState = state;
}
async function submitForm(form, operation) {
  if (modalBusy) return;
  const active = document.activeElement;
  modalBusy = true; form.classList.add('busy'); form.inert = true; form.setAttribute('aria-busy', 'true');
  const errorBox = form.querySelector(form.id === 'settings-form' ? '.settings-footer .form-error[role="alert"]' : '.form-error[role="alert"]');
  errorBox.textContent = '';
  try { await operation(Object.fromEntries(new FormData(form))); }
  catch (error) { errorBox.textContent = errorText(error); }
  finally {
    modalBusy = false; form.classList.remove('busy'); form.inert = false; form.removeAttribute('aria-busy');
    if (form.isConnected && $('#modal').open && form.contains(active)) active.focus({ preventScroll: true });
  }
}
async function sendCompose(save) {
  const form = $('#compose-form'); if (!form || modalBusy) return;
  const account = state.account, demo = state.demo, composition = composeData;
  const recovery = composition.recoveryId ? recoveryFor(composition) : null;
  const current = () => state.account === account && state.demo === demo && composeData === composition && form.isConnected && $('#modal').open;
  if (!window.asterRecipients.commit(form)) return;
  if (!save && !form.reportValidity()) return;
  if (!save && recovery?.outcome && !confirm(tr('Предыдущая отправка могла состояться. Отправить письмо ещё раз?'))) return;
  await submitForm(form, async data => {
    const meeting = composition.meeting, source = composition.sourceMessage || state.selected;
    const hasRecipients = [data.to, data.cc, data.bcc].some(value => value?.trim());
    const automaticRecipients = meeting?.automaticRecipients === true && !hasRecipients;
    if ((!save || meeting) && !automaticRecipients && !hasRecipients) throw new Error(tr('Укажите получателя.'));
    if (meeting && composition.kind === 'forward' && !data.to.trim()) throw new Error(tr('Укажите получателей'));
    const inline = [];
    let extraHtml = '', extraText = '';
    if (composeData.signature) {
      const signature = composeData.signature;
      if (Object.keys(signature.errors || {}).length) throw new Error(tr('Не удалось загрузить картинки подписи. Обновите подпись в настройках или отключите синхронизацию перед отправкой.'));
      if (signature.html) {
        const doc = new DOMParser().parseFromString(signature.html, 'text/html');
        doc.querySelectorAll('img').forEach((img, index) => {
          const match = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(img.getAttribute('src') || '');
          if (!match) throw new Error(tr('Изображение подписи не загружено'));
          const contentId = `aster-signature-${index}-${Date.now()}@aster.local`;
          inline.push({ name: `signature-${index}.${match[1].split('/')[1]}`, type: match[1], content: match[2], inline: true, contentId });
          img.setAttribute('src', `cid:${contentId}`);
        });
        extraHtml += doc.body.innerHTML;
      }
      if (!signature.html) extraHtml += `<div style="white-space:pre-wrap">${esc(signature.text)}</div>`;
      extraText += `\n\n${signature.text}`;
    }
    if (composeData.historyEditor) {
      const history = composeData.historyEditor.read();
      extraText += `\n\n${history.body}`;
      extraHtml += `<blockquote>${history.bodyHtml}</blockquote>`;
      data.replaceBody = true;
    }
    if (demo && composeData.reference && !composeData.historyEditor && source) {
      const original = source.html || `<div style="white-space:pre-wrap">${esc(source.text || '')}</div>`;
      extraHtml += `<blockquote>${window.asterRichContent.sanitize(original).body.innerHTML}</blockquote>`;
    }
    const pasted = [];
    Object.assign(data, composeData.editor.read(extraHtml, pasted));
    const draft = composeData.draftOriginal;
    if (draft && data.bodyHtml === composeData.draftInitial) {
      data.bodyHtml = draft.html || ''; data.body = draft.text || '';
    }
    data.body += extraText;
    const files = composeData.attachments;
    if ([...files, ...pasted.map(image => image.file), ...(draft?.attachments || [])].reduce((size, file) => size + file.size, 0) > 20 * 1024 * 1024) throw new Error(tr('Суммарный размер вложений превышает 20 МБ'));
    inline.push(...await readComposeInlineImages(pasted));
    const attachments = inline.concat(await Promise.all(files.map(readComposeFile)));
    if (!current()) return;
    if (!save && !await waitForComposeSend(form)) return;
    if (!current()) return;
    if (state.demo) {
      const addresses = value => (value || '').split(/[,;\n]/).map(email => email.trim()).filter(Boolean).map(email => ({ name: '', email }));
      const recipients = automaticRecipients ? window.asterRecipients.reply(source, ['you@example.com'], composition.kind === 'reply-all') : data;
      if (draft) window.asterDemo.messages = window.asterDemo.messages.filter(message => message.id !== draft.id);
      const storedAttachments = (draft?.attachments || (composeData.kind === 'forward' ? source?.attachments : null) || []).concat(attachments.map((attachment, index) => ({ id: `demo-file-${Date.now()}-${index}`, name: attachment.name, size: Math.floor(attachment.content.length * 3 / 4), type: attachment.type, contentId: attachment.contentId || '', inline: attachment.inline === true })));
      window.asterDemo.messages.unshift({
        id: draft?.id || `demo-${Date.now()}`, changeKey: `demo-${Date.now()}`, subject: data.subject || tr('(Без темы)'),
        from: { name: tr('Вы'), email: 'you@example.com' }, to: addresses(recipients.to), cc: addresses(recipients.cc), bcc: addresses(data.bcc),
        date: new Date().toISOString(), preview: data.body.slice(0, 130), text: data.body,
        contentImages: { images: { ...(draft?.contentImages?.images || {}), ...Object.fromEntries(inline.map(a => [`cid:${a.contentId}`, `data:${a.type};base64,${a.content}`])) }, errors: {} },
        html: data.bodyHtml,
        read: true, isDraft: save, flagged: false, attachments: storedAttachments, hasAttachments: !!storedAttachments.length, folder: save ? 'drafts' : 'sentitems',
      });
    } else {
      const { kind, reference, draftReference, meeting } = composition;
      const attempt = recovery && !save ? {
        startedAt: Date.now(), subject: data.subject, to: data.to, cc: data.cc, bcc: data.bcc,
        draftId: draftReference?.id, internetMessageId: draft?.internetMessageId,
      } : null;
      const previous = recovery?.outcome;
      if (attempt) {
        recovery.outcome = attempt;
        await flushComposeRecovery(recovery, true);
        if (!current()) return;
      }
      try {
        if (draftReference) await api('editDraft', { ...data, action: save ? 'save' : 'send', ref: draftReference, attachments });
        else await api(save ? 'draft' : 'send', { ...data, kind, reference, attachments, ...(meeting ? { meeting: { ...meeting, automaticRecipients } } : {}) });
      } catch (error) {
        if (attempt && current()) {
          recovery.outcome = error.sendOutcome ? {
            ...attempt, draftId: error.sendOutcome.draftId || attempt.draftId,
            internetMessageId: error.sendOutcome.internetMessageId || attempt.internetMessageId,
          } : previous;
          recovery.check.hidden = !recovery.outcome;
          if (error.sendOutcome) recovery.result.textContent = tr('Исход предыдущей отправки неизвестен. Повторной отправки не было.');
          await flushComposeRecovery(recovery, true);
        }
        throw error;
      }
    }
    const removed = recovery ? await forgetComposeRecovery(recovery) : true;
    if (!current()) return;
    setModalDirty(false);
    $('#modal').close(); toast(state.demo ? `${tr("Демо: письмо")} ${save ? tr('сохранено в черновиках') : tr('добавлено в отправленные')}` : save ? tr('Черновик сохранён в Exchange') : tr('Письмо отправлено'));
    if (!removed) toast(tr('Exchange подтвердил операцию, но локальную копию удалить не удалось'));
    if (!isComposeWindow && (composeData.draftReference || ['sentitems', 'drafts'].includes(state.folder) || state.folders.some(folder => ['sentitems', 'drafts'].includes(folder.wellKnown) && folder.id === state.folder))) await loadView();
  });
}
async function handleAction(button) {
  if (button.dataset.action.startsWith('module-')) return handleModuleAction(button);
  if (button.dataset.action === 'connection') {
    if (modalBusy) return;
    if ($('#modal').open && !confirmDiscardChanges()) return;
    return !state.account || connectionState.status === 'auth-required' ? connectModal() : settingsModal();
  }
  const { action } = button.dataset;
  if (action === 'open-owa') return openOwa(button.dataset.owaSection);
  if (action.startsWith('mini-') || action === 'folder-branch') return handleSidebarAction(button);
  if (action.startsWith('meeting-')) return handleMeetingAction(button);
  if (action === 'mail-conversation') return openMailConversation();
  if (action === 'mail-thread') return toggleMailThread(button.dataset.id);
  if (action === 'back-to-list') return returnToMailList();
  if (action === 'return-later') return returnToMessageLater(button);
  if (action === 'mail-to-meeting') return meetingFromMail(button);
  if (action === 'wait-for-reply') return waitForReplyModal();
  if (action === 'waiting-replies') return waitingRepliesModal();
  if (action === 'mail-reminder') return mailReminderModal();
  if (action === 'mail-reminders') return mailRemindersModal();
  if (action === 'search-filters') return mailSearchFilters();
  if (action === 'clear-search-filters') {
    state.mailSearch = null; state.query = ''; state.filter = 'all'; $('#search').value = ''; $('#modal').close(); return loadView();
  }
  if (action === 'toggle-sidebar') {
    sidebarCollapsed = !document.body.classList.contains('sidebar-collapsed');
    compactSidebarExpanded = !sidebarCollapsed && window.innerWidth <= 900;
    localPreferences.setItem('aster-sidebar-collapsed', String(sidebarCollapsed));
    renderSidebar(); return;
  }
  if (action === 'presentation-mode') {
    if (window.aster) {
      button.disabled = true;
      try { receivePresentation(await api('togglePresentation', { enabled: !presentationSnapshot.presentationMode, minutes: Number($('#presentation-duration')?.value || 30) })); }
      finally { button.disabled = false; }
    }
    else toast(tr('Режим презентации доступен в настольном приложении.'));
    return;
  }
  if (action === 'close') { if (!modalBusy && confirmDiscardChanges()) return closeComposeDialog(); return; }
  if (action === 'show-compose-recovery') return showComposeRecovery();
  if (action === 'restore-compose-recovery') return openRecoveredCompose(button.dataset.id);
  if (action === 'remove-compose-recovery') {
    if (!confirm(tr('Удалить локальную копию черновика?'))) return;
    await api('removeComposeRecovery', { id: button.dataset.id });
    $('#modal').close(); return showComposeRecovery();
  }
  if (action === 'view') { state.mailSearch = null; state.view = button.dataset.view; state.query = ''; $('#search').value = ''; return loadView(); }
  if (action === 'connect' || action === 'connect-compatibility') {
    if (!modalBusy && confirmDiscardChanges()) return connectModal({ compatibility: action === 'connect-compatibility' });
    return;
  }
  if (action === 'reset-local-data') {
    if (modalBusy || state.account) return;
    return submitForm($('#connect-form'), async () => {
      if (await api('resetLocalData')) {
        loginHint = null; connectModal(); toast(tr('Локальные настройки сброшены. Подключитесь заново.'));
      }
    });
  }
  if (action === 'retry-message') return openMessage(button.dataset.id, state.generation, { focusBack: true, fromConversation: state.selected });
  if (action === 'edit-draft') return compose('draft');
  if (action === 'demo') {
    if (state.account) throw new Error(tr('Сначала выйдите из аккаунта в настройках, чтобы открыть демо.'));
    $('#modal').close(); state.demo = true; state.folder = 'inbox'; state.view = 'mail'; state.query = ''; state.filter = 'all'; $('#search').value = ''; return loadView();
  }
  if (action === 'updates') return updatesModal();
  if (action === 'settings') return settingsModal();
  if (action === 'welcome-tour') return showWelcomeTour(Number(button.dataset.step) || 0);
  if (action === 'mcp-toggle') {
    button.disabled = true;
    try { await api('setMcpEnabled', { enabled: button.dataset.enabled !== 'true' }); }
    finally { await refreshMcpSettings(); }
    return;
  }
  if (action === 'mcp-copy') { await api('copyMcpConfiguration', { format: $('#settings-panel-mcp [data-mcp-harness]').value }); toast(tr('Конфигурация MCP скопирована')); return; }
  if (action === 'mcp-journal') return api('showMcpJournal');
  if (action === 'mcp-copy-instructions') { await api('copyMcpConfiguration', { format: $('#settings-panel-mcp [data-mcp-harness]').value, instructions: true }); toast(tr('Задача для агента скопирована')); return; }
  if (action === 'settings-tab') return selectSettingsTab(button);
  if (action === 'refresh-signature') {
    $('#settings-form').elements.syncSignature.checked = true;
    return refreshSignatureField();
  }
  if (action === 'test-notification') {
    if (window.aster) { await api('testNotification', { kind: button.dataset.kind }); toast(tr('Тест отправлен в системный центр уведомлений')); }
    else { playSound(button.dataset.kind); if (button.dataset.kind === 'mail') renderMailAlerts([{ id: 'test-mail', title: tr('Анна Новикова'), body: tr('Материалы к встрече\nДобрый день! Отправляю документы для обсуждения завтра.') }]); else toast(tr('Проверка звука встречи')); }
    return;
  }
  if (action === 'theme') {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    state.theme = next; localPreferences.setItem('aster-theme', state.theme); applyTheme();
    if (state.selected) renderReader();
    if (activeMeeting && $('#modal').open && $('#modal').dataset.meetingCard === 'true') renderMeetingBody(activeMeeting);
    if (window.aster) notificationPreferences = await api('saveNotifications', { ...notificationPreferences, theme: state.theme });
    return;
  }
  if (action === 'disconnect') {
    try { await api('disconnect'); } finally { applyAccount(null); $('#modal').close(); $('#modal-content').replaceChildren(); await loadView(); }
    return;
  }
  if (action === 'folder') { state.mailSearch = null; state.view = 'mail'; state.folder = button.dataset.folder; state.query = ''; state.filter = 'all'; $('#search').value = ''; return loadView(); }
  if (action === 'refresh') { if (window.aster && !state.demo) await api('clearMailCache'); return loadView(); }
  if (action === 'filter') {
    const focused = document.activeElement === button;
    state.filter = button.dataset.filter;
    const pending = loadView(), generation = state.generation;
    await pending;
    if (focused && generation === state.generation && document.activeElement === document.body) {
      $('.list-filters [aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    return;
  }
  if (action === 'mail-star' || action === 'mail-important' || action === 'important') {
    const id = action === 'important' ? state.selected?.id : button.dataset.id;
    if (!id || button.disabled) return;
    button.disabled = true;
    try { await toggleMailProperty(id, action === 'mail-star' ? 'Flag' : 'Importance'); }
    finally { button.disabled = false; }
    return;
  }
  if (action === 'message') return openMessage(button.dataset.id, state.generation, { focusBack: true });
  if (action === 'day-overview') { ++messageOpenSequence; state.selected = null; state.dayOverviewOpen = true; renderMail(); return; }
  if (action === 'day-message') return openDayMessage(button.dataset.id);
  if (action === 'day-event') { const event = daySummary?.calendar?.events.find(item => item.id === button.dataset.id); if (event) return openMeeting(event); return; }
  if (action === 'day-inbox') { state.view = 'mail'; state.folder = 'inbox'; state.filter = 'unread'; state.query = ''; state.dayOverviewOpen = false; $('#search').value = ''; return loadView(); }
  if (action === 'day-calendar') { state.view = 'calendar'; state.week = new Date(); state.query = ''; $('#search').value = ''; return loadView(); }
  if (action === 'compose') return compose();
  if (['reply', 'reply-all', 'forward'].includes(action)) return compose(action);
  if (action === 'save-draft') return sendCompose(true);
  if (action === 'new-event') return eventModal();
  if (action === 'new-contact') return contactModal();
  if (action === 'calendar-day') { state.week = calendarDate(button.dataset.date); calendarPreference = 'day'; localPreferences.setItem('aster-calendar-view', calendarPreference); return loadView(); }
  if (action === 'today' || ['calendar-prev', 'calendar-next'].includes(action)) {
    if (action === 'today') {
      state.week = new Date();
      if (window.asterCalendar.mode('auto', $('#workspace').clientWidth) === 'day') { calendarPreference = 'auto'; localPreferences.setItem('aster-calendar-view', calendarPreference); }
    } else state.week = window.asterCalendar.move(state.week, calendarMode(), action === 'calendar-next' ? 1 : -1, timeZone);
    return loadView();
  }
  if (action === 'event') { const e = state.events.find(e => e.id === button.dataset.id); if (e) return openMeeting(e); return; }
  if (action === 'directory') return directoryModal();
  if (action === 'add-colleague' || action === 'pin-contact') {
    const c = action === 'add-colleague' ? directoryResults[Number(button.dataset.index)] : state.contacts.find(c => c.id === button.dataset.id);
    if (!c?.email) throw new Error(tr('У контакта не указан email'));
    const list = colleagues();
    if (!list.some(p => p.email.toLowerCase() === c.email.toLowerCase())) {
      if (list.length >= 50) throw new Error(tr('Можно закрепить до 50 коллег'));
      await saveColleagues([...list, c]);
    }
    button.disabled = true; toast(tr('Коллега добавлен')); renderColleagues(); void refreshColleagues(); return;
  }
  if (action === 'remove-colleague') { await saveColleagues(colleagues().filter(c => c.email !== button.dataset.email)); renderColleagues(); return; }
  if (action === 'new-colleague-team' || action === 'edit-colleague-team') return colleagueTeamModal(button.dataset.team || '');
  if (action === 'edit-colleague-tags') return colleagueTagsModal(button.dataset.email || '');
  if (action === 'empty-trash') return emptyTrashModal();
  if (action === 'refresh-colleagues') return refreshColleagues();
  if (action === 'toggle-colleagues') { const list = $('#colleagues-list'); list.hidden = !list.hidden; button.setAttribute('aria-expanded', String(!list.hidden)); button.setAttribute('aria-label', list.hidden ? tr('Развернуть список коллег') : tr('Свернуть список коллег')); return; }
  if (action === 'open-colleague') {
    const person = colleagues().find(person => person.email.toLowerCase() === button.dataset.email?.toLowerCase());
    if (person) return openContactCard(person);
    return;
  }
  if (action === 'plan-colleague') { eventModal(); $('#event-form').elements.attendees.value = button.dataset.email; return; }
  if (action === 'planner-check') return runPlanner(button);
  if (action === 'planner-slot') {
    const form = $('#event-form'); if (!form) return;
    setMeetingTime(form, 'start', localDate(new Date(button.dataset.start)));
    setMeetingTime(form, 'end', localDate(new Date(Date.parse(button.dataset.start) + Number(button.dataset.duration) * 60000)));
    form.elements.start.dispatchEvent(new Event('change', { bubbles: true }));
    return runPlanner(form.querySelector('[data-action="planner-check"]'));
  }
  if (action === 'contact') {
    const c = state.contacts.find(c => c.id === button.dataset.id); if (!c) return;
    return openContactCard(c);
  }
  if (action === 'search-more-objects') return moreSearchObjects(button.dataset.kind);
  if (action === 'search-object') {
    const kind = button.dataset.kind, item = state.searchObjects?.[kind]?.items?.[Number(button.dataset.index)];
    if (!item) return;
    if (kind === 'calendar') return openMeeting(item);
    if (kind === 'contacts') return openContactCard(item);
    return;
  }
  if (action === 'open-mail-person') return openMailPerson(button);
  if (action === 'refresh-card-contact') { const context = currentContactCard(); if (context) return openContactCard(context.person, true); return; }
  if (action === 'edit-card-tags') { const context = currentContactCard(); if (context) return colleagueTagsModal(context.person.email); return; }
  if (action === 'write-card-contact' || action === 'pin-card-contact') {
    const context = currentContactCard();
    if (!context) return;
    if (action === 'write-card-contact') return compose('new', context.person);
    const list = colleagues(), person = context.person;
    if (!person.email) return;
    if (!list.some(value => value.email.toLowerCase() === person.email.toLowerCase())) {
      if (list.length >= 50) throw new Error(tr('Можно закрепить до 50 коллег'));
      await saveColleagues([...list, person]);
    }
    if (currentContactCard() === context) { button.disabled = true; button.textContent = tr('В коллегах'); }
    renderColleagues(); void refreshColleagues(); toast(tr('Коллега добавлен')); return;
  }
  if (action === 'write-contact') return compose('new', state.contacts.find(c => c.id === button.dataset.id));
  if (action === 'accept-meeting-time' || action === 'decline-meeting-time') return decideMeetingProposal(state.selected, action === 'accept-meeting-time');
  if (action === 'rsvp') {
    const dialog = $('#modal');
    const fromMeetingCard = () => dialog.open && dialog.dataset.meetingCard === 'true' && dialog.contains(button);
    const buttons = [...button.closest('.rsvp').querySelectorAll('button')];
    const disabled = buttons.map(b => b.disabled);
    buttons.forEach(b => { b.disabled = true; });
    try {
      const scope = fromMeetingCard() ? meetingScope() : 'single';
      const sendResponse = button.dataset.sendResponse !== 'false';
      const result = state.demo ? { status: sendResponse ? 'sent' : 'accepted' } : await api('respond', { ref: { id: button.dataset.id, changeKey: button.dataset.key }, response: button.dataset.response, sendResponse, scope });
      if (result.status === 'cancelled') {
        const event = state.events.find(e => e.id === button.dataset.id); if (event) event.cancelled = true;
        if (state.selected?.meeting?.id === button.dataset.id) state.selected.meeting.cancelled = true;
        button.closest('.rsvp').outerHTML = rsvpButtons(button.dataset.id, '', true);
        toast(tr('Встреча отменена организатором. Ответ не отправлен.'));
      } else {
        const response = { AcceptItem: 'Accept', TentativelyAcceptItem: 'Tentative', DeclineItem: 'Decline' }[button.dataset.response];
        const selected = state.events.find(e => e.id === button.dataset.id);
        if (selected) selected.response = response;
        if (state.selected?.meeting?.id === button.dataset.id) { state.selected.meeting.response = response; renderReader(); }
        if (state.demo) for (const e of window.asterDemo.events.filter(e => scope === 'series' && selected?.seriesId ? e.seriesId === selected.seriesId : e.id === button.dataset.id)) e.response = response;
        if (fromMeetingCard()) dialog.close();
        if (state.view === 'calendar') await loadView();
        toast(result.status === 'accepted' ? tr('Встреча принята без отправки ответа') : state.demo ? tr('Демо: ответ на приглашение принят') : tr('Ответ отправлен организатору'));
      }
    } catch (error) {
      const errorBox = fromMeetingCard() && dialog.querySelector('.form-error');
      if (errorBox) errorBox.textContent = errorText(error);
      else throw error;
    } finally { buttons.forEach((b, i) => { b.disabled = disabled[i]; }); } return;
  }
  if (action === 'preview-attachment' && state.selected) { await previewMailAttachment(button); return; }
  if (action === 'open-attachment' && state.selected) {
    button.disabled = true;
    try {
      if (state.demo) toast(tr('Демо: открытие вымышленных вложений недоступно'));
      else await api('openAttachment', { id: button.dataset.id, ref: ref(state.selected) });
    } finally { if (button.isConnected) button.disabled = false; }
    return;
  }
  if (action === 'attachment') {
    if (state.demo) { const blob = new Blob([tr('Это демонстрационное вложение Aster Mail. Реальные файлы загружаются из Exchange.')], { type: 'text/plain;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Aster-demo.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
    else await api('attachment', { id: button.dataset.id, name: button.dataset.name }); return;
  }
  if (action === 'link') { if (window.aster) await api('openLink', { url: button.dataset.url }); else toast(tr('Открытие внешних ссылок доступно в настольном клиенте')); return; }
  if (['archive', 'delete', 'flag', 'unread'].includes(action) && state.selected) {
    const m = state.selected; button.disabled = true;
    try {
      if (action === 'flag' || action === 'unread') {
        if (readingMessages.has(m.id)) await readingMessages.get(m.id);
        const field = action === 'flag' ? 'Flag' : 'IsRead', value = action === 'flag' ? !m.flagged : false;
        if (!state.demo) { const updated = await api('change', { ref: ref(m), field, value }); m.changeKey = updated.changeKey; }
        const prop = action === 'flag' ? 'flagged' : 'read'; m[prop] = value;
        const listItem = state.messages.find(x => x.id === m.id);
        if (action === 'unread') { m.read = listItem?.read ?? true; applyMessageRead(m, false, state.query ? null : state.folder); }
        else if (listItem) Object.assign(listItem, { [prop]: value, changeKey: m.changeKey });
        if (state.demo) window.asterDemo.messages.find(x => x.id === m.id)[prop] = value;
        renderMail(); renderSidebar();
      } else {
        const folder = action === 'archive' ? 'archive' : 'deleteditems';
        if (!state.demo) await api('move', { ref: ref(m), folder }); else window.asterDemo.messages.find(x => x.id === m.id).folder = folder;
        toast(action === 'archive' ? tr('Письмо перемещено в архив') : tr('Письмо перемещено в корзину'));
        await loadView({ preserveMailPosition: true });
      }
    } finally { button.disabled = false; }
  }
}
document.addEventListener('click', event => { const button = event.target.closest('[data-action]'); if (!button || button.disabled) return; handleAction(button).catch(showError); });
$('#modal').addEventListener('cancel', event => {
  event.preventDefault();
  if (!modalBusy && confirmDiscardChanges()) void closeComposeDialog();
});
const sidebarResize = $('#sidebar-resize');
let sidebarDrag = null, sidebarEdgeClickSuppressed = false;
function toggleSidebarEdge() {
  sidebarCollapsed = !document.body.classList.contains('sidebar-collapsed');
  compactSidebarExpanded = !sidebarCollapsed && window.innerWidth <= 900;
  localPreferences.setItem('aster-sidebar-collapsed', String(sidebarCollapsed));
  renderSidebar();
}
sidebarResize.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  sidebarEdgeClickSuppressed = false;
  sidebarDrag = { x: event.clientX, collapsed: sidebarCollapsed, moved: false };
  sidebarResize.setPointerCapture(event.pointerId);
  document.body.classList.add('sidebar-dragging');
});
sidebarResize.addEventListener('pointermove', event => {
  if (!sidebarDrag) return;
  const delta = event.clientX - sidebarDrag.x;
  if (Math.abs(delta) > 4) sidebarDrag.moved = true;
  if (!sidebarDrag.moved) return;
  const collapsed = sidebarDrag.collapsed ? delta < 32 : delta <= -32;
  if (collapsed !== sidebarCollapsed) { sidebarCollapsed = collapsed; compactSidebarExpanded = !collapsed; renderSidebar(); }
});
function finishSidebarDrag(event) {
  if (!sidebarDrag) return;
  const { moved } = sidebarDrag;
  if (event.type === 'pointercancel') { sidebarCollapsed = sidebarDrag.collapsed; renderSidebar(); }
  sidebarDrag = null; document.body.classList.remove('sidebar-dragging');
  if (moved) sidebarEdgeClickSuppressed = true;
  localPreferences.setItem('aster-sidebar-collapsed', String(sidebarCollapsed));
}
sidebarResize.addEventListener('pointerup', finishSidebarDrag);
sidebarResize.addEventListener('pointercancel', finishSidebarDrag);
sidebarResize.addEventListener('lostpointercapture', finishSidebarDrag);
sidebarResize.addEventListener('click', () => {
  if (sidebarEdgeClickSuppressed) { sidebarEdgeClickSuppressed = false; return; }
  toggleSidebarEdge();
});
sidebarResize.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    toggleSidebarEdge();
    return;
  }
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault(); sidebarCollapsed = ['ArrowLeft', 'Home'].includes(event.key); compactSidebarExpanded = !sidebarCollapsed;
  localPreferences.setItem('aster-sidebar-collapsed', String(sidebarCollapsed)); renderSidebar();
});
document.addEventListener('input', event => {
  if (event.target.closest('#connect-form') && event.target.name === 'server') {
    const form = $('#connect-form'), match = /^(https?):\/\//i.exec(event.target.value.trim());
    if (match) form.elements.protocol.value = 'custom';
    refreshProtocolNote();
  }
  const form = event.target.closest('#event-form');
  if (form && $('#planner-results') && (event.target.name === 'attendees' || event.target.closest('[data-meeting-time]'))) $('#planner-results').innerHTML = tr('<p class="form-note">Данные изменились. Проверьте занятость повторно.</p>');
});
document.addEventListener('change', event => {
  if (event.target.matches('[data-mcp-harness]')) void refreshMcpSettings().catch(showError);
  if (event.target.matches('[data-mcp-mode]')) {
    const select = event.target;
    select.disabled = true;
    select.dataset.mode = select.value;
    void api('setMcpMode', { key: select.dataset.mcpMode, mode: select.value })
      .catch(showError).finally(() => refreshMcpSettings().catch(showError));
  }
  if (event.target.name === 'protocol') refreshProtocolNote();
  if (event.target.name === 'useMeetingMinutes') event.target.closest('form').querySelector('.meeting-reminder-times').disabled = !event.target.checked;
  if (event.target.name === 'allDay' && event.target.closest('#event-form')) {
    const form = $('#event-form');
    if (event.target.checked && form.elements.start.value) {
      const start = calendarDate(form.elements.start.value.slice(0, 10)), end = addDays(start, 1);
      setMeetingTime(form, 'start', localDate(start));
      setMeetingTime(form, 'end', localDate(end));
    }
    if ($('#planner-results')) $('#planner-results').textContent = tr('Время изменилось. Проверьте занятость повторно.');
  }
  if (event.target.name !== 'planner-person') return;
  const form = $('#event-form'), input = form.elements.attendees;
  const emails = input.value.split(/[,;\n]/).map(s => s.trim()).filter(Boolean).filter(email => email.toLowerCase() !== event.target.value.toLowerCase());
  if (event.target.checked) emails.push(event.target.value);
  input.value = emails.join(', '); $('#planner-results').innerHTML = tr('<p class="form-note">Состав участников изменился. Проверьте занятость.</p>');
});
document.addEventListener('change', event => { if (event.target.id === 'calendar-mode') { calendarPreference = event.target.value; localPreferences.setItem('aster-calendar-view', calendarPreference); loadView(); } });
function addComposeFiles(files) {
  const combined = composeData.attachments.concat([...files]);
  if (combined.reduce((total, file) => total + file.size, 0) + (composeData.draftOriginal?.attachments || []).reduce((total, file) => total + file.size, 0) > 20 * 1024 * 1024) {
    $('#compose-form .form-error[role="alert"]').textContent = tr('Суммарный размер вложений превышает 20 МБ');
    return;
  }
  composeData.attachments = combined;
  if (files.length) markModalDirty();
  $('#compose-form .form-error[role="alert"]').textContent = '';
  $('#picked-files').replaceChildren(...combined.map((file, index) => {
    const row = composeAttachmentCard(file), remove = document.createElement('button');
    remove.type = 'button'; remove.textContent = tr('Удалить'); remove.className = 'secondary';
    remove.setAttribute('aria-label', `${tr("Удалить вложение")} ${file.name}`);
    remove.addEventListener('click', () => { if (!modalBusy) { closeAttachmentPreview(); composeData.attachments.splice(index, 1); markModalDirty(); addComposeFiles([]); } });
    row.append(remove); return row;
  }));
}
document.addEventListener('change', event => {
  if (event.target.id !== 'files') return;
  if (!modalBusy) addComposeFiles(event.target.files);
  event.target.value = '';
});
document.addEventListener('change', event => { if (event.target.name === 'syncSignature') refreshSignatureField().catch(showError); });
document.addEventListener('submit', event => {
  event.preventDefault(); const form = event.target;
  if (form.id === 'search-form') {
    if (state.view === 'mail') {
      try {
        const mode = $('#mail-search-mode').value;
        applyMailSearch({ ...activeMailSearch(), [mode]: $('#search').value.trim(), folder: $('#mail-search-scope').value }, mode);
        void loadView();
      } catch (error) { showError(error); }
    } else { state.mailSearch = null; state.query = $('#search').value.trim(); if (state.view === 'calendar') renderCalendar(); else loadView(); }
    return;
  }
  if (form.id === 'mail-search-form') {
    const account = state.account, generation = state.generation;
    void submitForm(form, async data => {
      const criteria = window.asterMailSearch.normalize(data), query = window.asterMailSearch.query(criteria);
      if (!query) throw new Error(tr('Введите текст или задайте хотя бы одно условие поиска.'));
      if (account !== state.account || generation !== state.generation) throw new Error(tr('Сессия аккаунта завершена'));
      applyMailSearch(criteria); state.view = 'mail';
      $('#search').value = criteria.text; $('#modal').close(); await loadView();
    }); return;
  }
  if (form.id === 'meeting-reminder-form') { submitMeetingReminder(form); return; }
  if (form.id === 'meeting-local-reminders-form') { submitLocalMeetingReminders(form); return; }
  if (form.id === 'meeting-removal-form') { submitMeetingRemoval(form); return; }
  if (form.id === 'event-form' && form.dataset.editing === 'true') { submitMeetingEdit(form); return; }
  if (form.id === 'directory-form') { searchDirectory(form); return; }
  if (form.id === 'module-github-form') { void installModuleFromGitHub(form).catch(showError); return; }
  if (form.id === 'compose-form') { sendCompose(false); return; }
  if (form.id === 'settings-form') {
    if (!form.querySelector('#settings-panel-rules').hidden) return;
    if (!form.querySelector('#settings-panel-auto-replies').hidden) { form.querySelector('#auto-replies-save').click(); return; }
    submitForm(form, async data => {
      if (form.querySelector('#settings-panel-rules').dataset.dirty === 'true') throw new Error(tr('Сначала сохраните правило или загрузите список заново.'));
      if (form.querySelector('#settings-panel-auto-replies').dataset.dirty === 'true') throw new Error(tr('Сначала сохраните автоответы отдельной кнопкой или загрузите их заново.'));
      const selected = { light: data.lightPalette || null, dark: data.darkPalette || null };
      const next = { meetingMinutes: data.useMeetingMinutes ? [...form.querySelectorAll('[name="meetingMinute"]:checked')].map(input => Number(input.value)) : null, mail: Boolean(data.notifyMail), meetings: Boolean(data.notifyMeetings), sounds: Boolean(data.notifySounds), preview: Boolean(data.notifyPreview), autoPrivacy: Boolean(data.autoPrivacy), privacyApps: [...form.querySelectorAll('[name="privacyApp"]:checked')].map(input => input.value), mailTextPreview: Boolean(data.mailTextPreview), interfaceScale: Number(data.interfaceScale), debugErrors: Boolean(data.debugErrors), minutes: Number(data.minutes), timeZone: data.timeZone, theme: data.theme, language: data.language };
      next.workSchedule = window.asterWorkSchedule.normalize({ days: [...form.querySelectorAll('[name="workDay"]:checked')].map(input => Number(input.value)), start: data.workStart, end: data.workEnd }, true);
      T.zone(next.timeZone);
      next.privacyShortcut = data.privacyShortcut || '';
      next.blockExternalImages = Boolean(data.blockExternalImages);
      for (const key of ['imageAllow', 'imageDeny']) next[key] = String(data[key] || '').split(/\s+/).filter(Boolean);
      const nextPlacement = data.navigationPlacement === 'bottom' ? 'bottom' : 'sidebar';
      const workChanged = JSON.stringify(next.workSchedule) !== JSON.stringify(window.asterWorkSchedule.normalize(notificationPreferences.workSchedule));
      const grouping = data.mailGrouping === 'threads' ? 'threads' : 'messages';
      const groupingChanged = mailThreadsEnabled() !== (grouping === 'threads');
      const sections = daySummarySections.filter(([key]) => data[`day-${key}`]).map(([key]) => key);
      const note = String(data.dayNote || '').slice(0, 1000);
      const dayChanged = workChanged || note !== daySummaryNote() || daySummarySections.some(([key]) => showDaySection(key) !== sections.includes(key));
      const zoneChanged = next.timeZone !== timeZone;
      const repaint = state.view === 'calendar' && workChanged || zoneChanged || next.theme !== state.theme || next.language !== window.asterI18n.language || nextPlacement !== navigationPlacement;
      const { blockExternalImages, imageAllow, imageDeny } = notificationPreferences;
      notificationPreferences = window.aster ? await api('saveNotifications', next) : { ...next, meetingReminders: notificationPreferences.meetingReminders || [] };
      const imagesChanged = (blockExternalImages === true) !== notificationPreferences.blockExternalImages ||
        JSON.stringify([imageAllow || [], imageDeny || []]) !== JSON.stringify([notificationPreferences.imageAllow, notificationPreferences.imageDeny]);
      if (selected.light !== themePreferences.selected.light || selected.dark !== themePreferences.selected.dark) await syncThemePreferences(selected);
      clearError();
      applyLanguage(next.language);
      navigationPlacement = nextPlacement;
      localPreferences.setItems({
        'aster-navigation-placement-v2': navigationPlacement,
        'aster-mail-grouping': grouping,
        'aster-undo-send-seconds': [5, 10, 20, 30].includes(Number(data.undoSendSeconds)) ? data.undoSendSeconds : 0,
        'aster-day-sections': sections.join(','),
        'aster-day-note': note,
      });
      if (dayChanged || zoneChanged) invalidateDaySummary();
      await applyInterfaceScale(data.interfaceScale);
      timeZone = next.timeZone; localPreferences.setItem('aster-time-zone', timeZone);
      miniMonthCursor = null;
      syncSignature = Boolean(data.syncSignature); localPreferences.setItem('aster-signature-sync', String(syncSignature));
      if (!syncSignature) state.signature = data.signature;
      state.theme = next.theme;
      renderSidebar();
      localPreferences.setItem('aster-signature', state.signature); localPreferences.setItem('aster-theme', state.theme);
      await localSave;
      applyTheme(); $('#modal').close(); toast(tr('Настройки сохранены'));
      if (!ready()) welcome();
      else if (repaint) {
        if (state.view === 'mail') renderMail();
        else if (state.view === 'calendar') { if (zoneChanged) await loadView(); else renderCalendar(); }
        else renderContacts();
      } else if (state.view === 'mail') {
        if (groupingChanged) renderMessages();
        if (imagesChanged && state.selected) renderReader();
        if (dayChanged) { renderDaySummary(); void refreshDaySummary(); }
      }
    }); return;
  }
  if (form.id === 'connect-form') submitForm(form, async data => {
    const address = window.asterServer.address(form.elements.protocol.value, data.server);
    const previous = state.account || loginHint;
    const sameAccount = previous?.server === address.server && previous.username === data.username.trim();
    const useEws = sameAccount && (form.elements.useEws ? form.elements.useEws.checked : previous.useEws === true);
    const connected = await api('connect', { ...data, ...address, remember: Boolean(data.remember), useEws });
    form.elements.password.value = ''; data.password = '';
    applyAccount(connected);
    state.demo = false; state.messages = []; state.selected = null; state.contacts = []; state.events = []; state.folders = [];
    state.query = ''; $('#search').value = ''; $('#modal').close();
    await loadView();
    void showComposeRecovery(true).catch(error => toast(errorText(error)));
  });
  if (form.id === 'event-form') submitForm(form, async data => {
    data.start = T.fromWall(data.start, timeZone).toISOString(); data.end = T.fromWall(data.end, timeZone).toISOString();
    if (new Date(data.end) <= new Date(data.start)) throw new Error(tr('Окончание должно быть позже начала'));
    if (state.demo) window.asterDemo.events.push({ id: `demo-event-${Date.now()}`, title: data.title, start: data.start, end: data.end, location: data.location, preview: data.body, showAs: 'Busy', isOrganizer: true, response: 'Organizer', organizer: { name: tr('Вы'), email: 'you@example.com' } }); else await api('createEvent', data);
    state.week = new Date(data.start); state.view = 'calendar'; state.query = ''; $('#search').value = ''; $('#modal').close(); toast(state.demo ? tr('Демо: встреча создана') : tr('Встреча создана в Exchange')); await loadView();
  });
  if (form.id === 'contact-form') submitForm(form, async data => {
    if (state.demo) window.asterDemo.contacts.push({ id: `c-${Date.now()}`, ...data }); else await api('createContact', data);
    state.view = 'contacts'; state.query = ''; $('#search').value = ''; $('#modal').close(); toast(state.demo ? tr('Демо: контакт добавлен') : tr('Контакт сохранён в Exchange')); await loadView();
  });
});
function applyAccount(value) {
  const recoveryButton = $('#compose-recovery-open');
  if (recoveryButton) recoveryButton.hidden = !value;
  resetDaySummary(); state.dayOverviewOpen = false;
  closeMailAttachmentPreview();
  loginHint = value ? { server: value.server, username: value.username, useEws: value.useEws === true } : null;
  connectionState = { status: value ? 'connected' : 'disconnected' };
  state.recoverView = null; state.recoverMessage = null;
  state.mailSearch = null;
  window.asterMailFind?.reset();
  state.generation++; messageOpenSequence++; readingMessages.clear();
  state.mailViewKey = null;
  if (typeof resetMailRefreshState === 'function') resetMailRefreshState();
  if (typeof resetMailBatchState === 'function') resetMailBatchState();
  if (typeof cancelComposeRecovery === 'function') cancelComposeRecovery();
  if (typeof cancelComposeSendDelay === 'function') cancelComposeSendDelay();
  if (typeof modalBusy !== 'undefined') modalBusy = false;
  if (typeof pendingMcpPreferences !== 'undefined') pendingMcpPreferences = null;
  const activeModal = $('#modal');
  if (activeModal?.open && typeof activeModal.close === 'function') activeModal.close();
  if (typeof toastTimer !== 'undefined') { clearTimeout(toastTimer); toastTimer = undefined; const toastNode = $('#toast'); if (toastNode) toastNode.hidden = true; }
  connectedModules = [];
  localValues = value?.localData || {}; localSave = Promise.resolve();
  const { localData, notifications, ...identity } = value || {};
  state.account = value ? identity : null; state.demo = false; demoWaitingReplies = []; demoMailReminders = []; state.waitingRepliesCount = 0;
  mailSelection.clear(); mailSelectionScope = ''; expandedMailThreads.clear(); mailThreadScope = '';
  state.messages = []; state.selected = null; state.contacts = []; state.events = []; state.folders = [];
  state.folder = 'inbox'; state.view = 'mail'; state.filter = 'all'; state.offset = 0; state.more = false;
  state.signature = localPreferences.getItem('aster-signature') || '';
  state.theme = localPreferences.getItem('aster-theme') || 'light';
  if (notifications?.language) applyLanguage(notifications.language);
  notificationPreferences = notifications || { mail: true, meetings: true, sounds: true, minutes: 15, preview: true, mailTextPreview: true };
  timeZone = notificationPreferences.timeZone || 'system';
  calendarPreference = localPreferences.getItem('aster-calendar-view') || 'auto';
  navigationPlacement = localPreferences.getItem('aster-navigation-placement-v2') === 'bottom' ? 'bottom' : 'sidebar';
  syncSignature = localPreferences.getItem('aster-signature-sync') === 'true';
  sidebarCollapsed = localPreferences.getItem('aster-sidebar-collapsed') === 'true';
  closeAttachmentPreview();
  composeData?.editor?.dispose();
  serverSignature = null; composeData = null; activeMeeting = null; meetingEdit = null; meetingRequest++;
  moveRuleContext = null; mailDrag = null; mailPeopleChoices = []; contactCardContext = null; state.searchObjects = null;
  restoreMailListWidth();
  const savedScale = Number(localPreferences.getItem('aster-interface-scale')) || 1;
  void applyInterfaceScale(savedScale >= 0.8 && savedScale <= 2 ? savedScale : 1, false).catch(showError);
  colleagueData = []; directoryResults = []; directoryRequest++; colleagueRequest++;
  state.query = ''; $('#search').value = ''; renderMailAlerts([]);
  $('#people-search-suggestions')?.replaceChildren();
  applyTheme(); renderSidebar();
  void refreshWaitingReplyCount();
  void loadModuleContributions().catch(showError);
  if (window.aster?.onThemeChanged) void syncThemePreferences().catch(showError);
}
async function boot() {
  applyTheme();
  window.aster?.onThemeChanged?.(receiveThemeChange);
  if (isComposeWindow && window.aster) return bootComposeWindow();
  // Menu actions can arrive as soon as the page loads, before boot IPC resolves.
  window.aster?.onMcpHelp?.(() => { void openMcpSettings().catch(showError); });
  window.aster?.onMcpState?.(() => { void refreshMcpSettings().catch(showError); });
  if (window.aster) await api('setLanguage', { language: window.asterI18n.language });
  installMailLayout();
  renderSidebar(); welcome();
  if (window.aster) {
    window.aster.onComposeSaved?.(() => {
      if (!ready() || state.view !== 'mail') return;
      void refreshMailFolders(state.generation);
      if (!$('#modal').open && !state.selected && ['sentitems', 'drafts'].includes(state.folder)) void loadView().catch(showError);
    });
    window.aster.onUpdate(receiveUpdate);
    receiveUpdate(await api('updateState'));
    window.aster.onPrivacy?.(receivePresentation);
    try { await syncThemePreferences(); }
    catch (error) { showError(error); }
    const savedSettings = await api('notificationSettings');
    receivePresentation(savedSettings);
    timeZone = savedSettings.timeZone || 'system';
    notificationPreferences = savedSettings;
    window.aster.onSound(playSound);
    window.aster.onMailAlerts(renderMailAlerts);
    window.aster.onWaitingReplies?.(receiveWaitingReplyCount);
    window.aster.onInbox(snapshot => { void receiveInbox(snapshot); });
    window.aster.onMailboxChanged?.(snapshot => { void receiveMailboxChange(snapshot); });
    window.aster.onCalendarChanged?.(snapshot => { void receiveCalendarChange(snapshot); });
    window.aster.onMcpAccountRetired?.(snapshot => {
      if (snapshot.sessionId !== state.account?.sessionId) return;
      applyAccount(null); welcome();
    });
    window.aster.onConnection?.(receiveConnection);
    window.aster.onModuleAction?.(receiveModuleAction);
    renderMailAlerts(await api('mailAlerts'));
    window.aster.onNavigate(async data => {
      try {
      if (receiveMailReminderNavigation(data)) return;
      if (data.view === 'mail' && data.dayModule) {
        if ($('#modal').open) return;
        const module = connectedModules.find(item => item.id === data.dayModule && item.enabled && data.sessionId === (item.sessionId || state.account?.sessionId));
        if (!module) return;
        await loadModuleContributions().catch(() => {});
        window.asterModuleDay?.open(module.id);
        return;
      }
      if (!['mail', 'calendar'].includes(data.view)) return;
      if ($('#modal').open) { toast(tr('Сначала завершите работу с открытым окном. Уведомление сохранено в клиенте.')); return; }
      state.filter = 'all';
      state.view = data.view; state.folder = 'inbox'; state.query = ''; $('#search').value = '';
      if (data.date) state.week = new Date(data.date);
      const loading = loadView(), generation = state.generation;
      await loading;
      if (generation !== state.generation || state.view !== data.view || $('#modal').open) return;
      if (data.id) {
        if (!state.messages.some(m => m.id === data.id)) {
          const message = await api('message', { id: data.id });
          if (generation !== state.generation || $('#modal').open) return;
          state.messages.push(message);
        }
        await openMessage(data.id, generation);
        if (generation === state.generation) await api('dismissMailAlert', { id: data.id });
      }
      if (data.eventId && state.view === 'calendar') {
        const event = state.events.find(item => item.id === data.eventId) || await api('event', { id: data.eventId });
        if (generation === state.generation && !$('#modal').open) await openMeeting(event);
      }
      } catch (error) { showError(error); }
    });
    try { loginHint = await api('loginHint'); } catch (error) { showError(error); }
    try { const restored = await api('restore'); if (restored) { applyAccount(restored); await loadView(); await showComposeRecovery(true).catch(error => toast(errorText(error))); } }
    catch (error) { showError(error); }
  }
}
function preserveListFocus(container) {
  const active = document.activeElement;
  if (!container?.contains(active)) return () => {};
  const identity = { ...active.dataset };
  const selector = 'button,input[type="checkbox"],summary[data-search-summary]';
  const buttons = [...container.querySelectorAll(selector)], index = buttons.indexOf(active);
  return () => {
    const replacements = [...container.querySelectorAll(selector)];
    const replacement = active.isConnected ? active : replacements.find(button => Object.entries(identity).every(([key, value]) => button.dataset[key] === value)) || (container.id === 'messages' && identity.action === 'message' ? $('#reader') : replacements[Math.min(index, replacements.length - 1)]);
    if (replacement?.id === 'reader') replacement.tabIndex = -1;
    replacement?.focus({ preventScroll: true });
  };
}
let modalDirty = false;
function setModalDirty(value) {
  modalDirty = value;
  window.aster?.setUnsavedChanges?.(value);
  if (value && composeData?.recoveryId) scheduleComposeRecovery();
}
function markModalDirty() { setModalDirty(true); }
function confirmDiscardChanges() {
  return !modalDirty || confirm(tr('Закрыть без сохранения изменений?'));
}
for (const name of ['input', 'change']) document.addEventListener(name, event => {
  if (event.target.closest('#compose-form, #event-form, #meeting-reminder-form, #meeting-local-reminders-form')) setModalDirty(true);
});
$('#modal').addEventListener('close', () => {
  if ($('#modal').open) return;
  if (typeof teardownSettingsSearch === 'function') teardownSettingsSearch();
  if (typeof settingsSeenPending !== 'undefined' && settingsSeenPending) {
    settingsSeenPending = false;
    localPreferences.setItem('aster-settings-seen', SETTINGS_SEEN_VERSION);
  }
  watchPageEnds($('#modal'));
  composeData?.editor?.dispose();
  if (typeof unmountModuleViews === 'function') unmountModuleViews(); closeAttachmentPreview(); setModalDirty(false); resumeConnectionReads();
  if (pendingMcpPreferences) {
    const request = pendingMcpPreferences; pendingMcpPreferences = null;
    setTimeout(() => { void window.asterMcpUI(request).catch(() => {}); }, 0);
  }
});
document.addEventListener('click', event => {
  if (event.target.closest('[data-action="planner-slot"]') && $('#event-form')) setModalDirty(true);
  if (!event.target.closest('[data-action="meeting-return"]') || !modalDirty) return;
  if (modalBusy || !confirmDiscardChanges()) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  setModalDirty(false);
}, true);
window.addEventListener('beforeunload', event => {
  if (!modalDirty || window.aster) return;
  event.preventDefault(); event.returnValue = '';
});
new ResizeObserver(() => {
  if (!isComposeWindow && narrowSidebar !== (window.innerWidth <= 900)) { narrowSidebar = window.innerWidth <= 900; compactSidebarExpanded = false; renderSidebar(); }
  if (state.view === 'mail' && $('#messages')) { applyMailListWidth(); applyReaderDensity(); }
  if (state.view === 'calendar' && ready() && $('#calendar-mode') && calendarMode() !== renderedCalendarMode) void loadView();
}).observe($('#workspace'));
setInterval(() => { if (state.view === 'contacts' && ready()) void refreshColleagues(); }, 60000);
boot().catch(showError).finally(enableUpdatePrompts);

let expandedMailThreads = new Set(), mailThreadScope = '';
function mailThreadsEnabled() { return localPreferences.getItem('aster-mail-grouping') === 'threads'; }
function mailThreadRows(items) {
  const scope = mailSelectionKey();
  if (scope !== mailThreadScope) { mailThreadScope = scope; expandedMailThreads.clear(); }
  const groups = new Map(), membership = new Map();
  if (mailThreadsEnabled()) {
    for (const message of items) {
      if (!message.conversationId || isDraftMessage(message)) continue;
      if (!groups.has(message.conversationId)) groups.set(message.conversationId, []);
      const group = groups.get(message.conversationId);
      group.push(message); membership.set(message.id, group);
    }
  }
  return items.flatMap(message => {
    const group = membership.get(message.id);
    if (!group || group.length < 2) return [{ message }];
    if (group[0] !== message) return [];
    const expanded = expandedMailThreads.has(message.conversationId);
    return [{ message, group, expanded }, ...(expanded ? group.slice(1).map(message => ({ message, member: true })) : [])];
  });
}
async function openMailConversation() {
  const message = state.selected;
  if (!message?.conversationId || $('#modal').open) return;
  const account = state.account, generation = state.generation;
  modal(tr('Вся беседа'), '', '<div id="mail-conversation-items" role="status"></div>');
  const target = $('#mail-conversation-items');
  const current = () => target.isConnected && $('#modal').open && state.account === account && state.generation === generation && state.selected === message;
  target.textContent = tr('Загрузка…');
  try {
    const result = state.demo
      ? { items: window.asterDemo.messages.filter(item => item.conversationId === message.conversationId && !item.isDraft) }
      : await api('conversation', { id: message.conversationId });
    if (!current()) return;
    const items = [...result.items];
    if (!items.some(item => item.id === message.id)) items.push(message);
    items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const folderName = item => state.folders.find(folder => folder.id === item.parentId)?.name || systemFolders.find(([id]) => id === item.folder)?.[1] || '';
    target.removeAttribute('role');
    target.innerHTML = `${result.limited ? `<p class="form-note">${tr('Показано до 200 писем, полученных от Exchange.')}</p>` : ''}<div class="conversation-list">${items.map((item, index) => `<button type="button" class="secondary" data-conversation-index="${index}"><strong>${esc(item.subject)}</strong><span>${esc([item.from?.name || item.from?.email, folderName(item), dateFormat(item.date, { dateStyle: 'short', timeStyle: 'short' })].filter(Boolean).join(' · '))}</span></button>`).join('')}</div>`;
    target.addEventListener('click', event => {
      const button = event.target.closest('[data-conversation-index]');
      if (!button || !current()) return;
      const item = items[Number(button.dataset.conversationIndex)];
      $('#modal').close();
      void openMessage(item.id, generation, { fromConversation: item });
    });
  } catch (error) {
    if (current()) target.textContent = errorText(error);
  }
}

function toggleMailThread(id) {
  const button = [...document.querySelectorAll('[data-action="mail-thread"]')].find(button => button.dataset.id === id);
  if (!button) return;
  if (button.getAttribute('aria-expanded') === 'true') expandedMailThreads.delete(id);
  else expandedMailThreads.add(id);
  renderMessages();
}

function mailAttachments(message) {
  if (!message.attachments?.length) return '';
  const card = file => {
    const extension = /\.([a-z0-9]{1,8})$/i.exec(file.name || '')?.[1].toUpperCase() || 'FILE';
    const type = /^(PDF)$/.test(extension) ? 'pdf' : /^(DOCX?|ODT|RTF)$/.test(extension) ? 'document' : /^(XLSX?|CSV|ODS)$/.test(extension) ? 'sheet' : /^(JPE?G|PNG|GIF|WEBP|HEIC)$/.test(extension) ? 'image' : /^(ZIP|RAR|7Z|TAR|GZ)$/.test(extension) ? 'archive' : 'file';
    return `<article class="mail-attachment"><span class="file-extension extension-${type}">${esc(extension)}</span><button type="button" class="attachment-open" data-action="preview-attachment" data-id="${esc(file.id)}" aria-label="${tr("Открыть вложение:")} ${esc(file.name)}" title="${tr("Предпросмотр вложения:")} ${esc(file.name)}">${esc(file.name)}</button><small>${bytes(file.size || 0)}</small><button type="button" data-action="attachment" data-id="${esc(file.id)}" data-name="${esc(file.name)}" aria-label="${tr("Сохранить как:")} ${esc(file.name)}">${tr("Сохранить как…")}</button></article>`;
  };
  const files = message.attachments;
  return `<section class="mail-attachments-top" aria-label="${tr("Вложения письма")}">${card(files[0])}${files.length > 1 ? `<details class="attachment-more"><summary><span class="attachment-expand">${tr("Все вложения (")}${files.length})</span><span class="attachment-collapse">${tr("Свернуть вложения")}</span></summary><div class="attachment-rest">${files.slice(1).map(card).join('')}</div></details>` : ''}</section>`;
}
let closeMailAttachmentPreview = () => {};
async function previewMailAttachment(button) {
  const message = state.selected, file = message?.attachments?.find(file => file.id === button.dataset.id);
  const reader = $('#reader'), scroll = reader?.querySelector('.reader-scroll');
  if (!file || !scroll || reader.querySelector('.reader-attachment-preview')) return;
  const generation = state.generation, account = state.account;
  const scrollTop = scroll.scrollTop;
  const panel = document.createElement('section'); panel.className = 'reader-attachment-preview';
  panel.setAttribute('aria-label', `${tr('Предпросмотр вложения:')} ${file.name}`);
  panel.innerHTML = `<header><button type="button" class="secondary" data-close-mail-preview>${tr('К письму')}</button><strong>${esc(file.name)}</strong><button type="button" class="secondary" data-open-file hidden>${tr('Открыть в системном приложении')}</button></header><div class="reader-attachment-body" role="status">${tr('Загружаем предпросмотр…')}</div>`;
  const body = panel.querySelector('.reader-attachment-body'), find = reader.querySelector('.mail-find'), findButton = reader.querySelector('[data-mail-find]');
  const findHidden = find?.hidden;
  scroll.hidden = true; if (find) find.hidden = true; if (findButton) findButton.disabled = true;
  reader.append(panel);
  const current = () => panel.isConnected && state.selected === message && state.account === account && state.generation === generation;
  function close() {
    closeMailAttachmentPreview = () => {};
    if (window.aster && state.account === account) void api('composeAttachment', { action: 'close' }).catch(() => {});
    panel.remove();
    if (!scroll.isConnected) return;
    scroll.hidden = false; scroll.scrollTop = scrollTop;
    if (find) find.hidden = findHidden; if (findButton) findButton.disabled = false;
    if (button.isConnected) button.focus({ preventScroll: true });
  }
  closeMailAttachmentPreview = close;
  const back = panel.querySelector('[data-close-mail-preview]'); back.onclick = close; back.focus();
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } });
  const open = panel.querySelector('[data-open-file]');
  open.onclick = async () => {
    if (!current()) return;
    open.disabled = true;
    try {
      if (state.demo) toast(tr('Демо: открытие вымышленных вложений недоступно'));
      else await api('openAttachment', { id: file.id, ref: ref(message) });
    } catch (error) { if (current()) showError(error); }
    finally { if (current()) open.disabled = false; }
  };
  try {
    const result = state.demo ? file.type?.startsWith('image/') ? { kind: 'image', dataURL: file.previewUrl || '../assets/icon.png' }
      : /\.(txt|log|md|csv|json)$/i.test(file.name) ? { kind: 'text', text: file.previewText || tr('Это демонстрационное вложение Aster Mail. Реальные файлы загружаются из Exchange.') } : { kind: 'external' }
      : await api('composeAttachment', { action: 'open-or-preview', source: ref(message), id: file.id });
    if (!current()) return;
    if (result.kind === 'external') {
      close();
      if (state.demo) toast(tr('Демо: открытие вымышленных вложений недоступно'));
      return;
    }
    open.hidden = false;
    body.replaceChildren();
    body.removeAttribute('role');
    if (result.kind === 'image') {
      const image = document.createElement('img'); image.alt = file.name; image.src = result.dataURL; body.append(image);
    } else if (result.kind === 'text') {
      const pre = document.createElement('pre'); pre.textContent = result.text; body.append(pre);
      if (result.truncated) { const note = document.createElement('p'); note.textContent = tr('Показаны первые 100 КБ файла.'); body.append(note); }
    } else if (result.kind === 'pdf') body.textContent = tr('PDF открыт в отдельном окне предпросмотра.');
  } catch (error) { if (current()) body.textContent = errorText(error); }
}
function applyReaderDensity() {
  const compact = window.innerHeight <= 650;
  for (const details of document.querySelectorAll('.mail-attachments-details')) {
    if (details.dataset.compact === String(compact)) continue;
    details.dataset.compact = String(compact);
    details.open = !compact;
  }
  const toolbar = document.querySelector('#reader .reader-toolbar');
  if (!toolbar) return;
  const actions = toolbar.querySelector('.reader-more-actions'), wasOpen = actions?.open;
  toolbar.classList.toggle('compact-actions', false);
  if (actions) actions.open = true;
  const collapsed = compact || toolbar.scrollWidth > toolbar.clientWidth;
  toolbar.classList.toggle('compact-actions', collapsed);
  if (actions) {
    actions.open = actions.dataset.compact === String(collapsed) ? wasOpen : !collapsed;
    actions.dataset.compact = String(collapsed);
  }
}
function renderSignaturePreview(target, signature) {
  if (!target) return;
  if (!signature.html) { target.textContent = signature.text; return; }
  window.asterRichContent.render(target, signature.html, { dark: state.theme === 'dark', adaptToTheme: true, title: tr('Подпись OWA'), loadImages: async () => ({ images: signature.images || {}, errors: signature.errors || {} }), openLink: url => window.aster ? api('openLink', { url }).catch(showError) : undefined });
  if (Object.keys(signature.errors || {}).length) { const note = document.createElement('p'); note.className = 'form-error'; note.textContent = tr('Не все картинки подписи доступны. Обновите подпись перед отправкой.'); target.append(note); }
}
const pendingReturnLater = new WeakSet();
async function returnToMessageLater(button) {
  const message = state.selected;
  if (!message || isDraftMessage(message) || pendingReturnLater.has(message)) return;
  const account = state.account, generation = state.generation, sequence = messageOpenSequence;
  const folder = state.query ? null : state.folder;
  const current = () => account === state.account && generation === state.generation;
  pendingReturnLater.add(message); button.disabled = true;
  try {
    if (readingMessages.has(message.id)) await readingMessages.get(message.id);
    if (!current() || sequence !== messageOpenSequence || state.selected !== message) return;
    if (!state.demo) {
      const updated = await api('change', { ref: ref(message), field: 'IsRead', value: false });
      if (!current()) return;
      message.changeKey = updated.changeKey || message.changeKey;
    }
    applyMessageRead(message, false, folder);
    if (sequence === messageOpenSequence && state.selected === message && !document.querySelector('dialog[open]')) {
      returnToMailList();
      toast(tr('Письмо оставлено непрочитанным. Вернитесь к нему позже.'));
    } else renderMessages();
    renderSidebar();
  } catch (error) { if (current()) throw error; }
  finally { pendingReturnLater.delete(message); if (button.isConnected) button.disabled = false; }
}
function navigateMailMessage(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  if (state.view !== 'mail' || mailBatchBusy || document.querySelector('dialog[open]')) return;
  const target = event.target;
  if (target.closest('.reader-attachment-preview')) return;
  if (target.isContentEditable || target.closest('input,textarea,select,[role="slider"],[role="separator"]')) return;
  const frame = target.ownerDocument?.defaultView?.frameElement;
  if (!target.closest('#messages,#reader') && !(target === document.body && state.selected) && !(frame?.isConnected && frame.matches('#reader .email-frame'))) return;
  const buttons = [...document.querySelectorAll('#messages .message-open')];
  const grouped = mailThreadsEnabled();
  const selected = state.selected?.id, direction = event.key === 'ArrowDown' ? 1 : -1;
  const threadOrder = grouped && (!selected || buttons.some(button => button.dataset.id === selected));
  // Keep the selected message's original position when it leaves the unread filter.
  const order = threadOrder ? buttons.map(button => button.dataset.id) : state.messages.map(message => message.id);
  const candidates = new Set(grouped ? buttons.map(button => button.dataset.id) : filteredMessages().map(message => message.id));
  const current = order.indexOf(selected);
  const remaining = direction > 0 ? order.slice(current + 1) : order.slice(0, current < 0 ? order.length : current).reverse();
  const next = remaining.find(id => candidates.has(id));
  event.preventDefault();
  if (!next) return;
  void openMessage(next);
  const button = [...document.querySelectorAll('#messages .message-open')].find(button => button.dataset.id === next);
  const reader = $('#reader');
  reader.tabIndex = -1;
  reader.focus({ preventScroll: true });
  button?.scrollIntoView({ block: 'nearest' });
}
document.addEventListener('keydown', navigateMailMessage);

let mailContextMenu;
function closeMailContextMenu(restoreFocus = false) {
  const opener = mailContextMenu?.opener;
  mailContextMenu?.remove(); mailContextMenu = null;
  if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
}
function showMailContextMenu(row, x, y) {
  if (mailBatchBusy || $('#modal').open) return;
  const message = state.messages.find(item => item.id === row.dataset.id); if (!message) return;
  closeMailContextMenu(); closeFolderMenu();
  const account = state.account, scope = mailSelectionKey(), generation = state.generation;
  const ids = mailActionIds(message.id);
  const hasDraft = state.messages.some(item => ids.includes(item.id) && isDraftMessage(item));
  const batchActions = new Set(['read', 'unread', 'archive', 'trash']);
  const actions = [['open', tr('Открыть письмо')], ['select', tr('Выбрать письмо')], [message.read ? 'unread' : 'read', message.read ? tr('Пометить непрочитанным') : tr('Пометить прочитанным')], ['archive', tr('В архив')], ['trash', tr('В корзину')], ['rule', tr('Создать правило для отправителя')]];
  const menu = document.createElement('div'); mailContextMenu = menu; menu.opener = row.querySelector('.message-open');
  menu.className = 'folder-context-menu mail-context-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', tr('Действия с письмом'));
  menu.innerHTML = actions.map(([action, label]) => `<button type="button" role="menuitem" tabindex="-1" data-mail-context="${action}" ${hasDraft && ['read','unread'].includes(action) || !state.query && (action === 'archive' && state.folder === 'archive' || action === 'trash' && state.folder === 'deleteditems') ? 'disabled' : ''}>${esc(ids.length > 1 && batchActions.has(action) ? `${label} (${ids.length})` : label)}</button>`).join('');
  document.body.append(menu);
  const bounds = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - bounds.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - bounds.height - 8))}px`;
  menu.onclick = event => {
    const button = event.target.closest('[data-mail-context]'); if (!button || button.disabled) return;
    const action = button.dataset.mailContext; closeMailContextMenu();
    if (account !== state.account || scope !== mailSelectionKey() || generation !== state.generation || mailBatchBusy || !state.messages.some(item => item.id === message.id)) return;
    if (action === 'open') void openMessage(message.id).catch(showError);
    else if (action === 'select') selectMailMessage(message.id);
    else if (action === 'rule') ruleAfterMove(message, message.parentId || state.folder, false);
    else void runMailBatch(action, undefined, ids).catch(showError);
  };
  menu.querySelector('button:not(:disabled)').focus();
}
document.addEventListener('contextmenu', event => {
  const row = event.target.closest('#messages .message-row[data-id]'); if (!row) return;
  event.preventDefault(); showMailContextMenu(row, event.clientX, event.clientY);
});
document.addEventListener('pointerdown', event => { if (mailContextMenu && !mailContextMenu.contains(event.target)) closeMailContextMenu(); });
document.addEventListener('scroll', event => { if (mailContextMenu && !mailContextMenu.contains(event.target)) closeMailContextMenu(); }, true);
window.addEventListener('blur', () => closeMailContextMenu());
window.addEventListener('resize', () => closeMailContextMenu());
document.addEventListener('keydown', event => {
  const row = event.target.closest('#messages .message-row[data-id]');
  if (row && (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) {
    event.preventDefault(); const bounds = row.getBoundingClientRect(); showMailContextMenu(row, bounds.right, bounds.top); return;
  }
  if (!mailContextMenu) return;
  if (event.key === 'Escape') { event.preventDefault(); closeMailContextMenu(true); return; }
  if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const buttons = [...mailContextMenu.querySelectorAll('button:not(:disabled)')], index = buttons.indexOf(document.activeElement);
  buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
});

async function toggleMailProperty(id, field) {
  const account = state.account, demo = state.demo, generation = state.generation;
  const listed = state.messages.find(item => item.id === id);
  const message = listed || (state.selected?.id === id ? state.selected : null);
  if (!message) return;
  const current = () => account === state.account && demo === state.demo && generation === state.generation && (listed ? state.messages.includes(listed) : state.selected?.id === id);
  if (readingMessages.has(id)) await readingMessages.get(id);
  if (!current()) return;
  const key = field === 'Flag' ? 'flagged' : 'importance', value = field === 'Flag' ? !message.flagged : message.importance === 'High' ? 'Normal' : 'High';
  if (!demo) { const updated = await api('change', { ref: ref(message), field, value }); if (!current()) return; message.changeKey = updated.changeKey || message.changeKey; }
  if (!current()) return;
  if (listed && field === 'Flag' && message.flagged && state.filter === 'flagged') state.offset = Math.max(0, state.offset - 1);
  message[key] = value;
  if (state.selected?.id === id) Object.assign(state.selected, { [key]: value, changeKey: message.changeKey });
  if (demo) window.asterDemo.messages.find(item => item.id === id)[key] = value;
  renderMessages(); if (state.selected?.id === id) renderReader();
}
let moveRuleContext;
function ruleAfterMove(message, folder, moved = true) {
  const name = systemFolders.find(f => f[0] === folder)?.[1] || (state.demo ? window.asterDemo.folders : state.folders).find(f => f.id === folder)?.name || tr('Выбранная папка');
  moveRuleContext = { sender: message.from.email, folder };
  modal(moved ? tr('Письмо перемещено') : tr('Создать правило для отправителя'), `${tr("Папка:")} ${name}`, `<form id="mail-rule-form">${field('name', tr('Название правила'), `${tr("Письма от")} ${message.from.name || message.from.email}`.slice(0, 100), 'text', true)}${field('sender', tr('Отправитель'), message.from.email, 'email', true)}${field('subject', tr('Тема содержит · необязательно'))}<label class="checkbox"><input type="checkbox" name="move" ${moved ? 'checked' : ''}>${tr('Перемещать в указанную папку')}</label><label class="checkbox"><input type="checkbox" name="markRead" ${moved ? '' : 'checked'}>${tr('Отмечать как прочитанное')}</label><p class="form-note">${tr('Выберите одно или оба действия. Правило применяется только к новым входящим от этого отправителя; при указанной теме должны совпасть оба условия. Существующие письма и правила сохраняются.')}</p>${formError()}<div class="modal-footer"><button type="button" class="secondary" data-action="close">${tr("Без правила")}</button>${state.account?.useEws === false ? `<button type="button" class="secondary" data-action="open-owa" data-owa-section="rules">${tr('Открыть правила в OWA')}</button>` : ''}<button class="primary" type="submit">${tr("Создать правило на сервере")}</button></div></form>`);
}
let mailMoveContext;
document.addEventListener('click', event => {
  if (!event.target.closest('[data-mail-move]') || !state.selected || $('#modal').open) return;
  const message = state.selected;
  mailMoveContext = { id: message.id, generation: state.generation };
  const choices = [];
  const visit = (nodes, path = '') => {
    for (const node of nodes) {
      const label = path ? `${path} / ${node.name}` : node.name;
      if ((state.query || node.key !== state.folder) && node.id !== message.parentId) choices.push(`<option value="${esc(node.key)}">${esc(label)}</option>`);
      visit(node.children, label);
    }
  };
  visit(window.asterFolders.tree(state.demo ? window.asterDemo.folders : state.folders, systemFolders));
  modal(tr('Переместить письмо'), message.subject, `<form id="mail-move-form"><label class="field"><span>${tr("Папка назначения")}</span><select name="folder" required>${choices.join('')}</select></label>${formError()}<div class="modal-footer"><button type="button" class="secondary" data-action="close">${tr("Отмена")}</button><button type="submit" class="primary">${tr("Переместить")}</button></div></form>`);
  $('#mail-move-form select').focus();
});
document.addEventListener('submit', event => {
  if (event.target.id !== 'mail-move-form') return;
  event.preventDefault();
  const context = mailMoveContext;
  void submitForm(event.target, async data => {
    if (!context || context.generation !== state.generation) throw new Error(tr('Папка изменилась. Откройте перенос заново.'));
    await moveDroppedMail(context.id, data.folder);
    $('#modal').close();
  });
});
async function moveDroppedMail(id, destination) {
  const message = state.messages.find(item => item.id === id);
  if (!message || (!state.query && destination === state.folder)) return;
  const snapshot = structuredClone(message);
  if (readingMessages.has(id)) await readingMessages.get(id);
  if (state.demo) window.asterDemo.messages.find(item => item.id === id).folder = destination;
  else await api('move', { ref: ref(message), folder: destination });
  await loadView({ preserveMailPosition: true });
  if (!$('#modal').open) ruleAfterMove(snapshot, destination); else toast(tr('Письмо перемещено'));
}

function preserveMailListPosition(list) {
  if (!list?.scrollTop) return () => {};
  const scroll = list.scrollTop, viewport = list.getBoundingClientRect();
  const visibleRows = new Map();
  for (const row of list.querySelectorAll('.message-row')) {
    const { top, bottom } = row.getBoundingClientRect();
    if (top >= viewport.bottom) break;
    if (bottom > viewport.top) visibleRows.set(row.dataset.id, top - viewport.top);
  }
  return () => {
    const next = $('#messages');
    const anchor = [...next.querySelectorAll('.message-row')].find(row => visibleRows.has(row.dataset.id));
    next.scrollTop = anchor ? next.scrollTop + anchor.getBoundingClientRect().top - next.getBoundingClientRect().top - visibleRows.get(anchor.dataset.id) : scroll;
  };
}
// Pointer capture also works inside macOS webviews that do not expose HTML drag sessions.
let mailDrag = null, suppressMailClick = false;
function clearMailDrag() {
  document.querySelectorAll('.folder-drop-target,.mail-dragging').forEach(el => el.classList.remove('folder-drop-target', 'mail-dragging'));
  mailDrag = null;
}
document.addEventListener('pointerdown', event => {
  const row = event.target.closest('.message-row[data-id]');
  if (!row || mailBatchBusy || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.pointerType === 'touch' || event.target.closest('.message-quick-actions,.mail-select') || $('#modal').open) return;
  mailDrag = { ids: mailActionIds(row.dataset.id), scope: mailSelectionKey(), generation: state.generation, row, x: event.clientX, y: event.clientY, moved: false, pointer: event.pointerId };
  (event.target.closest('.message-open') || row).setPointerCapture(event.pointerId);
});
document.addEventListener('pointermove', event => {
  if (!mailDrag || event.pointerId !== mailDrag.pointer) return;
  if (!mailDrag.moved && Math.hypot(event.clientX - mailDrag.x, event.clientY - mailDrag.y) < 8) return;
  mailDrag.moved = true; mailDrag.row.classList.add('mail-dragging'); event.preventDefault();
  document.querySelectorAll('.folder-drop-target').forEach(el => el.classList.remove('folder-drop-target'));
  document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-action="folder"]')?.classList.add('folder-drop-target');
});
document.addEventListener('pointerup', event => {
  if (!mailDrag || event.pointerId !== mailDrag.pointer) return;
  const drag = mailDrag, folder = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-action="folder"]');
  clearMailDrag();
  if (!drag.moved) return;
  suppressMailClick = true; setTimeout(() => { suppressMailClick = false; }, 0);
  event.preventDefault();
  if (!folder || drag.scope !== mailSelectionKey() || drag.generation !== state.generation || mailBatchBusy) return;
  const destination = folder.dataset.folder;
  if (!state.query && destination === state.folder) return;
  if (drag.ids.length === 1) void moveDroppedMail(drag.ids[0], destination).catch(showError);
  else void runMailBatch('move', destination, drag.ids).catch(showError);
});
document.addEventListener('pointercancel', clearMailDrag);
document.addEventListener('click', event => { if (suppressMailClick) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
document.addEventListener('submit', event => {
  if (event.target.id !== 'mail-rule-form') return;
  event.preventDefault(); const context = moveRuleContext;
  if (event.target.querySelector('[type="submit"]').disabled) return;
  submitForm(event.target, async data => {
    if (!data.move && !data.markRead) throw new Error(tr('Выберите хотя бы одно действие правила'));
    if (!state.demo) {
      try { await api('createMailRule', { name: data.name, sender: data.sender, subject: data.subject, ...(data.move ? { folder: context.folder } : {}), markRead: Boolean(data.markRead) }); }
      catch (error) {
        if (state.account?.useEws === false) event.target.querySelector('[type="submit"]').disabled = true;
        throw error;
      }
    }
    $('#modal').close(); toast(state.demo ? tr('Демо: серверное правило не создавалось') : tr('Правило создано в Exchange'));
  });
});

// Replace the polled first page and retain only the known contiguous older tail.
function mergeInboxPage(current, page) {
  const head = page.items;
  if (!page.more || current.length <= 50 || !head.length) return [...head];
  const boundary = current.findIndex(message => message.id === head[head.length - 1].id);
  if (boundary < 0) return [...head];
  const seen = new Set(head.map(message => message.id));
  return [...head, ...current.slice(boundary + 1).filter(message => !seen.has(message.id))];
}
async function receiveMailboxChange(snapshot) {
  if (state.demo || !state.account?.sessionId || snapshot.sessionId !== state.account.sessionId) return;
  mailWriteEpoch++;
  agentMailSession = snapshot.busy ? snapshot.sessionId : null;
  if (snapshot.busy) {
    if (state.view === 'mail') { state.generation++; state.mailLoading = 0; }
    return;
  }
  const generation = state.generation, account = state.account, epoch = mailWriteEpoch;
  void refreshMailFolders(generation);
  if (state.view !== 'mail' || state.mailLoading) return;
  if (!$('#messages')) { void loadView().catch(showError); return; }
  try {
    const criteria = state.mailSearch?.query === state.query ? state.mailSearch.criteria : null;
    const page = state.query ? await searchMailbox(state.query, state.filter, 0, criteria) : await api('messages', { folder: state.folder, filter: state.filter, offset: 0, refresh: true });
    if (account !== state.account || generation !== state.generation || epoch !== mailWriteEpoch || mailboxWriting() || !$('#messages')) return;
    const list = $('#messages'), scroll = list.scrollTop;
    state.messages = page.items; state.more = page.more; state.offset = page.nextOffset ?? page.items.length;
    renderMessages(); list.scrollTop = scroll;
    // The reader and any open compose dialog remain mounted, even after a move.
  } catch { /* Keep the current list usable; ordinary reads can refresh it later. */ }
}
let mailRefreshPending = false, mailRefreshToken = 0;
function resetMailRefreshState() { mailRefreshToken++; mailRefreshPending = false; }
async function receiveInbox(snapshot) {
  if (state.demo || !state.account?.sessionId || snapshot.sessionId !== state.account.sessionId || mailboxWriting()) return;
  if (typeof receiveDayInbox === 'function') receiveDayInbox(snapshot);
  const generation = state.generation, account = state.account, epoch = mailWriteEpoch;
  let inbox = state.folders.find(folder => folder.wellKnown === 'inbox' || folder.id === snapshot.inbox?.id);
  if (!inbox && snapshot.inbox) { inbox = { ...snapshot.inbox, name: tr('Входящие'), wellKnown: 'inbox' }; state.folders.push(inbox); renderSidebar(); }
  if (inbox && snapshot.inbox && (inbox.unread !== snapshot.inbox.unread || inbox.total !== snapshot.inbox.total)) {
    Object.assign(inbox, snapshot.inbox); renderSidebar();
  }
  if (mailRefreshPending || state.mailLoading || state.pageLoading === generation || state.view !== 'mail' || state.query || !$('#messages')) return;
  const current = () => account === state.account && generation === state.generation && epoch === mailWriteEpoch && !mailboxWriting();
  const messages = state.messages, refresh = ++mailRefreshToken;
  mailRefreshPending = true;
  try {
    const inboxOpen = ['inbox', inbox?.id].includes(state.folder);
    const page = inboxOpen && state.filter === 'all' ? snapshot.page : await api('messages', { folder: state.folder, filter: state.filter, offset: 0, refresh: true });
    if (!current() || state.pageLoading === generation || state.messages !== messages || !$('#messages')) return;
    const next = mergeInboxPage(messages, page);
    const more = next.length > page.items.length ? state.more : page.more;
    if (JSON.stringify(next) !== JSON.stringify(messages) || state.more !== more) {
      const list = $('#messages'), atTop = list.scrollTop < 2;
      const anchor = [...list.querySelectorAll('.message-row')].find(row => row.getBoundingClientRect().bottom > list.getBoundingClientRect().top);
      const anchorId = anchor?.dataset.id, top = anchor?.getBoundingClientRect().top;
      state.messages = next; state.offset = next.length; state.more = more;
      renderMessages();
      const remaining = [...list.querySelectorAll('.message-row')].find(row => row.dataset.id === anchorId);
      if (atTop) list.scrollTop = 0;
      else if (remaining) list.scrollTop += remaining.getBoundingClientRect().top - top;
      $('#status').textContent = `${tr("Обновлено")} ${time(new Date())} ${tr("· Прямое подключение к Exchange")}`;
    }
    const selected = state.selected;
    const summary = page.items.find(item => item.id === selected?.id) || (inboxOpen ? snapshot.page.items.find(item => item.id === selected?.id) : null);
    if (selected && (!summary || summary.changeKey !== selected.changeKey)) await refreshOpenMessage(selected, summary, current);
  } catch { /* Keep readable mail on a transient refresh error; the next poll retries the read. */ }
  finally { if (refresh === mailRefreshToken) mailRefreshPending = false; }
}

async function refreshOpenMessage(selected, summary, current) {
  const readerReady = () => $('#message-body') && !$('.reader-attachment-preview');
  if (!readerReady() || (!selected.changeKey && !summary?.changeKey)) return;
  // An older or filtered-out message may be absent from the polled page.
  const detail = await api('message', { id: selected.id, ...(summary?.changeKey ? { changeKey: summary.changeKey } : {}), refresh: true });
  if (!current() || state.selected !== selected || !readerReady() || detail.id !== selected.id || !detail.changeKey || detail.changeKey === selected.changeKey) return;
  const updated = state.selected = { ...summary, ...detail };
  const paint = () => {
    const scrollTop = $('.reader-scroll')?.scrollTop;
    renderReader();
    if (scrollTop && $('.reader-scroll')) $('.reader-scroll').scrollTop = scrollTop;
  };
  paint();
  await loadReaderMeeting(updated, () => current() && state.selected === updated && readerReady(), paint);
}

async function refreshMailFolders(generation) {
  const account = state.account, epoch = mailWriteEpoch;
  try {
    const folders = await api('folders');
    if (account !== state.account || generation !== state.generation) return;
    // Keep local read counts when a mailbox write overtook the folder read.
    if (epoch !== mailWriteEpoch || mailboxWriting()) for (const folder of folders) {
      const known = state.folders.find(previous => previous.id === folder.id);
      if (known) folder.unread = known.unread;
      else if (folder.wellKnown === 'inbox') folder.unread = undefined;
    }
    state.folders = folders; renderSidebar();
  } catch { /* System folders and the message list remain usable. */ }
}

function mailRecipientDetails(message) {
  const groups = [['to', tr('Кому')], ['cc', tr('Копия')], ['bcc', tr('Скрытая копия')]];
  if (!groups.some(([key]) => message[key]?.length)) return tr('<small>Получатели не указаны</small>');
  return `<div class="mail-recipient-groups" aria-label="${tr("Получатели письма")}">${groups.map(([key, label]) => {
    const people = message[key] || [];
    if (!people.length) return key === 'to' ? tr('<div class="recipient-empty">Кому: не указано</div>') : '';
    return `<details class="mail-recipients"><summary><span>${label} · ${people.length}</span></summary><div class="mail-recipient-list">${people.map((person, index) => `<button type="button" class="mail-person" data-action="open-mail-person" data-group="${key}" data-index="${index}" aria-label="${tr("Открыть контакт:")} ${esc(person.name || person.email)}">${avatar(person.name || person.email, index, person.email)}<span><strong>${esc(person.name || person.email || tr('Участник'))}</strong><small>${esc(person.email || tr('Адрес не указан'))}</small></span>${icon('people')}</button>`).join('')}</div></details>`;
  }).join('')}</div>`;
}
let mailPeopleChoices = [];
async function openMailPerson(button) {
  const group = button.dataset.group, index = Number(button.dataset.index);
  const person = group === 'from' ? state.selected?.from : group === 'choice' ? mailPeopleChoices[index] : state.selected?.[group]?.[index];
  if (!person || !['from', 'choice', 'to', 'cc', 'bcc'].includes(group)) return;
  return openContactCard(person, true);
}
let contactCardContext = null;
function currentContactCard() {
  const context = contactCardContext;
  return context && context.account === state.account && context.generation === state.generation && context.modal === modalSequence && $('#modal').open ? context : null;
}
function contactCardBody(person, note = '') {
  const canWrite = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(person.email || '');
  const pinned = colleagues().some(value => value.email.toLowerCase() === person.email?.toLowerCase());
  const tags = Array.isArray(person.tags) ? person.tags : [];
  return `<div class="contact-detail">${avatar(person.name || person.email, 0, person.email)}<h2>${esc(person.name || person.email || tr('Контакт'))}</h2><p>${esc(person.email || tr('Email не указан в письме'))}</p><p class="contact-tags" data-contact-field="tags" ${tags.length ? '' : 'hidden'}>${tags.map(tag => `<span class="colleague-tag">${esc(tag)}</span>`).join('')}</p><p data-contact-field="company" ${person.company ? '' : 'hidden'}>${esc(person.company || '')}</p><p data-contact-field="phone" ${person.phone ? '' : 'hidden'}>${esc(person.phone || '')}</p><p class="form-note" role="status" data-contact-field="status">${esc(note)}</p><div class="contact-card-actions"><button type="button" class="secondary" data-action="pin-card-contact" ${!canWrite || pinned ? 'disabled' : ''}>${icon('plus')}${pinned ? tr('В коллегах') : tr('Добавить в коллеги')}</button><button type="button" class="primary" data-action="write-card-contact" ${canWrite ? '' : 'disabled'}>${icon('mail')}${tr("Написать письмо")}</button>${pinned ? `<button type="button" class="secondary" data-action="edit-card-tags">${icon('tag')}${tr('Изменить теги')}</button>` : ''}<button type="button" class="secondary" data-action="refresh-card-contact">${tr('Обновить сведения')}</button></div></div>${contactHistoryBody()}`;
}
async function openContactCard(person, lookup = false) {
  if (modalBusy) return;
  const colleague = colleagues().find(value => person.email && value.email.toLowerCase() === person.email.toLowerCase());
  const local = [...(state.demo ? window.asterDemo.contacts : state.contacts), ...(colleague ? [colleague] : [])].find(value => person.email && value.email?.toLowerCase() === person.email.toLowerCase());
  const base = { ...person, ...(local || {}), tags: colleague ? colleague.tags : (Array.isArray(local?.tags) ? local.tags : []) };
  modal(tr('Контакт'), '', contactCardBody(base, lookup ? tr('Загружаем сведения из справочника…') : ''));
  const context = contactCardContext = { person: base, account: state.account, generation: state.generation, modal: modalSequence };
  mountContactHistory(context);
  if (!lookup) return;
  const query = person.email || person.name || '';
  const update = (value, note) => {
    if (currentContactCard() !== context) return;
    context.person = value;
    // Keep the dialog and focusable actions mounted during a directory read.
    const detail = $('#modal-content .contact-detail');
    for (const [field, text] of Object.entries({ company: value.company || '', phone: value.phone || '', status: note })) {
      const element = detail.querySelector(`[data-contact-field="${field}"]`);
      element.textContent = text; element.hidden = !text;
    }
    detail.querySelector('h2').textContent = value.name || value.email || tr('Контакт');
  };
  if (query.trim().length < 2 || query.length > 254) { update(base, tr('Недостаточно данных для поиска в справочнике.')); return; }
  try {
    const result = state.demo ? { items: window.asterRecipients.matches(window.asterDemo.directory, query) } : await api('contacts', { query });
    if (currentContactCard() !== context) return;
    const exact = result.items.find(candidate => person.email && candidate.email?.toLowerCase() === person.email.toLowerCase());
    if (exact) { update({ ...base, ...exact, company: exact.company || base.company || '', phone: exact.phone || base.phone || '' }, tr('Сведения из справочника Exchange')); return; }
    if (!person.email && result.items.length) {
      mailPeopleChoices = result.items;
      modal(tr('Выберите контакт'), tr('В письме не указан SMTP-адрес. Уточните получателя по справочнику.'), `<div class="mail-recipient-list">${mailPeopleChoices.map((candidate, i) => `<button type="button" class="mail-person" data-action="open-mail-person" data-group="choice" data-index="${i}">${avatar(candidate.name, i, candidate.email)}<span><strong>${esc(candidate.name)}</strong><small>${esc(candidate.email)}</small></span></button>`).join('')}</div>`);
      return;
    }
    update(base, tr('Дополнительные сведения в справочнике не найдены.'));
  } catch { update(base, tr('Не удалось обновить сведения из справочника.')); }
}

// Each result group has its own paging and error state; mail-only actions stay mail-only.
async function searchMailbox(query, filter, offset = 0, criteria = null) {
  const globalText = !criteria || !criteria.folder && !criteria.from && !criteria.to && !criteria.start && !criteria.end && (!criteria.attachments || criteria.attachments === 'any');
  const kinds = globalText && filter === 'all' && offset === 0 ? ['mail', 'calendar', 'contacts'] : ['mail'];
  const constraint = filter === 'unread' ? 'read:no' : filter === 'flagged' ? 'isflagged:true' : '';
  const dated = criteria?.start || criteria?.end;
  // Exchange interprets AQS dates itself. Widen its candidate range and filter returned instants locally.
  const candidateQuery = dated ? window.asterMailSearch.query(criteria, { padDates: true }) : query;
  const mailQuery = constraint ? candidateQuery === '*' ? constraint : `(${candidateQuery}) AND ${constraint}` : candidateQuery;
  const zone = timeZone, account = state.account, generation = state.generation;
  const settled = await Promise.allSettled(kinds.map(async kind => {
    let position = offset;
    for (;;) {
      const page = await api('search', { kind, query: kind === 'mail' ? mailQuery : query, offset: position, ...(kind === 'mail' && criteria?.folder ? { folder: criteria.folder } : {}) });
      if (!dated || kind !== 'mail') return page;
      const nextOffset = page.nextOffset ?? position + page.items.length;
      const items = page.items.filter(item => window.asterMailSearch.matchesDate(item.date, criteria, zone));
      const more = page.more && nextOffset > position;
      if (items.length || !more) return { ...page, items, nextOffset, more };
      if (state.account !== account || state.generation !== generation) return { items: [], more: false };
      position = nextOffset;
    }
  }));
  const groups = {};
  for (let i = 0; i < kinds.length; i++) groups[kinds[i]] = settled[i].status === 'fulfilled' ? settled[i].value : { items: [], more: false, error: settled[i].reason.message, connectionError: settled[i].reason.connectionError === true };
  if (settled.every(result => result.status === 'rejected')) throw settled[0].reason;
  return { ...groups.mail, related: globalText && offset === 0 ? groups : null };
}
function demoMailSearch(query) {
  const contains = value => String(value || '').toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru'));
  const personText = person => `${person?.name || ''} ${person?.email || ''}`;
  return {
    items: structuredClone(window.asterDemo.messages.filter(message => contains([message.subject, message.text, message.html?.replace(/<[^>]*>/g, ' '), message.preview, ...[message.from, ...message.to || [], ...message.cc || [], ...message.bcc || []].map(personText), ...message.attachments.map(file => file.name), message.meeting?.location].join(' ')))), more: false,
    related: { calendar: { items: structuredClone(window.asterDemo.events.filter(event => contains([event.title, event.body, event.html?.replace(/<[^>]*>/g, ' '), event.preview, event.location, personText(event.organizer), ...(event.attendees || []).map(personText)].join(' ')))), more: false }, contacts: { items: structuredClone(window.asterDemo.contacts.filter(person => contains([personText(person), person.company, person.phone, ...(person.tags || [])].join(' ')))), more: false } },
  };
}
function renderSearchObjects() {
  if (!state.query || !state.searchObjects) return '';
  return ['calendar', 'contacts', 'mail'].map(kind => {
    const group = state.searchObjects[kind];
    if (!group || kind === 'mail' && !group.error) return '';
    const label = { calendar: tr('Календарь'), contacts: tr('Личные контакты'), mail: tr('Письма') }[kind];
    const rows = kind === 'mail' ? '' : group.items.map((item, index) => `<button type="button" class="search-object" data-action="search-object" data-kind="${kind}" data-index="${index}">${icon(kind === 'calendar' ? 'calendar' : 'people')}<span><strong>${esc(item.title || item.name || item.email || tr('Без названия'))}</strong><small>${esc(kind === 'calendar' ? `${item.start ? dateFormat(item.start, { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + time(item.start) : tr('Дата не указана')}${item.recurring ? tr(' · Повторяется') : ''} · ${item.location || ''}` : [item.email, item.company, ...(item.tags || [])].filter(Boolean).join(' · '))}</small></span></button>`).join('');
    return `<details class="search-object-group" data-search-kind="${kind}" ${(group.expanded ?? (!state.messages.length || Boolean(group.error))) ? 'open' : ''}><summary data-search-summary="${kind}">${label}${kind === 'mail' ? '' : ` · ${group.items.length}${group.more ? '+' : ''}`}</summary>${rows}${group.error ? `<p class="search-source-error" role="status">${tr("Поиск не завершён:")} ${esc(errorText(group.error, 'search'))}</p><button type="button" class="secondary" data-action="search-more-objects" data-kind="${kind}" ${searchObjectReads.has(group) ? 'disabled' : ''}>${tr("Повторить")}</button>` : !group.items.length ? tr('<p class="form-note">Совпадений нет</p>') : ''}${group.more && !group.error ? pageEnd(kind) : ''}</details>`;
  }).join('');
}
const searchObjectReads = new WeakSet();
async function moreSearchObjects(kind) {
  if (kind === 'mail') return loadView();
  const group = state.searchObjects?.[kind], generation = state.generation, query = state.query;
  if (!group || searchObjectReads.has(group) || !['calendar', 'contacts'].includes(kind)) return;
  searchObjectReads.add(group);
  const retry = group.error && $(`[data-action="search-more-objects"][data-kind="${kind}"]`);
  if (retry) retry.disabled = true;
  const offset = group.nextOffset ?? 0;
  const current = () => generation === state.generation && query === state.query && group === state.searchObjects?.[kind];
  try {
    const result = await api('search', { kind, query, offset });
    if (!current()) return;
    const items = new Map([...group.items, ...result.items].map(item => [item.id, item]));
    const nextOffset = result.nextOffset ?? offset + result.items.length;
    Object.assign(group, result, { items: [...items.values()], nextOffset, more: result.more && nextOffset > offset, error: null });
  } catch (error) { if (current()) group.error = errorText(error); }
  finally {
    searchObjectReads.delete(group);
    if (current()) {
      const restorePosition = preserveMailListPosition($('#messages'));
      renderMessages();
      restorePosition();
    }
  }
}

let preferredMailListWidth = 340, mailListDrag = null;
function clampMailListWidth(value, workspaceWidth) {
  const maximum = Math.max(260, Math.min(720, workspaceWidth - 386));
  return Math.round(Math.max(260, Math.min(maximum, Number.isFinite(Number(value)) ? Number(value) : 340)));
}
function applyMailListWidth() {
  const width = clampMailListWidth(preferredMailListWidth, $('#workspace').clientWidth);
  document.body.classList.toggle('mail-compact', $('#workspace').clientWidth < 720);
  document.documentElement.style.setProperty('--mail-list-width', `${width}px`);
  const separator = document.querySelector('.mail-list-resize');
  if (separator) {
    separator.setAttribute('aria-valuenow', String(width));
    separator.setAttribute('aria-valuemax', String(clampMailListWidth(720, $('#workspace').clientWidth)));
  }
}
function restoreMailListWidth() {
  preferredMailListWidth = Number(localPreferences.getItem('aster-mail-list-width')) || 340;
  applyMailListWidth();
}
function installMailLayout() {
document.addEventListener('pointerdown', event => {
  const separator = event.target.closest('.mail-list-resize');
  if (!separator || event.button !== 0 || $('#modal').open) return;
  mailListDrag = { separator, pointer: event.pointerId, x: event.clientX, width: separator.previousElementSibling.clientWidth, coordinateScale: window.aster ? 1 : interfaceScale, preference: preferredMailListWidth, account: state.account, generation: state.generation };
  separator.setPointerCapture(event.pointerId); event.preventDefault();
  document.body.classList.add('mail-list-dragging');
});
document.addEventListener('pointermove', event => {
  if (!mailListDrag || mailListDrag.pointer !== event.pointerId || mailListDrag.generation !== state.generation || mailListDrag.account !== state.account) return;
  preferredMailListWidth = clampMailListWidth(mailListDrag.width + (event.clientX - mailListDrag.x) / mailListDrag.coordinateScale, $('#workspace').clientWidth);
  applyMailListWidth();
});
function finishMailListDrag(event) {
  if (!mailListDrag || mailListDrag.pointer !== event.pointerId) return;
  const drag = mailListDrag; mailListDrag = null; document.body.classList.remove('mail-list-dragging');
  if (drag.account !== state.account || drag.generation !== state.generation) return;
  if (event.type !== 'pointerup') preferredMailListWidth = drag.preference;
  else localPreferences.setItem('aster-mail-list-width', String(preferredMailListWidth));
  applyMailListWidth();
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(type, finishMailListDrag);
document.addEventListener('keydown', event => {
  if (!event.target.matches('.mail-list-resize') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const current = Number(event.target.getAttribute('aria-valuenow')) || 340;
  preferredMailListWidth = clampMailListWidth(event.key === 'Home' ? 260 : event.key === 'End' ? 720 : current + (event.key === 'ArrowRight' ? 20 : -20), $('#workspace').clientWidth);
  localPreferences.setItem('aster-mail-list-width', String(preferredMailListWidth)); applyMailListWidth();
});

}

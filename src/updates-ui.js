let updateSnapshot = { installed: '0.2.86', status: 'idle', autoCheck: true, available: null, latestRelease: null, error: '' };
function updateLinkURL(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}
function renderReleaseMarkdown(source) {
  const renderInline = (value, depth = 0) => {
    let out = '', index = 0;
    while (index < value.length) {
      const char = value[index];
      if (char === '`') {
        let run = 1;
        while (value[index + run] === '`') run++;
        const fence = '`'.repeat(run);
        const end = value.indexOf(fence, index + run);
        if (end > index + run - 1 && end !== -1) {
          out += `<code>${esc(value.slice(index + run, end).trim())}</code>`;
          index = end + run;
          continue;
        }
        out += esc(value.slice(index, index + run));
        index += run;
        continue;
      }
      if (char === '[' && depth < 4) {
        const link = /^\[([^\]\n]+)\]\(([^()\s]+)\)/.exec(value.slice(index));
        const href = link && updateLinkURL(link[2]);
        if (href) {
          out += `<button type="button" class="update-link" data-update="open-link" data-url="${esc(href)}">${renderInline(link[1], depth + 1)}</button>`;
          index += link[0].length;
          continue;
        }
      }
      if (char === '*' && depth < 4) {
        if (value[index + 1] === '*') {
          const end = value.indexOf('**', index + 2);
          if (end > index + 2) {
            out += `<strong>${renderInline(value.slice(index + 2, end), depth + 1)}</strong>`;
            index = end + 2;
            continue;
          }
        } else {
          const end = value.indexOf('*', index + 1);
          if (end > index + 1) {
            out += `<em>${renderInline(value.slice(index + 1, end), depth + 1)}</em>`;
            index = end + 1;
            continue;
          }
        }
      }
      let end = index + 1;
      while (end < value.length && !'`[*'.includes(value[end])) end++;
      out += esc(value.slice(index, end));
      index = end;
    }
    return out;
  };
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let paragraph = [];
  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(`<p>${renderInline(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      flushParagraph();
      const marker = fence[1][0], length = fence[1].length;
      const closing = new RegExp(`^\\s*${marker}{${length},}\\s*$`);
      const code = [];
      let end = index + 1;
      for (; end < lines.length && !closing.test(lines[end]); end++) code.push(lines[end]);
      blocks.push(`<pre class="update-code"><code>${esc(code.join('\n'))}</code></pre>`);
      index = end;
      continue;
    }
    if (!line.trim()) { flushParagraph(); continue; }
    const heading = /^\s{0,3}(#{1,3})\s+(.+?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      blocks.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) { flushParagraph(); blocks.push('<hr>'); continue; }
    if (/^\s*[-*+]\s+/.test(line)) {
      flushParagraph();
      const items = [];
      for (; index < lines.length && /^\s*[-*+]\s+/.test(lines[index]); index++) items.push(`<li>${renderInline(lines[index].replace(/^\s*[-*+]\s+/, ''))}</li>`);
      index--;
      blocks.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    const ordered = /^\s*(\d+)[.)]\s+/.exec(line);
    if (ordered) {
      flushParagraph();
      const start = ordered[1].length <= 9 ? Number(ordered[1]) : 1;
      const items = [];
      for (; index < lines.length; index++) {
        const item = /^\s*\d+[.)]\s+(.*)$/.exec(lines[index]);
        if (!item) break;
        items.push(`<li>${renderInline(item[1])}</li>`);
      }
      index--;
      blocks.push(`<ol${start > 1 ? ` start="${start}"` : ''}>${items.join('')}</ol>`);
      continue;
    }
    paragraph.push(line.trim());
  }
  flushParagraph();
  return blocks.join('');
}
const promptedUpdateVersions = new Set();
let updatePromptsReady = false;
let updateInstallAttempt = 0, updateOpening = false, updateCheckTimer;
let renderedUpdateNotes = { version: null, source: null };
function maybePromptUpdate() {
  const value = updateSnapshot;
  if (!updatePromptsReady || !window.aster || !value.autoCheck || !value.available || value.error || !['available', 'ready'].includes(value.status) || promptedUpdateVersions.has(value.available.version)) return;
  const dialog = document.querySelector('#modal');
  if (document.visibilityState === 'hidden' || dialog.open || modalBusy || modalDirty) return;
  promptedUpdateVersions.add(value.available.version);
  modal(tr('Доступно обновление Aster Mail'), `${tr('Установлена версия')} ${value.installed} · ${tr('Доступна версия')} ${value.available.version}`, `<p class="form-note">${tr(value.available.restart ? 'Кнопка «Обновить и перезапустить» скачает и проверит обновление, затем перезапустит Aster. Перед выходом приложение проверит несохранённые изменения.' : 'Кнопка «Обновить приложение» скачает, проверит и откроет установщик. Завершите установку по его инструкциям; приложение не закрывается автоматически.')}</p><div id="updates-panel" data-install-flow="true"></div><div class="modal-footer"><button type="button" class="secondary" data-action="close">${tr('Позже')}</button></div>`);
  renderUpdates();
}
function enableUpdatePrompts() { updatePromptsReady = true; maybePromptUpdate(); }
function updateStatus(value) {
  if (value.installing) return tr('Подготавливаем обновление…');
  if (value.staged) return tr('Обновление подготовлено. Оно установится при выходе из приложения.');
  if (value.status === 'checking') return tr('Проверяем GitHub…');
  if (value.status === 'downloading' && value.retryAt) return tr('Соединение прервалось. Повторяем загрузку…');
  if (value.status === 'downloading') return `${tr("Загрузка установщика ·")} ${value.progress}% · ${bytes(value.received || 0)} / ${bytes(value.available?.size || 0)}${value.speed ? ` · ${bytes(value.speed)}${tr('/с')}` : ''}`;
  if (value.status === 'paused') return `${tr('Загрузка приостановлена')} · ${value.progress}% · ${bytes(value.received || 0)} / ${bytes(value.available?.size || 0)}`;
  if (value.status === 'ready') return tr('Установщик загружен, SHA-256 проверен');
  if (value.available) return `${tr("Доступна версия")} ${value.available.version}`;
  if (value.status === 'current') return value.latestRelease ? `${tr('У вас актуальная версия')} · ${tr('последний релиз')} ${value.latestRelease.version}` : tr('У вас актуальная версия');
  return tr('Обновления ещё не проверялись');
}
function receiveUpdate(value) {
  updateSnapshot = value;
  const button = document.querySelector('.statusbar [data-action="updates"]');
  if (button) {
    button.textContent = value.available ? `${value.installed} · ${value.status === 'ready' ? tr('Установить') : tr('Обновление')}` : value.installed;
    button.classList.toggle('update-available', Boolean(value.available));
    button.title = updateStatus(value);
  }
  renderUpdates();
  maybePromptUpdate();
}
function renderUpdates() {
  clearTimeout(updateCheckTimer);
  const panel = document.querySelector('#updates-panel'); if (!panel) return;
  if (!panel.firstElementChild) panel.innerHTML = '<div></div><div></div><div></div>';
  const [status, notes, actions] = panel.children;
  const focused = panel.contains?.(document.activeElement) ? document.activeElement.dataset.update : null;
  const value = updateSnapshot, busy = updateOpening || value.installing || ['checking', 'downloading'].includes(value.status);
  const checkWaiting = value.checkRetryAt > Date.now();
  if (checkWaiting) updateCheckTimer = setTimeout(renderUpdates, Math.min(value.checkRetryAt - Date.now() + 10, 2147483647));
  status.innerHTML = `<p class="update-status" role="status">${esc(updateStatus(value))}</p>
    ${value.lastChecked ? `<p class="form-note">${tr("Последняя проверка:")} ${esc(new Date(value.lastChecked).toLocaleString(window.asterI18n.locale))}</p>` : ''}
    ${value.status === 'downloading' ? `<progress max="100" value="${Number.isFinite(Number(value.progress)) ? Math.max(0, Math.min(100, Number(value.progress))) : 0}" aria-label="${tr("Загрузка обновления")}"></progress>` : ''}`;
  const release = value.available?.notes ? value.available : value.latestRelease?.notes ? value.latestRelease : null;
  if (release) {
    // Keep the scrollable node mounted while download and retry status changes.
    const replaceNotes = !notes.firstElementChild || notes.dataset.version !== release.version;
    const restoreFocus = replaceNotes && notes.contains(document.activeElement);
    if (replaceNotes) {
      notes.innerHTML = '<details class="update-notes"><summary></summary><div class="update-notes-body" tabindex="0"></div></details>';
      notes.dataset.version = release.version;
      renderedUpdateNotes = { version: release.version, source: null };
    }
    const [summary, body] = notes.firstElementChild.children;
    const title = `${tr(value.available ? 'Что нового в' : 'Что изменилось в')} ${release.version}`;
    if (summary.textContent !== title) summary.textContent = title;
    if (renderedUpdateNotes.version !== release.version || renderedUpdateNotes.source !== release.notes) {
      body.innerHTML = renderReleaseMarkdown(release.notes);
      renderedUpdateNotes = { version: release.version, source: release.notes };
    }
    if (restoreFocus) summary.focus({ preventScroll: true });
  } else {
    renderedUpdateNotes = { version: null, source: null };
    if (notes.firstElementChild) notes.replaceChildren();
  }
  actions.innerHTML = `${checkWaiting ? `<p class="form-note">${tr('Повторная проверка доступна после')} ${esc(new Date(value.checkRetryAt).toLocaleTimeString(window.asterI18n.locale))}</p>` : ''}
    ${value.error ? `<p class="form-error" role="alert">${esc(errorText(value.error))}</p>` : ''}
    <div class="update-actions"><button class="secondary" data-update="checkUpdates" ${busy || value.staged || checkWaiting ? 'disabled' : ''}>${tr("Проверить обновления")}</button>
    ${value.available ? `<button class="primary" data-update="${panel.dataset.installFlow || value.available.restart ? 'installUpdate' : value.status === 'ready' ? 'openUpdateInstaller' : 'downloadUpdate'}" ${busy ? 'disabled' : ''}>${value.status === 'paused' ? tr('Продолжить загрузку') : value.available.restart ? tr('Обновить и перезапустить') : panel.dataset.installFlow ? tr('Обновить приложение') : value.status === 'ready' ? tr('Открыть установщик') : tr('Скачать установщик')}</button>` : ''}
    ${value.status === 'downloading' ? `<button class="secondary" data-update="pauseUpdateDownload">${tr('Пауза')}</button>` : ''}
    ${['downloading', 'paused'].includes(value.status) ? `<button class="secondary" data-update="cancelUpdateDownload">${tr('Отменить загрузку')}</button>` : ''}</div>`;
  if (focused) (panel.querySelector(`[data-update="${focused}"]:not(:disabled)`) || panel.querySelector('[data-update="downloadUpdate"]:not(:disabled),[data-update="installUpdate"]:not(:disabled)'))?.focus({ preventScroll: true });
}
async function updatesModal() {
  const previousModal = modalSequence;
  if (window.aster) updateSnapshot = await api('updateState');
  if (modalBusy || modalDirty || modalSequence !== previousModal) return;
  if (updateSnapshot.available) promptedUpdateVersions.add(updateSnapshot.available.version);
  modal(tr('Обновления Aster Mail'), `${tr("Установлена версия")} ${updateSnapshot.installed}`, `<label class="checkbox"><input id="automatic-updates" type="checkbox" ${updateSnapshot.autoCheck ? 'checked' : ''} ${window.aster ? '' : 'disabled'}>${tr("Проверять при запуске и каждые 6 часов")}</label>
    <p class="form-note">${tr("Установщик загружается из GitHub Releases, его SHA-256 сверяется с данными GitHub. Загрузка и установка запускаются вами.")}</p>
    <p class="form-note">${tr("На macOS и Windows нажмите «Обновить и перезапустить». Настройки и аккаунт сохраняются. Для старых macOS-релизов без ZIP остаётся ручная установка DMG.")}</p>
    <p class="form-note">${tr("Приложение на macOS пока без Developer ID и нотариализации; при первом переносе сохранённых данных возможен запрос Keychain. На Windows возможны системные запросы разрешения на установку.")}</p>
    ${window.aster ? '<div id="updates-panel"></div>' : tr('<p class="form-note">Проверка и загрузка доступны в настольном приложении.</p>')}`);
  renderUpdates();
}
async function openDownloadedUpdate() {
  updateOpening = true; renderUpdates();
  try { return await api('openUpdateInstaller'); }
  finally { updateOpening = false; renderUpdates(); }
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-update]'); if (!button || button.disabled) return;
  if (button.dataset.update === 'open-link') {
    const url = updateLinkURL(button.dataset.url);
    if (!url) return;
    if (!window.aster) { toast(tr('Открытие внешних ссылок доступно в настольном клиенте')); return; }
    try { await api('openLink', { url }); }
    catch (error) { toast(errorText(error)); }
    return;
  }
  button.disabled = true;
  if (['pauseUpdateDownload', 'cancelUpdateDownload'].includes(button.dataset.update)) updateInstallAttempt++;
  const version = modalSequence, dialog = document.querySelector('#modal');
  try {
    if (button.dataset.update === 'installUpdate') {
      const attempt = ++updateInstallAttempt;
      if (updateSnapshot.status !== 'ready') receiveUpdate(await api('downloadUpdate'));
      if (attempt === updateInstallAttempt && updateSnapshot.status === 'ready' && !updateSnapshot.error && dialog.open && version === modalSequence) receiveUpdate(await openDownloadedUpdate());
    } else receiveUpdate(await (button.dataset.update === 'openUpdateInstaller' ? openDownloadedUpdate() : api(button.dataset.update)));
  }
  catch (error) { toast(errorText(error)); renderUpdates(); }
});
document.addEventListener('close', () => {
  updateInstallAttempt++;
  if (updateOpening) void api('cancelUpdateInstall').catch(() => {});
  setTimeout(maybePromptUpdate, 0);
}, true);
document.addEventListener('visibilitychange', maybePromptUpdate);
window.addEventListener('focus', maybePromptUpdate);
document.addEventListener('change', async event => {
  if (event.target.id !== 'automatic-updates') return;
  event.target.disabled = true;
  try { receiveUpdate(await api('saveUpdatePreferences', { autoCheck: event.target.checked })); }
  catch (error) { event.target.checked = updateSnapshot.autoCheck; toast(errorText(error)); }
  finally { event.target.disabled = false; }
});

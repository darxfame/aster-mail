// Recovery stays in the account-bound desktop profile. The renderer holds only the current editor.
let composeRecovery;
function recoveryFor(composition = composeData) {
  const entry = composeRecovery;
  return entry && entry.account === state.account && entry.composition === composition && !entry.finished && entry.form.isConnected && $('#modal').open ? entry : null;
}

function cancelComposeRecovery() {
  const entry = composeRecovery; composeRecovery = null;
  if (entry) { entry.finished = true; clearTimeout(entry.timer); }
}

function mountComposeRecovery(form, mode, snapshot) {
  if (!state.account || state.demo || !window.aster) return;
  composeData.recoveryId ||= crypto.randomUUID();
  const status = document.createElement('p');
  status.className = 'form-note'; status.setAttribute('role', 'status');
  const result = status.cloneNode();
  const check = document.createElement('button');
  check.type = 'button'; check.className = 'secondary'; check.hidden = !snapshot?.outcome;
  check.textContent = tr('Проверить исход');
  form.querySelector('.compose-footer').prepend(status, result, check);
  composeRecovery = { composition: composeData, account: state.account, form, mode, status, result, check, outcome: snapshot?.outcome, revision: 0, saved: 0, pending: Promise.resolve() };
  const entry = composeRecovery;
  if (entry.outcome) result.textContent = tr('Исход предыдущей отправки неизвестен. Повторной отправки не было.');
  check.addEventListener('click', () => { void checkComposeOutcome(entry); });
}

function scheduleComposeRecovery() {
  const entry = recoveryFor();
  if (!entry || entry.paused) return;
  entry.revision++;
  entry.deadline ||= Date.now() + 10000;
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => { void flushComposeRecovery(entry); }, Math.max(0, Math.min(2500, entry.deadline - Date.now())));
}

async function saveComposeRecovery(entry, snapshot, revision = entry.revision) {
  if (recoveryFor(entry.composition) !== entry) return;
  try {
    snapshot.outcome = entry.outcome;
    snapshot.detached = isComposeWindow;
    await api('saveComposeRecovery', { id: entry.composition.recoveryId, snapshot });
    if (recoveryFor(entry.composition) === entry) {
      entry.saved = revision;
      entry.status.textContent = tr('Локальная копия сохранена');
    }
  } catch (error) {
    if (recoveryFor(entry.composition) === entry) entry.status.textContent = `${tr('Не удалось обновить локальную копию')} · ${errorText(error)}`;
  }
}

function flushComposeRecovery(entry, force = false) {
  if (!entry) return Promise.resolve();
  clearTimeout(entry.timer); entry.deadline = 0;
  entry.pending = entry.pending.then(async () => {
    if (recoveryFor(entry.composition) !== entry || entry.paused || (!force && entry.saved === entry.revision)) return;
    const revision = entry.revision;
    const snapshot = await composeSnapshot(entry.form, entry.composition, entry.mode);
    if (entry.paused) return;
    await saveComposeRecovery(entry, snapshot, revision);
  }).catch(error => {
    if (recoveryFor(entry.composition) === entry) entry.status.textContent = `${tr('Не удалось обновить локальную копию')} · ${errorText(error)}`;
  });
  return entry.pending;
}

async function forgetComposeRecovery(entry) {
  if (!entry) return true;
  entry.finished = true;
  clearTimeout(entry.timer);
  try {
    await entry.pending;
    if (entry.account !== state.account) return false;
    await api('removeComposeRecovery', { id: entry.composition.recoveryId });
    return true;
  } catch { return false; }
}

async function closeComposeDialog() {
  const entry = recoveryFor();
  if (!entry) { $('#modal').close(); return; }
  modalBusy = true;
  try {
    const removed = await forgetComposeRecovery(entry);
    if (composeData !== entry.composition || !entry.form.isConnected) return;
    setModalDirty(false);
    $('#modal').close();
    if (!removed) toast(tr('Не удалось удалить локальную копию черновика'));
  } finally { modalBusy = false; }
}

async function checkComposeOutcome(entry) {
  if (!entry.outcome || recoveryFor(entry.composition) !== entry) return;
  entry.check.disabled = true;
  entry.result.textContent = tr('Проверяем «Отправленные» и «Черновики»…');
  try {
    const outcome = await api('checkSendOutcome', { id: entry.composition.recoveryId, outcome: entry.outcome });
    if (recoveryFor(entry.composition) !== entry) return;
    const messages = {
      sent: 'В «Отправленных» найдена копия с тем же идентификатором Exchange.',
      candidates: 'В «Отправленных» есть похожие письма. Исход не подтверждён.',
      notFound: 'В просмотренных письмах совпадений нет. Исход не подтверждён.',
      failed: 'Не удалось полностью проверить почтовый ящик. Исход не подтверждён.',
    };
    entry.result.textContent = [tr(messages[outcome.status]), outcome.draftPresent && tr('Исходный серверный черновик всё ещё в «Черновиках».')].filter(Boolean).join(' ');
  } catch {
    if (recoveryFor(entry.composition) === entry) entry.result.textContent = tr('Не удалось полностью проверить почтовый ящик. Исход не подтверждён.');
  } finally { entry.check.disabled = false; }
}

async function showComposeRecovery(offer = false) {
  const button = $('#compose-recovery-open');
  if (!button || !window.aster || !state.account || state.demo) return;
  button.hidden = false;
  const owner = state.account;
  const entries = await api('listComposeRecovery');
  if (state.account !== owner || modalBusy || $('#modal').open || offer && !entries.length) return;
  const items = entries.map(({ id, updatedAt, subject, unavailable }) =>
    `<li><strong>${esc(unavailable ? tr('Локальная копия недоступна') : subject || tr('(Без темы)'))}</strong>
      ${updatedAt ? `<small> ${esc(dateFormat(updatedAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</small>` : ''}
      ${unavailable ? '' : `<button type="button" class="secondary" data-action="restore-compose-recovery" data-id="${esc(id)}">${tr('Восстановить')}</button>`}
      <button type="button" class="secondary" data-action="remove-compose-recovery" data-id="${esc(id)}">${tr('Удалить копию')}</button></li>`);
  modal(tr('Локальные черновики'), tr('Автосохранённые копии этого аккаунта'), items.length ? `<ul class="compose-recovery-list">${items.join('')}</ul>` : `<p>${tr('Локальных черновиков нет')}</p>`);
}

async function openRecoveredCompose(id) {
  if (modalBusy) return;
  const account = state.account, sequence = modalSequence;
  const snapshot = await api('readComposeRecovery', { id });
  if (state.account !== account || sequence !== modalSequence || !$('#modal').open) return;
  if (snapshot.detached) {
    await api('detachCompose', { snapshot, preferences: composePreferences(), demo: false });
    if (state.account === account && sequence === modalSequence) $('#modal').close();
    return;
  }
  await compose(snapshot.mode, null, snapshot, { message: snapshot.selected || snapshot.data.draftOriginal });
  if (composeData?.recoveryId === id) setModalDirty(true);
}

window.addEventListener('blur', () => {
  if (!composeRecovery) return;
  const entry = recoveryFor();
  if (entry && modalDirty) void flushComposeRecovery(entry);
});

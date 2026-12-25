/* Conflict checks are reads; they never change participation or invitation state. */
function invitationResponse(response, ...previous) {
  if (response && response !== 'Unknown') return response;
  return previous.find(value =>
    ['accepted', 'tentative', 'declined'].includes(window.asterEvents.responseState({ response: value }))) || response || '';
}
function canCheckInvitationConflicts(meeting) {
  if (!meeting || meeting.cancelled || meeting.statusError || meeting.origin?.calendarType === 'RecurringMaster' || !window.asterMeetingConflicts.range(meeting)) return false;
  const response = window.asterEvents.responseState(meeting);
  return response === 'accepted' || response === 'notResponded' && (!meeting.id || ['NoResponseReceived', 'Unknown'].includes(meeting.response));
}
async function loadMeetingConflicts(meeting) {
  try {
    const data = meeting.id ? { ref: ref(meeting) } : { start: meeting.start, end: meeting.end };
    const result = state.demo ? window.asterMeetingConflicts.analyze(meeting, window.asterDemo.events, true) : await api('eventConflicts', data);
    return { ...result, updated: result.start !== meeting.start || result.end !== meeting.end };
  } catch { return { kind: 'unknown', complete: false, conflicts: [], tentative: [] }; }
}
function meetingConflictMarkup(result, meeting) {
  const kind = result?.kind;
  if (!kind || kind === 'unknown' || kind === 'free' && !result.complete) {
    if (window.asterEvents.responseState(meeting) === 'accepted') return '';
    return `<p class="form-note" role="status">${kind ? tr('Занятость не подтверждена') : tr('Проверяем занятость…')}</p>`;
  }
  const label = { free: tr('Слот свободен'), busy: tr('Есть пересечение'), tentative: tr('Есть предварительная занятость') }[kind];
  if (!label) return '';
  const rows = [...(result.conflicts || []), ...(result.tentative || [])].slice(0, 5);
  return `<section class="meeting-conflicts conflict-${kind}" role="status"><strong>${esc(label)}</strong>${result.updated && result.start ? `<p>${tr('Актуальное время встречи')} · ${esc(dateFormat(result.start, { day: 'numeric', month: 'short' }))} · ${esc(time(result.start))}–${esc(time(result.end))}</p>` : ''}${rows.map(item => `<p>${esc(time(item.start))}–${esc(time(item.end))} · ${esc(item.title || tr('Занятое время'))}</p>`).join('')}</section>`;
}
/* Meeting views share the existing dialog, forms, planner and isolated content policy. */
let activeMeeting = null, meetingEdit = null, meetingRequest = 0;
async function loadMeetingProposal(message, current, paint) {
  try {
    if (!message.meetingProposal && !state.demo) message.meetingProposal = await api('meetingProposal', { id: message.id });
    const proposal = message.meetingProposal;
    if (!current() || !proposal) return;
    if (proposal.calendarId && !proposal.outOfDate) {
      proposal.event = state.demo ? window.asterDemo.events.find(event => event.id === proposal.calendarId)
        : await api('eventDetails', { id: proposal.calendarId, scope: 'single' });
    }
  } catch {
    // A proposal lookup must leave the message body readable.
  }
  if (current() && message.meetingProposal) { message.proposalLoaded = true; paint(); }
}
function proposalArchived(message) {
  return message.folder === 'archive' || !state.query && state.folder === 'archive' ||
    state.folders.some(folder => folder.wellKnown === 'archive' && folder.id === message.parentId);
}
function canDecideMeetingProposal(message) {
  const proposal = message?.meetingProposal, event = proposal?.event;
  return message?.proposalLoaded && !message.proposalDecision && !proposalArchived(message) && !proposal.outOfDate &&
    event?.isOrganizer === true && event.canModify !== false && !event.cancelled && event.calendarType !== 'RecurringMaster' &&
    event.start && event.end && (event.start !== proposal.start || event.end !== proposal.end);
}
function meetingProposalMarkup(message) {
  const proposal = message.meetingProposal;
  if (!proposal) return '';
  const event = proposal.event;
  const range = ({ start, end }) => {
    const dateTime = value => dateFormat(value, { dateStyle: 'medium', timeStyle: 'short' });
    return dayKey(start) === dayKey(end) ? `${dateTime(start)}–${time(end)}` : `${dateTime(start)} – ${dateTime(end)}`;
  };
  const canDecide = canDecideMeetingProposal(message);
  const status = message.proposalDecision === 'pending' ? tr('Обрабатываем предложение…')
    : message.proposalDecision === 'failed' ? tr('Проверьте встречу в календаре и откройте письмо заново.')
    : event?.start === proposal.start && event.end === proposal.end ? tr('Встреча уже стоит на это время')
    : proposalArchived(message) ? tr('Предложение в архиве')
    : proposal.outOfDate ? tr('Предложение устарело')
    : message.proposalLoaded && !canDecide ? tr('Изменение времени из этого письма недоступно') : '';
  return `<section class="meeting-banner"><strong>${tr('Предложено новое время')}</strong>
    ${event?.start && event.end ? `<p>${tr('В календаре')} · ${esc(range(event))}</p>` : ''}
    <p>${tr('Предложение')} · ${esc(range(proposal))} · ${esc(T.zone(timeZone))}</p>
    ${status ? `<p role="status">${status}</p>` : canDecide ? `<div class="rsvp">
      <button type="button" class="primary" data-action="accept-meeting-time">${tr('Принять новое время')}</button>
      <button type="button" class="secondary" data-action="decline-meeting-time">${tr('Отклонить предложение')}</button>
    </div><p class="form-note">${tr('При принятии участники получат обновление. При отклонении письмо уйдёт в архив.')}</p>` : ''}
  </section>`;
}
async function decideMeetingProposal(message, accept) {
  if (!canDecideMeetingProposal(message)) return;
  const proposal = message.meetingProposal, event = proposal.event;
  const account = state.account, generation = state.generation;
  const current = () => state.selected === message && state.account === account && state.generation === generation;
  message.proposalDecision = 'pending'; renderReader();
  try {
    if (accept) {
      const { start, end } = proposal;
      if (state.demo) Object.assign(event, { start, end });
      else await api('updateEvent', { ref: ref(event), expectedChangeKey: event.changeKey, scope: 'single', changes: { start, end }, sendUpdates: 'all' });
      proposal.event = { ...event, start, end };
      if (current()) { delete message.proposalDecision; renderReader(); toast(tr('Встреча перенесена')); }
    } else {
      if (readingMessages.has(message.id)) await readingMessages.get(message.id);
      if (!current()) { delete message.proposalDecision; return; }
      if (state.demo) window.asterDemo.messages.find(item => item.id === message.id).folder = 'archive';
      else await api('move', { ref: ref(message), folder: 'archive' });
      if (current()) {
        message.folder = 'archive'; delete message.proposalDecision; renderReader();
        toast(tr('Предложение отклонено и перемещено в архив'));
        await loadView({ preserveMailPosition: true });
      }
    }
  } catch (error) {
    message.proposalDecision = 'failed';
    if (current()) { renderReader(); showError(error); }
  }
}
function meetingTimeOptions(numbers) {
  return numbers.map(number => `<option>${String(number).padStart(2, '0')}</option>`).join('');
}
function meetingTimeField(name, label) {
  return `<div class="field meeting-date-time" data-meeting-time="${name}" role="group" aria-labelledby="meeting-${name}-label">
    <span id="meeting-${name}-label">${esc(label)}</span>
    <div class="meeting-date-time-controls">
      <input name="${name}" type="hidden">
      <input type="date" aria-label="${esc(tr('Дата'))}" required>
      <select data-hour aria-label="${esc(tr('Часы'))}">${meetingTimeOptions(Array.from({ length: 24 }, (_, hour) => hour))}</select>
      <span aria-hidden="true">:</span>
      <select data-minute aria-label="${esc(tr('Минуты'))}"></select>
    </div>
  </div>`;
}
function setMeetingTime(form, name, value) {
  const field = form.elements[name];
  const date = field.parentElement.querySelector('[type=date]');
  const hour = field.parentElement.querySelector('[data-hour]');
  const minute = field.parentElement.querySelector('[data-minute]');
  const minutes = Array.from({ length: 12 }, (_, index) => index * 5);
  const savedMinute = Number(value.slice(14, 16));
  // Keep the exact time of meetings and planner slots already off the five-minute grid.
  if (savedMinute % 5) minutes.splice(Math.ceil(savedMinute / 5), 0, savedMinute);
  field.value = value;
  if (name === 'start') field.dataset.previousStart = value;
  date.value = value.slice(0, 10);
  hour.value = value.slice(11, 13);
  minute.innerHTML = meetingTimeOptions(minutes);
  minute.value = value.slice(14, 16);
}
function readMeetingTime(event) {
  const field = event.target.closest('[data-meeting-time]');
  if (!field) return;
  const form = event.currentTarget, name = field.dataset.meetingTime;
  const date = field.querySelector('[type=date]').value;
  const hour = field.querySelector('[data-hour]').value;
  const minute = field.querySelector('[data-minute]').value;
  const input = form.elements[name];
  input.value = date ? `${date}T${hour}:${minute}` : '';
  if (name !== 'start' || !input.value || input.value === input.dataset.previousStart) return;

  // All-day meetings retain their calendar span across clock changes.
  const zone = form.elements.allDay?.checked ? 'UTC' : timeZone;
  try {
    const start = T.fromWall(input.value, zone);
    const previousStart = input.dataset.previousStart;
    input.dataset.previousStart = input.value;
    const duration = T.fromWall(form.elements.end.value, zone) - T.fromWall(previousStart, zone);
    if (duration > 0) setMeetingTime(form, 'end', T.wall(new Date(+start + duration), zone).slice(0, 16));
  } catch {
    // Keep incomplete or ambiguous input available for correction in the form.
  }
}
const responseName = value => ({ Accept: tr('Принято'), Accepted: tr('Принято'), Tentative: tr('Под вопросом'), TentativelyAccepted: tr('Под вопросом'), Decline: tr('Отклонено'), Declined: tr('Отклонено'), Organizer: tr('Организатор') }[value] || tr('Нет ответа'));
const meetingScope = () => $('#meeting-scope')?.value || 'single';
function reminderLabel(minutes) {
  return minutes === 1440 ? tr('За день') : minutes === 120 ? tr('За 2 часа') : minutes === 60 ? tr('За час') : minutes ? `${tr('За')} ${minutes} ${tr('мин')}` : tr('В момент начала');
}
function meetingReminderChoices(name, minutes, disabled = false) {
  const options = [...new Set([0, 2, 5, 10, 15, 30, 60, 120, 1440, ...minutes.filter(n => n >= 0 && n <= 1440)])].sort((a, b) => b - a);
  return `<fieldset class="meeting-reminder-times" ${disabled ? 'disabled' : ''}><legend>${tr('Когда напомнить')}</legend><div>${options.map(n => `<label class="checkbox"><input type="checkbox" name="${name}" value="${n}" ${minutes.includes(n) ? 'checked' : ''}>${reminderLabel(n)}</label>`).join('')}</div></fieldset>`;
}
// Aster common or per-occurrence intervals take precedence over the Exchange reminder in the tracker.
function meetingReminderSummary(detail) {
  const start = Date.parse(detail?.start);
  const saved = (notificationPreferences.meetingReminders || []).find(entry => detail?.id && entry.id === detail.id && Date.parse(entry.start) === start);
  const common = notificationPreferences.meetingMinutes;
  const minutes = saved?.minutes || (Array.isArray(common) && common.length ? common : null);
  if (minutes) return minutes.length ? minutes.map(reminderLabel).join(', ') : tr('выключено');
  return detail?.reminderSet !== false ? `${detail?.reminder ?? 15} ${tr("мин")}` : tr('выключено');
}
function localMeetingReminders() {
  if (modalBusy) return;
  const detail = activeMeeting;
  if (!detail?.id || detail.cancelled) return;
  const saved = (notificationPreferences.meetingReminders || []).find(entry => entry.id === detail.id && Date.parse(entry.start) === Date.parse(detail.start));
  const common = notificationPreferences.meetingMinutes;
  const minutes = saved?.minutes || (Array.isArray(common) && common.length ? common : null) || (detail.reminderSet !== false ? [detail.reminder ?? notificationPreferences.minutes ?? 15] : []);
  modal(tr('Напоминания Aster'), detail.title, `<form id="meeting-local-reminders-form"><label class="checkbox"><input type="checkbox" name="custom" ${saved ? 'checked' : ''}>${tr('Свои напоминания для этой встречи')}</label>${meetingReminderChoices('minute', minutes, !saved)}<p class="form-note">${tr('Выберите несколько интервалов. Пустой выбор отключает напоминания Aster для этой встречи. Без своей настройки используются общие интервалы Aster или напоминание Exchange.')}</p><p class="form-note">${tr('Только на этом компьютере, пока Aster запущен и компьютер не спит. Для повторяющейся встречи — только выбранный повтор. Настройки Exchange и приглашения не меняются.')}</p>${!notificationPreferences.meetings ? `<p class="form-note">${tr('Сначала включите уведомления о встречах в общих настройках.')}</p>` : ''}${detail.allDay ? `<p class="form-note">${tr('Для встреч на весь день уведомления не показываются.')}</p>` : ''}${formError()}<div class="modal-footer"><button type="button" class="secondary" data-action="meeting-return">${tr('Назад к карточке')}</button><button type="submit" class="primary">${tr('Сохранить')}</button></div></form>`);
  meetingEdit = { origin: detail.origin, detail, account: state.account };
  const form = $('#meeting-local-reminders-form');
  const sync = () => { form.querySelector('fieldset').disabled = !form.elements.custom.checked; };
  form.elements.custom.addEventListener('change', sync); sync();
}
async function submitLocalMeetingReminders(form) {
  const edit = meetingEdit;
  await submitForm(form, async () => {
    if (!edit || edit.account !== state.account) throw new Error(tr('Сессия аккаунта завершена'));
    const data = { ref: ref(edit.detail), start: edit.detail.start, custom: form.elements.custom.checked, minutes: [...form.querySelectorAll('[name="minute"]:checked')].map(input => Number(input.value)) };
    let entries;
    if (state.demo) {
      entries = (notificationPreferences.meetingReminders || []).filter(entry => entry.id !== data.ref.id || Date.parse(entry.start) !== Date.parse(data.start));
      if (data.custom) entries.push({ id: data.ref.id, start: data.start, minutes: data.minutes });
    } else entries = await api('saveMeetingReminders', data);
    notificationPreferences.meetingReminders = entries;
    $('#modal').close(); toast(tr('Напоминания Aster сохранены'));
  });
}
document.addEventListener('click', event => {
  if (event.target.closest('[data-action="meeting-local-reminders"]')) localMeetingReminders();
});
function demoMeeting(summary, scope = 'single') {
  const source = scope === 'series' && summary.seriesId ? window.asterDemo.events.filter(e => e.seriesId === summary.seriesId).sort((a, b) => a.start.localeCompare(b.start))[0] : summary;
  return structuredClone({ ...source, body: source.body || source.preview || '', attendees: source.attendees || [], attachments: source.attachments || [], ref: ref(source), changeKey: source.changeKey || 'demo-version', reminder: source.reminder ?? 15, reminderSet: source.reminderSet !== false, showAs: source.showAs || 'Busy', sensitivity: source.sensitivity || 'Normal', canModify: true });
}
async function openMeeting(summary) {
  modal(tr('Встреча'), tr('Загружаем сведения из календаря…'), window.asterLoading.markup('reader', tr('Загрузка карточки…')));
  const request = ++meetingRequest;
  const dialog = $('#modal'); dialog.classList.add('meeting-dialog'); dialog.dataset.meetingCard = 'true'; dialog.dataset.eventId = summary.id;
  activeMeeting = null;
  try {
    const detail = state.demo ? demoMeeting(summary) : await api('eventDetails', { ...ref(summary), includeDescription: true });
    if (request !== meetingRequest || !dialog.open || dialog.dataset.eventId !== summary.id || dialog.dataset.meetingCard !== 'true') return;
    const cached = state.events.find(e => e.id === summary.id);
    const response = invitationResponse(detail.response, summary.response, cached?.response);
    activeMeeting = { ...summary, ...detail, response, origin: summary, images: {} };
    if (cached) Object.assign(cached, { response, isOrganizer: detail.isOrganizer, cancelled: detail.cancelled, recurring: detail.recurring });
    if (state.view === 'calendar') renderCalendar();
    renderMeetingCard();
    if (canCheckInvitationConflicts(activeMeeting)) void loadMeetingConflicts(activeMeeting).then(result => {
      if (request !== meetingRequest || !dialog.open || dialog.dataset.meetingCard !== 'true' || activeMeeting?.id !== detail.id || !canCheckInvitationConflicts(activeMeeting)) return;
      activeMeeting.conflicts = result;
      const target = document.querySelector('#meeting-conflicts');
      if (target) target.innerHTML = meetingConflictMarkup(result, activeMeeting);
    });
    let total = 0;
    let decoded = 0;
    for (const attachment of activeMeeting.attachments.filter(a => ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(a.type)).slice(0, 6)) {
      if (attachment.size > 5 * 1024 * 1024 || total + attachment.size > 12 * 1024 * 1024) continue;
      total += attachment.size;
      try {
        const preview = state.demo ? { dataURL: attachment.previewUrl, decodedBytes: 0 } : await api('eventImage', { ref: ref(detail), id: attachment.id });
        decoded += preview.decodedBytes;
        if (decoded > 128 * 1024 * 1024) throw new Error(tr('Превышен лимит распакованных изображений встречи'));
        const src = preview.dataURL;
        if (request !== meetingRequest || !dialog.open || dialog.dataset.meetingCard !== 'true') return;
        activeMeeting.images[attachment.id] = src;
        const img = [...document.querySelectorAll('.meeting-image img')].find(img => img.dataset.id === attachment.id);
        if (img) { img.src = src; img.hidden = false; img.closest('.meeting-image').querySelector('.image-status').hidden = true; }
        renderMeetingBody(activeMeeting);
      } catch (error) {
        if (request !== meetingRequest || !dialog.open || dialog.dataset.meetingCard !== 'true') return;
        const note = [...document.querySelectorAll('.meeting-image')].find(node => node.dataset.id === attachment.id)?.querySelector('.image-status');
        if (note) note.textContent = `${tr("Предпросмотр недоступен:")} ${errorText(error)}`;
      }
    }
  } catch (error) {
    if (request === meetingRequest && dialog.open && dialog.dataset.meetingCard === 'true') $('#modal-content').innerHTML = `<div class="modal-header"><h2>${tr("Не удалось открыть встречу")}</h2><button class="icon-button" data-action="close" aria-label="${tr("Закрыть")}">${icon('close')}</button></div><div class="modal-body"><p class="form-error">${esc(errorText(error))}</p><button class="secondary" data-action="meeting-return">${tr("Повторить загрузку")}</button></div>`;
    if (request === meetingRequest) activeMeeting = { origin: summary };
  }
}
function renderMeetingCard() {
  const e = activeMeeting, own = window.asterEvents.organizer(e, state.account?.username || '');
  const kind = window.asterEvents.kind(e, state.account?.username || ''), join = window.asterEvents.joinURL(e);
  const status = e.cancelled ? tr('Встреча отменена') : own ? tr('Вы организатор')
    : e.response && e.response !== 'Unknown' ? responseName(e.response) : tr('Статус ответа недоступен');
  const links = window.asterEvents.links(e).filter(url => url !== e.location?.trim());
  const attendee = person => `<div class="meeting-person">${avatar(person.name || person.email, 0, person.email)}<div><strong>${esc(person.name || person.email || tr('Не указан'))}</strong><small>${esc(person.email || '')}</small><span>${esc(person.role === 'resource' ? tr('Ресурс') : person.role === 'optional' ? `${tr("Необязательный ·")} ${responseName(person.response)}` : responseName(person.response))}</span></div></div>`;
  $('#modal-content').innerHTML = `<header class="meeting-card-header"><div><div class="eyebrow">${icon('calendar')}${e.recurring ? tr('Повторяющаяся встреча') : tr('Встреча')}</div><h2>${esc(e.title)}</h2><span class="meeting-status ${kind}">${esc(status)}</span></div><button class="icon-button" data-action="close" aria-label="${tr("Закрыть")}">${icon('close')}</button></header><div class="meeting-toolbar">${e.recurring ? tr('<label class="meeting-scope"><span>Применить к</span><select id="meeting-scope" aria-label="Область действия встречи"><option value="single">Этому повтору</option><option value="series">Всему ряду</option></select></label>') : ''}${!e.cancelled ? `<button class="secondary" data-action="meeting-local-reminders">${tr("Напоминания Aster")}</button><button class="secondary" data-action="meeting-edit" ${e.canModify === false ? tr('disabled title="Нет прав на изменение"') : ''}>${icon('file')}${own ? tr('Редактировать') : tr('Напоминание')}</button><button class="secondary" data-action="meeting-reply" ${e.canReply === false ? 'disabled' : ''}>${icon('reply')}${tr("Ответить")}</button><button class="secondary" data-action="meeting-reply-all" ${e.canReplyAll === false ? 'disabled' : ''}>${tr("Ответить всем")}</button><button class="secondary" data-action="${own ? 'meeting-invite' : 'meeting-forward'}" ${e.forwardingAllowed === false && !own ? tr('disabled title="Пересылка запрещена организатором"') : ''}>${icon('send')}${own ? tr('Добавить участников') : tr('Переслать')}</button><button class="secondary" data-action="meeting-copy">${icon('calendar')}${tr('Копировать встречу')}</button>` : ''}${meetingDeleteButton(e)}</div><div class="meeting-card-layout"><section class="meeting-main"><div class="meeting-when">${icon('clock')}<div><strong>${esc(dateFormat(e.start, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</strong><span>${e.allDay ? tr('Весь день') : `${esc(time(e.start))}–${esc(time(e.end))}`} · ${esc(T.zone(timeZone))}</span></div></div>${e.location ? `<div class="meeting-location">${icon('globe')}<span>${esc(e.location)}</span>${join && !e.cancelled ? `<button class="primary" data-action="meeting-join">${tr("Войти в звонок ↗")}</button>` : ''}</div>` : join && !e.cancelled ? tr('<button class="primary" data-action="meeting-join">Войти в звонок ↗</button>') : ''}<div class="meeting-properties"><span>${tr("Показывать как:")} ${esc({ Free: tr('Свободен'), Tentative: tr('Под вопросом'), Busy: tr('Занят'), OOF: tr('Нет на месте'), WorkingElsewhere: tr('В другом месте') }[e.showAs] || tr('Занят'))}</span><span>${tr("Напоминание:")} ${esc(meetingReminderSummary(e))}</span>${e.sensitivity === 'Private' ? tr('<span>Частная встреча</span>') : ''}</div>${!own && (e.response || e.cancelled) ? `<div id="event-rsvp">${rsvpButtons(e.id, e.changeKey, e.cancelled, e.response, own)}</div>` : ''}<div id="meeting-conflicts">${canCheckInvitationConflicts(e) ? meetingConflictMarkup(e.conflicts, e) : ''}</div><div id="meeting-body"></div>${links.length ? `<section class="meeting-links"><h3>${tr("Ссылки")}</h3>${links.map(url => `<div><button class="meeting-link" data-action="link" data-url="${esc(url)}">${icon('globe')}<span>${esc(url)}</span></button>${join === url && !e.cancelled ? tr('<button class="secondary" data-action="meeting-join">Войти ↗</button>') : ''}</div>`).join('')}</section>` : ''}${e.attachments.length ? `<section class="meeting-attachments"><h3>${icon('clip')}${tr("Вложения")}</h3>${e.attachments.map(a => `<article>${['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(a.type) ? `<div class="meeting-image" data-id="${esc(a.id)}"><span class="image-status">${a.size > 5 * 1024 * 1024 ? tr('Большое изображение — скачайте файл') : tr('Загружаем изображение…')}</span><img data-id="${esc(a.id)}" alt="${esc(a.name)}" hidden></div>` : ''}<button class="attachment" data-action="attachment" data-id="${esc(a.id)}" data-name="${esc(a.name)}">${icon('file')}<span><strong>${esc(a.name)}</strong><small>${bytes(a.size)} ${tr("· Скачать")}</small></span></button><button type="button" class="secondary" data-action="meeting-preview-attachment" data-id="${esc(a.id)}" aria-label="${tr("Предпросмотр вложения:")} ${esc(a.name)}">${tr("Предпросмотр")}</button></article>`).join('')}</section>` : ''}${formError()}</section><aside class="meeting-people"><div class="meeting-people-content"><h3>${tr("Организатор")}</h3>${attendee({ ...e.organizer, response: 'Organizer' })}<h3>${tr("Участники")} <small>${e.attendees.length}</small></h3><div class="meeting-attendee-scroll" tabindex="0" aria-label="${tr("Список участников")}">${e.attendees.map(attendee).join('') || tr('<p class="form-note">Другие участники не указаны.</p>')}</div></div></aside></div>`;
  renderMeetingBody(e);
}
function renderMeetingBody(e) {
  const target = $('#meeting-body'); if (!target) return;
  if (!e.html) { target.innerHTML = `<div class="plain-body">${esc(e.body || e.preview || tr('Нет описания'))}</div>`; return; }
  window.asterRichContent.render(target, e.html, {
    dark: state.theme === 'dark', title: tr('Описание встречи'),
    allowRemoteImages: state.demo ? undefined : false,
    loadImages: allowRemote => state.demo ? (e.contentImages ||= demoContentImages(e.html)) : api('contentImages', { ref: ref(e), kind: 'event', allowRemote }),
    openLink: url => window.aster ? api('openLink', { url }).catch(showError) : toast(`${tr("Демо: ссылка")} ${url}`),
  });
}
function meetingPlainBody(e) {
  if (!e.html) return e.body || e.preview || '';
  const doc = new DOMParser().parseFromString(DOMPurify.sanitize(e.html, { FORBID_TAGS: ['img'] }), 'text/html');
  doc.querySelectorAll('br').forEach(node => node.replaceWith('\n')); doc.querySelectorAll('p,div,li,tr').forEach(node => node.append('\n'));
  return doc.body.textContent.trim();
}
async function editMeeting(invite = false) {
  const original = activeMeeting, origin = activeMeeting.origin, scope = meetingScope();
  const detail = scope === 'series' ? state.demo ? demoMeeting(origin, scope) : await api('eventDetails', { ...ref(origin), scope, includeDescription: true }) : activeMeeting;
  if (activeMeeting !== original || !$('#modal').open || $('#modal').dataset.meetingCard !== 'true') return;
  const own = window.asterEvents.organizer(detail, state.account?.username || '');
  if (detail.cancelled || detail.canModify === false) throw new Error(tr('Встреча недоступна для редактирования'));
  if (!own) {
    const options = [...new Set([0, 5, 10, 15, 30, 60, detail.reminder])].sort((a, b) => a - b);
    modal(tr('Напоминание о встрече'), detail.title, `<form id="meeting-reminder-form"><label class="field"><span>${tr("Когда напомнить")}</span><select name="lead"><option value="off" ${!detail.reminderSet ? 'selected' : ''}>${tr("Не напоминать")}</option>${options.map(n => `<option value="${n}" ${detail.reminderSet && detail.reminder === n ? 'selected' : ''}>${n ? `${tr("За")} ${n} ${tr("мин")}` : tr('В момент начала')}</option>`).join('')}</select></label><p class="form-note">${tr("Меняется только ваше напоминание, без отправки обновлений участникам.")} ${detail.recurring ? `${tr("Применяется к")} ${scope === 'series' ? tr('всему ряду') : tr('выбранному повтору')}.` : ''}</p>${formError()}<div class="modal-footer"><button type="button" class="secondary" data-action="meeting-return">${tr("Назад к карточке")}</button><button type="submit" class="primary">${tr("Сохранить")}</button></div></form>`);
    meetingEdit = { origin, scope, detail, own: false }; return;
  }
  eventModal(); $('#modal').classList.add('meeting-edit-dialog');
  $('#modal .modal-header h2').textContent = own ? scope === 'series' ? tr('Редактировать весь ряд') : detail.recurring ? tr('Редактировать этот повтор') : tr('Редактировать встречу') : tr('Личные настройки встречи');
  $('#modal .modal-header p').textContent = own ? tr('Изменения расписания и участников будут отправлены участникам. Неизменённые описание и вложения сохранятся.') : tr('Расписание и участников изменяет организатор. Вы можете настроить свою копию встречи.');
  const form = $('#event-form'); form.dataset.editing = 'true'; renderModuleContributions();
  setMeetingTime(form, 'start', localDate(detail.start));
  setMeetingTime(form, 'end', localDate(detail.end));
  const values = { title: detail.title, location: detail.location, attendees: detail.attendees.filter(a => a.role === 'required' || !a.role).map(a => a.email).filter(Boolean).join(', '), body: meetingPlainBody(detail) };
  for (const [name, value] of Object.entries(values)) { form.elements[name].value = value; form.elements[name].disabled = !own; }
  const optional = detail.attendees.filter(a => a.role === 'optional').map(a => a.email).filter(Boolean).join(', ');
  form.elements.attendees.closest('.field').insertAdjacentHTML('afterend', field('optionalAttendees', tr('Необязательные участники · email через запятую'), optional));
  form.elements.optionalAttendees.disabled = !own || detail.attendees.some(a => a.role === 'optional' && !a.email);
  form.elements.attendees.disabled = !own || detail.attendees.some(a => (a.role === 'required' || !a.role) && !a.email);
  form.querySelector('.planner').hidden = !own;
  form.querySelector('.planner').insertAdjacentHTML('beforebegin', `<div class="meeting-edit-properties"><label class="checkbox"><input name="allDay" type="checkbox" ${detail.allDay ? 'checked' : ''} ${own ? '' : 'disabled'}>${tr("Весь день")}</label><label class="checkbox"><input name="reminderSet" type="checkbox" ${detail.reminderSet ? 'checked' : ''}>${tr("Напоминание включено")}</label>${field('reminder', tr('Напоминать за минут'), detail.reminder ?? 15, 'number')}<label class="field"><span>${tr("Показывать как")}</span><select name="showAs">${[['Free', tr('Свободен')], ['Tentative', tr('Под вопросом')], ['Busy', tr('Занят')], ['OOF', tr('Нет на месте')], ['WorkingElsewhere', tr('В другом месте')]].map(([value, label]) => `<option value="${value}" ${detail.showAs === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="field"><span>${tr("Конфиденциальность")}</span><select name="sensitivity">${[['Normal', tr('Обычная')], ['Personal', tr('Личная')], ['Private', tr('Частная')], ['Confidential', tr('Конфиденциальная')]].map(([value, label]) => `<option value="${value}" ${detail.sensitivity === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div><p class="form-note">${detail.recurring ? `${tr("Область изменения:")} ${scope === 'series' ? tr('весь ряд; даты начала и окончания относятся к первой встрече ряда') : tr('только выбранный повтор')}${tr(". Правило повторения сохраняется.")}` : tr('Изменяется только эта встреча.')} ${tr("При изменении текста описания его форматирование заменится обычным текстом.")}</p>`);
  form.querySelector('[type="submit"]').textContent = own ? tr('Сохранить и отправить обновления') : tr('Сохранить личные настройки');
  form.querySelector('.modal-footer').insertAdjacentHTML('afterbegin', tr('<button type="button" class="secondary" data-action="meeting-return">Назад к карточке</button>'));
  meetingEdit = { origin, scope, detail, own, inputs: meetingFormValues(form) };
  form.querySelector('.modal-footer').insertAdjacentHTML('beforebegin', `<label class="field"><span>${tr('Кому отправить обновление')}</span><select name="sendUpdates"><option value="all">${tr('Всем участникам')}</option><option value="changed" disabled>${tr('Только изменённым участникам')}</option></select></label><p class="form-note">${tr('Отправка только изменённым участникам доступна при изменении списка участников. Изменения времени, места, темы или описания отправляются всем.')}</p>`);
  const initial = meetingEdit.inputs;
  const updateRecipients = () => {
    const values = meetingFormValues(form);
    const changed = Object.keys(values).filter(key => !form.elements[key].disabled && values[key] !== initial[key]);
    const option = form.elements.sendUpdates.options[1];
    option.disabled = !changed.some(key => ['attendees', 'optionalAttendees'].includes(key)) || changed.some(key => !['attendees', 'optionalAttendees', 'reminder', 'reminderSet', 'showAs', 'sensitivity'].includes(key));
    if (option.disabled) form.elements.sendUpdates.value = 'all';
  };
  form.addEventListener('input', updateRecipients); form.addEventListener('change', updateRecipients);
  window.asterRecipients.decorateMeeting(form, detail.attendees);
  if (invite && own) form.elements.attendees.focus();
}
function meetingFormValues(form) {
  return Object.fromEntries(['title', 'start', 'end', 'location', 'attendees', 'optionalAttendees', 'body', 'allDay', 'reminderSet', 'reminder', 'showAs', 'sensitivity'].map(key => [key, ['allDay', 'reminderSet'].includes(key) ? form.elements[key].checked : key === 'reminder' ? Number(form.elements[key].value) : form.elements[key].value]));
}
async function submitMeetingEdit(form) {
  const edit = meetingEdit;
  await submitForm(form, async () => {
    const values = meetingFormValues(form), changes = {};
    for (const [key, value] of Object.entries(values)) if (!form.elements[key].disabled && value !== edit.inputs[key]) changes[key] = ['start', 'end'].includes(key) ? T.fromWall(value, timeZone).toISOString() : value;
    if (!Object.keys(changes).length) { toast(tr('Изменений нет')); return; }
    await saveMeetingChanges(edit, changes, form.elements.sendUpdates.value);
  });
}
async function submitMeetingReminder(form) {
  const edit = meetingEdit;
  await submitForm(form, async data => {
    const enabled = data.lead !== 'off', changes = {};
    if (enabled !== edit.detail.reminderSet) changes.reminderSet = enabled;
    if (enabled && Number(data.lead) !== edit.detail.reminder) changes.reminder = Number(data.lead);
    if (!Object.keys(changes).length) { $('#modal').close(); toast(tr('Изменений нет')); return; }
    await saveMeetingChanges(edit, changes);
  });
}
async function saveMeetingChanges(edit, changes, sendUpdates = 'all') {
  if (state.demo) {
    for (const e of window.asterDemo.events.filter(e => edit.scope === 'series' && edit.origin.seriesId ? e.seriesId === edit.origin.seriesId : e.id === edit.origin.id)) {
      const startDelta = changes.start ? Date.parse(changes.start) - Date.parse(edit.detail.start) : 0, endDelta = changes.end ? Date.parse(changes.end) - Date.parse(edit.detail.end) : 0;
      Object.assign(e, Object.fromEntries(Object.entries(changes).filter(([key]) => !['start', 'end', 'attendees', 'optionalAttendees'].includes(key))));
      if (changes.body !== undefined) e.html = '';
      if (changes.start) e.start = new Date(Date.parse(e.start) + startDelta).toISOString();
      if (changes.end) e.end = new Date(Date.parse(e.end) + endDelta).toISOString();
      for (const [key, role] of [['attendees', 'required'], ['optionalAttendees', 'optional']]) if (changes[key] !== undefined) e.attendees = [...(e.attendees || []).filter(a => a.role !== role), ...changes[key].split(/[,;]/).map(email => email.trim()).filter(Boolean).map(email => ({ email, name: email, role, response: 'Unknown' }))];
    }
  } else await api('updateEvent', { ref: ref(edit.origin), scope: edit.scope, expectedChangeKey: edit.detail.changeKey, changes, sendUpdates });
  $('#modal').close(); toast(state.demo ? tr('Демо: встреча обновлена') : tr('Изменения сохранены в Exchange')); await loadView();
}

async function meetingMessage(kind) {
  const original = activeMeeting, scope = meetingScope(), demo = state.demo, generation = state.generation;
  const dialog = $('#modal');
  const current = () => original === activeMeeting && generation === state.generation && demo === state.demo &&
    dialog.open && dialog.dataset.meetingCard === 'true' && scope === meetingScope();
  const reference = ref(original.origin);
  const e = scope === 'single' ? original : demo ? demoMeeting(original.origin, scope) : await api('eventDetails', { ...reference, scope });
  if (!current()) return;
  if (e.cancelled) throw new Error(tr('Некорректное действие или встреча отменена'));
  if (kind === 'forward' && e.forwardingAllowed === false) throw new Error(tr('Пересылка этой встречи запрещена организатором'));
  if (kind === 'reply' && e.canReply === false || kind === 'reply-all' && e.canReplyAll === false) throw new Error(tr('Ответ на эту встречу недоступен'));
  const identity = kind === 'reply-all' ? demo ? { emails: ['you@example.com'] } : await api('identity') : null;
  if (!current()) return;
  const message = {
    ...ref(e), subject: e.title, html: e.html, text: e.body, attachments: e.attachments,
    from: e.organizer, to: e.attendees.filter(person => person.role === 'required'),
    cc: e.attendees.filter(person => person.role === 'optional'),
  };
  const people = kind === 'reply-all' ? [message.from, ...message.to, ...message.cc] : [message.from];
  const known = people.every(person => /^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(person?.email || ''));
  const recipients = kind === 'forward' || !known || kind === 'reply-all' && !identity.emails.length
    ? { to: '', cc: '' }
    : kind === 'reply' ? { to: message.from.email, cc: '' } : window.asterRecipients.reply(message, identity.emails, true);
  return compose(kind, null, null, {
    message, current, recipients,
    meeting: { reference, scope, expectedChangeKey: e.changeKey, automaticRecipients: kind !== 'forward' && !recipients.to },
  });
}
async function handleMeetingAction(button) {
  const action = button.dataset.action;
  if (action === 'meeting-return') return openMeeting(activeMeeting?.origin || meetingEdit?.origin);
  if (!activeMeeting?.id) return;
  if (action === 'meeting-copy') return copyMeeting();
  if (action === 'meeting-preview-attachment') {
    const file = activeMeeting.attachments.find(file => file.id === button.dataset.id);
    if (file) await previewComposeAttachment(file, { ...ref(activeMeeting), kind: 'event' }, button);
    return;
  }
  if (action === 'meeting-delete' || action === 'meeting-delete-series') return confirmMeetingRemoval(action === 'meeting-delete-series' ? 'series' : meetingScope());
  if (action === 'meeting-edit' || action === 'meeting-invite') return editMeeting(action === 'meeting-invite');
  if (action === 'meeting-join') {
    if (state.demo) return toast(tr('Демо: ссылка на созвон не открывалась'));
    button.disabled = true;
    try { await api('joinEvent', ref(activeMeeting)); } finally { button.disabled = false; }
    return;
  }
  const kind = { 'meeting-reply': 'reply', 'meeting-reply-all': 'reply-all', 'meeting-forward': 'forward' }[action];
  if (kind) return meetingMessage(kind);
}
function copyMeeting() {
  const detail = activeMeeting;
  if (!detail?.id || detail.cancelled) return;
  eventModal();
  const form = $('#event-form');
  if (!form || form.dataset.editing === 'true') return;
  const draft = window.asterMeetingCopy.draft(detail, { timeZone, body: meetingPlainBody(detail) });
  for (const key of ['title', 'attendees', 'location', 'body']) form.elements[key].value = draft[key];
  if (draft.start && draft.end) { setMeetingTime(form, 'start', draft.start); setMeetingTime(form, 'end', draft.end); }
  const note = document.createElement('p'); note.className = 'form-note'; note.setAttribute('role', 'status');
  note.textContent = [tr('Копия встречи. Проверьте участников, описание и время; исходная встреча не изменится. Вложения и форматирование описания не переносятся.'), draft.optionalMerged ? tr('Необязательные участники перенесены в общий список участников.') : '', draft.omitted ? tr('Некоторые участники без корректного email не перенесены.') : '', !draft.start ? tr('Время исходной встречи не определено; проверьте дату и время.') : ''].filter(Boolean).join(' ');
  form.prepend(note);
  markModalDirty(); form.elements.title.focus();
}
function meetingRemovalCancels(event) {
  return window.asterEvents.organizer(event, state.account?.username || '') && !event.cancelled && (event.isMeeting === true || event.attendees?.length > 0);
}
function meetingDeleteButton(event) {
  return `<button type="button" class="secondary danger" data-action="meeting-delete" ${event.canDelete === false ? 'disabled' : ''}>${icon('trash')}${meetingRemovalCancels(event) ? tr('Отменить встречу…') : tr('Удалить из календаря…')}</button>`;
}
async function confirmMeetingRemoval(scope) {
  if (modalBusy) return;
  const original = activeMeeting, account = state.account, demo = state.demo, request = meetingRequest;
  if (!original || original.canDelete === false) return;
  const detail = scope === 'series' ? demo ? demoMeeting(original.origin, scope) : await api('eventDetails', { ...ref(original.origin), scope }) : original;
  if (activeMeeting !== original || state.account !== account || state.demo !== demo || request !== meetingRequest || !$('#modal').open || $('#modal').dataset.meetingCard !== 'true') return;
  const cancelling = meetingRemovalCancels(detail);
  const explanation = cancelling ? tr('Встреча будет отменена. Exchange отправит отмену всем участникам.') : tr('Запись будет удалена только из вашего календаря. Ответ организатору не отправляется.');
  modal(cancelling ? tr('Отменить встречу?') : tr('Удалить из календаря?'), detail.title,
    `<form id="meeting-removal-form"><p class="form-note">${explanation}</p>${original.recurring ? `<p class="form-note">${scope === 'series' ? tr('Будет удалён весь ряд встреч.') : tr('Будет удалён только выбранный повтор.')}</p>` : ''}${formError()}<div class="modal-footer"><button type="button" class="secondary" data-action="meeting-return">${tr('Назад к карточке')}</button><button type="submit" class="primary">${cancelling ? tr('Отменить встречу') : tr('Удалить из календаря')}</button></div></form>`);
  meetingEdit = { origin: original.origin, scope, detail, account, demo, cancelling, attempted: false };
}
async function submitMeetingRemoval(form) {
  const edit = meetingEdit;
  if (!edit || edit.attempted) return;
  await submitForm(form, async () => {
    if (state.account !== edit.account || state.demo !== edit.demo) throw new Error(tr('Сессия аккаунта завершена'));
    edit.attempted = true;
    form.querySelector('[type="submit"]').disabled = true;
    if (edit.demo) {
      const events = window.asterDemo.events;
      for (let i = events.length - 1; i >= 0; i--) if (edit.scope === 'series' ? (events[i].seriesId || events[i].id) === (edit.origin.seriesId || edit.origin.id) : events[i].id === edit.origin.id) events.splice(i, 1);
    } else await api('removeEvent', { ref: ref(edit.origin), scope: edit.scope, expectedChangeKey: edit.detail.changeKey });
    if (state.account !== edit.account || state.demo !== edit.demo || !form.isConnected) return;
    $('#modal').close(); activeMeeting = null; meetingEdit = null; meetingRequest++;
    toast(edit.cancelling ? tr('Встреча отменена') : tr('Встреча удалена из календаря'));
    await loadView();
  });
}
let meetingPointerOutside = false;
document.addEventListener('pointerdown', event => { const dialog = document.querySelector('#modal'); if (!dialog?.open) return; const r = dialog.getBoundingClientRect(); meetingPointerOutside = event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom; });
document.addEventListener('click', event => {
  const dialog = document.querySelector('#modal');
  if (dialog?.open && dialog.dataset.meetingCard === 'true' && event.target === dialog && meetingPointerOutside && !modalBusy) { ++meetingRequest; dialog.close(); }
  meetingPointerOutside = false;
});

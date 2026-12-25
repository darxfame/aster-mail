const daySummarySections = [['stats', 'Сводка дня'], ['mail', 'Новые письма'], ['calendar', 'Ближайшие встречи'], ['rhythm', 'Ритм дня'], ['shortcuts', 'Быстрые действия']];
function showDaySection(key) {
  const saved = localPreferences.getItem('aster-day-sections');
  return saved === null ? key !== 'shortcuts' : saved.split(',').includes(key);
}
function daySummaryNote() { return (localPreferences.getItem('aster-day-note') || '').slice(0, 1000); }

// Mail/calendar summaries remain in account-local renderer memory only.
let daySummary = null, daySummaryRequest = 0;
function resetDaySummary() { daySummary = null; daySummaryRequest++; }
function invalidateDaySummary() { if (daySummary) { daySummary.updated = 0; daySummary.pending = null; } daySummaryRequest++; }
function daySummaryScope() { return state.demo ? 'demo' : state.account; }
function receiveDayInbox(snapshot) {
  if ((showDaySection('stats') || showDaySection('mail')) && daySummary?.scope === daySummaryScope() && snapshot.page && Number.isInteger(snapshot.inbox?.unread)) {
    const items = snapshot.page.items.filter(message => !message.read);
    if (items.length >= Math.min(5, snapshot.inbox.unread)) daySummary.mail = { items, total: snapshot.inbox.unread, more: snapshot.page.more };
    else invalidateDaySummary();
  }
  renderDaySummary();
  void refreshDaySummary();
}
function daySummaryDuration(minutes) {
  const value = Math.round(minutes);
  return value >= 60 ? `${Math.floor(value / 60)} ${tr('ч')}${value % 60 ? ` ${value % 60} ${tr('мин')}` : ''}` : `${value} ${tr('мин')}`;
}
function updateDayRhythmTime(now) {
  const track = $('.day-rhythm .day-track');
  if (!track) return;
  const marker = track.querySelector('.day-now');
  const start = Number(track.dataset.start), end = Number(track.dataset.end);
  marker.hidden = now < start || now >= end;
  const label = marker.hidden ? '' : `${tr('Текущее время')}: ${time(now)}`;
  if (!marker.hidden) marker.style.setProperty('--day-now', `${100 * (now - start) / (end - start)}%`);
  marker.title = label;
  track.setAttribute('aria-label', label ? `${track.dataset.occupancy}. ${label}` : track.dataset.occupancy);
}
function renderDaySummary() {
  if (state.view !== 'mail' || state.selected || !$('#reader')) return;
  const showStats = showDaySection('stats'), showMail = showDaySection('mail'), showCalendar = showDaySection('calendar'), showRhythm = showDaySection('rhythm');
  const dayViews = typeof connectedModules === 'undefined' || typeof moduleViewSlot !== 'function' ? [] : connectedModules.filter(item => item.enabled && !item.error).flatMap(item => item.views.filter(view => view.slot === 'day').map(view => ({ item, view }))).slice(0, 4);
  const showOverview = showStats || showMail || showCalendar || showRhythm || dayViews.length > 0, note = daySummaryNote();
  const current = daySummary?.scope === daySummaryScope() ? daySummary : null;
  const calendar = current?.calendar;
  const now = Date.now();
  const day = calendar ? window.asterDaySummary.day(calendar.events, now, timeZone, notificationPreferences.workSchedule, state.account?.username || '') : null;
  const mail = current?.mail;
  const loading = tr('Загрузка…'), unavailable = tr('Нет данных');
  const mailStatus = mail ? mail.total ?? `${mail.items.length}${mail.more ? '+' : ''}` : current?.mailError ? '—' : '…';
  const calendarStatus = day ? day.today.length : current?.calendarError ? '—' : '…';
  const busyStatus = day ? day.working ? daySummaryDuration(day.scheduledMinutes) : '—' : current?.calendarError ? '—' : '…';
  const freeStatus = day ? day.next ? `${time(day.next.start)}–${time(day.next.end)}` : '—' : current?.calendarError ? '—' : '…';
  const occupancyLabel = tr('Время встреч');
  const rhythmLabel = tr('По времени встреч');
  const stale = (showStats || showMail) && current?.mailError || (showStats || showCalendar || showRhythm) && current?.calendarError;
  const count = window.asterEvents.countdown(day?.upcoming[0]);
  const preview = mail?.items.slice(0, 5).map(message => `<button type="button" class="day-mail" data-action="day-message" data-id="${esc(message.id)}"><span class="day-mail-meta"><span>${esc(message.from?.name || message.from?.email || tr('Неизвестный отправитель'))}</span><time>${esc(dateFormat(message.date, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</time></span><strong>${esc(message.subject || tr('(Без темы)'))}</strong><span class="day-preview">${esc((message.preview || message.text || '').slice(0, 300))}</span></button>`).join('');
  const upcoming = day?.upcoming.slice(0, 3).map((event, index) => `<button type="button" class="day-meeting ${index === 0 ? 'day-meeting-next' : ''}" data-action="day-event" data-id="${esc(event.id)}">${index === 0 ? `<span class="day-badge">${esc(count.label)}</span>` : ''}<time>${dayKey(event.start) !== dayKey(new Date()) ? `${esc(dateFormat(event.start, { day: 'numeric', month: 'short' }))} · ` : ''}${esc(time(event.start))}–${esc(time(event.end))}</time><strong>${esc(event.title)}</strong><span class="day-preview">${esc(event.location || tr('Место не указано'))}</span></button>`).join('');
  const blocks = day?.segments;
  const lanes = ['organized', 'accepted', 'pending', 'declined'];
  const legend = `<div class="calendar-legend day-legend" aria-label="${tr('Цвета встреч')}"><span class="organized">${tr('Вы организатор')}</span><span class="accepted">${tr('Принято')}</span><span class="pending">${tr('Без ответа / под вопросом')}</span><span class="declined">${tr('Отклонено')}</span></div>`;
  const rhythm = day ? day.working ? `<div class="day-section-heading"><h3>${tr('Ритм дня')}</h3><span>${rhythmLabel} ${day.percent}% · ${esc(time(day.workStart))}–${esc(time(day.workEnd))}</span></div><div class="day-track" role="img" data-start="${day.workStart}" data-end="${day.workEnd}" data-occupancy="${esc(`${occupancyLabel}: ${daySummaryDuration(day.scheduledMinutes)}`)}">${blocks.map(block => `<span class="day-block ${block.kind}" style="top:${lanes.indexOf(block.kind) * 7}px;left:${100 * (block.start - day.workStart) / (day.workEnd - day.workStart)}%;width:${100 * (block.end - block.start) / (day.workEnd - day.workStart)}%"></span>`).join('')}<span class="day-now" hidden></span></div><div class="day-ticks">${Array.from({ length: 5 }, (_, i) => `<span>${esc(time(day.workStart + (day.workEnd - day.workStart) * i / 4))}</span>`).join('')}</div>${legend}<p class="day-window">${day.longest ? `${tr('Самое длинное окно:')} <strong>${esc(time(day.longest.start))}–${esc(time(day.longest.end))}</strong> · ${daySummaryDuration((day.longest.end - day.longest.start) / 60000)}` : now >= day.workEnd ? tr('Рабочий день завершён') : tr('До конца рабочего дня нет свободных окон.')}</p>` : `<h3>${tr('Ритм дня')}</h3><p class="day-note">${tr('Нерабочий день')}</p>` : `<h3>${tr('Ритм дня')}</h3><p class="day-note">${current?.calendarError ? unavailable : tr('Загружаем календарь…')}</p>`;
  const shortcuts = showDaySection('shortcuts') ? `<section class="day-shortcuts"><h3>${tr('Быстрые действия')}</h3><div>${[['compose', 'Написать письмо'], ['day-calendar', 'Открыть календарь'], ['mail-reminders', 'Напоминания о письмах'], ['waiting-replies', 'Жду ответа']].map(([action, label]) => `<button type="button" class="secondary" data-action="${action}">${tr(label)}</button>`).join('')}</div></section>` : '';
  const markup = `<section class="day-summary" aria-label="${tr('Ваш день')}"><header class="day-header"><div>${showOverview ? `<p class="day-date">${esc(dateFormat(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }))}</p>` : ''}<h2>${tr('Ваш день')}</h2></div><button type="button" class="icon-button back-to-list" data-action="back-to-list" aria-label="${tr('К письмам')}" title="${tr('К письмам')}">${icon('reply')}</button></header>${note ? `<p class="day-personal-note">${esc(note)}</p>` : ''}${shortcuts}${showStats ? `<div class="day-stats"><div><strong>${esc(mailStatus)}</strong><span>${tr('Новых писем')}</span></div><div><strong>${calendarStatus}</strong><span>${tr('Встреч сегодня')}</span></div><div><strong title="${tr('В рабочие часы')}">${esc(busyStatus)}</strong><span>${occupancyLabel}</span></div><div><strong title="${day?.next ? esc(daySummaryDuration((day.next.end - day.next.start) / 60000)) : tr('До конца рабочего дня нет свободных окон.')}">${esc(freeStatus)}</strong><span>${tr('Ближайшее окно')}</span></div></div>` : ''}${showMail || showCalendar ? `<div class="day-columns" data-single="${showMail !== showCalendar}">${showMail ? `<section><div class="day-section-heading"><h3>${icon('mail')}${tr('В новых письмах')}</h3><button type="button" class="day-link" data-action="day-inbox">${tr('Все')} ${icon('chevron')}</button></div>${preview || `<p class="day-note">${mail ? tr('Новых писем нет') : current?.mailError ? unavailable : loading}</p>`}</section>` : ''}${showCalendar ? `<section><div class="day-section-heading"><h3>${icon('calendar')}${tr('Далее по плану')}</h3><button type="button" class="day-link" data-action="day-calendar" aria-label="${tr('Открыть календарь')}" title="${tr('Открыть календарь')}">${icon('chevron')}</button></div>${upcoming || `<p class="day-note">${day ? tr('Нет ближайших встреч на 7 дней') : current?.calendarError ? unavailable : tr('Загружаем календарь…')}</p>`}</section>` : ''}</div>` : ''}${showRhythm ? `<section class="day-rhythm">${rhythm}</section>` : ''}${dayViews.length ? `<section class="day-modules"><h3>${tr('Модули дня')}</h3>${dayViews.map(({ item, view }) => moduleViewSlot(item, view)).join('')}</section>` : ''}${showOverview ? `<footer class="day-footer"><span>${showStats || showCalendar || showRhythm ? `${esc(T.zone(timeZone))} · ${tr('По загруженному календарю')}` : ''}</span><span>${stale ? tr('Часть данных не обновлена. Повторим при восстановлении связи.') : current?.updated ? `${tr('Обновлено')} ${esc(time(current.updated))}` : tr('Обновление…')}</span></footer>` : ''}</section>`;
  // Background updates may replace the summary, never a mounted message or composer.
  const reader = $('#reader'), scroll = reader.querySelector('.day-summary')?.scrollTop || 0;
  const focused = reader.contains(document.activeElement) ? { ...document.activeElement.dataset } : null;
  reader.innerHTML = markup;
  if (showRhythm) updateDayRhythmTime(now);
  reader.querySelector('.day-summary').scrollTop = scroll;
  if (focused) [...reader.querySelectorAll('button')].find(button => Object.entries(focused).every(([key, value]) => button.dataset[key] === value))?.focus({ preventScroll: true });
}
async function refreshDaySummary(force = false) {
  if (!ready() || state.view !== 'mail' || state.selected || !$('#reader')) return;
  const loadMail = showDaySection('stats') || showDaySection('mail');
  const loadCalendar = showDaySection('stats') || showDaySection('calendar') || showDaySection('rhythm');
  if (!loadMail && !loadCalendar) return;
  const scope = daySummaryScope(), generation = state.generation, epoch = mailWriteEpoch;
  const key = JSON.stringify([dayKey(new Date()), T.zone(timeZone), loadMail, loadCalendar]);
  if (daySummary?.scope !== scope) resetDaySummary();
  if (!force && daySummary?.day === key && daySummary.epoch === epoch && (daySummary.pending === generation || daySummary.generation === generation && Date.now() - daySummary.updated < 15000)) return;
  const request = ++daySummaryRequest;
  daySummary = { ...daySummary, scope, day: key, pending: generation };
  const range = window.asterCalendar.range(new Date(), 'day', timeZone);
  const end = T.add(range.start, { days: 7 }, timeZone);
  const results = await Promise.allSettled([
    !loadMail ? undefined : state.demo ? Promise.resolve({ items: structuredClone(window.asterDemo.messages.filter(message => message.folder === 'inbox' && !message.read)), more: false }) : api('messages', { folder: 'inbox', filter: 'unread', offset: 0, refresh: true }),
    !loadCalendar ? undefined : state.demo ? Promise.resolve(structuredClone(window.asterDemo.events).filter(event => Date.parse(event.start) < +end && Date.parse(event.end) > +range.start)) : api('calendar', { start: range.start.toISOString(), end: end.toISOString() }),
  ]);
  if (request !== daySummaryRequest || scope !== daySummaryScope() || generation !== state.generation || epoch !== mailWriteEpoch || mailboxWriting()) { if (request === daySummaryRequest && daySummary) daySummary.pending = null; return; }
  const [mail, calendar] = results;
  if (daySummary.day !== key) return;
  daySummary.pending = null; daySummary.epoch = epoch; daySummary.generation = generation;
  daySummary.mailError = mail.status === 'rejected'; daySummary.calendarError = calendar.status === 'rejected';
  if (loadMail && mail.status === 'fulfilled') daySummary.mail = mail.value;
  if (loadCalendar && calendar.status === 'fulfilled') daySummary.calendar = { events: calendar.value };
  // Failed reads retry through the existing inbox poll, never a separate connection loop.
  daySummary.updated = mail.status === 'fulfilled' && calendar.status === 'fulfilled' ? Date.now() : 0;
  renderDaySummary();
}
async function openDayMessage(id) {
  if ($('#modal').open) return;
  const message = daySummary?.mail?.items.find(item => item.id === id);
  if (!message) return;
  state.view = 'mail'; state.folder = 'inbox'; state.filter = 'all'; state.query = ''; $('#search').value = '';
  const pending = loadView(), generation = state.generation;
  await pending;
  if (generation !== state.generation || state.view !== 'mail' || $('#modal').open || !$('#reader')) return;
  if (!state.messages.some(item => item.id === id)) state.messages.push(message);
  return openMessage(id);
}

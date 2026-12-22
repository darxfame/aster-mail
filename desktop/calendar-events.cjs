const tr = require('../src/i18n.js').text;
const P = require('./protocol.cjs');
const T = require('../src/time.js');
const list = value => Array.isArray(value) ? value : value ? [value] : [];
const flag = value => value === true || value === 'true';
const id = value => value?.Id || value?.['@_Id'];
function normalize(o) {
  const value = body => typeof body === 'string' ? body : body?.Value ?? body?.['#text'];
  const body = [o.Body, o.NormalizedBody, o.UniqueBody].find(body => typeof value(body) === 'string' && value(body).trim());
  const bodyValue = value(body) || '', isHTML = (body?.BodyType || body?.['@_BodyType']) === 'HTML';
  const person = (a, role) => ({ ...P.address(a.Mailbox || a), role, response: a.ResponseType || '' });
  const attendees = (value, role) => list(value?.Attendee || value).map(a => person(a, role));
  const rawAttachments = Array.isArray(o.Attachments) ? o.Attachments : [...list(o.Attachments?.FileAttachment), ...list(o.Attachments?.ItemAttachment)];
  const response = o.MyResponseType || o.ResponseType || '';
  const showAs = o.FreeBusyType || o.LegacyFreeBusyStatus;
  // Exchange may answer with an empty ReminderMinutesBeforeStart; Number('') would turn it into 0.
  const reminderRaw = o.ReminderMinutesBeforeStart;
  const reminderValue = typeof reminderRaw === 'number' ? reminderRaw : typeof reminderRaw === 'string' && reminderRaw.trim() !== '' ? Number(reminderRaw) : NaN;
  const reminderValid = Number.isInteger(reminderValue) && reminderValue >= 0 && reminderValue <= 40320;
  const reminderFlags = o.ReminderIsSet !== undefined || o.IsReminderSet !== undefined;
  return {
    id: id(o.ItemId), changeKey: o.ItemId?.ChangeKey || o.ItemId?.['@_ChangeKey'] || '', title: o.Subject || tr('(Без названия)'), start: T.exchange(o.Start), end: T.exchange(o.End),
    organizer: P.address(o.Organizer?.Mailbox || o.Organizer), response,
    ...(o.IsOrganizer !== undefined ? { isOrganizer: flag(o.IsOrganizer) } : response ? { isOrganizer: response === 'Organizer' } : {}),
    cancelled: flag(o.IsCancelled), allDay: flag(o.IsAllDayEvent), recurring: flag(o.IsRecurring) || Boolean(o.SeriesId) || ['Occurrence', 'Exception', 'RecurringMaster'].includes(o.CalendarItemType), calendarType: o.CalendarItemType || 'Single',
    recurrence: o.Recurrence || null, location: typeof o.Location === 'string' ? o.Location : o.Location?.DisplayName || '',
    html: isHTML ? bodyValue : '', body: isHTML ? '' : bodyValue || o.Preview || '', hasDescription: Boolean(bodyValue),
    attendees: [...attendees(o.RequiredAttendees, 'required'), ...attendees(o.OptionalAttendees, 'optional'), ...attendees(o.Resources, 'resource')],
    attachments: rawAttachments.filter(a => id(a.AttachmentId)).map(a => ({ id: id(a.AttachmentId), name: a.Name || tr('Вложение'), size: Number(a.Size) || 0, type: a.ContentType || '', contentId: a.ContentId || '', inline: flag(a.IsInline) })),
    hasReminderSettings: reminderFlags || reminderValid,
    showAs: showAs || 'Busy', showAsKnown: ['Free', 'Tentative', 'Busy', 'OOF', 'WorkingElsewhere'].includes(showAs), sensitivity: o.Sensitivity || 'Normal', reminder: reminderValid ? reminderValue : 15, reminderSet: flag(o.ReminderIsSet ?? o.IsReminderSet ?? true),
    canModify: o.EffectiveRights?.Modify === undefined ? null : flag(o.EffectiveRights.Modify),
    canDelete: o.EffectiveRights?.Delete === undefined ? null : flag(o.EffectiveRights.Delete),
    isMeeting: o.IsMeeting === undefined ? null : flag(o.IsMeeting),
    forwardingAllowed: o.IsForwardingAllowed === undefined ? o.ResponseObjects !== undefined ? Object.hasOwn(Object(o.ResponseObjects), 'ForwardItem') : null : flag(o.IsForwardingAllowed),
    canReply: o.ResponseObjects !== undefined ? Object.hasOwn(Object(o.ResponseObjects), 'ReplyToItem') : null,
    canReplyAll: o.ResponseObjects !== undefined ? Object.hasOwn(Object(o.ResponseObjects), 'ReplyAllToItem') : null,
    joinUrl: o.OnlineMeetingJoinUrl || o.JoinOnlineMeetingUrl || o.OnlineMeeting?.JoinUrl || '',
  };
}
function itemXML(ref, scope = 'single') {
  if (!ref || typeof ref.id !== 'string' || !ref.id || ref.id.length > 16000 || !['single', 'series'].includes(scope)) throw new Error(tr('Некорректная ссылка на встречу'));
  return scope === 'series' ? `<t:RecurringMasterItemId OccurrenceId="${P.escapeXML(ref.id)}"/>` : `<t:ItemId Id="${P.escapeXML(ref.id)}"/>`;
}
function getSOAP(ref, scope) {
  return P.soap(`<m:GetItem><m:ItemShape><t:BaseShape>AllProperties</t:BaseShape><t:BodyType>HTML</t:BodyType></m:ItemShape><m:ItemIds>${itemXML(ref, scope)}</m:ItemIds></m:GetItem>`);
}
function updateFields(current, changes, sendUpdates = 'all') {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new Error(tr('Нет изменений'));
  if (!['all', 'changed'].includes(sendUpdates)) throw new Error(tr('Некорректный режим отправки обновлений'));
  const fields = [], allowed = ['title', 'body', 'start', 'end', 'location', 'attendees', 'optionalAttendees', 'allDay', 'reminder', 'reminderSet', 'showAs', 'sensitivity'];
  if (Object.keys(changes).some(key => !allowed.includes(key))) throw new Error(tr('Неподдерживаемое поле встречи'));
  if (current.cancelled || current.canModify === false) throw new Error(tr('Встреча отменена или недоступна для редактирования'));
  if (current.isOrganizer !== true && Object.keys(changes).some(key => !['reminder', 'reminderSet'].includes(key))) throw new Error(tr('Только организатор может изменять свойства встречи. Участнику доступно только напоминание.'));
  if (sendUpdates === 'changed' && Object.keys(changes).some(key => !['attendees', 'optionalAttendees', 'reminder', 'reminderSet', 'showAs', 'sensitivity'].includes(key))) throw new Error(tr('Изменения времени, места, темы или описания нужно отправить всем участникам.'));
  const set = (field, value) => fields.push({ field, value });
  for (const key of ['title', 'body', 'location']) if (Object.hasOwn(changes, key)) {
    if (typeof changes[key] !== 'string' || changes[key].length > (key === 'body' ? 1000000 : 2000) || (key === 'title' && !changes[key].trim())) throw new Error(tr('Проверьте название и описание встречи'));
    set({ title: 'item:Subject', body: 'item:Body', location: 'calendar:Location' }[key], changes[key]);
  }
  if (Object.hasOwn(changes, 'start') || Object.hasOwn(changes, 'end')) {
    const start = new Date(changes.start ?? current.start), end = new Date(changes.end ?? current.end);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start) throw new Error(tr('Окончание должно быть позже начала'));
    set('calendar:Start', start.toISOString()); set('calendar:End', end.toISOString());
  }
  for (const [key, field] of [['attendees', 'RequiredAttendees'], ['optionalAttendees', 'OptionalAttendees']]) if (Object.hasOwn(changes, key)) {
    const role = key === 'attendees' ? 'required' : 'optional';
    if (current.attendees?.some(a => a.role === role && !a.email)) throw new Error(tr('У части участников нет SMTP-адреса. Измените список участников в OWA.'));
    const emails = P.emails(changes[key]);
    set(`calendar:${field}`, emails.length ? emails : null);
  }
  for (const [key, field] of [['allDay', 'calendar:IsAllDayEvent'], ['reminderSet', 'item:ReminderIsSet']]) if (Object.hasOwn(changes, key)) { if (typeof changes[key] !== 'boolean') throw new Error(tr('Некорректный флаг встречи')); set(field, changes[key]); }
  if (Object.hasOwn(changes, 'reminder')) { if (!Number.isInteger(changes.reminder) || changes.reminder < 0 || changes.reminder > 40320) throw new Error(tr('Некорректное напоминание')); set('item:ReminderMinutesBeforeStart', changes.reminder); }
  for (const [key, field, values] of [['showAs', 'calendar:LegacyFreeBusyStatus', ['Free', 'Tentative', 'Busy', 'OOF', 'WorkingElsewhere']], ['sensitivity', 'item:Sensitivity', ['Normal', 'Personal', 'Private', 'Confidential']]]) if (Object.hasOwn(changes, key)) { if (!values.includes(changes[key])) throw new Error(tr('Некорректное свойство встречи')); set(field, changes[key]); }
  if (!fields.length) throw new Error(tr('Нет изменений для сохранения'));
  const notify = current.isOrganizer === true && Object.keys(changes).some(key => !['reminder', 'reminderSet', 'showAs', 'sensitivity'].includes(key));
  const recipients = notify ? sendUpdates === 'changed' ? 'SendToChangedAndSaveCopy' : 'SendToAllAndSaveCopy' : 'SendToNone';
  return { fields, recipients };
}
function updateSOAP(current, changes, sendUpdates) {
  const { fields, recipients } = updateFields(current, changes, sendUpdates);
  const updates = fields.map(({ field, value }) => {
    const path = `<t:FieldURI FieldURI="${field}"/>`;
    if (value === null) return `<t:DeleteItemField>${path}</t:DeleteItemField>`;
    const name = field.split(':')[1];
    const contents = Array.isArray(value)
      ? value.map(email => `<t:Attendee><t:Mailbox><t:EmailAddress>${P.escapeXML(email)}</t:EmailAddress></t:Mailbox></t:Attendee>`).join('')
      : P.escapeXML(value);
    return `<t:SetItemField>${path}<t:CalendarItem><t:${name}${name === 'Body' ? ' BodyType="Text"' : ''}>${contents}</t:${name}></t:CalendarItem></t:SetItemField>`;
  });
  return P.soap(`<m:UpdateItem ConflictResolution="NeverOverwrite" SendMeetingInvitationsOrCancellations="${recipients}"><m:ItemChanges><t:ItemChange><t:ItemId Id="${P.escapeXML(current.id)}" ChangeKey="${P.escapeXML(current.changeKey)}"/><t:Updates>${updates.join('')}</t:Updates></t:ItemChange></m:ItemChanges></m:UpdateItem>`);
}
function assertCanMessage(current, kind) {
  if (!['reply', 'reply-all', 'forward'].includes(kind) || current.cancelled) throw new Error(tr('Некорректное действие или встреча отменена'));
  if (kind === 'reply' && current.canReply === false || kind === 'reply-all' && current.canReplyAll === false) throw new Error(tr('Ответ на эту встречу недоступен'));
  if (kind === 'forward' && current.forwardingAllowed === false) throw new Error(tr('Пересылка этой встречи запрещена организатором'));
}
function messageSOAP(current, data) {
  assertCanMessage(current, data.kind);
  const type = { reply: 'ReplyToItem', 'reply-all': 'ReplyAllToItem', forward: 'ForwardItem' }[data.kind];
  if (typeof data.body !== 'string' || data.body.length > 1000000) throw new Error(tr('Некорректное сообщение'));
  const emails = data.kind === 'forward' ? P.emails(data.to) : [];
  if (data.kind === 'forward' && !emails.length) throw new Error(tr('Укажите получателей'));
  return P.soap(`<m:CreateItem MessageDisposition="SendAndSaveCopy"><m:Items><t:${type}>${emails.length ? `<t:ToRecipients>${emails.map(email => `<t:Mailbox><t:EmailAddress>${P.escapeXML(email)}</t:EmailAddress></t:Mailbox>`).join('')}</t:ToRecipients>` : ''}<t:ReferenceItemId Id="${P.escapeXML(current.id)}" ChangeKey="${P.escapeXML(current.changeKey)}"/><t:NewBodyContent BodyType="Text">${P.escapeXML(data.body)}</t:NewBodyContent></t:${type}></m:Items></m:CreateItem>`);
}
function imageData(attachment) { return require('./raster-images.cjs').inspect(attachment).dataURL; }
function removalCancels(current) {
  if (current.canDelete === false) throw new Error(tr('Нет прав на удаление встречи'));
  if (typeof current.isOrganizer !== 'boolean') throw new Error(tr('Не удалось определить организатора встречи. Откройте карточку заново.'));
  const cancels = current.isOrganizer && !current.cancelled && (current.isMeeting === true || current.attendees?.length > 0);
  if (cancels && current.canModify === false) throw new Error(tr('Нет прав на отмену встречи'));
  return cancels;
}
function removeRequest(current) {
  const cancels = removalCancels(current);
  const reference = `Id="${P.escapeXML(current.id)}" ChangeKey="${P.escapeXML(current.changeKey)}"`;
  if (cancels) {
    return { action: 'CreateItem', xml: P.soap(`<m:CreateItem MessageDisposition="SendAndSaveCopy"><m:Items><t:CancelCalendarItem><t:ReferenceItemId ${reference}/></t:CancelCalendarItem></m:Items></m:CreateItem>`) };
  }
  return { action: 'DeleteItem', xml: P.soap(`<m:DeleteItem DeleteType="MoveToDeletedItems" SendMeetingCancellations="SendToNone" SuppressReadReceipts="true"><m:ItemIds><t:ItemId ${reference}/></m:ItemIds></m:DeleteItem>`) };
}

module.exports = { normalize, itemXML, getSOAP, updateFields, updateSOAP, assertCanMessage, messageSOAP, imageData, removalCancels, removeRequest };

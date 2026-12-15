const tr = require('../src/i18n.js').text;
const P = require('./protocol.cjs');
const events = require('./calendar-events.cjs');
const { uncertainSend } = require('./send-outcome.cjs');

const address = EmailAddress => P.typed('EmailAddress', { EmailAddress, RoutingType: 'SMTP', MailboxType: 'OneOff' });
const attendees = values => values.map(EmailAddress => P.typed('AttendeeType', { Mailbox: { EmailAddress, RoutingType: 'SMTP' } }));
const content = (Value, BodyType = 'Text') => P.typed('BodyContentType', { BodyType, Value });
const location = DisplayName => P.typed('EnhancedLocation', { DisplayName });
const utcWallTime = value => value.slice(0, -1);
const calendarWriteVersion = 'V2017_08_18';
const responses = { reply: 'ReplyToItem', 'reply-all': 'ReplyAllToItem', forward: 'ForwardItem' };
// Browser OWA sends this document even for an empty note. A blank Value is rejected when the response is mailed.
const responseNotes = '<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"></head><body></body></html>';
const requestRefused = new Set(['ErrorInvalidOperation', 'ErrorInvalidServerVersion', 'ErrorNotImplemented', 'ErrorNotSupported', 'ErrorInvalidRequest', 'ErrorSchemaValidation']);

function reference(value) {
  if (!value?.id || !value.changeKey) throw new Error(tr('Exchange не вернул версию встречи'));
  return P.item(value);
}

async function write(client, action, fields, { count = 1, send, parse, envelope = action, version } = {}) {
  if (!client.canary) await client.authenticate();
  try {
    const result = await client.call(action, P.request(envelope, fields, version), { retry: false, followRedirects: false });
    const codes = P.walk(result, value => typeof value.ResponseCode === 'string');
    if (codes.length !== count || !codes.every(value => value.ResponseCode === 'NoError')) throw new Error('Unconfirmed OWA calendar write response');
    return parse ? parse(result) : result;
  } catch (error) {
    if (/^Error[A-Z]/.test(error.code || '') || [400, 403, 404, 405, 409, 422, 501].includes(error.status)) throw error;
    const message = `${error.message}${tr('\nРезультат операции может быть неизвестен. Проверьте OWA перед повтором. Операция не повторялась.')}`;
    if (send) throw uncertainSend(error, message, send);
    throw Object.assign(new Error(message), { connectionError: error.connectionError === true });
  }
}

async function create(client, data) {
  const { start, end, attendees: guests } = P.newEventValues(data);
  await write(client, 'CreateCalendarEvent', {
    SavedItemFolderId: P.target('calendar'),
    SendMeetingInvitations: guests.length ? 'SendToAllAndSaveCopy' : 'SendToNone',
    Items: [P.typed('CalendarItem', {
      Subject: data.title, Start: utcWallTime(start), End: utcWallTime(end),
      StartTimeZoneId: 'UTC', EndTimeZoneId: 'UTC',
      ...(data.location ? { Location: location(data.location) } : {}),
      Body: content(data.body || ''), ReminderIsSet: true, ReminderMinutesBeforeStart: 15,
      ...(guests.length ? { RequiredAttendees: attendees(guests) } : {}),
    })],
  }, { envelope: 'CreateItem', version: calendarWriteVersion });
  return true;
}

async function update(client, current, changes, sendUpdates) {
  const { fields, recipients } = events.updateFields(current, changes, sendUpdates);
  const updates = fields.map(({ field, value }) => {
    const name = field.split(':')[1];
    const Path = P.property(name === 'Location' ? 'EnhancedLocation' : name);
    if (value === null) return P.typed('DeleteItemField', { Path });
    let property = value;
    if (name === 'Body') property = content(value);
    else if (name === 'Location') property = location(value);
    else if (name === 'Start' || name === 'End') property = utcWallTime(value);
    else if (Array.isArray(value)) property = attendees(value);
    return P.typed('SetItemField', { Path, Item: P.typed('CalendarItem', { [name]: property }) });
  });
  const EventId = reference(current);
  await write(client, 'UpdateCalendarEvent', {
    ConflictResolution: 'NeverOverwrite',
    SendCalendarInvitationsOrCancellations: recipients,
    EventId, ItemChange: P.typed('ItemChange', { ItemId: EventId, Updates: updates }),
  }, { version: calendarWriteVersion });
  return true;
}

async function remove(client, current) {
  const cancels = events.removalCancels(current), item = reference(current);
  if (cancels) await write(client, 'CreateItem', {
    MessageDisposition: 'SendAndSaveCopy',
    Items: [P.typed('CancelCalendarItem', { ReferenceItemId: item })],
  });
  else await write(client, 'DeleteItem', {
    DeleteType: 'MoveToDeletedItems', SendMeetingCancellations: 'SendToNone', SuppressReadReceipts: true, ItemIds: [item],
  });
  return true;
}

async function respond(client, current, response, sendResponse, occurrence) {
  const master = reference(current);
  // A series answer addresses the opened occurrence. The fallback has no series scope and uses the master.
  const EventId = occurrence?.id ? P.typed('RecurringMasterItemId', {
    OccurrenceId: occurrence.id, ...(occurrence.changeKey ? { ChangeKey: occurrence.changeKey } : {}),
  }) : master;
  try {
    await write(client, 'RespondToCalendarEvent', {
      EventId, Response: { AcceptItem: 'Accept', TentativelyAcceptItem: 'Tentative', DeclineItem: 'Decline' }[response],
      Notes: content(responseNotes, 'HTML'), SendResponse: sendResponse,
    });
  } catch (error) {
    // These codes mean the request was refused before processing. Ambiguous writes are never replayed.
    if (!requestRefused.has(error.code)) throw error;
    await write(client, 'CreateItem', {
      MessageDisposition: sendResponse ? 'SendAndSaveCopy' : 'SaveOnly',
      Items: [P.typed(response, { ReferenceItemId: master })],
    });
  }
}

async function message(client, current, data, { save = false, automaticRecipients = false } = {}) {
  events.assertCanMessage(current, data.kind);
  if (typeof data.body !== 'string' || data.body.length > 1000000 ||
      data.bodyHtml !== undefined && (typeof data.bodyHtml !== 'string' || data.bodyHtml.length > 10000000)) throw new Error(tr('Некорректное сообщение'));
  const files = data.attachments || [];
  const Body = content(data.bodyHtml || data.body, data.bodyHtml ? 'HTML' : 'Text');
  const values = {
    ReferenceItemId: reference(current),
    ...(typeof data.subject === 'string' ? { Subject: data.subject } : {}),
    ...(data.replaceBody ? { Body } : { NewBodyContent: Body }),
  };
  if (!automaticRecipients) {
    const to = P.emails(data.to || ''), cc = P.emails(data.cc || ''), bcc = P.emails(data.bcc || '');
    if (data.kind === 'forward' && !to.length) throw new Error(tr('Укажите получателей'));
    if (data.to !== undefined) values.ToRecipients = to.map(address);
    if (cc.length || data.kind === 'reply-all' && data.to !== undefined) values.CcRecipients = cc.map(address);
    if (bcc.length) values.BccRecipients = bcc.map(address);
  }
  const draft = save || files.length > 0;
  const request = {
    MessageDisposition: draft ? 'SaveOnly' : 'SendAndSaveCopy',
    SavedItemFolderId: P.target(draft ? 'drafts' : 'sentitems'),
    Items: [P.typed(responses[data.kind], values)],
  };
  const created = await write(client, 'CreateItem', request, files.length ? {
    parse: json => {
      const items = P.walk(json, value => value.ItemId?.Id && value.ItemId.ChangeKey);
      if (items.length !== 1) throw new Error('OWA did not return one saved meeting draft');
      return items[0].ItemId;
    },
  } : { send: save ? null : {} });
  if (!files.length) return true;
  const updated = await write(client, 'CreateAttachment', {
    ParentItemId: P.typed('ItemId', { Id: created.Id, ChangeKey: created.ChangeKey }),
    Attachments: files.map(file => P.typed('FileAttachment', {
      Name: file.name, ContentType: file.type || 'application/octet-stream', Content: file.content,
      IsInline: file.inline === true, ...(file.inline ? { ContentId: file.contentId } : {}),
    })),
  }, {
    count: files.length,
    parse: json => {
      const last = P.walk(json, value => value.RootItemId && value.RootItemChangeKey).at(-1);
      if (last?.RootItemId !== created.Id) throw new Error('OWA did not return the updated meeting draft version');
      return last.RootItemChangeKey;
    },
  });
  if (!save) await write(client, 'SendItem', {
    ItemIds: [P.item({ id: created.Id, changeKey: updated })], SaveItemToFolder: true, SavedItemFolderId: P.target('sentitems'),
  }, { send: { draftId: created.Id } });
  return true;
}

module.exports = { create, update, remove, respond, message };

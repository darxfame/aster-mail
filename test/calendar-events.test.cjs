const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../desktop/calendar-events.cjs');
const E = require('../src/events.js');
const P = require('../desktop/protocol.cjs');
const { OWAClient } = require('../desktop/owa.cjs');
const source = { id: 'event-1', changeKey: 'key-1', title: 'Project', start: '2026-10-29T08:00:00Z', end: '2026-10-29T09:00:00Z', isOrganizer: true, cancelled: false, attendees: [] };
function xmlItem({ key = 'key-1', response = 'Organizer', type = 'Occurrence' } = {}) {
  return `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><GetItemResponse><ResponseMessages><GetItemResponseMessage><ResponseCode>NoError</ResponseCode><Items><CalendarItem><ItemId Id="event-1" ChangeKey="${key}"/><Subject>Project</Subject><Body BodyType="HTML">&lt;p&gt;Description&lt;/p&gt;</Body><Start>2026-10-29T08:00:00Z</Start><End>2026-10-29T09:00:00Z</End><MyResponseType>${response}</MyResponseType><IsRecurring>true</IsRecurring><CalendarItemType>${type}</CalendarItemType><EffectiveRights><Modify>true</Modify></EffectiveRights></CalendarItem></Items></GetItemResponseMessage></ResponseMessages></GetItemResponse></s:Body></s:Envelope>`;
}
const success = '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><Response><ResponseCode>NoError</ResponseCode></Response></s:Body></s:Envelope>';
function client(handler) { const calls = []; const value = new OWAClient({ useEws: true, server: 'https://mail.example.com' }, async (url, options) => { calls.push({ url, options }); return handler(options, calls); }, async () => 'canary'); value.canary = 'canary'; return { value, calls }; }
test('calendar creation and rescheduling use dedicated OWA actions and preserve the UTC instant', async () => {
  const json = Body => ({ status: 200, text: JSON.stringify({ Body }) });
  const { value, calls } = client(({ headers }) => headers.Action === 'GetCalendarEvent'
    ? json({ Items: [{ ItemId: { Id: source.id, ChangeKey: source.changeKey }, Subject: source.title,
      Start: source.start, End: source.end, MyResponseType: 'Organizer' }] })
    : json({ ResponseCode: 'NoError' }));
  value.owaOnly = true;
  await value.createEvent({ ...source, location: 'Room 1', attendees: 'guest@example.test' });
  await value.updateEvent({ ref: source, expectedChangeKey: source.changeKey,
    changes: { start: '2026-10-30T12:30:00+03:00', end: '2026-10-30T13:30:00+03:00', location: 'Room 2' } });
  assert.deepEqual(calls.map(call => call.options.headers.Action), ['CreateCalendarEvent', 'GetCalendarEvent', 'UpdateCalendarEvent']);
  const [createRequest, updateRequest] = [calls[0], calls[2]].map(call => JSON.parse(call.options.body));
  assert.equal(createRequest.__type, 'CreateItemJsonRequest:#Exchange');
  assert.equal(updateRequest.__type, 'UpdateCalendarEventJsonRequest:#Exchange');
  const { Body: create } = createRequest, { Body: update } = updateRequest;
  assert.equal(create.SendMeetingInvitations, 'SendToAllAndSaveCopy');
  assert.equal(create.Items[0].StartTimeZoneId, 'UTC');
  assert.equal(create.Items[0].RequiredAttendees[0].__type, 'AttendeeType:#Exchange');
  assert.equal(create.Items[0].Location.DisplayName, 'Room 1');
  assert.equal(updateRequest.Header.TimeZoneContext.TimeZoneDefinition.Id, 'UTC');
  assert.equal(update.ConflictResolution, 'NeverOverwrite');
  assert.equal(update.EventId.ChangeKey, source.changeKey);
  assert.deepEqual(update.ItemChange.ItemId, update.EventId);
  const updates = new Map(update.ItemChange.Updates.map(field => [field.Path.FieldURI, field.Item]));
  assert.equal(updates.get('Start').Start, '2026-10-30T09:30:00.000');
  assert.equal(updates.get('End').End, '2026-10-30T10:30:00.000');
  assert.equal(updates.get('EnhancedLocation').Location.DisplayName, 'Room 2');
  assert.ok(calls.every(call => call.url.includes('/owa/service.svc')));
});
test('OWA calendar writes preserve permissions, recurrence scope and the last attachment ChangeKey', async () => {
  const json = Body => ({ status: 200, text: JSON.stringify({ Body }) });
  let organizer = true;
  const { value, calls } = client(({ headers }) => {
    if (headers.Action === 'GetCalendarEvent') {
      const { EventIds } = JSON.parse(decodeURIComponent(headers['X-OWA-UrlPostData'])).Body;
      const series = EventIds[0].OccurrenceId;
      return json({ Items: [{ ItemId: { Id: series ? 'master' : source.id, ChangeKey: series ? 'master-key' : source.changeKey },
        Subject: source.title, Start: source.start, End: source.end, MyResponseType: organizer ? 'Organizer' : 'Tentative',
        CalendarItemType: series ? 'RecurringMaster' : 'Occurrence', IsMeeting: true }] });
    }
    if (headers.Action === 'CreateItem') return json({ ResponseCode: 'NoError', Items: [{ ItemId: { Id: 'draft', ChangeKey: 'draft-key' } }] });
    if (headers.Action === 'CreateAttachment') return json({ ResponseCode: 'NoError', Attachments: [{ AttachmentId: { Id: 'agenda', RootItemId: 'draft', RootItemChangeKey: 'with-files' } }] });
    return json({ ResponseCode: 'NoError' });
  });
  value.owaOnly = true;
  const last = () => JSON.parse(calls.at(-1).options.body).Body;
  await value.removeEvent({ ref: source, scope: 'series', expectedChangeKey: 'master-key' });
  assert.equal(last().Items[0].__type, 'CancelCalendarItem:#Exchange');
  assert.equal(last().Items[0].ReferenceItemId.Id, 'master');
  organizer = false;
  await assert.rejects(value.updateEvent({ ref: source, expectedChangeKey: 'stale', changes: { reminder: 10 } }), /изменилась/);
  assert.equal(calls.at(-1).options.headers.Action, 'GetCalendarEvent');
  await assert.rejects(value.updateEvent({ ref: source, expectedChangeKey: source.changeKey, changes: { title: 'Forbidden' } }), /организатор/);
  assert.equal(calls.at(-1).options.headers.Action, 'GetCalendarEvent');
  await value.updateEvent({ ref: source, expectedChangeKey: source.changeKey, changes: { reminder: 10 } });
  assert.equal(last().SendCalendarInvitationsOrCancellations, 'SendToNone');
  assert.equal(last().ItemChange.Updates[0].Item.ReminderMinutesBeforeStart, 10);
  assert.deepEqual(await value.respond({ ref: source, response: 'AcceptItem', sendResponse: false }), { status: 'accepted' });
  assert.equal(calls.at(-1).options.headers.Action, 'RespondToCalendarEvent');
  assert.deepEqual(last().EventId, { __type: 'ItemId:#Exchange', Id: source.id, ChangeKey: source.changeKey });
  assert.equal(last().Response, 'Accept');
  assert.equal(last().SendResponse, false);
  assert.equal(last().Notes.Value, '<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"></head><body></body></html>');
  assert.deepEqual(await value.respond({ ref: source, response: 'TentativelyAcceptItem', scope: 'series' }), { status: 'sent' });
  assert.deepEqual(last().EventId, { __type: 'RecurringMasterItemId:#Exchange', OccurrenceId: source.id, ChangeKey: source.changeKey });
  assert.equal(last().Response, 'Tentative');
  assert.equal(last().SendResponse, true);
  assert.equal(last().Notes.BodyType, 'HTML');
  await value.removeEvent({ ref: source, expectedChangeKey: source.changeKey });
  assert.equal(last().DeleteType, 'MoveToDeletedItems');
  assert.equal(last().SendMeetingCancellations, 'SendToNone');
  await value.send({ kind: 'reply-all', to: '', body: 'Reply', bodyHtml: '<b>Reply</b>',
    attachments: [{ name: 'agenda.txt', content: 'SGVsbG8=' }],
    meeting: { reference: source, scope: 'series', expectedChangeKey: 'master-key', automaticRecipients: true } });
  const writes = calls.slice(-3).map(call => JSON.parse(call.options.body));
  assert.deepEqual(writes.map(request => request.__type), ['CreateItemJsonRequest:#Exchange', 'CreateAttachmentJsonRequest:#Exchange', 'SendItemJsonRequest:#Exchange']);
  const reply = writes[0].Body.Items[0];
  assert.equal(reply.ReferenceItemId.Id, 'master');
  assert.equal(reply.NewBodyContent.BodyType, 'HTML');
  assert.equal(reply.ToRecipients, undefined);
  assert.equal(writes[1].Body.ParentItemId.ChangeKey, 'draft-key');
  assert.equal(writes[2].Body.ItemIds[0].ChangeKey, 'with-files');
  assert.ok(calls.every(call => call.url.includes('/owa/service.svc')));
});
test('OWA RSVP falls back only after the request was refused before processing', async () => {
  const calendar = require('../desktop/owa-calendar.cjs');
  const actions = [];
  let failure = Object.assign(new Error('Action unavailable'), { code: 'ErrorNotSupported' });
  const value = { canary: 'fictional', async call(action, payload, options) {
    actions.push(action);
    assert.equal(options.retry, false);
    if (action === 'RespondToCalendarEvent') {
      if (payload.Body.EventId.OccurrenceId) assert.equal(payload.Body.EventId.OccurrenceId, source.id);
      throw failure;
    }
    assert.equal(payload.Body.MessageDisposition, 'SaveOnly');
    assert.equal(payload.Body.Items[0].ReferenceItemId.__type, 'ItemId:#Exchange');
    assert.equal(payload.Body.Items[0].ReferenceItemId.Id, failure.code === 'ErrorInvalidRequest' ? 'master' : source.id);
    return { Body: { ResponseCode: 'NoError' } };
  } };
  await calendar.respond(value, source, 'AcceptItem', false);
  assert.deepEqual(actions, ['RespondToCalendarEvent', 'CreateItem']);
  actions.length = 0;
  failure = Object.assign(new Error('Request refused'), { code: 'ErrorInvalidRequest' });
  await calendar.respond(value, { id: 'master', changeKey: 'master-key' }, 'AcceptItem', false, source);
  assert.deepEqual(actions, ['RespondToCalendarEvent', 'CreateItem']);
  actions.length = 0;
  failure = new Error('Connection interrupted after request');
  await assert.rejects(calendar.respond(value, source, 'AcceptItem', false), /Операция не повторялась/);
  assert.deepEqual(actions, ['RespondToCalendarEvent']);
});
test('direct OWA calendar discussion replies leave recipient selection to Exchange', async () => {
  const { value, calls } = client(({ headers }) => {
    const Body = headers.Action === 'GetCalendarEvent' ? { Items: [{
      ItemId: { Id: source.id, ChangeKey: source.changeKey }, Subject: source.title,
      Start: source.start, End: source.end, MyResponseType: 'Tentative',
    }] } : { ResponseCode: 'NoError' };
    return { status: 200, text: JSON.stringify({ Body }) };
  });
  value.owaOnly = true;
  for (const [kind, type] of [['reply', 'ReplyToItem'], ['reply-all', 'ReplyAllToItem'], ['forward', 'ForwardItem']]) {
    await value.eventMessage({ ref: source, kind, body: 'Fictional reply', to: kind === 'forward' ? 'guest@example.test' : '' });
    const item = JSON.parse(calls.at(-1).options.body).Body.Items[0];
    assert.equal(item.__type, `${type}:#Exchange`);
    assert.equal(item.ReferenceItemId.ChangeKey, source.changeKey);
    assert.deepEqual(item.ToRecipients?.map(person => person.EmailAddress), kind === 'forward' ? ['guest@example.test'] : undefined);
  }
});
test('uncertain OWA calendar creation and rescheduling never replay the write', async () => {
  for (const fail of ['transport', 'redirect', 'unconfirmed']) {
    const { value, calls } = client(({ headers, followRedirects }) => {
      if (headers.Action === 'GetCalendarEvent') return { status: 200, text: JSON.stringify({ Body: { Items: [{
        ItemId: { Id: source.id, ChangeKey: source.changeKey }, Subject: source.title,
        Start: source.start, End: source.end, MyResponseType: 'Organizer',
      }] } }) };
      assert.equal(followRedirects, false);
      if (fail === 'transport') throw Object.assign(new Error('Lost response'), { code: 'ECONNRESET' });
      if (fail === 'redirect') return { status: 302, text: '' };
      return { status: 200, text: '{"Body":{}}' };
    });
    value.owaOnly = true;
    await assert.rejects(value.createEvent({ ...source, attendees: '' }), /Операция не повторялась/);
    await assert.rejects(value.updateEvent({ ref: source, expectedChangeKey: source.changeKey,
      changes: { start: '2026-10-29T11:00:00Z', end: '2026-10-29T12:00:00Z' } }), /Операция не повторялась/);
    assert.deepEqual(calls.map(call => call.options.headers.Action), ['CreateCalendarEvent', 'GetCalendarEvent', 'UpdateCalendarEvent']);
  }
});
test('calendar colors follow organizer and response rather than position', () => {
  assert.equal(E.kind({ response: 'Organizer' }), 'organized');
  assert.equal(E.kind({ response: 'Accept' }), 'accepted');
  assert.equal(E.kind({ response: 'Unknown' }), 'pending');
  assert.equal(E.kind({ response: 'Decline' }), 'declined');
  assert.equal(E.kind({ response: 'Declined' }), 'declined');
  assert.equal(E.kind({ response: 'Tentative' }), 'pending');
  assert.equal(E.kind({ response: 'Organizer', cancelled: true }), 'cancelled');
  assert.equal(E.kind({ isOrganizer: false, organizer: { email: 'me@example.com' } }, 'me@example.com'), 'pending');
  assert.equal(E.joinURL({ html: '<a href="https://company.ktalk.ru/room?a=1&amp;b=2">Call</a>' }), 'https://company.ktalk.ru/room?a=1&b=2');
  assert.equal(E.joinURL({ location: 'https://user:password@example.com' }), null);
});
test('calendar details normalize HTML, attachments, recurrence and participant responses', () => {
  const item = P.walk(P.parseSOAP(xmlItem()), o => o.ItemId?.['@_Id'])[0];
  const e = C.normalize({ ...item, Attachments: { FileAttachment: { AttachmentId: { '@_Id': 'image' }, Name: 'photo.png', Size: '100', ContentType: 'image/png', ContentId: 'photo' } }, RequiredAttendees: { Attendee: { Mailbox: { Name: 'Anna', EmailAddress: 'anna@example.com' }, ResponseType: 'Accept' } } });
  assert.equal(e.html, '<p>Description</p>'); assert.equal(e.body, ''); assert.equal(e.recurring, true); assert.equal(e.isOrganizer, true); assert.equal(e.canModify, true);
  assert.equal(e.attachments[0].id, 'image'); assert.equal(e.attendees[0].response, 'Accept');
});
test('single and series identifiers are explicit and invalid scope is rejected', () => {
  assert.match(C.getSOAP(source, 'single'), /<t:ItemId Id="event-1"/);
  assert.match(C.getSOAP(source, 'series'), /<t:RecurringMasterItemId OccurrenceId="event-1"/);
  assert.throws(() => C.getSOAP(source, 'other'));
});
test('organizer updates use conflict protection, send updates and preserve unedited fields', () => {
  const xml = C.updateSOAP(source, { location: 'New <room>', attendees: 'new@example.com' });
  assert.match(xml, /ConflictResolution="NeverOverwrite"/); assert.match(xml, /SendToAllAndSaveCopy/); assert.match(xml, /New &lt;room&gt;/);
  assert.doesNotMatch(xml, /item:Body|Attachments|Recurrence/);
  assert.match(C.updateSOAP(source, { attendees: '' }), /DeleteItemField/);
  assert.throws(() => C.updateSOAP(source, { start: 'invalid' }));
});
test('invitees may update only reminders and never send organizer updates', () => {
  const invited = { ...source, isOrganizer: false };
  assert.match(C.updateSOAP(invited, { reminder: 5, reminderSet: true }), /SendToNone/);
  assert.throws(() => C.updateSOAP(invited, { sensitivity: 'Private' }), /напоминание/);
  assert.throws(() => C.updateSOAP(invited, { showAs: 'Free' }), /напоминание/);
  assert.throws(() => C.updateSOAP(invited, { start: '2026-10-29T12:00:00Z' }), /организатор/);
  assert.throws(() => C.updateSOAP({ ...source, cancelled: true }, { title: 'New' }));
  assert.throws(() => C.updateSOAP(source, { reminder: -1 }));
  assert.throws(() => C.updateSOAP(source, { html: '<script>' }));
});
test('organizer can send attendee-only updates just to changed recipients', () => {
  for (const changes of [{ attendees: 'added@example.com' }, { attendees: '' }, { optionalAttendees: 'optional@example.com' }, { attendees: '', optionalAttendees: 'moved@example.com', reminder: 5 }]) {
    const xml = C.updateSOAP(source, changes, 'changed');
    assert.match(xml, /SendMeetingInvitationsOrCancellations="SendToChangedAndSaveCopy"/);
    assert.match(xml, /ConflictResolution="NeverOverwrite"/);
    assert.match(xml, /ChangeKey="key-1"/);
  }
  assert.match(C.updateSOAP(source, { attendees: 'added@example.com' }), /SendToAllAndSaveCopy/);
  assert.match(C.updateSOAP(source, { reminder: 5 }), /SendToNone/);
  assert.throws(() => C.updateSOAP(source, { attendees: 'added@example.com', location: 'New room' }, 'changed'), /всем участникам/);
  assert.throws(() => C.updateSOAP(source, { attendees: 'added@example.com' }, 'none'), /обновлений/);
  assert.throws(() => C.updateSOAP({ ...source, isOrganizer: false }, { attendees: 'added@example.com' }, 'changed'), /организатор/);
});
test('forward and reply use the actual calendar reference; forwarding permissions are enforced', () => {
  const xml = C.messageSOAP(source, { kind: 'forward', to: 'person@example.com', body: '<Comment>' });
  assert.match(xml, /<t:ForwardItem>/); assert.match(xml, /ReferenceItemId Id="event-1"/); assert.match(xml, /&lt;Comment&gt;/);
  assert.match(C.messageSOAP(source, { kind: 'reply-all', body: 'Reply' }), /ReplyAllToItem/);
  assert.throws(() => C.messageSOAP({ ...source, forwardingAllowed: false }, { kind: 'forward', to: 'person@example.com', body: '' }));
});
test('stale edits never mutate the server, and failed update or forward is never repeated', async () => {
  const stale = client(async () => ({ status: 200, text: xmlItem({ key: 'new-key' }) }));
  await assert.rejects(stale.value.updateEvent({ ref: source, scope: 'single', expectedChangeKey: 'old-key', changes: { title: 'New' } }), /изменилась/);
  assert.equal(stale.calls.length, 1);
  for (const operation of ['updateEvent', 'eventMessage']) {
    const mock = client(async (_options, calls) => { if (calls.length === 1) return { status: 200, text: xmlItem() }; throw new Error('Lost response'); });
    await assert.rejects(mock.value[operation]({ ref: source, scope: 'single', expectedChangeKey: 'key-1', changes: { title: 'New' }, kind: 'forward', to: 'a@example.com', body: '' }), /Lost response/);
    assert.equal(mock.calls.length, 2);
  }
});
test('a series edit resolves the recurring master rather than updating only the selected occurrence', async () => {
  const mock = client(async (_options, calls) => ({ status: 200, text: calls.length === 1 ? xmlItem() : calls.length === 2 ? xmlItem({ key: 'master-key', type: 'RecurringMaster' }).replace('Id="event-1"', 'Id="master"') : success }));
  await mock.value.updateEvent({ ref: source, scope: 'series', expectedChangeKey: 'master-key', changes: { location: 'Room' } });
  assert.match(mock.calls[1].options.body, /RecurringMasterItemId/);
  assert.match(mock.calls[2].options.body, /ItemId Id="master" ChangeKey="master-key"/);
});
test('meeting composer sends rich replies with attachments using the selected series and latest draft version', async () => {
  const mock = client(async (_options, calls) => ({ status: 200, text: [
    xmlItem(), xmlItem({ key: 'master-key', type: 'RecurringMaster' }).replace('Id="event-1"', 'Id="master"'),
    success.replace('</Response>', '<ItemId Id="draft" ChangeKey="draft-key"/></Response>'),
    success.replace('</Response>', '<AttachmentId RootItemId="draft" RootItemChangeKey="attached-key"/></Response>'), success,
  ][calls.length - 1] }));
  await mock.value.send({
    kind: 'reply-all', subject: 'Re: Project', to: 'organizer@example.test', cc: 'optional@example.test', bcc: 'private@example.test',
    body: 'Hello', bodyHtml: '<strong>Hello</strong>', attachments: [{ name: 'agenda.txt', content: 'SGVsbG8=' }],
    meeting: { reference: source, scope: 'series', expectedChangeKey: 'master-key' },
  });
  assert.equal(mock.calls.length, 5);
  const xml = mock.calls.map(call => call.options.body);
  assert.match(xml[1], /RecurringMasterItemId OccurrenceId="event-1"/);
  assert.match(xml[2], /MessageDisposition="SaveOnly"[\s\S]*<t:ReplyAllToItem>/);
  for (const value of ['optional@example.test', 'private@example.test', 'Id="master" ChangeKey="master-key"', '<t:NewBodyContent BodyType="HTML">&lt;strong&gt;Hello&lt;/strong&gt;']) assert.ok(xml[2].includes(value));
  assert.match(xml[3], /ParentItemId Id="draft" ChangeKey="draft-key"/);
  assert.match(xml[4], /ItemId Id="draft" ChangeKey="attached-key"/);
});
test('meeting composer supports Exchange default recipients, blocks changed or restricted events, and never retries a write', async () => {
  const data = { kind: 'reply-all', subject: 'Re: Project', to: '', body: 'Hello', meeting: { reference: source, scope: 'single', expectedChangeKey: 'key-1', automaticRecipients: true } };
  const mock = client(async (_options, calls) => {
    if (calls.length === 1) return { status: 200, text: xmlItem() };
    throw new Error('Lost response');
  });
  await assert.rejects(mock.value.send(data), /Lost response/);
  assert.equal(mock.calls.length, 2);
  assert.doesNotMatch(mock.calls[1].options.body, /(To|Cc|Bcc)Recipients/);
  for (const [item, error] of [
    [xmlItem({ key: 'changed' }), /изменилась/],
    [xmlItem().replace('</CalendarItem>', '<ResponseObjects><ReplyToItem/></ResponseObjects></CalendarItem>'), /недоступен/],
    [xmlItem().replace('</CalendarItem>', '<IsCancelled>true</IsCancelled></CalendarItem>'), /отменена/],
  ]) {
    const rejected = client(async () => ({ status: 200, text: item }));
    await assert.rejects(rejected.value.send(data), error);
    assert.equal(rejected.calls.length, 1);
  }
});
test('changed-attendee delivery reaches EWS using the fresh item and is never retried after a lost response', async () => {
  for (const lost of [false, true]) {
    const mock = client(async (_options, calls) => {
      if (calls.length === 1) return { status: 200, text: xmlItem() };
      if (lost) throw new Error('Lost response');
      return { status: 200, text: success };
    });
    const pending = mock.value.updateEvent({ ref: source, scope: 'single', expectedChangeKey: 'key-1', changes: { attendees: 'added@example.com' }, sendUpdates: 'changed' });
    if (lost) await assert.rejects(pending, /Lost response/); else await pending;
    assert.equal(mock.calls.length, 2);
    assert.match(mock.calls[1].options.body, /SendToChangedAndSaveCopy/);
    assert.match(mock.calls[1].options.body, /ChangeKey="key-1"/);
  }
});
test('image previews reject SVG, mismatched MIME and oversized images', () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=';
  assert.match(C.imageData({ ContentType: 'image/png', Content: png }), /^data:image\/png;base64,/);
  assert.throws(() => C.imageData({ ContentType: 'image/svg+xml', Content: Buffer.from('<svg/>').toString('base64') }));
  assert.throws(() => C.imageData({ ContentType: 'image/png', Content: Buffer.from('<html>').toString('base64') }));
  assert.throws(() => C.imageData({ ContentType: 'image/png', Content: Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64') }));
});
test('calendar removal cancels organizer meetings but only trashes personal or invitee copies', () => {
  const owned = { ...source, canDelete: true, attendees: [{ email: 'attendee@example.com' }] };
  const cancel = C.removeRequest(owned);
  assert.equal(cancel.action, 'CreateItem'); assert.match(cancel.xml, /CancelCalendarItem/);
  assert.match(cancel.xml, /ReferenceItemId Id="event-1" ChangeKey="key-1"/);
  for (const item of [source, { ...owned, isOrganizer: false }, { ...owned, cancelled: true }]) {
    const request = C.removeRequest(item);
    assert.equal(request.action, 'DeleteItem'); assert.match(request.xml, /DeleteType="MoveToDeletedItems"/);
    assert.match(request.xml, /SendMeetingCancellations="SendToNone"/);
    assert.doesNotMatch(request.xml, /HardDelete|CancelCalendarItem/);
  }
  assert.throws(() => C.removeRequest({ ...owned, canDelete: false }), /удалени/);
  assert.throws(() => C.removeRequest({ ...owned, isOrganizer: undefined }), /организатор/);
});
test('calendar removal refuses a stale item, resolves series and never retries a lost cancellation', async () => {
  const stale = client(async () => ({ status: 200, text: xmlItem({ key: 'fresh' }) }));
  await assert.rejects(stale.value.removeEvent({ ref: source, expectedChangeKey: 'old' }), /изменилась/);
  assert.equal(stale.calls.length, 1);
  const lost = client(async (_options, calls) => { if (calls.length === 1) return { status: 200, text: xmlItem().replace('<IsRecurring>', '<IsMeeting>true</IsMeeting><IsRecurring>') }; throw new Error('Lost cancellation'); });
  await assert.rejects(lost.value.removeEvent({ ref: source, scope: 'single', expectedChangeKey: 'key-1' }), /Lost cancellation/);
  assert.equal(lost.calls.length, 2); assert.match(lost.calls[1].options.body, /CancelCalendarItem/);
  const series = client(async (_options, calls) => ({ status: 200, text: calls.length === 1 ? xmlItem() : calls.length === 2 ? xmlItem({ key: 'master-key', type: 'RecurringMaster' }).replace('Id="event-1"', 'Id="master"') : success }));
  await series.value.removeEvent({ ref: source, scope: 'series', expectedChangeKey: 'master-key' });
  assert.match(series.calls[1].options.body, /RecurringMasterItemId/);
  assert.match(series.calls[2].options.body, /ItemId Id="master" ChangeKey="master-key"/);
});

test('event attachment previews return a decoded byte budget alongside validated raster data', async () => {
  const { OWAClient } = require('../desktop/owa.cjs');
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=';
  const client = new OWAClient({ useEws: true, server: 'https://mail.example.com' });
  client.eventDetails = async () => ({ attachments: [{ id: 'image', size: 100, type: 'image/png' }] });
  client.ews = async () => ({ FileAttachment: { ContentType: 'image/png', Content: pixel } });
  const result = await client.eventImage({ ref: { id: 'event' }, id: 'image' });
  assert.equal(result.decodedBytes, 4); assert.equal(result.dataURL, `data:image/png;base64,${pixel}`);
});

test('missing or empty reminder fields do not turn into a zero-minute reminder', () => {
  const base = { ItemId: { Id: 'e', ChangeKey: 'k' }, Subject: 'Fictional', Start: '2026-10-29T08:00:00Z', End: '2026-10-29T09:00:00Z' };
  assert.equal(C.normalize({ ...base, ReminderMinutesBeforeStart: '' }).reminder, 15);
  assert.equal(C.normalize({ ...base, ReminderMinutesBeforeStart: '' }).hasReminderSettings, false);
  assert.equal(C.normalize(base).reminder, 15);
  assert.equal(C.normalize(base).hasReminderSettings, false);
  assert.equal(C.normalize({ ...base, ReminderMinutesBeforeStart: '0' }).reminder, 0);
  assert.equal(C.normalize({ ...base, ReminderIsSet: true, ReminderMinutesBeforeStart: 30 }).reminder, 30);
  assert.equal(C.normalize({ ...base, ReminderIsSet: false, ReminderMinutesBeforeStart: 30 }).reminderSet, false);
  const withEmpty = C.normalize({ ...base, ReminderMinutesBeforeStart: ' ' });
  assert.equal(withEmpty.reminder, 15); assert.equal(withEmpty.hasReminderSettings, false);
});
test('meeting card shows configured common Aster reminder intervals and per-meeting overrides', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../src/meeting-ui.js'), 'utf8');
  const context = vm.createContext({ tr: value => value, notificationPreferences: { minutes: 15, meetingMinutes: [60, 15, 0], meetingReminders: [] } });
  vm.runInContext(source.slice(source.indexOf('function reminderLabel('), source.indexOf('function localMeetingReminders(')), context);
  const detail = { id: 'm', start: '2026-10-29T08:00:00Z', reminder: 0, reminderSet: true };
  assert.equal(context.meetingReminderSummary(detail), 'За час, За 15 мин, В момент начала');
  context.notificationPreferences.meetingReminders = [{ id: 'm', start: detail.start, minutes: [30, 5] }];
  assert.equal(context.meetingReminderSummary(detail), 'За 30 мин, За 5 мин');
  context.notificationPreferences.meetingReminders = [{ id: 'm', start: detail.start, minutes: [] }];
  assert.equal(context.meetingReminderSummary(detail), 'выключено');
  context.notificationPreferences.meetingReminders = [];
  context.notificationPreferences.meetingMinutes = null;
  assert.equal(context.meetingReminderSummary(detail), '0 мин');
  assert.equal(context.meetingReminderSummary({ ...detail, reminderSet: false }), 'выключено');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('../src/meeting-conflicts.js');
const C = require('../desktop/meeting-conflicts.cjs');
const { OWAClient } = require('../desktop/owa.cjs');
const meeting = { id: 'self', start: '2026-10-25T00:30:00Z', end: '2026-10-25T02:30:00Z' };
const event = (id, fields = {}) => ({ ...meeting, id, title: 'Fictional meeting', showAs: 'Busy', ...fields });
test('exact overlaps exclude self and touching boundaries, never a matching title', () => {
  const result = analyze(meeting, [event('self'), event('before', { end: meeting.start, start: '2026-10-24T23:00:00Z' }), event('after', { start: meeting.end, end: '2026-10-25T03:30:00Z' }), event('other')], true);
  assert.equal(result.kind, 'busy'); assert.deepEqual(result.conflicts.map(e => e.id), ['other']);
});
test('busy, tentative, elsewhere, private and unknown states keep their meaning', () => {
  for (const showAs of ['Free', 'WorkingElsewhere']) assert.equal(analyze(meeting, [event('other', { showAs })], true).kind, 'free');
  assert.equal(analyze(meeting, [event('other', { showAs: 'Tentative' })], true).kind, 'tentative');
  assert.equal(analyze(meeting, [event('other', { showAsKnown: false })], true).kind, 'unknown');
  assert.equal(analyze(meeting, [event('other', { showAs: 'NoData' })], true).kind, 'unknown');
  assert.equal(analyze(meeting, [], false).kind, 'unknown');
  const result = analyze(meeting, [event('other', { sensitivity: 'Private' })], false);
  assert.equal(result.kind, 'busy'); assert.equal(result.complete, false); assert.equal(result.conflicts[0].title, '');
});
test('occurrences remain separate and cancelled or declined instances do not conflict', () => {
  const rows = [event('cancelled', { cancelled: true }), event('declined', { response: 'Decline' }), event('exception', { calendarType: 'Exception' })];
  assert.deepEqual(analyze(meeting, rows, true).conflicts.map(e => e.id), ['exception']);
  assert.equal(analyze(meeting, [event('master', { calendarType: 'RecurringMaster' })], true).kind, 'unknown');
  assert.equal(analyze(meeting, [event('bad', { start: 'invalid' })], true).kind, 'unknown');
});
test('calendar view explicitly expands instances and requires proven completeness', () => {
  const xml = C.query(meeting);
  assert.match(xml, /CalendarView MaxEntriesReturned="1000"/);
  assert.match(xml, /StartDate="2026-10-25T00:30:00.000Z"/);
  assert.doesNotMatch(xml, /UpdateItem|SendItem|CreateItem/);
  assert.equal(C.query({ ...meeting, calendarType: 'RecurringMaster' }), null);
  assert.ok(C.range({ start: '2026-10-25T00:00:00Z', end: '2026-11-25T00:00:00Z', calendarType: 'Occurrence' }));
  assert.equal(C.range({ start: '2026-10-25T00:00:00Z', end: '2026-11-25T00:00:01Z' }), null);
  assert.equal(C.range({ ...meeting, start: null }), null);
  const root = { '@_IncludesLastItemInRange': 'true', '@_TotalItemsInView': '0', Items: '' };
  assert.equal(C.normalize({ RootFolder: root }, meeting).kind, 'free');
  assert.equal(C.normalize({ RootFolder: { ...root, '@_IncludesLastItemInRange': 'false' } }, meeting).kind, 'unknown');
  assert.equal(C.normalize({ RootFolder: { ...root, '@_TotalItemsInView': '1' } }, meeting).kind, 'unknown');
  assert.equal(C.normalize({}, meeting).kind, 'unknown');
});
test('conflicts read the current event and query only its current interval without writes', async () => {
  const client = new OWAClient({ server: 'https://mail.example.test', username: 'fictional', useEws: true }, async () => assert.fail('Unexpected transport'), async () => 'token');
  const calls = [];
  client.eventDetails = async ref => { assert.equal(ref.id, 'old'); return { ...meeting, changeKey: 'fresh' }; };
  client.ews = async (operation, body) => { calls.push(operation); assert.match(body, /00:30:00/); return { RootFolder: { '@_IncludesLastItemInRange': 'true', '@_TotalItemsInView': '0', Items: '' } }; };
  const result = await client.eventConflicts({ ref: { id: 'old' } });
  assert.equal(result.kind, 'free'); assert.equal(result.id, 'self'); assert.equal(result.changeKey, 'fresh'); assert.deepEqual(calls, ['FindItem']);
});
test('OWA checks only the account calendar for an external invitation with 500 attendees', async () => {
  const client = new OWAClient({ server: 'https://mail.example.test', username: 'fictional', useEws: false }, async () => assert.fail('Unexpected transport'), async () => 'token');
  const calls = [];
  const calendarItem = { ItemId: { Id: 'self' }, Start: meeting.start, End: meeting.end, LegacyFreeBusyStatus: 'Tentative' };
  let view = { Items: [calendarItem], IncludesLastItemInRange: false }, root = { Items: [calendarItem], IncludesLastItemInRange: true, TotalItemsInView: 1 };
  client.eventDetails = async () => ({ ...meeting, attendees: Array.from({ length: 500 }, (_, i) => ({ email: `${i}@external.example.test` })) });
  client.calendarView = async () => view;
  client.call = async (operation, payload) => {
    calls.push({ operation, payload });
    return { Body: { ResponseMessages: { Items: [{ RootFolder: root }] } } };
  };
  const check = () => client.eventConflicts({ ref: { id: meeting.id } });
  assert.equal((await check()).kind, 'free');
  assert.deepEqual(calls.map(call => call.operation), ['FindItem']);
  const { Header, Body } = calls[0].payload;
  assert.deepEqual(Body.ParentFolderIds.map(folder => folder.Id), ['calendar']);
  assert.equal(Body.Paging.__type, 'CalendarPageView:#Exchange');
  assert.equal(Header.TimeZoneContext.TimeZoneDefinition.Id, 'UTC');
  assert.equal(Date.parse(Body.Paging.StartDate + 'Z'), Date.parse(meeting.start));
  assert.equal(Date.parse(Body.Paging.EndDate + 'Z'), Date.parse(meeting.end));
  assert.doesNotMatch(JSON.stringify(Body), /external\.example/);
  root = { Items: [{ ...calendarItem, ItemId: { Id: 'other' }, LegacyFreeBusyStatus: 'Busy' }], IncludesLastItemInRange: false, TotalItemsInView: 1 };
  const busy = await check();
  assert.equal(busy.kind, 'busy');
  assert.equal(busy.complete, false);
  view = { ...view, Items: root.Items };
  root = { Items: [], IncludesLastItemInRange: true, TotalItemsInView: 0 };
  assert.equal((await check()).kind, 'busy', 'A second read cannot hide an overlap from the calendar view');
  client.call = async () => { throw new Error('FindItem unavailable'); };
  assert.equal((await check()).kind, 'busy');
  view = { ...view, Items: [calendarItem] };
  assert.equal((await check()).kind, 'unknown');
  view = { ...view, IncludesLastItemInRange: true };
  assert.equal((await check()).kind, 'free');
});
test('OWA confirms incomplete calendar reads using browser free/busy for the owner only', async () => {
  let merged = '00000000';
  const calls = [];
  const client = new OWAClient({ server: 'https://mail.example.test', username: 'owner@example.test', useEws: false }, async (url, options) => {
    const action = options.headers.Action;
    calls.push(action);
    if (action === 'FindItem') assert.equal(options.headers['X-OWA-ActionName'], 'Browse_All');
    let Body = { Items: [], IncludesLastItemInRange: false };
    if (action === 'GetUserAvailabilityInternal') {
      assert.equal(options.headers['X-OWA-ActionName'], 'GetUserAvailabilityInternalAction');
      assert.equal(options.headers['X-OWA-UrlPostData'], undefined);
      const { request } = JSON.parse(options.body);
      assert.deepEqual(request.Body.MailboxDataArray.map(person => person.Email.Address), ['owner@example.test']);
      Body = { FreeBusyResponseArray: [{ FreeBusyView: { MergedFreeBusy: merged } }] };
    }
    return { status: 200, text: JSON.stringify({ Body }) };
  }, async () => 'token');
  client.canary = 'token';
  client.eventDetails = async () => ({ ...meeting, attendees: Array.from({ length: 13 }, (_, i) => ({ email: `${i}@external.example.test` })) });
  const check = () => client.eventConflicts({ ref: { id: meeting.id } });
  assert.equal((await check()).kind, 'free');
  assert.deepEqual(calls, ['GetCalendarView', 'FindItem', 'GetOwaUserConfiguration', 'GetUserAvailabilityInternal']);
  for (const unchecked of ['22222222', '40000000', '0000']) {
    merged = unchecked;
    assert.equal((await check()).kind, 'unknown', 'Busy, NoData and partial replies do not confirm a free interval');
  }
});
test('OWA calendar returns the requested window without paging and reports FreeBusyType', async () => {
  const self = { ItemId: { Id: meeting.id }, Start: meeting.start, End: meeting.end, FreeBusyType: 'Tentative' };
  const other = { ...self, ItemId: { Id: 'other' }, Subject: 'Other meeting' };
  let view = { Items: [self] };
  const calls = [];
  const client = new OWAClient({ server: 'https://mail.example.test', username: 'owner@example.test' }, async (url, options) => {
    assert.equal(new URL(url).pathname, '/owa/service.svc');
    const action = options.headers.Action;
    calls.push(action);
    if (action === 'GetCalendarEvent') return { status: 200, text: JSON.stringify({ Body: { Items: [{ ...self, Subject: 'Invitation', MyResponseType: 'Unknown' }] } }) };
    assert.equal(action, 'GetCalendarView');
    return { status: 200, text: JSON.stringify({ Body: view }) };
  }, async () => 'token');
  client.canary = 'token';
  const check = () => client.eventConflicts({ ref: { id: meeting.id } });
  assert.equal((await check()).kind, 'free', 'The tentative invitation itself is excluded by ID');
  for (const [status, kind] of [['Busy', 'busy'], ['OOF', 'busy'], ['Tentative', 'tentative'], ['Free', 'free']]) {
    view = { Items: [self, { ...other, FreeBusyType: status }] };
    const result = await check();
    assert.equal(result.kind, kind);
    assert.equal(result.complete, true);
    if (kind === 'busy') assert.equal(result.conflicts[0].title, other.Subject);
  }
  assert.deepEqual(calls, Array.from({ length: 5 }, () => ['GetCalendarEvent', 'GetCalendarView']).flat());
  assert.equal(C.calendarViewComplete({ Items: [self], TotalItemsInView: 2 }, [self]), false);
  assert.equal(C.calendarViewComplete({ Items: [null] }, []), false);
});
test('an invitation with known times needs no calendar item to check the account calendar', async () => {
  const client = new OWAClient({ server: 'https://mail.example.test', username: 'fictional' }, async () => assert.fail('Unexpected transport'), async () => 'token');
  client.eventDetails = async () => assert.fail('The invitation has no calendar item');
  client.ews = async () => assert.fail('No EWS in the default connection');
  client.calendarView = async range => {
    assert.deepEqual(range, C.range(meeting));
    return { IncludesLastItemInRange: true, Items: [] };
  };
  assert.equal((await client.eventConflicts({ start: meeting.start, end: meeting.end })).kind, 'free');
  assert.equal((await client.eventConflicts({ start: meeting.end, end: meeting.start })).kind, 'unknown');
});
test('an unlinked meeting request without times retains an unknown interval', () => {
  const { message } = require('../desktop/protocol.cjs');
  const result = message({ ItemId: { Id: 'invitation' }, ItemClass: 'IPM.Schedule.Meeting.Request', Subject: 'Fictional invitation' });
  assert.equal(result.meeting.id, ''); assert.equal(result.meeting.start, null);
});
test('forward notifications preserve their body without an invitation or availability banner', () => {
  const { message } = require('../desktop/protocol.cjs');
  const html = '<p>Fictional attendee forwarded the invitation.</p><table><tr><th>Собрание</th><td>Груминг</td></tr><tr><th>Время собрания</th><td>17 ноября 2026 г. 15:00-16:00.</td></tr></table>';
  for (const associated of [undefined, { Id: 'calendar', ChangeKey: 'fresh' }]) {
    const result = message({ ItemId: { Id: 'notice' }, ItemClass: 'IPM.Schedule.Meeting.Notification.Forward', AssociatedCalendarItemId: associated, NormalizedBody: { BodyType: 'HTML', Value: html } });
    assert.equal(result.meeting, null);
    assert.equal(result.html, html);
  }
});
test('linked requests, cancellations and ordinary mail retain their classification', () => {
  const { message } = require('../desktop/protocol.cjs');
  for (const itemClass of ['IPM.Schedule.Meeting.Request', 'IPM.Schedule.Meeting.Canceled']) {
    const result = message({ ItemId: { Id: 'mail' }, ItemClass: itemClass, AssociatedCalendarItemId: { Id: 'calendar', ChangeKey: 'fresh' }, Start: meeting.start, End: meeting.end });
    assert.equal(result.meeting.id, 'calendar');
    assert.equal(result.meeting.changeKey, 'fresh');
    assert.equal(Date.parse(result.meeting.start), Date.parse(meeting.start));
    assert.equal(Date.parse(result.meeting.end), Date.parse(meeting.end));
    assert.equal(result.meeting.cancelled, itemClass.endsWith('Canceled'));
  }
  assert.equal(message({ ItemId: { Id: 'mail' }, ItemClass: 'IPM.Note' }).meeting, null);
});
test('accepted, declined and tentative responses are informational mail even with calendar references and times', () => {
  const { message } = require('../desktop/protocol.cjs');
  for (const response of ['Pos', 'Neg', 'Tent']) for (const associated of [undefined, { Id: 'calendar', ChangeKey: 'fresh' }]) {
    const result = message({ ItemId: { Id: 'reply' }, ItemClass: `IPM.Schedule.Meeting.Resp.${response}`, Subject: 'Fictional response', AssociatedCalendarItemId: associated,
      Start: meeting.start, End: meeting.end, Body: { BodyType: 'Text', Value: 'Fictional participant response.' }, Attachments: [{ AttachmentId: { Id: 'file' }, Name: 'notes.txt' }] });
    assert.equal(result.meeting, null);
    assert.equal(result.text, 'Fictional participant response.');
    assert.equal(result.attachments[0].id, 'file');
  }
  assert.notEqual(message({ ItemId: { Id: 'invite' }, ItemClass: 'IPM.Schedule.Meeting.Request', Subject: 'Принято: Ретро спринта' }).meeting, null, 'Classification must use the Exchange class, not the subject');
});
test('a late conflict result cannot replace a newer meeting card', async () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../src/meeting-ui.js'), 'utf8');
  const pending = [], target = { innerHTML: '' }, dialog = { open: false, dataset: {}, classList: { add() {} } };
  const context = vm.createContext({ tr: value => value, meetingRequest: 0, activeMeeting: null, window: { asterLoading: require('../src/loading-ui.js') },
    state: { demo: false, events: [], view: 'mail' }, $: () => dialog, document: { querySelector: () => target }, ref: value => value,
    modal() { dialog.open = true; }, api: async (_operation, ref) => ({ id: ref.id, attachments: [] }), renderMeetingCard() {},
    invitationResponse: value => value, canCheckInvitationConflicts: () => true,
    loadMeetingConflicts: () => new Promise(resolve => pending.push(resolve)), meetingConflictMarkup: result => result.label });
  vm.runInContext(source.slice(source.indexOf('async function openMeeting('), source.indexOf('function renderMeetingCard(')), context);
  await context.openMeeting({ id: 'first' }); await context.openMeeting({ id: 'second' });
  pending[0]({ label: 'outdated' }); await new Promise(resolve => setImmediate(resolve));
  assert.equal(target.innerHTML, '');
  pending[1]({ label: 'current' }); await new Promise(resolve => setImmediate(resolve)); assert.equal(target.innerHTML, 'current');
});

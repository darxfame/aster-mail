const P = require('./protocol.cjs');
const C = require('./calendar-events.cjs');
const { analyze, range } = require('../src/meeting-conflicts.js');
const fields = ['item:Subject', 'item:Sensitivity', 'calendar:Start', 'calendar:End', 'calendar:IsCancelled', 'calendar:MyResponseType', 'calendar:LegacyFreeBusyStatus', 'calendar:CalendarItemType'];
const maxEntries = 1000;
function query(meeting) {
  const interval = range(meeting);
  if (!interval) return null;
  return P.soap(`<m:FindItem Traversal="Shallow"><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties>${fields.map(field => `<t:FieldURI FieldURI="${field}"/>`).join('')}</t:AdditionalProperties></m:ItemShape><m:CalendarView MaxEntriesReturned="${maxEntries}" StartDate="${interval.start}" EndDate="${interval.end}"/><m:ParentFolderIds><t:DistinguishedFolderId Id="calendar"/></m:ParentFolderIds></m:FindItem>`);
}
function owaQuery({ start, end }) {
  return P.request('FindItem', {
    ParentFolderIds: [P.folder('calendar')], Traversal: 'Shallow',
    Paging: P.typed('CalendarPageView', { StartDate: start.slice(0, -1), EndDate: end.slice(0, -1), MaxEntriesReturned: maxEntries }),
    ItemShape: P.typed('ItemResponseShape', { BaseShape: 'IdOnly', AdditionalProperties: fields.map(field => P.property(field.split(':')[1])) }),
  }, 'Exchange2016');
}
function calendarViewComplete(view, entries) {
  // GetCalendarView reads the requested window without paging. Some servers
  // also include a count or a completion flag, which must agree with the rows.
  return entries.length === view.Items.length && entries.length < maxEntries &&
    (view.IncludesLastItemInRange === undefined || [true, 'true'].includes(view.IncludesLastItemInRange)) &&
    (view.TotalItemsInView === undefined || [entries.length, String(entries.length)].includes(view.TotalItemsInView));
}
function normalizeOwa(response, meeting, calendarEntries) {
  const roots = P.walk(response, value => Object.hasOwn(value, 'RootFolder'));
  if (roots.length !== 1) return null;
  const root = roots[0].RootFolder;
  if (!root) return null;
  const total = typeof root.TotalItemsInView === 'string' && /^\d+$/.test(root.TotalItemsInView) ? Number(root.TotalItemsInView) : root.TotalItemsInView;
  const items = root.Items === undefined && total === 0 ? [] : root.Items;
  if (!Array.isArray(items)) return null;
  const entries = items.filter(item => item?.ItemId?.Id);
  const found = new Set(entries.map(item => item.ItemId.Id));
  const missing = calendarEntries.filter(item => item.ItemId.Id !== meeting.id && !found.has(item.ItemId.Id));
  const complete = [true, 'true'].includes(root.IncludesLastItemInRange) && total === items.length &&
    entries.length === items.length && entries.length < maxEntries && missing.length === 0;
  return analyze(meeting, [...entries, ...missing].map(C.normalize), complete);
}
function normalize(response, meeting) {
  const roots = P.walk(response, o => Object.hasOwn(o, '@_IncludesLastItemInRange'));
  if (roots.length !== 1) return analyze(meeting, [], false);
  const root = roots[0];
  const items = P.walk(root.Items, o => o.ItemId?.['@_Id']).map(C.normalize);
  const validItems = root.Items === '' || root.Items && typeof root.Items === 'object' && Object.keys(root.Items).every(key => key === 'CalendarItem');
  const complete = validItems && Object.hasOwn(root, 'Items') && [true, 'true'].includes(root['@_IncludesLastItemInRange']) && Number(root['@_TotalItemsInView']) === items.length && items.length < maxEntries;
  return analyze(meeting, items, complete);
}
module.exports = { range, query, normalize, owaQuery, normalizeOwa, calendarViewComplete };

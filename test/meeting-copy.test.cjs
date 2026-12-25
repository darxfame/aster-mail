const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../src/meeting-copy.js');
test('meeting copy keeps title, location, plain body and deduplicated participant emails without resources', () => {
  const draft = M.draft({
    title: 'Fictional planning', location: 'Room 1',
    start: '2026-07-14T09:00:00Z', end: '2026-07-14T10:30:00Z',
    attendees: [
      { email: 'Required@Example.com', role: 'required' },
      { email: 'optional@example.com', role: 'optional' },
      { email: 'required@example.com', role: 'required' },
      { email: 'room@example.com', role: 'resource' },
      { email: 'not-an-email', role: 'required' },
      { email: '  spaced@example.com  ', role: 'optional' },
    ],
  }, { timeZone: 'UTC', body: 'Agenda' });
  assert.deepEqual(draft, {
    title: 'Fictional planning', location: 'Room 1', body: 'Agenda',
    attendees: 'Required@Example.com, optional@example.com, spaced@example.com',
    start: '2026-07-15T09:00', end: '2026-07-15T10:30', optionalMerged: true, omitted: 1,
  });
});
test('meeting copy defaults to the next day at the same wall-clock time and keeps duration across DST', () => {
  const draft = M.draft({ start: '2026-03-07T14:00:00Z', end: '2026-03-07T15:30:00Z', attendees: [] }, { timeZone: 'America/New_York' });
  assert.equal(draft.start, '2026-03-08T09:00');
  assert.equal(draft.end, '2026-03-08T10:30');
  assert.equal(draft.optionalMerged, false);
  assert.equal(draft.omitted, 0);
});
test('meeting copy leaves missing or invalid source times empty for the form default', () => {
  for (const [start, end] of [[undefined, undefined], ['bad', '2026-07-14T10:00:00Z'], ['2026-07-14T10:00:00Z', '2026-07-14T09:00:00Z']]) {
    assert.deepEqual([M.draft({ start, end }).start, M.draft({ start, end }).end], ['', '']);
  }
  assert.deepEqual(M.draft({ title: 'Fictional' }), { title: 'Fictional', location: '', body: '', attendees: '', start: '', end: '', optionalMerged: false, omitted: 0 });
});

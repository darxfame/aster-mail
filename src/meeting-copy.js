(function (root) {
  const T = typeof module !== 'undefined' ? require('./time.js') : root.asterTime;
  const validEmail = value => typeof value === 'string' && /^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(value.trim());
  // A copy is a local draft from data already displayed; only form submission writes to Exchange.
  function draft(detail, { timeZone = 'system', body = '' } = {}) {
    const seen = new Set(), emails = [];
    let optionalMerged = false, omitted = 0;
    for (const person of detail.attendees || []) {
      if (person?.role === 'resource') continue;
      if (!validEmail(person?.email)) { omitted++; continue; }
      const email = person.email.trim(), key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key); emails.push(email);
      if (person.role === 'optional') optionalMerged = true;
    }
    const startMs = Date.parse(detail.start), endMs = Date.parse(detail.end);
    let start = '', end = '';
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      const next = T.add(new Date(startMs), { days: 1 }, timeZone);
      start = T.wall(next, timeZone).slice(0, 16);
      end = T.wall(new Date(+next + (endMs - startMs)), timeZone).slice(0, 16);
    }
    return {
      title: detail.title || '', location: detail.location || '', body: String(body || ''),
      attendees: emails.join(', '), start, end, optionalMerged, omitted,
    };
  }
  const api = { draft };
  if (typeof module !== 'undefined') module.exports = api; else root.asterMeetingCopy = api;
})(typeof window === 'undefined' ? {} : window);

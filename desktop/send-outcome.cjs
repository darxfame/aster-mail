const P = require('./protocol.cjs');
const tr = require('../src/i18n.js').text;

function writeError(error, message, metadata) {
  const failure = new Error(message, { cause: error });
  if (metadata !== undefined &&
      !['ErrorAccessDenied', 'ErrorInvalidRecipients', 'ErrorMessageSizeExceeded'].includes(error?.code) &&
      !(error?.status >= 400 && error?.status < 500 && error.status !== 408)) {
    failure.sendOutcome = metadata;
  }
  if (error?.connectionError === true) failure.connectionError = true;
  if (error?.code !== undefined) failure.code = error.code;
  if (error?.status !== undefined) failure.status = error.status;
  return failure;
}

function uncertainSend(error, message, metadata = {}) {
  return writeError(error, message, metadata);
}

async function check(client, input, guard) {
  const { startedAt, draftId, internetMessageId } = input;
  if (!Number.isSafeInteger(startedAt) || startedAt <= 0 ||
      typeof input.subject !== 'string' || input.subject.length > 100000 ||
      (draftId !== undefined && (typeof draftId !== 'string' || draftId.length > 16000)) ||
      (internetMessageId !== undefined && (typeof internetMessageId !== 'string' || internetMessageId.length > 1000))) throw new Error(tr('Некорректные данные проверки отправки'));
  const addresses = Object.fromEntries(['to', 'cc', 'bcc'].map(key => [key, P.emails(input[key] || '').map(email => email.toLowerCase()).sort()]));
  const subject = input.subject || tr('(Без темы)');
  const scan = async folder => {
    const first = await client.messages({ folder, refresh: true }); guard();
    if (!first.more || !first.items.length) return first.items;
    const second = await client.messages({ folder, offset: first.items.length, refresh: true }); guard();
    return [...first.items, ...second.items];
  };
  const [sent, drafts] = await Promise.allSettled([scan('sentitems'), scan('drafts')]);
  guard();
  const draftPresent = drafts.status === 'fulfilled' && Boolean(draftId && drafts.value.some(item => item.id === draftId));
  if (sent.status !== 'fulfilled') return { status: 'failed', draftPresent };
  const sameId = item => Boolean(internetMessageId && item.internetMessageId === internetMessageId && !item.isDraft);
  if (sent.value.some(sameId)) return { status: 'sent', draftPresent };
  const candidates = sent.value.filter(item => {
    const stamp = Date.parse(item.sentAt || item.date);
    if (item.isDraft || item.subject !== subject || stamp < startedAt - 120000 || stamp > startedAt + 600000 || !Number.isFinite(stamp)) return false;
    return ['to', 'cc', 'bcc'].every(key => {
      const observed = (item[key] || []).map(person => person.email?.toLowerCase()).filter(Boolean).sort();
      return !observed.length || !addresses[key].length || observed.join(',') === addresses[key].join(',');
    });
  });
  // A subject and time match is never proof. Only the server's message identifier can confirm it.
  if (internetMessageId) {
    for (const candidate of candidates.slice(0, 5)) {
      try {
        const detail = await client.message({ id: candidate.id, refresh: true }); guard();
        if (sameId(detail)) return { status: 'sent', draftPresent };
      } catch { guard(); }
    }
  }
  return { status: candidates.length ? 'candidates' : drafts.status === 'fulfilled' ? 'notFound' : 'failed', candidates: candidates.length, draftPresent };
}

module.exports = { check, uncertainSend, writeError };

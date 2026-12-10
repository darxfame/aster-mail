const P = require('../../desktop/protocol.cjs');
const { OWAClient } = require('../../desktop/owa.cjs');
const tr = require('../../src/i18n.js').text;

const exchangeErrors = new Set([
  'ErrorAccessDenied', 'ErrorInvalidClientAccessToken', 'ErrorInvalidOperation',
  'ErrorInvalidServerVersion', 'ErrorItemNotFound', 'ErrorNotImplemented', 'ErrorServerBusy',
]);
const networkErrors = new Set([
  'ERR_CONNECTION_ABORTED', 'ERR_CONNECTION_CLOSED', 'ERR_CONNECTION_FAILED',
  'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_TIMED_OUT',
  'ERR_TIMED_OUT',
]);

function responseType(headers) {
  const type = String(headers?.['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  if (type === 'text/html') return 'html';
  if (['text/xml', 'application/xml', 'application/soap+xml'].includes(type)) return 'xml';
  if (type === 'application/json') return 'json';
  return type ? 'other' : 'unspecified';
}

async function diagnose(credentials, transport, cookieToken, clearCookies) {
  const checks = [];
  const client = new OWAClient(credentials, async (url, options) => {
    const row = { method: options?.method === 'POST' ? 'POST' : 'GET' };
    current.requests.push(row);
    const result = await transport(url, options);
    if (Number.isInteger(result.status) && result.status >= 100 && result.status <= 599) row.http = result.status;
    row.type = responseType(result.headers);
    return result;
  }, cookieToken, clearCookies);

  let current;
  async function check(operation, run, enabled = true) {
    current = { operation, result: 'skipped', requests: [] };
    checks.push(current);
    if (!enabled) return;
    try {
      await run();
      current.result = 'ok';
    } catch (error) {
      current.result = client.authRejected ? 'authentication_rejected' : 'failed';
      // Only fixed values enter the report. Exchange errors and MIME headers are untrusted.
      if (exchangeErrors.has(error.code)) current.code = error.code;
      else if (/^ERR_(?:CERT|SSL)_/.test(error.code || '')) current.code = 'tls';
      else if (error.code === 'ERR_NAME_NOT_RESOLVED') current.code = 'dns';
      else if (networkErrors.has(error.code)) current.code = error.code;
      else if (error.message === tr('Сервер не ответил за 30 секунд. Проверьте VPN и подключение.')) current.code = 'timeout';
      else if (error.message === tr('Соединение прервано. Результат операции неизвестен; проверьте OWA перед повтором.')) current.code = 'incomplete_response';
      else if (error.message === tr('OWA перенаправляет на другой сервер. Межсерверный SSO пока не поддерживается.') || error.message === tr('Форма входа перенаправляет пароль на другой сервер. Такой вход пока не поддерживается.')) current.code = 'redirect_blocked';
      else if (error.message === tr('В настройках OWA не найдена подпись. Проверьте подпись в веб-интерфейсе Exchange.')) current.code = 'signature_absent';
      else if (error.connectionError && current.requests.at(-1)?.http === undefined) current.code = 'connection';
    }
  }

  await check('OWA login', () => client.authenticate());
  await check('OWA GetFolder', () => client.call('GetFolder', P.request('GetFolder', {
    FolderShape: P.typed('FolderResponseShape', { BaseShape: 'IdOnly' }), FolderIds: [P.folder('inbox')],
  }), { retry: false }), Boolean(client.canary));
  await check('EWS GetInboxRules', () => client.mailRules(), Boolean(client.canary));
  await check('EWS GetUserConfiguration', () => client.signature(), Boolean(client.canary));
  return { schema: 1, checks };
}

module.exports = { diagnose };

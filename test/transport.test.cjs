const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createTransport } = require('../desktop/transport.cjs');
function setup() {
  const calls = [];
  const net = { request(options) {
    const req = new EventEmitter();
    Object.assign(req, { headers: {}, setHeader(key, value) { req.headers[key] = value; }, write() {}, end() {}, abort() { req.aborted = true; }, followRedirect() { req.followed = true; } });
    calls.push({ options, req }); return req;
  } };
  const credentials = { server: 'https://mail.example.com', username: 'alice', password: 'fictional' }, session = { account: 'alice' }, controller = new AbortController();
  return { calls, controller, credentials, transport: createTransport(net, credentials, session, controller.signal), net };
}
test('account transports bind credentials and sessions and cancel every outstanding request on logout', async () => {
  const { calls, controller, transport, net } = setup();
  const request = transport('https://mail.example.com/EWS/Exchange.asmx', { method: 'POST' });
  const second = transport('https://mail.example.com/owa/');
  createTransport(net, { server: 'https://mail.example.com', username: 'bob', password: 'other' }, { account: 'bob' }, new AbortController().signal);
  let login;
  calls[0].req.emit('login', { host: 'mail.example.com' }, (...args) => { login = args; });
  assert.deepEqual(login, ['alice', 'fictional']); assert.equal(calls[0].options.session.account, 'alice');
  controller.abort();
  await assert.rejects(request, /неизвестен/); await assert.rejects(second, /неизвестен/);
  assert.equal(calls.every(call => call.req.aborted), true);
  await assert.rejects(transport('https://mail.example.com/owa/'), /завершена/); assert.equal(calls.length, 2);
  calls[0].req.emit('login', { host: 'mail.example.com' }, (...args) => { assert.equal(args.length, 0); });
});
test('cross-origin requests, redirects and proxy credential challenges are blocked', async () => {
  const { calls, controller, transport } = setup();
  await assert.rejects(transport('http://mail.example.com/owa/')); assert.equal(calls.length, 0);
  const pending = transport('https://mail.example.com/owa/');
  calls[0].req.emit('login', { host: 'mail.example.com', isProxy: true }, (...args) => assert.equal(args.length, 0));
  calls[0].req.emit('redirect', 302, 'GET', 'https://evil.example/');
  await assert.rejects(pending, /другой сервер/); assert.equal(calls[0].req.followed, undefined);
  controller.abort();
});

test('diagnostic redirects are reported without following or forwarding credentials', async () => {
  const { calls, controller, transport } = setup();
  const pending = transport('https://mail.example.com/autodiscover/autodiscover.xml', { followRedirects: false });
  calls[0].req.emit('redirect', 302, 'GET', 'https://login.example.com/sso');
  const response = await pending;
  assert.equal(response.status, 302);
  assert.equal(response.headers.location, 'https://login.example.com/sso');
  assert.equal(calls[0].req.followed, undefined);
  assert.equal(calls[0].req.aborted, true);
  controller.abort();
});

test('transport exposes diagnostic headers but excludes cookies and unrelated headers', async () => {
  const { calls, controller, transport } = setup();
  const pending = transport('https://mail.example.com/Microsoft-Server-ActiveSync', { method: 'OPTIONS' });
  const response = new EventEmitter();
  Object.assign(response, { statusCode: 200, headers: { 'ms-asprotocolversions': ['14.1,16.0'], 'set-cookie': ['private-cookie'], 'x-private': ['private'] } });
  calls[0].req.emit('response', response);
  response.emit('data', Buffer.from(''));
  response.emit('end');
  const result = await pending;
  assert.deepEqual(result.headers, { 'ms-asprotocolversions': ['14.1,16.0'] });
  controller.abort();
});

test('network failures are marked for the compact indicator without exposing transport details', async () => {
  const { calls, transport } = setup();
  const pending = transport('https://mail.example.com/owa/');
  calls[0].req.emit('error', new Error('net::ERR_CONNECTION_RESET fictional-private-details'));
  await assert.rejects(pending, error => {
    assert.equal(error.connectionError, true);
    assert.equal(error.code, 'ERR_CONNECTION_RESET');
    assert.doesNotMatch(error.message, /fictional-private-details/);
    return true;
  });
});
test('aborted bodies and short responses fail promptly and do not replay requests', async () => {
  for (const failure of ['aborted', 'short']) {
    const { calls, transport } = setup();
    const pending = transport('https://mail.example.com/owa/');
    const partial = Object.assign(new EventEmitter(), { statusCode: 200, headers: { 'content-length': '100' } });
    calls[0].req.emit('response', partial); partial.emit('data', Buffer.from('partial'));
    partial.emit(failure === 'short' ? 'end' : 'aborted');
    await assert.rejects(pending, { connectionError: true }); assert.equal(calls.length, 1);
    calls[0].req.emit('login', { host: 'mail.example.com' }, (...credentials) => assert.deepEqual(credentials, []));
    const recovered = transport('https://mail.example.com/owa/');
    const response = Object.assign(new EventEmitter(), { statusCode: 200, headers: { 'content-length': '2' } });
    calls[1].req.emit('response', response); response.emit('data', Buffer.from('OK')); response.emit('end'); calls[1].req.emit('close');
    assert.equal((await recovered).text, 'OK');
  }
});
test('Electron request close before response does not reject login or discard the response', async () => {
  const { calls, transport } = setup();
  const pending = transport('https://mail.example.com/owa/');
  const request = calls[0].req;
  request.emit('finish'); request.emit('close');
  await Promise.resolve();
  request.emit('login', { host: 'mail.example.com' }, (...credentials) => assert.deepEqual(credentials, ['alice', 'fictional']));
  const response = Object.assign(new EventEmitter(), { statusCode: 200, headers: { 'content-length': '2' } });
  request.emit('response', response); response.emit('data', Buffer.from('OK')); response.emit('end');
  assert.equal((await pending).text, 'OK'); assert.equal(calls.length, 1);
});

test('transport identifies Aster Mail with its running application version', async () => {
  const { calls, controller, transport } = setup();
  const pending = transport('https://mail.example.com/owa/');
  assert.match(calls[0].req.headers['User-Agent'], new RegExp(`AsterMail/${require('../package.json').version.replace(/\./g, '\\.')}$`));
  const versionedController = new AbortController();
  const versioned = createTransport({ request(options) { const req = new EventEmitter(); Object.assign(req, { headers: {}, setHeader(key, value) { req.headers[key] = value; }, write() {}, end() {}, abort() {}, followRedirect() {} }); calls.push({ options, req }); return req; } }, { server: 'https://mail.example.com', username: 'alice', password: 'fictional' }, { account: 'alice' }, versionedController.signal, '9.8.7');
  const request = versioned('https://mail.example.com/owa/');
  assert.match(calls[1].req.headers['User-Agent'], /AsterMail\/9\.8\.7$/);
  versionedController.abort(); controller.abort();
  await assert.rejects(request, /неизвестен/);
  await assert.rejects(pending, /неизвестен/);
});

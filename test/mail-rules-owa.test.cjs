const test = require('node:test');
const assert = require('node:assert/strict');
const { OWAClient } = require('../desktop/owa.cjs');

function fixture({ outlookRuleBlobExists = false, rejectWrite = false } = {}) {
  const calls = [];
  const rules = [{ Identity: { RawIdentity: 'r1', DisplayName: 'opaque identity' }, Name: 'Existing', Enabled: true, Priority: 0, MarkAsRead: true, DeleteMessage: true }];
  const client = new OWAClient({ server: 'https://mail.example.test', useEws: false }, async (url, options) => {
    assert.equal(new URL(url).pathname, '/owa/service.svc');
    const action = options.headers.Action;
    const payload = JSON.parse(decodeURIComponent(options.headers['X-OWA-UrlPostData']));
    calls.push({ action, payload, followRedirects: options.followRedirects });
    if (action === 'GetInboxRule') return { status: 200, text: JSON.stringify({ OutlookRuleBlobExists: outlookRuleBlobExists, InboxRules: rules }) };
    if (rejectWrite) return { status: 307, text: '' };
    if (action === 'NewInboxRule') rules.push({ ...payload.InboxRule, Identity: { RawIdentity: 'r2', DisplayName: 'r2' }, Enabled: true, Priority: 1 });
    if (action === 'SetInboxRule') Object.assign(rules.find(rule => rule.Identity.RawIdentity === payload.InboxRule.Identity.RawIdentity), payload.InboxRule);
    if (action === 'DisableInboxRule') rules.find(rule => rule.Identity.RawIdentity === payload.Identity.RawIdentity).Enabled = false;
    if (action === 'EnableInboxRule') rules.find(rule => rule.Identity.RawIdentity === payload.Identity.RawIdentity).Enabled = true;
    if (action === 'RemoveInboxRule') rules.splice(rules.findIndex(rule => rule.Identity.RawIdentity === payload.Identity.RawIdentity), 1);
    return { status: 200, text: JSON.stringify({ WasSuccessful: true }) };
  }, async () => 'fake');
  client.canary = 'fake';
  client.folders = async () => [{ id: 'folder-id', wellKnown: 'archive', name: 'Archive' }];
  return { client, calls, rules };
}

test('OWA creation uses browser fields, current folder identity and a verified readback', async () => {
  const { client, calls } = fixture();
  assert.equal(await client.createMailRule({ name: 'Invoices', sender: 'a@example.test', subject: 'invoice', folder: 'archive', markRead: true }), true);
  assert.deepEqual(calls.map(call => call.action), ['GetInboxRule', 'NewInboxRule', 'GetInboxRule']);
  const { payload, followRedirects } = calls[1];
  assert.equal(followRedirects, false);
  assert.equal(payload.Force, false);
  assert.equal(payload.AlwaysDeleteOutlookRulesBlob, false);
  assert.deepEqual(payload.InboxRule.SubjectContainsWords, ['invoice']);
  assert.deepEqual(payload.InboxRule.MoveToFolder, { __type: 'Identity:#Exchange', RawIdentity: 'folder-id', DisplayName: 'Archive' });
});

test('OWA updates only the read flag, refuses stale versions and protects Outlook rules', async () => {
  const { client, calls, rules } = fixture();
  rules[0].SubjectContainsWords = ['payment'];
  const [rule] = (await client.mailRules()).items;
  assert.equal(rule.owaMarkRead, true);
  const update = { id: rule.id, revision: rule.revision, action: 'update', changes: { markRead: false } };
  await client.changeMailRule(update);
  assert.deepEqual(calls.find(call => call.action === 'SetInboxRule').payload.InboxRule, {
    __type: 'InboxRule:#Exchange', Identity: { RawIdentity: 'r1', DisplayName: 'opaque identity' }, MarkAsRead: false,
  });
  assert.equal(rules[0].DeleteMessage, true);
  await assert.rejects(client.changeMailRule(update), /Правило изменилось/);
  const [fresh] = (await client.mailRules()).items;
  await assert.rejects(client.changeMailRule({ ...update, revision: fresh.revision, changes: { name: 'Other' } }), /только отметку о прочтении/);
  assert.equal(calls.filter(call => call.action === 'SetInboxRule').length, 1);
  const protectedMailbox = fixture({ outlookRuleBlobExists: true });
  assert.equal((await protectedMailbox.client.mailRules()).items[0].editable, false);
  await assert.rejects(protectedMailbox.client.createMailRule({ name: 'Invoices', sender: 'a@example.test', markRead: true }), /клиентские правила Outlook/);
  assert.ok(protectedMailbox.calls.every(call => call.action === 'GetInboxRule'));
});
test('supported OWA rules can edit conditions and actions, toggle and delete with readback', async () => {
  const { client, calls } = fixture();
  await client.createMailRule({ name: 'Invoices', sender: 'a@example.test', body: 'payment', copyFolder: 'archive', importance: 'High' });
  const read = async () => (await client.mailRules()).items.find(rule => rule.id === 'r2');
  const change = async (action, changes) => client.changeMailRule({ id: 'r2', revision: (await read()).revision, action, ...(changes ? { changes } : {}) });
  const created = await read();
  assert.equal(created.copyFolder, 'folder-id');
  assert.equal(created.owaMarkRead, undefined);
  await change('update', { exceptSubject: 'receipt', markRead: true, enabled: false });
  assert.equal((await read()).enabled, false);
  await change('update', { enabled: true });
  await change('delete');
  assert.equal(await read(), undefined);
  const writes = calls.filter(call => call.action !== 'GetInboxRule');
  assert.deepEqual(writes.map(call => call.action), ['NewInboxRule', 'DisableInboxRule', 'SetInboxRule', 'EnableInboxRule', 'RemoveInboxRule']);
  assert.ok(writes.every(call => !call.payload.AlwaysDeleteOutlookRulesBlob && call.followRedirects === false));
});

test('OWA rule writes never follow redirects or replay uncertain results', async () => {
  const { client, calls } = fixture({ rejectWrite: true });
  await assert.rejects(client.createMailRule({ name: 'Invoices', sender: 'a@example.test', markRead: true }), /HTTP 307.*операция не повторялась/is);
  assert.deepEqual(calls.map(call => call.action), ['GetInboxRule', 'NewInboxRule']);
  assert.equal(calls[1].followRedirects, false);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { check, uncertainSend } = require('../desktop/send-outcome.cjs');
const startedAt = Date.parse('2026-12-09T12:00:00Z');
const outcome = { startedAt, subject: 'Fictional', to: 'someone@example.test', draftId: 'draft' };
const sentCopy = { id: 'copy', subject: outcome.subject, date: new Date(startedAt + 5000).toISOString(), to: [{ email: outcome.to }] };
const guard = () => {};

test('only an exact server message identifier confirms send, even when subject, time and recipient match', async () => {
  const calls = [];
  const client = {
    messages: async request => { calls.push(request); return { items: request.folder === 'sentitems' ? [sentCopy] : [{ id: 'draft' }] }; },
    message: async () => ({ ...sentCopy, internetMessageId: '<message@example.test>' }),
    send: () => assert.fail('Outcome check must never send'),
  };
  assert.deepEqual(await check(client, outcome, guard), { status: 'candidates', candidates: 1, draftPresent: true });
  assert.deepEqual(await check(client, { ...outcome, internetMessageId: '<message@example.test>' }, guard), { status: 'sent', draftPresent: true });
  assert.deepEqual(await check(client, { ...outcome, internetMessageId: '<another@example.test>' }, guard), { status: 'candidates', candidates: 1, draftPresent: true });
  assert.ok(calls.every(request => request.refresh));
});

test('missing data remains inconclusive and retired checks cannot return results', async () => {
  const client = { messages: async () => ({ items: [] }) };
  assert.deepEqual(await check(client, outcome, guard), { status: 'notFound', candidates: 0, draftPresent: false });
  client.messages = async ({ folder }) => { if (folder === 'sentitems') throw Error('Offline'); return { items: [{ id: 'draft' }] }; };
  assert.deepEqual(await check(client, outcome, guard), { status: 'failed', draftPresent: true });
  await assert.rejects(check(client, outcome, () => { throw Error('Retired'); }), /Retired/);
  assert.deepEqual(uncertainSend(new Error('Lost response'), 'Unknown', { draftId: 'draft' }).sendOutcome, { draftId: 'draft' });
  assert.equal(uncertainSend(Object.assign(new Error('Denied'), { status: 403 }), 'Denied').sendOutcome, undefined);
});

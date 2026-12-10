const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { LocalStore } = require('../desktop/local-store.cjs');
const { DraftRecovery } = require('../desktop/draft-recovery.cjs');

// Use authenticated encryption to exercise the store without touching the system keychain.
function encryption() {
  const key = crypto.randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    encryptString(value) {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
    },
    decryptString(bytes) {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}
async function setup(t, provider = encryption()) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-store-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return { directory, store: new LocalStore(directory, provider), provider };
}
const guard = () => {};
function recoverySnapshot(id) {
  return { mode: 'new', data: { recoveryId: id }, fields: { subject: 'Fictional subject', bcc: 'private@example.test' },
    body: { bodyHtml: '<p>Private draft body</p>' }, files: [{ name: 'large.txt', content: Buffer.alloc(1024 * 1024, 97).toString('base64') }],
    inlineImages: [{ name: 'pixel.png', content: 'fictional-pixel' }], detached: true };
}
test('draft recovery wraps only a small key envelope, restores large snapshots and clears them on logout', async t => {
  const { directory, provider } = await setup(t);
  const wrapped = { ...provider, encryptString(value) {
    assert.ok(Buffer.byteLength(value) < 4096, 'The platform key provider must only encrypt the small envelope');
    return provider.encryptString(value);
  } };
  const id = crypto.randomUUID(), snapshot = recoverySnapshot(id);
  const first = new LocalStore(directory, wrapped);
  await first.load('https://mail.example.test|alice');
  await new DraftRecovery(first).save(id, snapshot, guard);
  const file = (await fs.readdir(directory)).find(name => name.endsWith('.enc'));
  const bytes = await fs.readFile(path.join(directory, file));
  assert.doesNotMatch(bytes.toString(), /Fictional subject|Private draft body|private@example.test|pixel\.png|large\.txt|alice/);
  if (process.platform !== 'win32') assert.equal((await fs.stat(path.join(directory, file))).mode & 0o777, 0o600);
  const restored = new LocalStore(directory, wrapped);
  await restored.load('https://mail.example.test|alice');
  const recovery = new DraftRecovery(restored);
  assert.equal((await recovery.list(guard))[0].id, id);
  assert.deepEqual(await recovery.read(id, guard), snapshot);
  await restored.clear();
  assert.deepEqual(await fs.readdir(directory), []);
});
test('draft recovery rejects retired writes and tampered copies, and never opens data from another account', async t => {
  const { directory, store } = await setup(t);
  const recovery = new DraftRecovery(store);
  await store.load('alice');
  const id = crypto.randomUUID();
  await recovery.save(id, recoverySnapshot(id), guard);
  const file = path.join(directory, (await fs.readdir(directory)).find(name => name.endsWith('.enc')));
  const original = await fs.readFile(file), changed = Buffer.from(original);
  changed[changed.length - 1] ^= 1;
  await fs.writeFile(file, changed);
  await assert.rejects(recovery.read(id, guard));
  await fs.writeFile(file, original);
  const pending = recovery.save(id, recoverySnapshot(id), () => { throw new Error('Retired'); });
  await assert.rejects(pending, /Retired/);
  assert.deepEqual(await fs.readFile(file), original);
  await store.load('bob');
  await assert.rejects(recovery.read(id, guard), /прочитать/i);
  assert.deepEqual(await recovery.list(guard), []);
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});
test('draft recovery keeps existing snapshots when the six-copy quota is reached', async t => {
  const { store } = await setup(t);
  const recovery = new DraftRecovery(store);
  const ids = Array.from({ length: 7 }, () => crypto.randomUUID());
  const small = id => ({ ...recoverySnapshot(id), files: [], inlineImages: [] });
  await store.load('alice');
  for (const id of ids.slice(0, 6)) await recovery.save(id, small(id), guard);
  await assert.rejects(recovery.save(ids[6], small(ids[6]), guard), /шести/);
  await recovery.save(ids[0], { ...small(ids[0]), body: { bodyHtml: 'New text' } }, guard);
  assert.equal((await recovery.read(ids[0], guard)).body.bodyHtml, 'New text');
  assert.equal((await recovery.list(guard)).length, 6);
});
test('encrypted login hints survive restart without a password and clear on logout', async t => {
  const { store, directory, provider } = await setup(t);
  assert.equal(await store.loadLoginHint(), null);
  await store.saveLoginHint({ server: 'https://mail.example.com/owa/', username: ' alice ', password: 'never-save', cookies: 'never-save' }, guard);
  const restarted = new LocalStore(directory, provider);
  assert.deepEqual(await restarted.loadLoginHint(), { server: 'https://mail.example.com', username: 'alice' });
  const bytes = await fs.readFile(path.join(directory, 'login-hint.enc'));
  assert.doesNotMatch(bytes.toString(), /alice|mail\.example\.com|never-save/);
  assert.deepEqual(JSON.parse(provider.decryptString(bytes)), { server: 'https://mail.example.com', username: 'alice' });
  if (process.platform !== 'win32') assert.equal((await fs.stat(path.join(directory, 'login-hint.enc'))).mode & 0o777, 0o600);
  assert.equal(await restarted.loadCredentials(), null);
  await assert.rejects(store.saveLoginHint({ server: 'http://mail.example.com', username: 'alice' }, guard), /HTTPS/);
  await assert.rejects(store.saveLoginHint({ server: 'https://mail.example.com/?token=secret', username: 'alice' }, guard));
  await assert.rejects(store.saveLoginHint({ server: 'https://mail.example.com', username: 'bob' }, () => { throw new Error('Retired'); }), /Retired/);
  assert.equal((await restarted.loadLoginHint()).username, 'alice');
  await store.clear(); assert.equal(await restarted.loadLoginHint(), null);
});
test('preferences and credentials are encrypted, scoped to the account and removed on logout', async t => {
  const { store, directory, provider } = await setup(t);
  await store.load('https://mail.example.com|alice');
  const values = { 'aster-signature': 'Confidential signature', 'aster-colleagues': '[{"email":"private@example.com"}]' };
  await store.save({ values, notifications: { preview: false, debugErrors: true } }, guard);
  await store.saveCredentials({ username: 'alice', password: 'fictional-secret' }, guard);
  for (const name of await fs.readdir(directory)) {
    const bytes = await fs.readFile(path.join(directory, name));
    assert.doesNotMatch(bytes.toString(), /Confidential|private@example.com|fictional-secret|alice/);
    if (process.platform !== 'win32') assert.equal((await fs.stat(path.join(directory, name))).mode & 0o777, 0o600);
  }
  const restored = new LocalStore(directory, provider);
  assert.deepEqual((await restored.load('https://mail.example.com|alice')).values, values);
  assert.equal(store.data.notifications.debugErrors, true);
  assert.equal(restored.data.notifications.debugErrors, true);
  assert.deepEqual(await restored.load('https://mail.example.com|bob'), {});
  await store.clear(); assert.deepEqual(await fs.readdir(directory), []);
});
test('unavailable or plaintext key providers never write local secrets', async t => {
  const { directory } = await setup(t);
  for (const platform of ['win32', 'linux']) {
    const store = new LocalStore(directory, { isEncryptionAvailable: () => platform === 'linux', getSelectedStorageBackend: () => 'basic_text' }, platform);
    await store.load('account');
    await assert.rejects(store.save({ values: { 'aster-signature': 'secret' } }, guard), /хранилище/);
    await assert.rejects(store.saveCredentials({ password: 'secret' }, guard), /хранилище/);
    await assert.rejects(store.saveLoginHint({ server: 'https://mail.example.com', username: 'alice' }, guard), /хранилище/);
  }
  assert.deepEqual(await fs.readdir(directory), []);
});
test('queued stale saves cannot recreate deleted data or leak into another account', async t => {
  const { store, directory } = await setup(t);
  await store.load('alice'); let active = true;
  const pending = store.save({ values: { 'aster-signature': 'alice secret' } }, () => { if (!active) throw new Error('Session closed'); });
  active = false;
  const clear = store.clear();
  await assert.rejects(pending, /Session closed/); await clear;
  assert.deepEqual(await fs.readdir(directory), []);
  await store.load('bob'); await store.save({ values: { 'aster-signature': 'bob' } }, guard);
  assert.equal(store.data.values['aster-signature'], 'bob');
});
test('tampered ciphertext fails closed without replacing it with plaintext', async t => {
  const { store, directory } = await setup(t);
  await store.load('alice'); await store.save({ values: { 'aster-signature': 'secret' } }, guard);
  const file = path.join(directory, 'local-data.enc'), bytes = await fs.readFile(file); bytes[bytes.length - 1] ^= 1; await fs.writeFile(file, bytes);
  await assert.rejects(store.load('alice'));
  assert.deepEqual(store.data, {});
});

test('cancellation during an atomic save removes its temporary ciphertext and logout removes crash leftovers', async t => {
  const { store, directory } = await setup(t);
  await store.load('alice'); let active = true;
  const write = fs.writeFile;
  fs.writeFile = async (file, ...args) => {
    const result = await write(file, ...args);
    if (path.dirname(file) === directory && file.endsWith('.tmp')) active = false;
    return result;
  };
  try { await assert.rejects(store.save({ values: { 'aster-signature': 'secret' } }, () => { if (!active) throw new Error('Session closed during write'); }), /Session closed/); }
  finally { fs.writeFile = write; }
  assert.deepEqual(await fs.readdir(directory), []);
  await fs.writeFile(path.join(directory, 'local-data.enc.1234-abcd.tmp'), 'old encrypted bytes');
  await fs.writeFile(path.join(directory, 'unrelated.txt'), 'keep');
  await store.clear(); assert.deepEqual(await fs.readdir(directory), ['unrelated.txt']);
});

test('failed logout removal leaves a durable revocation that prevents restore after restart', async t => {
  const { store, directory, provider } = await setup(t);
  await store.saveCredentials({ username: 'alice', password: 'fictional' }, guard);
  const original = fs.rm;
  fs.rm = async (file, options) => {
    if (file === path.join(directory, 'account.enc')) throw Object.assign(new Error('locked'), { code: 'EACCES' });
    return original(file, options);
  };
  try { await assert.rejects(store.clear(), /автовход заблокирован/); }
  finally { fs.rm = original; }
  const restarted = new LocalStore(directory, provider);
  assert.equal(await restarted.loadCredentials(), null);
  assert.ok(await fs.stat(path.join(directory, 'account.enc')));
  await restarted.saveCredentials({ username: 'bob', password: 'different' }, guard);
  assert.equal((await restarted.loadCredentials()).username, 'bob');
  await restarted.clear(); assert.equal(await restarted.loadCredentials(), null);
});

test('a marker write failure cannot silently report successful deletion when secrets also remain', async t => {
  const { store, directory, provider } = await setup(t);
  await store.saveCredentials({ username: 'alice', password: 'fictional' }, guard);
  const write = fs.writeFile, remove = fs.rm;
  fs.writeFile = async (file, ...args) => { if (file === path.join(directory, 'logout.pending')) throw new Error('read-only volume'); return write(file, ...args); };
  fs.rm = async (file, ...args) => { if (file === path.join(directory, 'account.enc')) throw new Error('read-only volume'); return remove(file, ...args); };
  try { await assert.rejects(store.clear(), /не удалось.*заблокировать автовход/i); }
  finally { fs.writeFile = write; fs.rm = remove; }
  // Total storage failure cannot persist revocation: it must require explicit remediation.
  assert.equal((await new LocalStore(directory, provider).loadCredentials()).username, 'alice');
});

test('directory enumeration failure still persists revocation before any restore', async t => {
  const { store, directory, provider } = await setup(t);
  await store.saveCredentials({ username: 'alice', password: 'fictional' }, guard);
  const original = fs.readdir;
  fs.readdir = async (file, ...args) => { if (file === directory) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return original(file, ...args); };
  try { await assert.rejects(store.clear(), /Автовход заблокирован/); }
  finally { fs.readdir = original; }
  assert.equal(await new LocalStore(directory, provider).loadCredentials(), null);
  assert.ok(await fs.stat(path.join(directory, 'account.enc')));
});

test('login profiles reject corrupted ciphertext and discard plaintext leftovers without importing them', async t => {
  const { store, directory, provider } = await setup(t);
  await fs.writeFile(path.join(directory, 'login-hint.json'), JSON.stringify({ server: 'https://untrusted.example.com', username: 'alice' }));
  assert.equal(await store.loadLoginHint(), null);
  assert.deepEqual(await fs.readdir(directory), []);
  await store.saveLoginHint({ server: 'https://mail.example.com', username: 'alice' }, guard);
  const file = path.join(directory, 'login-hint.enc'), bytes = await fs.readFile(file);
  bytes[bytes.length - 1] ^= 1; await fs.writeFile(file, bytes);
  await assert.rejects(new LocalStore(directory, provider).loadLoginHint());
  await store.clear();
});

test('asynchronous Keychain migration replaces legacy files atomically and preserves them if encryption fails', async t => {
  const legacy = encryption(), modern = encryption(), { store, directory } = await setup(t, legacy);
  const credentials = { username: 'fictional', password: 'fictional-secret' };
  await store.saveCredentials(credentials, guard);
  await store.load('fictional'); await store.save({ values: { 'aster-theme': 'dark' } }, guard);
  await store.saveLoginHint({ server: 'https://fictional.invalid', username: 'fictional' }, guard);
  const file = path.join(directory, 'account.enc'), original = await fs.readFile(file);
  let fail = true;
  const provider = {
    isEncryptionAvailable: async () => true,
    needsMigration: bytes => bytes.subarray(0, 5).toString() !== 'ASTK1',
    decryptString: async bytes => bytes.subarray(0, 5).toString() === 'ASTK1' ? modern.decryptString(bytes.subarray(5)) : legacy.decryptString(bytes),
    encryptString: async value => { if (fail) throw new Error('Keychain unavailable'); return Buffer.concat([Buffer.from('ASTK1'), modern.encryptString(value)]); },
  };
  const migrated = new LocalStore(directory, provider);
  await assert.rejects(migrated.loadCredentials(), /Keychain unavailable/);
  assert.deepEqual(await fs.readFile(file), original);
  fail = false; assert.deepEqual(await migrated.loadCredentials(), credentials);
  const converted = await fs.readFile(file); assert.equal(converted.subarray(0, 5).toString(), 'ASTK1');
  assert.equal(converted.includes(Buffer.from('fictional-secret')), false);
  assert.deepEqual(await new LocalStore(directory, provider).loadCredentials(), credentials);
  await migrated.migrate();
  for (const name of ['account.enc', 'login-hint.enc', 'local-data.enc']) assert.equal((await fs.readFile(path.join(directory, name))).subarray(0, 5).toString(), 'ASTK1');
  assert.equal((await migrated.load('fictional')).values['aster-theme'], 'dark');
});

test('session retirement during asynchronous encryption cannot publish a late write', async t => {
  const base = encryption(); let finish, began;
  const started = new Promise(resolve => { began = resolve; });
  const { store, directory } = await setup(t, { ...base, encryptString: async value => { began(); await new Promise(resolve => { finish = resolve; }); return base.encryptString(value); } });
  let active = true;
  const saving = store.saveCredentials({ username: 'fictional', password: 'never-persist' }, () => { if (!active) throw new Error('Retired'); });
  await started; active = false; const clearing = store.clear(); finish();
  await assert.rejects(saving, /Retired/); await clearing;
  assert.deepEqual(await fs.readdir(directory), []);
});

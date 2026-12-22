const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Updates, newer, releaseInfo, allowedURL, request, apiURL } = require('../desktop/updates.cjs');
const payload = Buffer.from('fictional installer bytes');
function release(number = '0.1.9', target = 'mac-arm64.dmg') {
  const name = `Aster-Mail-${number}-${target}`;
  return { tag_name: `v${number}`, draft: false, prerelease: false, body: 'Release notes', assets: [{ name, state: 'uploaded', size: payload.length, digest: `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`, browser_download_url: `https://github.com/darxfame/aster-mail/releases/download/v${number}/${name}` }] };
}
async function fixture(t, fetch, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aster-updates-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const opened = [], changes = [];
  const updater = new Updates({ directory, installed: '0.1.8', platform: 'darwin', arch: 'arm64', fetch: fetch || (async url => url === apiURL ? new Response(JSON.stringify(release())) : new Response(payload)), changed: value => changes.push(value), open: async file => { opened.push(file); return ''; }, retryDelays: [0, 0], manifestKeys: null, ...options });
  await updater.initialize();
  return { updater, directory, opened, changes };
}
test('stable numeric versions never downgrade or accept prereleases', () => {
  assert.equal(newer('0.1.10', '0.1.9'), true);
  assert.equal(newer('1.0.0', '0.99.99'), true);
  assert.equal(newer('0.1.8', '0.1.8'), false);
  assert.equal(newer('0.1.7', '0.1.8'), false);
  for (const value of ['0.1.9-beta.1', '01.2.3', '1.2', '1.2.3/../../', '99999999999999999999.1.1']) assert.throws(() => newer(value, '0.1.8'));
  assert.equal(releaseInfo(release('0.1.8'), '0.1.9', 'darwin', 'arm64'), null);
});
test('release draft verification rejects changed bytes and checks the uploaded manifest', async t => {
  const { directory } = await fixture(t);
  const { name: manifestName, targets } = require('../desktop/update-manifest.cjs');
  const draftFile = path.join(directory, 'draft.json');
  const draft = { isDraft: true, tagName: 'v0.1.9', assets: targets.map(target => release('0.1.9', target).assets[0]) };
  const writeDraft = () => fs.writeFile(draftFile, JSON.stringify(draft));
  const verify = () => spawnSync(process.execPath, [
    path.join(__dirname, '../scripts/update-manifest.cjs'), 'verify-draft', directory, '0.1.9', draftFile,
  ], { encoding: 'utf8' });
  await Promise.all(draft.assets.map(asset => fs.writeFile(path.join(directory, asset.name), payload)));
  await writeDraft();
  assert.equal(verify().status, 0);
  const installer = path.join(directory, draft.assets[0].name);
  await fs.writeFile(installer, Buffer.alloc(payload.length));
  assert.match(verify().stderr, /Release asset mismatch/);
  await fs.writeFile(installer, payload);
  await fs.writeFile(path.join(directory, manifestName), payload);
  assert.match(verify().stderr, /Unexpected release asset count/);
  draft.assets.push({ ...draft.assets[0], name: manifestName });
  await writeDraft();
  assert.equal(verify().status, 0);
});
test('a signed release binds its version, deadline and installer bytes to a trusted key', async t => {
  const manifests = require('../desktop/update-manifest.cjs');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const otherKey = crypto.generateKeyPairSync('ed25519').publicKey;
  const githubRelease = release('0.1.9', 'windows-x64.exe');
  const metadata = { schema: 1, version: '0.1.9', expiresAt: Date.now() + 60000,
    assets: manifests.targets.map(target => ({ name: `Aster-Mail-0.1.9-${target}`, size: payload.length, sha256: githubRelease.assets[0].digest.slice(7) })) };
  function sign(value) {
    const bytes = Buffer.from(JSON.stringify(value));
    return { payload: bytes.toString('base64'), signature: crypto.sign(null, bytes, privateKey).toString('base64') };
  }
  const proof = sign(metadata);
  let envelope = proof;
  let installer = Buffer.from(payload).fill(0);
  const { updater, opened } = await fixture(t, async url => new Response(url === apiURL ? JSON.stringify(githubRelease) :
    url.endsWith(manifests.name) ? JSON.stringify(envelope) : installer), {
    platform: 'win32', arch: 'x64', manifestKeys: [otherKey, publicKey],
  });
  envelope = { ...proof, payload: sign({ ...metadata, expiresAt: metadata.expiresAt + 1 }).payload };
  assert.match((await updater.check()).error, /подпись/);
  envelope = sign({ ...metadata, expiresAt: Date.now() - 1 });
  assert.match((await updater.check()).error, /истёк/);
  envelope = sign({ ...metadata, version: '0.1.7', assets: metadata.assets.map(asset => ({ ...asset, name: asset.name.replace('0.1.9', '0.1.7') })) });
  assert.match((await updater.check()).error, /не совпадает/);
  envelope = proof;
  assert.equal((await updater.check()).status, 'available');
  assert.match((await updater.download()).error, /SHA-256/);
  assert.equal(opened.length, 0);
  installer = payload;
  assert.equal((await updater.download()).status, 'ready');
  await updater.openInstaller();
  assert.equal(opened.length, 1);
});
test('only exact public installer names, repository, stable version and digest accepted', () => {
  assert.equal(releaseInfo(release(), '0.1.8', 'darwin', 'arm64').version, '0.1.9');
  assert.match(releaseInfo(release('0.1.9', 'windows-x64.exe'), '0.1.8', 'win32', 'x64').name, /windows-x64.exe$/);
  for (const mutate of [r => r.draft = true, r => r.prerelease = true, r => r.assets[0].size = 600 * 1024 * 1024, r => r.assets[0].size = 0, r => delete r.assets[0].digest, r => r.assets[0].digest = 'sha256:bad', r => r.assets[0].state = 'new', r => r.assets[0].browser_download_url = r.assets[0].browser_download_url.replace('darxfame', 'other'), r => r.assets[0].name = '../evil.dmg']) {
    const value = release(); mutate(value); assert.throws(() => releaseInfo(value, '0.1.8', 'darwin', 'arm64'));
  }
  assert.throws(() => releaseInfo(release(), '0.1.8', 'darwin', 'x64'));
});
test('stable updates accept installed module previews without accepting remote prereleases or downgrades', async t => {
  const installed = '0.1.34-modules.2834318';
  assert.equal(newer('0.2.0', installed), true);
  assert.equal(newer('0.1.34', installed), true);
  assert.equal(newer('0.1.33', installed), false);
  assert.equal(newer('0.2.0', '0.2.0-rc.1'), true);
  assert.equal(newer('0.2.0', '0.2.0'), false);
  for (const value of ['0.1.34-modules.02834318', '0.1.34-', '0.1.34-modules..1', '0.1.34-modules/1']) assert.throws(() => newer('0.2.0', value));
  assert.throws(() => releaseInfo(release('0.2.0-rc.1'), installed, 'darwin', 'arm64'));
  const { updater } = await fixture(t, async () => new Response(JSON.stringify(release('0.2.0'))), { installed });
  await updater.check();
  assert.equal(updater.state.status, 'available');
  assert.equal(updater.state.available.version, '0.2.0');
  assert.equal(updater.state.error, '');
  assert.ok(updater.state.lastChecked);
});
test('downloads use isolated credential-free requests and reject unsafe redirects', async () => {
  for (const url of ['http://github.com/a', 'https://github.com.evil.test/', 'https://user:secret@github.com/', 'file:///tmp/file', 'https://github.com:444/']) assert.equal(allowedURL(url), false);
  const calls = [];
  await request(async (url, options) => { calls.push({ url, options }); return calls.length === 1 ? new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/file' } }) : new Response(payload); }, 'https://github.com/file');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.credentials, 'omit');
  assert.equal(calls[1].options.redirect, 'manual');
  assert.equal(calls[1].options.headers.Authorization, undefined);
  await assert.rejects(request(async () => new Response(null, { status: 302, headers: { location: 'http://github.com/file' } }), 'https://github.com/file'), /адрес/);
  await assert.rejects(request(async () => new Response(null, { status: 302, headers: { location: 'https://evil.test/' } }), 'https://github.com/file'), /адрес/);
});
test('check, stream, verify and explicitly open installer; persist preference', async t => {
  const { updater, directory, opened, changes } = await fixture(t);
  await updater.check(); assert.equal(updater.state.status, 'available');
  await updater.download(); assert.equal(updater.state.status, 'ready'); assert.equal(opened.length, 0);
  assert.deepEqual(await fs.readFile(path.join(directory, updater.state.available.name)), payload);
  assert.equal(changes.some(value => value.status === 'downloading'), true);
  await updater.check(); assert.equal(updater.state.status, 'ready');
  const openedState = await updater.openInstaller(); assert.equal(opened.length, 1);
  assert.equal(openedState.installing, false);
  await updater.preferences(false);
  const restored = new Updates({ directory, installed: '0.1.8' }); await restored.initialize(); assert.equal(restored.state.autoCheck, false);
  await assert.rejects(updater.preferences('false'));
});
test('macOS prefers a strictly validated restart ZIP and keeps legacy DMG and Windows installers', async t => {
  const zip = release('0.1.9', 'mac-arm64.zip');
  zip.assets.push(...release().assets);
  assert.equal(releaseInfo(zip, '0.1.8', 'darwin', 'arm64').restart, true);
  assert.match(releaseInfo(zip, '0.1.8', 'darwin', 'arm64').name, /\.zip$/);
  assert.equal(releaseInfo(release(), '0.1.8', 'darwin', 'arm64').restart, undefined);
  assert.equal(releaseInfo(release('0.1.9', 'windows-x64.exe'), '0.1.8', 'win32', 'x64').restart, true);
  const invalid = structuredClone(zip); delete invalid.assets[0].digest;
  assert.throws(() => releaseInfo(invalid, '0.1.8', 'darwin', 'arm64'), /SHA-256/);
  const { updater, opened } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(zip)) : new Response(payload), {
    open: async (_file, _signal, asset, handle) => {
      assert.equal(asset.restart, true);
      const chunks = [];
      for await (const chunk of handle.createReadStream({ start: 0, autoClose: false })) chunks.push(chunk);
      assert.deepEqual(Buffer.concat(chunks), payload);
      updater.publish({ staged: true });
      return '';
    },
  });
  await updater.check(); await updater.download(); await updater.openInstaller();
  assert.equal(updater.state.staged, true); assert.equal(updater.state.installing, false);
  updater.fetch = () => assert.fail('A staged native update must not be replaced by a different release');
  await updater.check(); await updater.download();
  assert.deepEqual(opened, []);
});
test('tampered cached installer cannot be launched', async t => {
  const { updater, directory, opened } = await fixture(t); await updater.check(); await updater.download();
  await fs.writeFile(path.join(directory, updater.state.available.name), Buffer.alloc(payload.length));
  await assert.rejects(updater.openInstaller(), /изменён/); assert.equal(opened.length, 0);
});
test('invalid size, corrupt data and non-network failures discard partial data; retry works', async t => {
  for (const response of [() => new Response(Buffer.alloc(payload.length)), () => new Response(Buffer.alloc(payload.length + 1)), () => new Response(payload, { headers: { 'content-length': '999' } }), () => { throw new Error('offline'); }]) {
    const { updater, directory, opened } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : response());
    await updater.check(); await updater.download();
    assert.equal(updater.state.status, 'available'); assert.ok(updater.state.error); assert.deepEqual(await fs.readdir(directory), ['release-notes.json']); assert.equal(opened.length, 0);
    updater.fetch = async () => new Response(payload); await updater.download(); assert.equal(updater.state.status, 'ready');
  }
});
test('failed checks preserve known available update and suppress concurrent checks', async t => {
  const { updater } = await fixture(t); await updater.check();
  updater.fetch = async () => { throw new Error('offline'); };
  await updater.check(); assert.equal(updater.state.available.version, '0.1.9'); assert.equal(updater.state.error, 'offline');
  updater.busy = true; const snapshot = await updater.check(); assert.equal(snapshot.status, 'available');
});
test('multi-chunk streams preserve bytes and exhausted network failures pause the download', async t => {
  let chunks = [payload.subarray(0, 4), payload.subarray(4, 12), payload.subarray(12)];
  const { updater, directory } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : new Response(new ReadableStream({ pull(controller) { chunks.length ? controller.enqueue(chunks.shift()) : controller.close(); } })));
  await updater.check(); await updater.download(); assert.equal(updater.state.status, 'ready');
  assert.deepEqual(await fs.readFile(path.join(directory, updater.state.available.name)), payload);
  updater.fetch = async () => new Response(new ReadableStream({ pull(controller) { controller.error(new Error('connection reset')); } }));
  await updater.download(); assert.equal(updater.state.status, 'paused'); assert.match(updater.state.error, /connection reset/);
  assert.equal((await fs.readdir(directory)).some(name => name.endsWith('.part')), true);
});
test('a symlink cannot be opened as a verified installer', async t => {
  const { updater, directory, opened } = await fixture(t); await updater.check(); await updater.download();
  const file = path.join(directory, updater.state.available.name), other = path.join(directory, 'other');
  await fs.rename(file, other);
  try { await fs.symlink(other, file); } catch (error) { if (error.code === 'EPERM') { t.skip('Symlink creation not permitted on this Windows runner'); return; } throw error; }
  await assert.rejects(updater.openInstaller(), /изменён/); assert.equal(opened.length, 0);
});
test('automatic checks start immediately, retry network failure after a minute and keep the six-hour success interval', async t => {
  let requests = 0;
  const { updater } = await fixture(t, async () => {
    requests++;
    if (requests === 1) throw new Error('Offline');
    return new Response(JSON.stringify(release()));
  });
  const now = Date.now();
  await updater.checkAutomatically(now); assert.equal(requests, 1); assert.match(updater.state.error, /Offline/);
  await updater.checkAutomatically(now + 59999); assert.equal(requests, 1);
  await updater.checkAutomatically(now + 60000); assert.equal(requests, 2); assert.equal(updater.state.status, 'available');
  await updater.checkAutomatically(now + 120000); assert.equal(requests, 2);
  await updater.checkAutomatically(now + 6 * 60 * 60000 + 1000); assert.equal(requests, 3);
  await updater.preferences(false);
  await updater.checkAutomatically(now + 12 * 60 * 60000); assert.equal(requests, 3);
});

function interruptedResponse(bytes) {
  let first = true;
  return new Response(new ReadableStream({ pull(controller) {
    if (first) { first = false; controller.enqueue(bytes); }
    else controller.error(Object.assign(new Error('connection reset'), { code: 'ECONNRESET' }));
  } }, { highWaterMark: 0 }));
}
function remainder(offset, headers = {}) {
  return new Response(payload.subarray(offset), { status: 206, headers: { 'content-range': `bytes ${offset}-${payload.length - 1}/${payload.length}`, 'content-length': String(payload.length - offset), ...headers } });
}
test('network retry resumes verified ranges from the original URL through fresh redirects', async t => {
  const calls = [];
  let attempts = 0;
  const { updater, directory } = await fixture(t, async (url, options) => {
    if (url === apiURL) return new Response(JSON.stringify(release()));
    calls.push({ url, options });
    if (url.includes('/releases/download/')) return new Response(null, { status: 302, headers: { location: `https://release-assets.githubusercontent.com/attempt-${++attempts}` } });
    return attempts === 1 ? interruptedResponse(payload.subarray(0, 8)) : remainder(8);
  });
  await updater.check(); await updater.download();
  assert.equal(updater.state.status, 'ready');
  assert.equal(attempts, 2);
  assert.equal(calls[2].options.headers.Range, 'bytes=8-');
  assert.equal(calls[3].options.headers.Range, 'bytes=8-');
  assert.equal(calls.every(call => call.options.credentials === 'omit'), true);
  assert.deepEqual(await fs.readFile(path.join(directory, updater.state.available.name)), payload);
});
test('ignored Range restarts the file rather than appending a full response', async t => {
  let attempts = 0;
  const { updater, directory } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : ++attempts === 1 ? interruptedResponse(payload.subarray(0, 8)) : new Response(payload));
  await updater.check(); await updater.download();
  assert.equal(updater.state.status, 'ready');
  assert.deepEqual(await fs.readFile(path.join(directory, updater.state.available.name)), payload);
});
test('invalid Content-Range is fatal and is not retried', async t => {
  for (const range of ['bytes 0-23/24', 'bytes 8-12/24', 'bytes 8-23/25', 'invalid']) {
    let attempts = 0;
    const { updater, directory } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : ++attempts === 1 ? interruptedResponse(payload.subarray(0, 8)) : remainder(8, { 'content-range': range }));
    await updater.check(); await updater.download();
    assert.equal(updater.state.status, 'available');
    assert.match(updater.state.error, /диапазон/);
    assert.equal(attempts, 2);
    assert.deepEqual(await fs.readdir(directory), ['release-notes.json']);
  }
});
test('exhausted retries retain bytes for explicit resume and check preserves paused state', async t => {
  const { updater, directory } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : interruptedResponse(payload.subarray(0, 8)), { retryDelays: [] });
  await updater.check(); await updater.download();
  assert.equal(updater.state.status, 'paused'); assert.equal(updater.state.received, 8);
  await updater.check(); assert.equal(updater.state.status, 'paused');
  updater.fetch = async (url, options) => { assert.equal(options.headers.Range, 'bytes=8-'); return remainder(8); };
  await updater.download(); assert.equal(updater.state.status, 'ready');
  assert.deepEqual(await fs.readFile(path.join(directory, updater.state.available.name)), payload);
});
test('idle timeout covers stalled body and manual pause is promptly resumable', async t => {
  const { updater } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : new Response(new ReadableStream({ start(controller) { controller.enqueue(payload.subarray(0, 8)); } })), { idleTimeout: 15, retryDelays: [] });
  await updater.check(); await updater.download();
  assert.equal(updater.state.status, 'paused'); assert.equal(updater.state.received, 8);
  assert.match(updater.state.error, /Нет данных/);
  updater.idleTimeout = 10000;
  updater.fetch = async () => new Response(new ReadableStream({}), { status: 206, headers: { 'content-range': `bytes 8-${payload.length - 1}/${payload.length}` } });
  const running = updater.download();
  await new Promise(resolve => setTimeout(resolve, 10));
  await updater.pauseDownload(); await running;
  assert.equal(updater.state.status, 'paused'); assert.equal(updater.state.error, '');
  updater.fetch = async () => remainder(8);
  await updater.download(); assert.equal(updater.state.status, 'ready');
});
test('header timeout and cancelling during retry release busy state without opening installer', async t => {
  const { updater, directory, opened } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : new Promise(() => {}), { headerTimeout: 10, retryDelays: [] });
  await updater.check(); await updater.download();
  assert.equal(updater.state.status, 'paused'); assert.equal(updater.busy, false);
  updater.retryDelays = [10000];
  updater.fetch = async () => { throw new TypeError('fetch failed'); };
  const running = updater.download();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(updater.state.retryAt);
  await updater.cancelDownload(); await running;
  assert.equal(updater.state.status, 'available'); assert.equal(updater.busy, false);
  assert.deepEqual(await fs.readdir(directory), ['release-notes.json']); assert.deepEqual(opened, []);
});
test('416 only completes an already full partial file after SHA-256 verification', async t => {
  for (const corrupt of [false, true]) {
    let attempts = 0;
    const { updater } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : ++attempts === 1 ? interruptedResponse(corrupt ? Buffer.alloc(payload.length) : payload) : new Response(null, { status: 416, headers: { 'content-range': `bytes */${payload.length}` } }));
    await updater.check(); await updater.download();
    assert.equal(updater.state.status, corrupt ? 'available' : 'ready');
    if (corrupt) assert.match(updater.state.error, /SHA-256/);
  }
});
test('changed installer digest discards the old partial before a new request', async t => {
  const { updater, directory } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : interruptedResponse(payload.subarray(0, 8)), { retryDelays: [] });
  await updater.check(); await updater.download();
  const updated = Buffer.from('different installer bytes');
  updater.state.available = { ...updater.state.available, size: updated.length, sha256: crypto.createHash('sha256').update(updated).digest('hex') };
  updater.fetch = async (url, options) => { assert.equal(options.headers.Range, undefined); return new Response(updated); };
  await updater.download(); assert.equal(updater.state.status, 'ready');
  assert.deepEqual(await fs.readFile(path.join(directory, updater.state.available.name)), updated);
});
test('paused download can be discarded and symlink replacement cannot be resumed', async t => {
  const { updater, directory } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : interruptedResponse(payload.subarray(0, 8)), { retryDelays: [] });
  await updater.check(); await updater.download();
  await updater.cancelDownload();
  assert.equal(updater.state.status, 'available'); assert.deepEqual(await fs.readdir(directory), ['release-notes.json']);
  await updater.download();
  const partial = path.join(directory, `${updater.state.available.name}.part`), other = path.join(directory, 'untouched');
  await fs.writeFile(other, 'private data'); await fs.rm(partial);
  try { await fs.symlink(other, partial); } catch (error) { if (error.code === 'EPERM') { t.skip('Symlink creation unavailable'); return; } throw error; }
  updater.fetch = async () => { throw new Error('must not fetch'); };
  await updater.download(); assert.equal(updater.state.status, 'available');
  assert.equal(await fs.readFile(other, 'utf8'), 'private data');
});
test('HTTP retries are bounded and permanent HTTP or TLS errors are not retried', async t => {
  for (const failure of [503, 403, 429, 'CERT_HAS_EXPIRED']) {
    let attempts = 0;
    const { updater, opened } = await fixture(t, async url => {
      if (url === apiURL) return new Response(JSON.stringify(release()));
      attempts++;
      if (typeof failure === 'string') throw new TypeError('fetch failed', { cause: Object.assign(new Error('certificate rejected'), { code: failure }) });
      return new Response(null, { status: failure });
    });
    await updater.check(); await updater.download();
    assert.equal(attempts, failure === 503 ? 3 : 1);
    assert.equal(updater.state.status, failure === 503 ? 'paused' : 'available');
    assert.deepEqual(opened, []);
  }
});
test('a responsive stream can outlast the header deadline without a total download timeout', async t => {
  let offset = 0;
  const { updater } = await fixture(t, async url => url === apiURL ? new Response(JSON.stringify(release())) : new Response(new ReadableStream({ async pull(controller) {
    await new Promise(resolve => setTimeout(resolve, 15));
    if (offset < payload.length) { controller.enqueue(payload.subarray(offset, offset + 4)); offset += 4; }
    else controller.close();
  } }, { highWaterMark: 0 })), { headerTimeout: 30, idleTimeout: 200 });
  await updater.check(); await updater.download();
  assert.equal(updater.state.status, 'ready');
});

test('macOS explicitly activates the mounted installer volume, including an already mounted image', async () => {
  const { openInstallerFile } = require('../desktop/updates.cjs');
  const xml = `<?xml version="1.0"?><plist version="1.0"><dict><key>system-entities</key><array><dict><key>dev-entry</key><string>/dev/disk9</string></dict><dict><key>mount-point</key><string>/Volumes/Aster Mail 0.2.2-arm64</string></dict></array></dict></plist>`;
  const file = '/private/tmp/updates/Aster-Mail-0.2.2-mac-arm64.dmg', opened = [];
  const options = { platform: 'darwin', execute: async (command, args, options) => {
    assert.equal(command, '/usr/bin/hdiutil');
    assert.deepEqual(args, ['attach', '-readonly', '-nobrowse', '-noautoopen', '-plist', file]);
    assert.ok(options.timeout > 0); return { stdout: xml };
  } };
  const shell = { openPath() { assert.fail('Do not activate DiskImageMounter'); }, async openExternal(url, options) { opened.push({ url, options }); } };
  for (let i = 0; i < 2; i++) assert.equal(await openInstallerFile(file, shell, options), '');
  assert.deepEqual(opened, Array(2).fill({ url: require('node:url').pathToFileURL('/Volumes/Aster Mail 0.2.2-arm64').href, options: { activate: true } }));
  for (const stdout of ['', '<plist><dict></dict></plist>', xml.replace('/Volumes/Aster Mail 0.2.2-arm64', '/private/tmp/other'), xml.replace('/Volumes/Aster Mail 0.2.2-arm64', '/Volumes/../other')]) {
    await assert.rejects(openInstallerFile(file, shell, { ...options, execute: async () => ({ stdout }) }), /окно установщика/);
  }
  assert.equal(opened.length, 2);
  await assert.rejects(openInstallerFile(file, shell, { ...options, execute: async () => { throw new Error('Mount failed'); } }), /Mount failed/);
  await assert.rejects(openInstallerFile(file, { openExternal: async () => { throw new Error('Finder failed'); } }, options), /Finder failed/);
});

test('Windows installer launch preserves the system open result and does not mount images', async () => {
  const { openInstallerFile } = require('../desktop/updates.cjs');
  const file = 'C:\\updates\\Aster-Mail-0.2.2-windows-x64.exe';
  const shell = { async openPath(value) { assert.equal(value, file); return 'Fictional launch error'; } };
  assert.equal(await openInstallerFile(file, shell, { platform: 'win32', execute: () => assert.fail('No hdiutil on Windows') }), 'Fictional launch error');
});


test('closing the update prompt cancels a pending verified installer open without invalidating the download', async t => {
  let begin, finish, activated = false;
  const started = new Promise(resolve => { begin = resolve; });
  const { updater } = await fixture(t, undefined, { open: async (_file, signal) => { begin(); await new Promise(resolve => { finish = resolve; }); signal.throwIfAborted(); activated = true; return ''; } });
  await updater.check(); await updater.download();
  const opening = updater.openInstaller(); await started;
  updater.cancelInstall(); finish(); await assert.rejects(opening);
  assert.equal(activated, false); assert.equal(updater.state.status, 'ready'); assert.equal(updater.state.error, '');
});

test('manual update checks are throttled in the backend and resume after one minute', async t => {
  let now = Date.now(), requests = 0;
  t.mock.method(Date, 'now', () => now);
  const { updater } = await fixture(t, async () => { requests++; return new Response(JSON.stringify(release())); });
  await updater.check({ manual: true });
  assert.equal(updater.state.checkRetryAt, now + 60000);
  for (let i = 0; i < 20; i++) await updater.check({ manual: true });
  assert.equal(requests, 1);
  now += 59999; await updater.check({ manual: true }); assert.equal(requests, 1);
  now++; await updater.check({ manual: true }); assert.equal(requests, 2);
  assert.equal(updater.state.available.version, '0.1.9');
});
test('rate-limited checks honor GitHub reset and Retry-After without retrying or discarding a known release', async t => {
  let now = Date.now(), requests = 0;
  t.mock.method(Date, 'now', () => now);
  const { updater } = await fixture(t, async () => { requests++; return new Response(JSON.stringify(release())); });
  await updater.check();
  const reset = Math.ceil(now / 1000) + 3600;
  updater.fetch = async () => { requests++; return new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }); };
  await updater.check({ manual: true });
  assert.equal(updater.state.checkRetryAt, reset * 1000);
  assert.match(updater.state.error, /GitHub.*частоту запросов/);
  assert.equal(updater.state.available.version, '0.1.9');
  now += 120000;
  await updater.check({ manual: true }); await updater.checkAutomatically(now); assert.equal(requests, 2);
  now = reset * 1000;
  updater.fetch = async () => { requests++; return new Response(null, { status: 429, headers: { 'retry-after': '120', 'x-ratelimit-remaining': '40', 'x-ratelimit-reset': String(reset + 3600) } }); };
  await updater.check({ manual: true });
  assert.equal(requests, 3); assert.equal(updater.state.checkRetryAt, now + 120000);
  now += 120000;
  updater.fetch = async () => { requests++; return new Response(JSON.stringify(release())); };
  await updater.check({ manual: true });
  assert.equal(requests, 4); assert.equal(updater.state.error, '');
});
test('Retry-After supports HTTP dates and a headerless 429 uses a bounded fallback', async () => {
  const after = new Date(Date.now() + 180000).toUTCString();
  for (const [headers, until] of [[{ 'retry-after': after }, Date.parse(after)], [{}, Date.now() + 60000]]) {
    await assert.rejects(request(async () => new Response(null, { status: 429, headers }), apiURL), error => {
      assert.equal(error.retryable, false); assert.ok(error.checkRetryAt >= until); return true;
    });
  }
});

test('latest release notes are persisted with owner-only permissions and restored after updating', async t => {
  const body = `## Changes\n- Added **markdown**\n- ${'x'.repeat(14000)}`;
  const current = { ...release('0.1.8'), body };
  const { updater, directory } = await fixture(t, async () => new Response(JSON.stringify(current)));
  const result = await updater.check();
  assert.equal(result.status, 'current');
  assert.equal(result.available, null);
  assert.equal(result.latestRelease.version, '0.1.8');
  assert.equal(result.latestRelease.notes.length, 12000);
  const file = path.join(directory, 'release-notes.json');
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(stored.version, '0.1.8');
  assert.equal(stored.notes, body.slice(0, 12000));
  if (process.platform !== 'win32') assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const restored = new Updates({ directory, installed: '0.1.8' });
  await restored.initialize();
  assert.equal(restored.state.latestRelease.version, '0.1.8');
  assert.equal(restored.state.latestRelease.notes, body.slice(0, 12000));
  assert.equal(restored.state.available, null);
  await restored.checkAutomatically(Date.now());
  assert.equal(restored.state.available, null);
});

test('latest release notes are recorded for newer releases too and malformed stored files are ignored', async t => {
  const { updater, directory } = await fixture(t);
  const result = await updater.check();
  assert.equal(result.available.version, '0.1.9');
  assert.equal(result.latestRelease.version, '0.1.9');
  assert.equal(result.latestRelease.notes, 'Release notes');
  for (const bad of ['{', '[]', '{"version":"not-a-version","notes":"x"}', '{"version":"0.1.9","notes":5}', JSON.stringify({ version: '0.1.9', notes: 'x'.repeat(12001) }), JSON.stringify({ version: '0.1.9-beta.1', notes: 'x' })]) {
    await fs.writeFile(path.join(directory, 'release-notes.json'), bad);
    const restored = new Updates({ directory, installed: '0.1.9' });
    await restored.initialize();
    assert.equal(restored.state.latestRelease, null);
  }
  await fs.rm(path.join(directory, 'release-notes.json'));
  const missing = new Updates({ directory, installed: '0.1.9' });
  await missing.initialize();
  assert.equal(missing.state.latestRelease, null);
});

test('a failed notes write never fails an update check and draft or prerelease bodies are not stored', async t => {
  const { updater, directory } = await fixture(t);
  await fs.rm(path.join(directory, 'release-notes.json'), { force: true });
  await fs.rm(directory, { recursive: true, force: true });
  await fs.writeFile(directory, 'not a directory');
  t.after(() => fs.rm(directory, { force: true }));
  const result = await updater.check();
  assert.equal(result.status, 'available');
  assert.equal(result.error, '');
  assert.equal(result.latestRelease.version, '0.1.9');
  const { latestReleaseInfo } = require('../desktop/updates.cjs');
  assert.equal(latestReleaseInfo({ ...release('0.1.9'), draft: true }), null);
  assert.equal(latestReleaseInfo({ ...release('0.1.9'), prerelease: true }), null);
  assert.equal(latestReleaseInfo({ tag_name: 'vbad', body: 'notes' }), null);
});

const tr = require('../src/i18n.js').text;
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { constants } = require('node:fs');
const manifests = require('./update-manifest.cjs');
const repository = 'darxfame/aster-mail';
const apiURL = `https://api.github.com/repos/${repository}/releases/latest`;
const maxSize = manifests.maxInstallerSize;
function version(value, allowPrerelease = false) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(value);
  if (!match || match[4] && (!allowPrerelease || match[4].split('.').some(part => /^0\d+$/.test(part)))) throw new Error(tr('Некорректная версия релиза'));
  const parts = match.slice(1, 4).map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error(tr('Некорректная версия релиза'));
  return parts;
}
function newer(candidate, installed) {
  const a = version(candidate), b = version(installed, true);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return installed.includes('-');
}
function releaseInfo(release, installed, platform, arch) {
  if (release.draft || release.prerelease) throw new Error(tr('Доступен только стабильный опубликованный релиз'));
  const number = String(release.tag_name || '').replace(/^v/, '');
  if (!newer(number, installed)) return null;
  const zip = platform === 'darwin' && arch === 'arm64' && release.assets?.some(asset => asset.name === `Aster-Mail-${number}-mac-arm64.zip`);
  const target = platform === 'darwin' && arch === 'arm64' ? `mac-arm64.${zip ? 'zip' : 'dmg'}` : platform === 'win32' && arch === 'x64' ? 'windows-x64.exe' : null;
  if (!target) throw new Error(tr('Для этой платформы пока нет установщика'));
  const name = `Aster-Mail-${number}-${target}`;
  const url = `https://github.com/${repository}/releases/download/v${number}/${name}`;
  const asset = release.assets?.find(asset => asset.name === name && asset.state === 'uploaded');
  if (!asset || asset.browser_download_url !== url || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maxSize || !/^sha256:[a-f0-9]{64}$/.test(asset.digest || '')) throw new Error(tr('У релиза нет подходящего установщика с SHA-256'));
  return { version: number, name, url, size: asset.size, sha256: asset.digest.slice(7), notes: String(release.body || '').slice(0, 12000), ...(zip || platform === 'win32' ? { restart: true } : {}) };
}
function latestReleaseInfo(release) {
  if (!release || release.draft || release.prerelease) return null;
  const number = String(release.tag_name || '').replace(/^v/, '');
  try { version(number); } catch { return null; }
  return { version: number, notes: String(release.body || '').slice(0, 12000) };
}
function storedRelease(value) {
  if (!value || typeof value !== 'object' || typeof value.version !== 'string' || typeof value.notes !== 'string' || value.notes.length > 12000) return null;
  try { version(value.version); } catch { return null; }
  return { version: value.version, notes: value.notes };
}
function allowedURL(value) {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && ['api.github.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com'].includes(url.hostname);
}
async function request(fetch, url, signal, headers = {}) {
  for (let i = 0; i < 6; i++) {
    if (!allowedURL(url)) throw new Error(tr('Недопустимый адрес загрузки'));
    const response = await fetch(url, { redirect: 'manual', credentials: 'omit', signal, headers: { Accept: url === apiURL ? 'application/vnd.github+json' : 'application/octet-stream', 'User-Agent': 'Aster-Mail', ...headers } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error(tr('Некорректное перенаправление GitHub'));
      url = new URL(location, url).href; continue;
    }
    if (!response.ok && !(response.status === 416 && headers.Range)) {
      const retryAfter = response.headers.get('retry-after');
      const limited = response.status === 429 || response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || retryAfter !== null);
      if (limited) {
        const now = Date.now();
        const retryAt = retryAfter !== null && /^\d+$/.test(retryAfter) ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter || '');
        const resetAt = response.headers.get('x-ratelimit-remaining') === '0' ? Number(response.headers.get('x-ratelimit-reset')) * 1000 : 0;
        await response.body?.cancel();
        throw Object.assign(new Error(tr('GitHub временно ограничил частоту запросов. Повторите проверку позже.')), {
          retryable: false, checkRetryAt: Math.max(now + 60000, Number.isFinite(retryAt) ? retryAt : 0, Number.isFinite(resetAt) ? resetAt : 0),
        });
      }
      await response.body?.cancel();
      throw Object.assign(new Error(`GitHub: HTTP ${response.status}`), { retryable: [408, 500, 502, 503, 504].includes(response.status) });
    }
    return response;
  }
  throw new Error(tr('Слишком много перенаправлений GitHub'));
}
async function openInstallerFile(file, shell, { platform = process.platform, signal, execute = require('node:util').promisify(require('node:child_process').execFile) } = {}) {
  signal?.throwIfAborted();
  if (platform !== 'darwin') return shell.openPath(file);
  // Open the mounted volume itself: DiskImageMounter can leave Finder behind Aster.
  const { stdout } = await execute('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-noautoopen', '-plist', file], { timeout: 60000, maxBuffer: 1024 * 1024, signal });
  signal?.throwIfAborted();
  const document = new (require('fast-xml-parser').XMLParser)({ preserveOrder: true, parseTagValue: false }).parse(stdout);
  const findVolume = nodes => {
    if (!Array.isArray(nodes)) return null;
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].key?.[0]?.['#text'] === 'mount-point') return nodes[i + 1]?.string?.[0]?.['#text'] || null;
      for (const value of Object.values(nodes[i])) { const volume = findVolume(value); if (volume) return volume; }
    }
    return null;
  };
  const volume = findVolume(document);
  if (typeof volume !== 'string' || !volume.startsWith('/Volumes/') || path.dirname(volume) !== '/Volumes') throw new Error(tr('Не удалось открыть окно установщика'));
  signal?.throwIfAborted();
  await shell.openExternal(require('node:url').pathToFileURL(volume).href, { activate: true });
  return '';
}
// Race the operation too: an injected or stalled transport need not honour abort.
function abortable(operation, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(operation).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}
function retryableNetwork(error) {
  if (error.retryable !== undefined) return error.retryable;
  const code = error.code || error.cause?.code;
  if (code) return /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ENOTFOUND|EAI_AGAIN|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT)$/.test(code);
  return error instanceof TypeError && /fetch failed/i.test(error.message);
}
class Updates {
  constructor({ directory, installed, platform = process.platform, arch = process.arch, fetch, changed = () => {}, open, headerTimeout = 60000, idleTimeout = 120000, retryDelays = [1000, 3000], manifestKeys = manifests.trustedKeys }) {
    Object.assign(this, { directory, installed, platform, arch, fetch, changed, open, headerTimeout, idleTimeout, retryDelays, manifestKeys });
    this.state = { installed, status: 'idle', autoCheck: true, lastChecked: null, available: null, latestRelease: null, progress: 0, received: 0, speed: 0, retryAt: null, error: '' };
    this.busy = false;
  }
  snapshot() { return structuredClone(this.state); }
  publish(values) { Object.assign(this.state, values); this.changed(this.snapshot()); return this.snapshot(); }
  async initialize() {
    try { const saved = JSON.parse(await fs.readFile(path.join(this.directory, 'preferences.json'), 'utf8')); this.state.autoCheck = saved.autoCheck !== false; } catch { /* Default on first launch. */ }
    try {
      const raw = await fs.readFile(path.join(this.directory, 'release-notes.json'), 'utf8');
      if (Buffer.byteLength(raw) <= 16384) this.state.latestRelease = storedRelease(JSON.parse(raw));
    } catch { /* Missing or malformed release notes are ignored. */ }
  }
  async preferences(autoCheck) {
    if (typeof autoCheck !== 'boolean') throw new Error(tr('Некорректная настройка обновлений'));
    await fs.mkdir(this.directory, { recursive: true });
    await fs.writeFile(path.join(this.directory, 'preferences.json'), JSON.stringify({ autoCheck }), { mode: 0o600 });
    return this.publish({ autoCheck });
  }
  async checkAutomatically(now = Date.now()) {
    if (!this.state.autoCheck || this.busy) return this.snapshot();
    if (this.lastAutomaticAttempt !== undefined && now - this.lastAutomaticAttempt < 60000) return this.snapshot();
    const checked = Date.parse(this.state.lastChecked);
    if (!this.state.error && Number.isFinite(checked) && now - checked < 6 * 60 * 60000) return this.snapshot();
    this.lastAutomaticAttempt = now;
    return this.check();
  }
  async check({ manual = false } = {}) {
    if (this.busy || this.state.staged || this.state.checkRetryAt > Date.now()) return this.snapshot();
    this.busy = true;
    const previous = this.state.status;
    this.publish({ status: 'checking', error: '', checkRetryAt: manual ? Date.now() + 60000 : null });
    try {
      const signal = AbortSignal.timeout(30000);
      const response = await request(this.fetch, apiURL, signal);
      const chunks = []; let size = 0;
      for await (const chunk of response.body) { size += chunk.length; if (size > 1024 * 1024) throw new Error(tr('Слишком большой ответ GitHub')); chunks.push(Buffer.from(chunk)); }
      const release = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const available = releaseInfo(release, this.installed, this.platform, this.arch);
      if (available && this.manifestKeys) {
        const signed = await request(this.fetch, new URL(manifests.name, available.url).href, signal);
        const envelope = []; let length = 0;
        for await (const chunk of signed.body) {
          length += chunk.length;
          if (length > manifests.maxManifestSize) throw new Error(tr('Не удалось проверить подпись манифеста обновления'));
          envelope.push(Buffer.from(chunk));
        }
        const manifest = manifests.verify(Buffer.concat(envelope), this.manifestKeys);
        const asset = manifest.assets.find(asset => asset.name === available.name);
        if (manifest.version !== available.version || !newer(manifest.version, this.installed) ||
            asset?.size !== available.size || asset.sha256 !== available.sha256) throw new Error(tr('Установщик не совпадает с подписанным манифестом'));
        available.expiresAt = manifest.expiresAt;
      }
      const latestRelease = latestReleaseInfo(release) || this.state.latestRelease;
      if (latestRelease && (latestRelease.version !== this.state.latestRelease?.version || latestRelease.notes !== this.state.latestRelease?.notes)) {
        await fs.mkdir(this.directory, { recursive: true })
          .then(() => fs.writeFile(path.join(this.directory, 'release-notes.json'), JSON.stringify(latestRelease), { mode: 0o600 }))
          .catch(() => { /* Release notes are a best-effort cache. */ });
      }
      const same = this.state.available?.sha256 === available?.sha256 && this.state.available?.name === available?.name && this.state.available?.size === available?.size;
      const ready = previous === 'ready' && same;
      return this.publish({ available, latestRelease, status: ready ? 'ready' : previous === 'paused' && same ? 'paused' : available ? 'available' : 'current', lastChecked: new Date().toISOString(), progress: ready ? 100 : same ? this.state.progress : 0, received: same ? this.state.received : 0, speed: 0, retryAt: null });
    } catch (error) { return this.publish({ status: previous, error: error.message, checkRetryAt: Math.max(this.state.checkRetryAt || 0, error.checkRetryAt || 0) || null }); }
    finally { this.busy = false; }
  }
  async pauseDownload() {
    if (this.downloadController) {
      this.downloadController.abort(Object.assign(new Error(tr('Загрузка приостановлена')), { paused: true }));
      await this.downloadFinished;
    }
    return this.snapshot();
  }
  async cancelDownload() {
    if (this.downloadController) {
      this.downloadController.abort(Object.assign(new Error(tr('Загрузка отменена')), { cancelled: true }));
      await this.downloadFinished;
      return this.snapshot();
    }
    if (this.busy) return this.snapshot();
    if (this.partialAsset) await fs.rm(path.join(this.directory, `${this.partialAsset.name}.part`), { force: true });
    this.partialAsset = null;
    if (this.state.status === 'paused') this.publish({ status: 'available', progress: 0, received: 0, speed: 0, retryAt: null, error: '' });
    return this.snapshot();
  }
  async download() {
    if (this.busy || this.state.staged) return this.snapshot();
    const asset = this.state.available;
    if (!asset) throw new Error(tr('Сначала проверьте обновления'));
    manifests.assertFresh(asset.expiresAt);
    this.busy = true;
    const partial = path.join(this.directory, `${asset.name}.part`), final = path.join(this.directory, asset.name);
    const controller = new AbortController();
    this.downloadController = controller;
    let finished;
    this.downloadFinished = new Promise(resolve => { finished = resolve; });
    let handle, received = 0;
    try {
      await fs.mkdir(this.directory, { recursive: true });
      const same = this.partialAsset?.name === asset.name && this.partialAsset?.sha256 === asset.sha256 && this.partialAsset?.size === asset.size;
      if (same) {
        const stat = await fs.lstat(partial);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > asset.size) throw new Error(tr('Некорректный частичный файл обновления'));
        handle = await fs.open(partial, constants.O_RDWR | (constants.O_NOFOLLOW || 0));
        const opened = await handle.stat();
        if (opened.ino !== stat.ino || opened.dev !== stat.dev) throw new Error(tr('Некорректный частичный файл обновления'));
        received = opened.size;
      } else {
        if (this.partialAsset) await fs.rm(path.join(this.directory, `${this.partialAsset.name}.part`), { force: true });
        await fs.rm(partial, { force: true });
        handle = await fs.open(partial, 'wx+', 0o600);
      }
      this.partialAsset = { ...asset };
      this.publish({ status: 'downloading', received, progress: Math.floor(received * 100 / asset.size), speed: 0, retryAt: null, error: '' });
      for (let attempt = 0; ; attempt++) {
        const connection = new AbortController();
        const signal = AbortSignal.any([controller.signal, connection.signal]);
        let timer, reader;
        const arm = delay => {
          clearTimeout(timer);
          timer = setTimeout(() => connection.abort(Object.assign(new Error(tr('Нет данных от сервера обновлений')), { retryable: true })), delay);
        };
        try {
          arm(this.headerTimeout);
          const response = await abortable(request(this.fetch, asset.url, signal, received ? { Range: `bytes=${received}-` } : {}), signal);
          clearTimeout(timer);
          reader = response.body?.getReader();
          const declared = response.headers.get('content-length');
          if (response.status === 416) {
            if (received !== asset.size || response.headers.get('content-range') !== `bytes */${asset.size}`) throw new Error(tr('Некорректный диапазон установщика'));
            break;
          }
          if (response.status === 206) {
            const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') || '');
            if (!range || Number(range[1]) !== received || Number(range[2]) !== asset.size - 1 || Number(range[3]) !== asset.size) throw new Error(tr('Некорректный диапазон установщика'));
          } else if (response.status === 200) {
            received = 0; await handle.truncate(0);
            this.publish({ received: 0, progress: 0 });
          } else throw new Error(tr('Некорректный ответ сервера обновлений'));
          if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) !== asset.size - received)) throw new Error(tr('Размер установщика не совпадает'));
          if (!reader) throw new Error(tr('Некорректный ответ сервера обновлений'));
          let measured = received, measuredAt = Date.now();
          while (true) {
            arm(this.idleTimeout);
            let item;
            try { item = await abortable(reader.read(), signal); }
            catch (error) { throw Object.assign(error, { retryable: !controller.signal.aborted }); }
            clearTimeout(timer);
            controller.signal.throwIfAborted();
            if (item.done) break;
            if (!item.value.length) continue;
            if (received + item.value.length > asset.size) throw new Error(tr('Размер установщика превышен'));
            // Explicit positions keep resumed writes independent of the handle cursor.
            let written = 0;
            while (written < item.value.length) {
              const result = await handle.write(item.value, written, item.value.length - written, received + written);
              if (!result.bytesWritten) throw new Error(tr('Не удалось записать установщик'));
              written += result.bytesWritten;
            }
            received += written;
            const now = Date.now(), progress = Math.floor(received * 100 / asset.size);
            if (now - measuredAt >= 500 || progress !== this.state.progress) {
              this.publish({ received, progress, speed: Math.round((received - measured) * 1000 / Math.max(1, now - measuredAt)), retryAt: null });
              measured = received; measuredAt = now;
            }
          }
          if (received !== asset.size) throw Object.assign(new Error(tr('Загрузка установщика прервалась')), { retryable: true });
          break;
        } catch (error) {
          const failure = controller.signal.aborted ? controller.signal.reason : connection.signal.aborted ? connection.signal.reason : error;
          if (failure.paused || failure.cancelled || !retryableNetwork(failure) || attempt >= this.retryDelays.length) throw failure;
          const delay = this.retryDelays[attempt];
          this.publish({ retryAt: Date.now() + delay, speed: 0 });
          let retryTimer;
          try { await abortable(new Promise(resolve => { retryTimer = setTimeout(resolve, delay); }), controller.signal); }
          finally { clearTimeout(retryTimer); }
        } finally {
          clearTimeout(timer);
          // Do not wait for a broken transport to acknowledge cancellation.
          if (reader) void reader.cancel().catch(() => {});
          connection.abort();
        }
      }
      controller.signal.throwIfAborted();
      const hash = crypto.createHash('sha256');
      for await (const chunk of handle.createReadStream({ start: 0, autoClose: false })) { controller.signal.throwIfAborted(); hash.update(chunk); }
      if (hash.digest('hex') !== asset.sha256) throw new Error(tr('Проверка SHA-256 установщика не пройдена'));
      await handle.close(); handle = null;
      controller.signal.throwIfAborted();
      await fs.rename(partial, final);
      this.partialAsset = null;
      // Only old installers in this dedicated cache may be removed.
      for (const name of await fs.readdir(this.directory)) if (name !== asset.name && /^Aster-Mail-\d+\.\d+\.\d+-(mac-arm64\.(?:dmg|zip)|windows-x64\.exe)(\.part)?$/.test(name)) await fs.rm(path.join(this.directory, name), { force: true });
      return this.publish({ status: 'ready', progress: 100, received: asset.size, speed: 0, retryAt: null });
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      const preserve = this.partialAsset && (error.paused || retryableNetwork(error)) && !error.cancelled;
      if (!preserve) { await fs.rm(partial, { force: true }).catch(() => {}); this.partialAsset = null; }
      return this.publish({ status: preserve ? 'paused' : 'available', progress: preserve ? Math.floor(received * 100 / asset.size) : 0, received: preserve ? received : 0, speed: 0, retryAt: null, error: error.paused || error.cancelled ? '' : error.message });
    } finally { this.downloadController = null; this.busy = false; finished(); }
  }
  cancelInstall() { this.openController?.abort(); return this.snapshot(); }
  async openInstaller() {
    if (this.busy || this.state.status !== 'ready') throw new Error(tr('Установщик ещё не готов'));
    const asset = this.state.available, file = path.join(this.directory, asset.name);
    const controller = this.openController = new AbortController();
    this.busy = true;
    this.publish({ installing: true, error: '' });
    try {
      manifests.assertFresh(asset.expiresAt);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== asset.size) throw new Error(tr('Установщик изменён; скачайте его заново'));
      const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try {
        const opened = await handle.stat();
        if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== asset.size) throw new Error(tr('Установщик изменён; скачайте его заново'));
        const hash = crypto.createHash('sha256');
        for await (const chunk of handle.createReadStream({ autoClose: false })) { controller.signal.throwIfAborted(); hash.update(chunk); }
        if (hash.digest('hex') !== asset.sha256) throw new Error(tr('Установщик изменён; скачайте его заново'));
        manifests.assertFresh(asset.expiresAt);
        controller.signal.throwIfAborted();
        const error = await this.open(file, controller.signal, asset, handle);
        if (error) throw new Error(error);
      } finally { await handle.close(); }
    } catch (error) { if (!controller.signal.aborted) this.publish({ status: this.state.staged ? 'ready' : 'available', error: error.message }); throw error; }
    finally { this.openController = null; this.busy = false; this.publish({ installing: false }); }
    return this.snapshot();
  }
}
module.exports = { Updates, newer, releaseInfo, latestReleaseInfo, allowedURL, request, apiURL, openInstallerFile };

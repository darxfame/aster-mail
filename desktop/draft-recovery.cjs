const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { constants } = require('node:fs');
const tr = require('../src/i18n.js').text;

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const filePattern = /^compose-recovery-([0-9a-f-]{36})\.enc$/;
const temporaryPattern = /^compose-recovery-[0-9a-f-]{36}\.enc\.[0-9a-f-]{36}\.tmp$/;
const limit = 6;
const maxBytes = 30_000_000;
const maxHeader = 16384;
const corrupt = () => new Error(tr('Не удалось прочитать локальный черновик'));

function isRecoveryFile(name) { return filePattern.test(name) || temporaryPattern.test(name); }

async function readBytes(handle, length, position) {
  const buffer = Buffer.alloc(length);
  for (let offset = 0; offset < length;) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset);
    if (!bytesRead) throw corrupt();
    offset += bytesRead;
  }
  return buffer;
}

class DraftRecovery {
  constructor(store) { this.store = store; }

  file(id) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw corrupt();
    return path.join(this.store.directory, `compose-recovery-${id}.enc`);
  }

  async inspect(id, guard, full = false) {
    guard();
    const handle = await fs.open(this.file(id), constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const { size } = await handle.stat();
      if (size < 33 || size > maxBytes + maxHeader + 32) throw corrupt();
      const sizeBytes = await readBytes(handle, 4, 0);
      const headerSize = sizeBytes.readUInt32BE();
      if (!headerSize || headerSize > maxHeader || headerSize + 32 >= size) throw corrupt();
      const header = await readBytes(handle, headerSize, 4);
      const meta = JSON.parse(await this.store.encryption.decryptString(header)); guard();
      if (meta.id !== id || meta.version !== 1 || typeof meta.owner !== 'string') throw corrupt();
      if (!full || meta.owner !== this.store.owner) return meta;
      const payload = await readBytes(handle, size - headerSize - 4, 4 + headerSize);
      guard();
      const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(meta.key, 'base64'), payload.subarray(0, 12));
      decipher.setAAD(header);
      decipher.setAuthTag(payload.subarray(12, 28));
      return { meta, snapshot: JSON.parse(Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8')) };
    } finally { await handle.close(); }
  }

  async entries(guard) {
    guard();
    const names = await fs.readdir(this.store.directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const result = [];
    for (const name of names) {
      guard();
      if (temporaryPattern.test(name)) { await fs.rm(path.join(this.store.directory, name), { force: true }); continue; }
      const id = filePattern.exec(name)?.[1];
      if (!id || !idPattern.test(id)) continue;
      const meta = await this.inspect(id, guard).catch(() => {
        guard();
        return { id, unavailable: true };
      });
      if (!meta.unavailable && meta.owner !== this.store.owner) { await fs.rm(this.file(id), { force: true }); continue; }
      result.push(meta);
    }
    guard();
    return result;
  }

  list(guard) {
    return this.store.run(async () => {
      guard(); await this.store.requireEncryption(); guard();
      const entries = await this.entries(guard);
      return entries.map(({ id, updatedAt, subject, unavailable }) => ({ id, updatedAt, subject, unavailable }))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    });
  }

  read(id, guard) {
    return this.store.run(async () => {
      guard(); await this.store.requireEncryption(); guard();
      const value = await this.inspect(id, guard, true);
      if (!value.snapshot) throw corrupt();
      return value.snapshot;
    });
  }

  save(id, snapshot, guard) {
    return this.store.run(async () => {
      guard();
      const target = this.file(id), owner = this.store.owner;
      if (!owner || !['new', 'reply', 'reply-all', 'forward', 'draft'].includes(snapshot?.mode) ||
          snapshot.data?.recoveryId !== id || typeof snapshot.body?.bodyHtml !== 'string' ||
          !Array.isArray(snapshot.files) || !Array.isArray(snapshot.inlineImages)) throw corrupt();
      const plaintext = Buffer.from(JSON.stringify(snapshot));
      if (plaintext.length > maxBytes) throw new Error(tr('Локальный черновик превышает лимит автосохранения'));
      await this.store.requireEncryption(); guard();
      const entries = await this.entries(guard);
      if (entries.length >= limit && !entries.some(entry => entry.id === id)) throw new Error(tr('Можно хранить до шести локальных черновиков'));
      const key = crypto.randomBytes(32), nonce = crypto.randomBytes(12);
      const updatedAt = Date.now();
      const header = await this.store.encryption.encryptString(JSON.stringify({
        version: 1, id, owner, updatedAt, subject: String(snapshot.fields?.subject || '').slice(0, 300), key: key.toString('base64'),
      }));
      guard();
      if (header.length > maxHeader) throw corrupt();
      const sizeBytes = Buffer.alloc(4); sizeBytes.writeUInt32BE(header.length);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce).setAAD(header);
      const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const temp = `${target}.${crypto.randomUUID()}.tmp`;
      await fs.mkdir(this.store.directory, { recursive: true, mode: 0o700 });
      guard();
      try {
        await fs.writeFile(temp, Buffer.concat([sizeBytes, header, nonce, cipher.getAuthTag(), encrypted]), { mode: 0o600, flag: 'wx' });
        guard(); await fs.rename(temp, target);
        return updatedAt;
      } finally { await fs.rm(temp, { force: true }); }
    });
  }

  remove(id, guard) {
    return this.store.run(async () => {
      guard(); await fs.rm(this.file(id), { force: true });
    });
  }
}

module.exports = { DraftRecovery, isRecoveryFile };

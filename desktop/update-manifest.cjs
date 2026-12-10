const crypto = require('node:crypto');
const tr = require('../src/i18n.js').text;

const name = 'aster-update-manifest.json';
const maxManifestSize = 16384;
const maxInstallerSize = 500 * 1024 * 1024;
const targets = ['mac-arm64.dmg', 'mac-arm64.zip', 'windows-x64.exe'];
const trustedKeys = Object.freeze(require('./update-public-keys.json'));

function assertReleaseKeys() {
  const keys = trustedKeys.map(pem => {
    if (typeof pem !== 'string' || !pem.startsWith('-----BEGIN PUBLIC KEY-----\n')) throw new Error('Expected only public keys');
    const key = crypto.createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected Ed25519 public keys');
    return key.export({ type: 'spki', format: 'der' }).toString('base64');
  });
  if (new Set(keys).size < 2) throw new Error('Release requires at least two distinct Ed25519 public keys');
}

function assertFresh(expiresAt, now = Date.now()) {
  if (expiresAt <= now) throw new Error(tr('Срок действия манифеста обновления истёк'));
}

function verify(envelope, keys = trustedKeys, now = Date.now()) {
  const invalid = () => new Error(tr('Не удалось проверить подпись манифеста обновления'));
  let manifest;
  try {
    if (Buffer.byteLength(envelope) > maxManifestSize) throw invalid();
    const { payload, signature } = JSON.parse(envelope);
    if (typeof payload !== 'string' || typeof signature !== 'string') throw invalid();
    const bytes = Buffer.from(payload, 'base64');
    const proof = Buffer.from(signature, 'base64');
    if (proof.length !== 64 || !keys.some(key => crypto.verify(null, bytes, key, proof))) throw invalid();
    manifest = JSON.parse(bytes.toString('utf8'));
    if (manifest.schema !== 1 || typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
        !Number.isSafeInteger(manifest.expiresAt) || !Array.isArray(manifest.assets) || manifest.assets.length !== targets.length) throw invalid();
    for (const target of targets) {
      const asset = manifest.assets.find(asset => asset.name === `Aster-Mail-${manifest.version}-${target}`);
      if (!asset || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > maxInstallerSize ||
          typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) throw invalid();
    }
  } catch { throw invalid(); }
  assertFresh(manifest.expiresAt, now);
  return manifest;
}

module.exports = { name, targets, trustedKeys, maxManifestSize, maxInstallerSize, verify, assertFresh, assertReleaseKeys };

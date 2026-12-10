const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const manifests = require('../desktop/update-manifest.cjs');

async function installer(directory, name) {
  const file = path.join(directory, name);
  const { size } = await fs.stat(file);
  const hash = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return { name, size, sha256: hash.digest('hex') };
}

async function main([command, directory, version, inputFile]) {
  if (command === 'generate' && directory && !version) {
    await fs.mkdir(directory, { mode: 0o700 });
    const publicKeys = [];
    for (const role of ['primary', 'backup']) {
      const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });
      await fs.writeFile(path.join(directory, `update-${role}-private.pem`), privateKey, { mode: 0o600, flag: 'wx' });
      publicKeys.push(publicKey);
    }
    await fs.writeFile(path.join(directory, 'update-public-keys.json'), JSON.stringify(publicKeys, null, 2) + '\n', { flag: 'wx' });
    return;
  }
  if (command === 'check-keys' && !directory) {
    manifests.assertReleaseKeys();
    return;
  }
  if (command === 'sign' && directory && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) && inputFile) {
    const assets = await Promise.all(manifests.targets.map(target => installer(directory, `Aster-Mail-${version}-${target}`)));
    const payload = Buffer.from(JSON.stringify({ schema: 1, version, expiresAt: Date.now() + 180 * 86400000, assets }));
    const signature = crypto.sign(null, payload, await fs.readFile(inputFile));
    const envelope = JSON.stringify({ payload: payload.toString('base64'), signature: signature.toString('base64') });
    manifests.verify(envelope);
    await fs.writeFile(path.join(directory, manifests.name), envelope, { flag: 'wx' });
    return;
  }
  if (command === 'verify' && directory && !version) {
    const manifest = manifests.verify(await fs.readFile(path.join(directory, manifests.name)));
    for (const asset of manifest.assets) {
      const actual = await installer(directory, asset.name);
      if (actual.size !== asset.size || actual.sha256 !== asset.sha256) throw new Error(`Installer mismatch: ${asset.name}`);
    }
    console.log(`Verified release ${manifest.version}`);
    return;
  }
  if (command === 'verify-draft' && directory && /^\d+\.\d+\.\d+$/.test(version) && inputFile) {
    const draft = JSON.parse(await fs.readFile(inputFile, 'utf8'));
    if (draft.isDraft !== true || draft.tagName !== `v${version}`) throw new Error('Expected the matching draft release');
    const names = manifests.targets.map(target => `Aster-Mail-${version}-${target}`);
    const files = await fs.readdir(directory);
    if (files.includes(manifests.name)) names.push(manifests.name);
    if (!Array.isArray(draft.assets) || draft.assets.length !== names.length) throw new Error('Unexpected release asset count');
    for (const name of names) {
      const local = await installer(directory, name);
      const remote = draft.assets.find(asset => asset.name === name);
      if (remote?.state !== 'uploaded' || remote.size !== local.size || remote.digest !== `sha256:${local.sha256}`) throw new Error(`Release asset mismatch: ${name}`);
    }
    return;
  }
  throw new Error('Usage: update-manifest.cjs generate NEW_DIR | check-keys | sign INSTALLER_DIR VERSION PRIVATE_KEY_FILE | verify INSTALLER_DIR | verify-draft INSTALLER_DIR VERSION DRAFT_JSON');
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

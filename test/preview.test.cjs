const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}
function request(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: urlPath }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
  });
}

test('preview server serves every script, stylesheet and asset referenced by the demo page and rejects unknown files', { timeout: 20000 }, async () => {
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(match => match[1])
    .filter(value => !/^(?:https?:|data:|#)/.test(value))
    .map(value => path.posix.normalize(path.posix.join('src', value)));
  assert.ok(references.includes('src/app.js'));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'scripts/preview.cjs')], { cwd: root, env: { ...process.env, ASTER_PREVIEW_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Preview server did not start: ${stderr}`)), 8000);
      child.stdout.on('data', chunk => { if (String(chunk).includes('Aster UI preview')) { clearTimeout(timer); resolve(); } });
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Preview server exited with ${code}: ${stderr}`)); });
    });
    for (const file of references) {
      const response = await request(port, `/${file}`);
      assert.equal(response.status, 200, `${file} must be served by the preview allowlist`);
      assert.equal(response.body.equals(fs.readFileSync(path.join(root, file))), true, `${file} must match the source file`);
    }
    const missing = await request(port, '/src/not-allowed.js');
    assert.equal(missing.status, 404);
  } finally {
    child.kill();
  }
});

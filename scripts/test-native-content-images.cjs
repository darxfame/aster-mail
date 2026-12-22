// Real Electron fetches against fictional loopback responses; no production TLS changes.
const { app, session, net, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { load, imagePolicy, fetchContentImage, fetchImageResponse } = require('../desktop/content-images.cjs');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-content-images-'));
app.setPath('userData', profile);
app.on('window-all-closed', () => {});
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=', 'base64');
app.whenReady().then(async () => {
  let server, imageWindow;
  const isolated = session.fromPartition('fictional-images', { cache: false });
  try {
    const requests = []; let slowStarted;
    const slowReady = new Promise(resolve => { slowStarted = resolve; });
    server = http.createServer((request, response) => {
      requests.push(request.url);
      assert.equal(request.headers.cookie, undefined); assert.equal(request.headers.authorization, undefined); assert.equal(request.headers.referer, undefined);
      assert.match(request.headers.accept, /^image\/png,image\/jpeg/);
      if (request.url === '/redirect') { response.writeHead(302, { location: 'https://it/picture.png', 'set-cookie': 'tracking=fixture' }); response.end(); }
      else if (request.url === '/tracker') { response.writeHead(302, { location: 'https://www.google-analytics.com./g/%63ollect' }); response.end(); }
      else if (request.url === '/unsafe') { response.writeHead(302, { location: 'https://127.0.0.1/private' }); response.end(); }
      else if (request.url === '/large') { response.writeHead(200, { 'content-type': 'image/png' }); response.end(Buffer.alloc(5 * 1024 * 1024 + 1)); }
      else if (request.url === '/slow') { response.writeHead(200, { 'content-type': 'image/png' }); response.write(image.subarray(0,8)); slowStarted(); }
      else if (request.url === '/auth') { response.writeHead(401, { 'www-authenticate': 'Basic realm="fictional"' }); response.end(); }
      else if (request.url === '/avatar.png?s=64&v=123') {
        response.writeHead(200, { 'content-type': 'image/svg+xml' });
        response.end(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
          <rect width="64" height="64" fill="#50cf99"/>
          <image href="${local}/unexpected" width="64" height="64"/>
        </svg>`);
      }
      else { response.writeHead(200, { 'content-type': request.url.startsWith('/image.png?') ? 'application/octet-stream' : 'image/png' }); response.end(image); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const local = `http://127.0.0.1:${server.address().port}`;
    await isolated.cookies.set({ url: local, name: 'fictional', value: 'must-not-leave' });
    const account = session.fromPartition('fictional-account', { cache: false });
    await account.cookies.set({ url: local, name: 'account', value: 'must-not-leave' });
    const fixture = { fetch(url, options) {
      assert.ok(['it', 'cdn.example.test', 'images'].includes(new URL(url).hostname));
      // Only this fixture maps synthetic HTTPS names onto its local HTTP server.
      const target = new URL(url);
      return fetchImageResponse(local + target.pathname + target.search, options, isolated, net);
    } };
    const lifetime = new AbortController();
    for (const url of ['https://it/picture.png', 'https://cdn.example.test/redirect', 'http://it/picture.png']) {
      const loaded = await fetchContentImage(url, 'https://mail.example.test', fixture, lifetime.signal);
      assert.equal(loaded.Content, image.toString('base64'));
    }
    await assert.rejects(fetchContentImage('https://it/auth', 'https://mail.example.test', fixture, lifetime.signal), /401/);
    assert.equal(requests.length, 5);
    const origin = 'https://mail.example.test', shortImage = 'https://images/image.png?s=64&v=1787843610608';
    const blocked = imagePolicy(origin, { blockExternalImages: true });
    await assert.rejects(fetchContentImage(shortImage, origin, fixture, lifetime.signal, blocked), { code: 'IMAGE_BLOCKED' });
    assert.equal(requests.length, 5);
    for (const settings of [{}, { blockExternalImages: true, imageAllow: ['images'] }]) {
      const allowed = imagePolicy(origin, settings);
      const html = `<img src="${shortImage.replaceAll('&', '&#38;')}" data-src="https://wrong.example.test/fallback.png">`;
      const loaded = await load({ html, attachments: [] }, null, url => fetchContentImage(url, origin, fixture, lifetime.signal, allowed), origin, { allowed });
      assert.equal(loaded.images[shortImage], `data:image/png;base64,${image.toString('base64')}`);
    }
    assert.equal(requests.length, 7);
    assert.deepEqual(requests.slice(-2), ['/image.png?s=64&v=1787843610608', '/image.png?s=64&v=1787843610608']);
    assert.equal((await isolated.cookies.get({ url: local })).some(cookie => cookie.name === 'tracking'), false);
    const html = '<div style="background-color:white"><img src="http://it/picture.png" alt="Fictional HTTP image"></div>';
    const loaded = await load({ html, attachments: [] }, () => assert.fail('Not an attachment'), url => fetchContentImage(url, 'https://mail.example.test', fixture, lifetime.signal), 'https://mail.example.test');
    imageWindow = new BrowserWindow({ width: 1000, height: 700, show: false,
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 22, y: 12 } } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    await imageWindow.loadFile(path.join(__dirname, '../src/index.html'));
    const js = code => imageWindow.webContents.executeJavaScript(code);
    await js(`document.querySelector('[data-action=demo]').click();window.imageFixture=document.createElement('div');imageFixture.style.width='320px';document.querySelector('#workspace').replaceChildren(imageFixture);
      window.imageModes=[]; window.asterRichContent.render(imageFixture,${JSON.stringify(html)},{dark:true,title:'Fictional HTTP image',allowRemoteImages:false,loadImages:async allow=>{imageModes.push(allow);return allow?(${JSON.stringify(loaded)}):{blocked:true,images:{},errors:{}}},openLink(){}})`);
    assert.deepEqual(await js('imageModes'), [false]);
    for (let i = 0; i < 100; i++) {
      if (await js('Boolean(imageFixture.querySelector(".remote-image-notice button"))')) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await js('imageFixture.querySelector(".remote-image-notice button").click()');
    let decoded = false;
    for (let i = 0; i < 100; i++) {
      decoded = await imageWindow.webContents.executeJavaScript(`(()=>{const img=imageFixture.querySelector('iframe')?.contentDocument?.querySelector('img');return Boolean(img && !img.hidden && img.naturalWidth===1);})()`);
      if (decoded) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(decoded, true, 'HTTP bytes pass backend validation and decode inside the sandboxed reader');
    assert.deepEqual(await js('imageModes'), [false, true]);
    const avatar = 'https://images/avatar.png?s=64&v=123';
    const avatarHtml = `<img width="48" src="${avatar.replaceAll('&', '&amp;')}">`;
    const avatarResult = await load({ html: avatarHtml, attachments: [] }, null,
      url => fetchContentImage(url, origin, fixture, lifetime.signal), origin);
    assert.deepEqual(avatarResult.errors, {});
    assert.match(avatarResult.images[avatar], /^data:image\/png;base64,/);
    await js(`asterRichContent.render(imageFixture, ${JSON.stringify(avatarHtml)}, {dark:true,title:'Project avatar',
      loadImages:async()=> (${JSON.stringify(avatarResult)}),openLink(){}})`);
    const avatarPixels = await js(`(async () => {
      const frame = imageFixture.querySelector('iframe');
      if (!frame.contentDocument.querySelector('img')) await new Promise(resolve => frame.addEventListener('load', resolve, {once:true}));
      const img = frame.contentDocument.querySelector('img');
      const result = await new Promise(resolve => {
        const timer = setInterval(() => { if (!img.hidden) { clearInterval(timer); resolve(img); } }, 20);
        setTimeout(() => { clearInterval(timer); resolve(null); }, 2000);
      });
      if (!result) return null;
      const context = document.createElement('canvas').getContext('2d');
      context.drawImage(img, 0, 0);
      return [img.naturalWidth, img.naturalHeight, img.width, ...context.getImageData(0, 0, 1, 1).data];
    })()`);
    assert.deepEqual(avatarPixels, [64, 64, 48, 80, 207, 153, 255]);
    assert.deepEqual(requests.slice(-1), ['/avatar.png?s=64&v=123']);
    imageWindow.destroy(); imageWindow = null;
    await assert.rejects(fetchContentImage('https://it/unsafe', 'https://mail.example.test', fixture, lifetime.signal), /Неподдерживаемый адрес/);
    assert.equal(requests.length, 10);
    await assert.rejects(fetchContentImage('https://it/tracker', 'https://mail.example.test', fixture, lifetime.signal), /Неподдерживаемый адрес/);
    assert.equal(requests.length, 11);
    await assert.rejects(fetchContentImage('https://it/large', 'https://mail.example.test', fixture, lifetime.signal), /5 МБ/);
    const pending = fetchContentImage('https://it/slow', 'https://mail.example.test', fixture, lifetime.signal);
    const cancelled = assert.rejects(pending); await slowReady;
    lifetime.abort();
    await cancelled;
    await assert.rejects(fetchContentImage('https://it/picture.png', 'https://mail.example.test', fixture, lifetime.signal));
    assert.equal(requests.length, 13);
    console.log('PASS: short HTTPS hosts and sandboxed image previews, redirects, omitted cookies/auth/referrer, size limits, 401 and logout.');
  } finally {
    imageWindow?.destroy();
    await isolated.closeAllConnections();
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    // Chromium can hold its fictional temporary profile until process exit on Windows.
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(error => {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });

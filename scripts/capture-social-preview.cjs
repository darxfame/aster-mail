// Render the 1280x640 GitHub social preview from existing docs screenshots.
// Uses fictional demo screenshots only; never connects a mailbox.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'docs/social-preview.png');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-social-'));
app.setPath('userData', profile);
const read = name => 'data:image/png;base64,' + fs.readFileSync(path.join(root, name)).toString('base64');

function makeHtml() {
  const icon = read('assets/icon.png');
  const mail = read('docs/screenshots/mail-light.png');
  const calendar = read('docs/screenshots/calendar-dark.png');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1280px; height: 640px; overflow: hidden; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif; background: linear-gradient(135deg, #171628 0%, #24233a 52%, #2c2547 100%); color: #f4f1ff; position: relative; }
  .glow { position: absolute; border-radius: 50%; filter: blur(70px); opacity: .55; }
  .g1 { width: 620px; height: 620px; background: #8b6cff; left: -220px; top: -260px; }
  .g2 { width: 520px; height: 520px; background: #4fd6c8; right: -160px; bottom: -240px; }
  .wrap { position: absolute; inset: 0; padding: 52px 56px; display: flex; flex-direction: column; }
  .top { display: flex; align-items: center; gap: 18px; }
  .icon { width: 72px; height: 72px; border-radius: 18px; box-shadow: 0 14px 36px rgba(20,15,50,.35); }
  .brand { display: flex; flex-direction: column; gap: 4px; }
  .name { font-size: 42px; font-weight: 800; letter-spacing: -0.03em; }
  .tag { font-size: 19px; color: #b8b3d6; font-weight: 500; }
  .headline { margin-top: 34px; font-size: 46px; line-height: 1.08; font-weight: 800; letter-spacing: -0.035em; max-width: 520px; }
  .headline span { color: #c8b4ff; }
  .sub { margin-top: 18px; font-size: 19px; line-height: 1.4; color: #b8b3d6; max-width: 500px; }
  .pills { margin-top: 26px; display: flex; gap: 10px; flex-wrap: wrap; }
  .pill { font-size: 16px; font-weight: 600; padding: 9px 14px; border-radius: 999px; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.14); }
  .shot { position: absolute; right: -20px; top: 44px; width: 680px; border-radius: 18px; overflow: hidden; box-shadow: 0 30px 70px rgba(10,8,30,.42), 0 0 0 1px rgba(255,255,255,0.14); }
  .shot img { display: block; width: 100%; height: auto; }
  .shot2 { position: absolute; right: 300px; top: 430px; width: 240px; border-radius: 14px; overflow: hidden; box-shadow: 0 22px 50px rgba(10,8,30,.45), 0 0 0 1px rgba(255,255,255,0.14); }
  .shot2 img { display: block; width: 100%; height: auto; }
  .foot { position: absolute; left: 56px; bottom: 36px; font-size: 15px; color: #b8b3d6; letter-spacing: .02em; }
  </style></head><body>
  <div class="glow g1"></div><div class="glow g2"></div>
  <div class="wrap">
    <div class="top"><img class="icon" src="${icon}"><div class="brand"><div class="name">Aster Mail</div><div class="tag">Open-source Exchange OWA/EWS client</div></div></div>
    <div class="headline">Mail, calendar and meetings, <span>without the cloud.</span></div>
    <div class="sub">For corporate Microsoft Exchange on macOS Apple Silicon and Windows x64. Direct connection, no telemetry, local MCP access for AI agents.</div>
    <div class="pills"><div class="pill">macOS arm64</div><div class="pill">Windows x64</div><div class="pill">MIT licensed</div><div class="pill">MCP ready</div></div>
  </div>
  <div class="shot"><img src="${mail}"></div>
  <div class="shot2"><img src="${calendar}"></div>
  <div class="foot">github.com/darxfame/aster-mail</div>
  </body></html>`;
}

app.whenReady().then(async () => {
  let win;
  try {
    win = new BrowserWindow({ width: 1280, height: 640, useContentSize: true, show: false, frame: false,
      webPreferences: { offscreen: true, sandbox: true } });
    const file = path.join(profile, 'social.html');
    fs.writeFileSync(file, makeHtml());
    await win.loadFile(file);
    await new Promise(resolve => setTimeout(resolve, 700));
    fs.writeFileSync(output, (await win.webContents.capturePage()).toPNG());
    console.log('Captured docs/social-preview.png (1280x640) from fictional demo screenshots.');
  } finally {
    win?.destroy();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });

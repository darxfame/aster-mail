// Exercise actual Chromium color parsing and signature previews with fictional HTML.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'aster-signature-contrast-'));
app.setPath('userData', profile); app.on('window-all-closed', () => {});
let window;
async function waitFor(expression) {
  for (let i = 0; i < 150; i++) {
    if (await window.webContents.executeJavaScript(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`Signature did not become ready: ${expression}`);
}
app.whenReady().then(async () => {
  try {
    window = new BrowserWindow({ width: 1280, height: 850, show: true,
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 22, y: 12 } } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    const js = code => window.webContents.executeJavaScript(code);
    await window.loadFile(path.join(root, 'src/index.html'));
    if (process.platform === 'darwin') await js("document.body.classList.add('desktop','mac')");
    await js('applyLanguage("ru");document.querySelector("[data-action=demo]").click()');
    const html = '<div style="background-color:white;color:#1f1f1f"><p title="nested">С уважением, Команда Aster</p>'
      + '<p><span title="hex" style="color:#202020">Тёмный текст</span><br><font title="legacy" color="#333333">Подпись из Outlook</font></p>'
      + '<p><span title="alpha" style="color:rgba(0,0,0,.87)">Полупрозрачный чёрный</span><br><span title="hsl" style="color:hsl(0,0%,12%)">HSL</span><br><span title="named" style="color:darkslategray">Именованный цвет</span></p>'
      + '<p><b title="accent" style="color:#f5b0d0">Акцент</b><a href="https://example.test">Ссылка</a><span title="transparent" style="color:transparent">Hidden</span></p>'
      + '<p title="contrast" style="color:#969696">Fictional gray text</p></div>';
    await js(`window.fixtureSignature={html:${JSON.stringify(html)},text:'Fictional signature',images:{},errors:{}};state.theme='dark';document.body.classList.add('dark');syncSignature=true;serverSignature=fixtureSignature;settingsModal()`);
    await js('document.querySelector("#settings-tab-signature").click()');
    await waitFor('Boolean(document.querySelector("#signature-preview iframe")?.contentDocument?.querySelector("[title=hex]"))');
    for (const title of ['nested','hex','legacy','alpha','hsl','named']) {
      assert.equal(await js(`(() => {const frame=document.querySelector('#signature-preview iframe'),view=frame.contentWindow;return view.getComputedStyle(frame.contentDocument.querySelector('[title=${title}]')).color===view.getComputedStyle(frame.contentDocument.body).color;})()`), true, title + ' must inherit readable text in dark mode');
    }
    assert.equal(await js(`document.querySelector('#signature-preview iframe').contentDocument.querySelector('[title=accent]').style.color`), 'rgb(245, 176, 208)');
    assert.equal(await js(`document.querySelector('#signature-preview iframe').contentDocument.querySelector('[title=transparent]').style.color`), 'transparent');
    assert.equal(await js('fixtureSignature.html'), html, 'Display correction must not rewrite the outgoing signature');
    const output=path.join(root,'release/signature-contrast-ui');await fs.mkdir(output,{recursive:true});
    await new Promise(resolve=>setTimeout(resolve,100));
    await fs.writeFile(path.join(output,'dark.png'),(await window.webContents.capturePage()).toPNG());
    await js(`document.body.style.setProperty('--surface', '#3a4450');document.body.style.setProperty('--text', '#eaf5f3');renderSignaturePreview(document.querySelector('#signature-preview'),fixtureSignature)`);
    await waitFor('Boolean(document.querySelector("#signature-preview iframe")?.contentDocument?.querySelector("[title=contrast]"))');
    assert.deepEqual(await js(`(() => {
      const frame = document.querySelector('#signature-preview iframe'), view = frame.contentWindow;
      return [view.getComputedStyle(frame.contentDocument.body).backgroundColor,
        view.getComputedStyle(frame.contentDocument.querySelector('[title=contrast]')).color];
    })()`), ['rgb(58, 68, 80)', 'rgb(234, 245, 243)'], 'Signature preview and text contrast follow the active palette');
    await fs.writeFile(path.join(output, 'custom-palette.png'), (await window.webContents.capturePage()).toPNG());
    await js(`document.body.style.removeProperty('--surface');document.body.style.removeProperty('--text')`);
    assert.equal(await js(`(() => {
      const button = document.querySelector('#settings-tab-signature');
      button.disabled = true;
      try { return getComputedStyle(button).cursor; } finally { button.disabled = false; }
    })()`), 'default', 'A disabled action does not show a loading cursor');
    await js(`state.theme='light';document.body.classList.remove('dark');renderSignaturePreview(document.querySelector('#signature-preview'),fixtureSignature)`);
    await waitFor('Boolean(document.querySelector("#signature-preview iframe")?.contentDocument?.querySelector("[title=hex]"))');
    assert.equal(await js(`document.querySelector('#signature-preview iframe').contentDocument.querySelector('[title=hex]').style.color`), 'rgb(32, 32, 32)', 'Light mode retains the original color');
    assert.equal(await js('fixtureSignature.html'), html);
    // Outlook-style white text blocks follow the dark reader without editing the message.
    await js(`setModalDirty(false);document.querySelector('#modal').close();state.theme='dark';document.body.classList.add('dark');state.messages[0].html=${JSON.stringify(html)};state.messages[0].meeting=null;openMessage(state.messages[0].id)`);
    await waitFor('Boolean(document.querySelector("#message-body iframe")?.contentDocument?.querySelector("[title=hex]"))');
    const colors = selector => js(`(() => {
      const frame = document.querySelector('#message-body iframe');
      const style = frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector(${JSON.stringify(selector)}));
      return [style.backgroundColor, style.color];
    })()`);
    assert.deepEqual(await colors('body'), ['rgba(0, 0, 0, 0)', 'rgb(236, 238, 242)']);
    assert.deepEqual(await colors('div'), await colors('body'), 'White text blocks use the dark reader surface');
    assert.deepEqual(await colors('[title=hex]'), await colors('body'), 'Dark original text inherits readable color');
    assert.equal(await js('state.messages[0].html'), html, 'Viewing must not rewrite the original message');
    await fs.writeFile(path.join(output,'dark-mail.png'),(await window.webContents.capturePage()).toPNG());
    await js(`window.asterRichContent.render(document.querySelector('#message-body'),'<p>Fictional image failure</p><img src="https://images.example.test/logo.png">',{dark:true,title:'Fictional image',loadImages:async()=>({images:{},errors:{'https://images.example.test/logo.png':'Неподдерживаемый адрес изображения'}}),openLink(){}})`);
    await waitFor('Boolean(document.querySelector("#message-body iframe")?.contentDocument?.querySelector(".aster-image-unavailable"))');
    assert.equal(await js(`document.querySelector('#message-body iframe').contentDocument.querySelector('.aster-image-unavailable').title`), 'Неподдерживаемый адрес изображения\nАдрес изображения: https://images.example.test/logo.png', 'Failed images show both their reason and source address');
    for (const dark of [true,false]) for (const background of ['white','#202020']) {
      await js(`window.asterRichContent.render(document.querySelector('#message-body'),'<div style="background-color:${background}"><p>Fictional authored surface</p><img src="http://it/missing.png"></div>',{dark:${dark},title:'Missing image contrast',loadImages:async()=>({images:{},errors:{'http://it/missing.png':'HTTP 404'}}),openLink(){}})`);
      await waitFor('Boolean(document.querySelector("#message-body iframe")?.contentDocument?.querySelector(".aster-image-unavailable"))');
      const contrast = await js(`(()=>{const f=document.querySelector('#message-body iframe'),n=f.contentDocument.querySelector('.aster-image-unavailable'),v=f.contentWindow;const rgb=s=>s.match(/[\\d.]+/g).slice(0,3).map(Number),l=s=>rgb(s).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);const a=l(v.getComputedStyle(n).color),b=l(v.getComputedStyle(n.parentElement).backgroundColor);return(Math.max(a,b)+.05)/(Math.min(a,b)+.05);})()`);
      assert.ok(contrast>=4.5, `Missing-image labels remain readable on ${background} with dark=${dark}: ${contrast}`);
    }
    await js(`window.beaconLoads=0;window.asterRichContent.render(document.querySelector('#message-body'),'<p>Actual content</p><img width="1" height="1" src="http://www.google-analytics.com/collect?v=1&amp;tid=fictional">',{dark:true,title:'Tracking image',loadImages:async()=>{beaconLoads++;return{images:{},errors:{}}},openLink(){}})`);
    await waitFor('document.querySelector("#message-body iframe")?.contentDocument?.querySelector("p")?.textContent==="Actual content"');
    assert.equal(await js('beaconLoads'),0,'Known analytics pixels are not requested');
    assert.equal(await js('document.querySelector("#message-body iframe").contentDocument.querySelectorAll("img,.aster-image-unavailable").length'),0,'Invisible analytics pixels create no broken-image labels');
    await js(`window.asterRichContent.render(document.querySelector('#message-body'),'<html><body><p><br></p></body></html>',{dark:true,title:'Empty',openLink(){}})`);
    assert.equal(await js('document.querySelector("#message-body").children.length'),0,'Empty meeting responses have no artificial white rectangle');
    await js(`window.asterRichContent.render(document.querySelector('#message-body'),'<p style="color:#111111">Short text without background</p>',{dark:true,title:'Plain HTML',openLink(){}})`);
    await waitFor('document.querySelector("#message-body iframe")?.contentDocument?.querySelector("p")?.textContent==="Short text without background"');
    await new Promise(resolve=>setTimeout(resolve,60));
    assert.equal(await js(`(()=>{const f=document.querySelector('#message-body iframe'),v=f.contentWindow;return v.getComputedStyle(f.contentDocument.body).backgroundColor==='rgba(0, 0, 0, 0)' && v.getComputedStyle(f.contentDocument.querySelector('p')).color===v.getComputedStyle(f.contentDocument.body).color && f.offsetHeight<100;})()`),true,'Unstyled HTML follows the theme and fits its content');
    const table = '<html><body bgcolor="#ffffff"><table style="width:100%"><tr><td title="paper" style="background:#f5f5f5;color:#222">Full width table</td></tr>'
      + '<tr><td title="tint" bgcolor="#fff0b0" style="color:#222"><span title="inside" style="background:rgba(255,255,255,.9);color:#222">Tinted section</span></td></tr></table></body></html>';
    for (const dark of [true, false]) {
      await js(`window.asterRichContent.render(document.querySelector('#message-body'), ${JSON.stringify(table)}, { dark: ${dark}, title: 'Authored backgrounds', openLink(){} })`);
      await waitFor('document.querySelector("#message-body iframe")?.contentDocument?.querySelector("td")?.textContent==="Full width table"');
      assert.deepEqual(await colors('[title=paper]'), dark ? await colors('body') : ['rgb(245, 245, 245)', 'rgb(34, 34, 34)']);
      assert.deepEqual(await colors('[title=tint]'), ['rgb(255, 240, 176)', 'rgb(34, 34, 34)']);
      assert.deepEqual(await colors('[title=inside]'), [dark ? 'rgba(0, 0, 0, 0)' : 'rgba(255, 255, 255, 0.9)', 'rgb(34, 34, 34)']);
      assert.equal((await colors('body'))[0], dark ? 'rgba(0, 0, 0, 0)' : 'rgb(255, 255, 255)');
      assert.equal(await js(`(() => { const d = document.querySelector('#message-body iframe').contentDocument; return Math.abs(d.querySelector('table').getBoundingClientRect().width - d.body.clientWidth) < 2; })()`), true, 'Full-width table layout is preserved');
      if (dark) await fs.writeFile(path.join(output,'authored-background.png'),(await window.webContents.capturePage()).toPNG());
    }
    const report = `<style>
      .report-card { display: flex; padding: 18px; gap: 16px; background: #f2f3f5; border: 1px solid #dfe1e6; border-radius: 6px; }
      .report-main { flex: 1; min-width: 0; color: #172b4d; }
      .report-meta { display: flex; flex-wrap: wrap; gap: 18px; }
      .report-status { display: inline-block; white-space: nowrap; padding: 3px 6px; background: #0052cc; color: #fff; }
      .report-main { background-image: url(https://external.example.test/pixel.png); position: fixed; }
      </style><div class="report-card"><div style="width:24px"><img src="https://images/missing.png?s=64&#38;v=123" width="24"></div>
      <div class="report-main"><h2>Fictional review with a long title</h2><div class="report-meta"><div>BRANCHES</div><div>REVIEWERS</div></div></div>
      <div style="width:24px"><span class="report-status">OPEN</span></div></div>`;
    await js(`window.asterRichContent.render(document.querySelector('#message-body'), ${JSON.stringify(report)}, {
      dark: true, title: 'Fictional notification layout', loadImages: async () => ({ images: {}, errors: { 'https://images/missing.png?s=64&v=123': 'HTTP 404' } }), openLink(){} })`);
    await waitFor('Boolean(document.querySelector("#message-body iframe")?.contentDocument?.querySelector(".aster-image-unavailable"))');
    assert.deepEqual(await colors('.report-card'), ['rgb(242, 243, 245)', 'rgb(77, 80, 99)']);
    assert.deepEqual(await colors('.report-status'), ['rgb(0, 82, 204)', 'rgb(255, 255, 255)']);
    assert.equal(await js(`(() => {
      const frame = document.querySelector('#message-body iframe'), doc = frame.contentDocument, view = frame.contentWindow;
      const [branches, reviewers] = doc.querySelectorAll('.report-meta > div');
      const placeholder = doc.querySelector('.aster-image-unavailable');
      const main = view.getComputedStyle(doc.querySelector('.report-main'));
      const status = doc.querySelector('.report-status');
      return branches.offsetTop === reviewers.offsetTop && branches.offsetLeft < reviewers.offsetLeft &&
        view.getComputedStyle(status).whiteSpace === 'nowrap' && status.scrollWidth === status.clientWidth &&
        status.getBoundingClientRect().right <= doc.querySelector('.report-card').getBoundingClientRect().right &&
        placeholder.offsetHeight < 26 && placeholder.title.includes('s=64&v=123') &&
        main.position === 'static' && main.backgroundImage === 'none' && doc.querySelectorAll('style').length === 1;
    })()`), true);
    await fs.writeFile(path.join(output,'notification-layout.png'),(await window.webContents.capturePage()).toPNG());
    const tableNotification = `<table style="width:100%"><tr><td bgcolor="#f4f5f7">
      <table style="width:100%"><tr><td>Fictional table notification</td><td nowrap width="22"><span style="color:white;background:#0052cc">OPEN</span></td></tr></table>
      <table align="left" cellpadding="0" cellspacing="0"><tr><td>BRANCHES</td></tr></table><table style="display:inline-table" cellpadding="2" cellspacing="3"><tr><td>REVIEWERS</td></tr></table>
      <p style="clear:both">NEW ACTIVITY</p></td></tr></table>`;
    await js(`window.asterRichContent.render(document.querySelector('#message-body'), ${JSON.stringify(tableNotification)}, { dark: true, title: 'Fictional table notification', openLink(){} })`);
    await waitFor('Boolean(document.querySelector("#message-body iframe")?.contentDocument?.querySelector("table table"))');
    assert.equal(await js(`(() => {
      const frame = document.querySelector('#message-body iframe'), doc = frame.contentDocument, view = frame.contentWindow;
      const [headline, branches, reviewers] = doc.querySelectorAll('table table');
      const status = headline.querySelector('span'), card = doc.querySelector('body > table > tbody > tr > td');
      return view.getComputedStyle(card).backgroundColor === 'rgb(244, 245, 247)' &&
        status.getClientRects().length === 1 && view.getComputedStyle(branches).float === 'left' &&
        view.getComputedStyle(reviewers).display === 'inline-table' && Math.abs(branches.getBoundingClientRect().top - reviewers.getBoundingClientRect().top) < 2;
    })()`), true);
    assert.deepEqual(await js(`(() => {
      const frame = document.querySelector('#message-body iframe'), doc = frame.contentDocument, view = frame.contentWindow;
      const [headline, branches, reviewers] = doc.querySelectorAll('table table');
      return [...[headline, branches, reviewers].map(table => view.getComputedStyle(table.querySelector('td')).padding),
        view.getComputedStyle(reviewers).borderCollapse, view.getComputedStyle(reviewers).borderSpacing];
    })()`), ['5px', '0px', '2px', 'separate', '3px']);
    const rounded = `<style>
      #card[title="Rounded card"] { border-radius: 6.5px; background: #f2f3f5; overflow: hidden; }
      .avatar[alt] { border-radius: 50%; }
      </style><table id="card" title="Rounded card"><tr><td>
      <img class="avatar" alt="Project avatar" src="https://images/avatar.png" width="32">
      <span title="Badge" style="border-radius: 3.5px / 5px">OPEN</span>
      </td></tr></table><table title="Square table"><tr><td>Square</td></tr></table>`;
    const avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=';
    for (const dark of [false, true]) {
      await js(`asterRichContent.render(document.querySelector('#message-body'), ${JSON.stringify(rounded)}, {
        dark: ${dark}, title: 'Rounded notification', loadImages: async () => ({ images: { 'https://images/avatar.png': '${avatar}' } }), openLink(){} })`);
      await waitFor('Boolean(document.querySelector("#message-body iframe")?.contentDocument?.querySelector("img:not([hidden])"))');
      assert.deepEqual(await js(`(() => {
        const frame = document.querySelector('#message-body iframe'), doc = frame.contentDocument, view = frame.contentWindow;
        const style = selector => view.getComputedStyle(doc.querySelector(selector));
        const card = style('[title="Rounded card"]'), square = style('[title="Square table"]');
        return [card.borderTopLeftRadius, card.borderCollapse, card.borderSpacing, card.overflow,
          style('img').borderTopLeftRadius, style('[title=Badge]').borderTopLeftRadius,
          square.borderTopLeftRadius, square.borderCollapse];
      })()`), ['6.5px', 'separate', '0px', 'hidden', '50%', '3.5px 5px', '0px', 'collapse']);
    }
    console.log('PASS: signature contrast, dark-mode white HTML backgrounds, original light-mode colors, tinted sections, table layout and unsaved display changes.');
  } finally {
    window?.destroy();
    // Chromium can hold the temporary profile until Electron exits on Windows.
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(error => {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
}).then(()=>app.exit(0),error=>{console.error(error);app.exit(1);});

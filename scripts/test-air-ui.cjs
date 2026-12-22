// Real Chromium layout and delayed fictional reads; no account, network or sends.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'aster-air-ui-'));
app.setPath('userData', profile);
app.on('window-all-closed', () => {});
let window;
async function js(code) {
  let timer;
  try {
    return await Promise.race([
      window.webContents.executeJavaScript(code),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Air UI step timed out: ${code}`)), 8000); }),
    ]);
  } finally { clearTimeout(timer); }
}
async function waitFor(expression) {
  for (let i = 0; i < 150; i++) {
    if (await js(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`Air UI did not become ready: ${expression}`);
}
const output = path.join(root, 'release/air-ui');
async function screenshot(name) {
  await new Promise(resolve => setTimeout(resolve, 100));
  await fs.writeFile(path.join(output, `${name}.png`), (await window.webContents.capturePage()).toPNG());
}
app.whenReady().then(async () => {
  try {
    await fs.mkdir(output, { recursive: true });
    window = new BrowserWindow({ width: 1920, height: 940, useContentSize: true, show: true,
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 22, y: 12 } } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    window.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/.test(details.url) }));
    await window.loadFile(path.join(root, 'src/index.html'));
    await js('document.querySelector("[data-action=demo]").click()');
    await waitFor('state.demo && state.messages.length > 1');
    if (process.platform === 'darwin') {
      await js("document.body.classList.add('desktop','mac')");
      assert.deepEqual(window.getWindowButtonPosition(), { x: 22, y: 12 });
      assert.equal(window.getBounds().height, window.getContentBounds().height, 'No separate native title bar consumes content height');
      for (const zoom of [0.8, 1, 2]) {
        window.webContents.setZoomFactor(zoom);
        window.setWindowButtonPosition({ x: Math.round(22 * zoom), y: Math.round(19 * zoom - 7) });
        for (const collapsed of [false, true]) {
          await js(`document.body.classList.toggle('sidebar-collapsed',${collapsed})`);
          const controlsBottom = (window.getWindowButtonPosition().y + 14) / zoom;
          assert.equal(await js("(()=>{const brand=document.querySelector('.wordmark'),top=brand.getBoundingClientRect().top;document.body.classList.remove('mac');const original=brand.getBoundingClientRect().top;document.body.classList.add('mac');return Math.abs(top-original)<.1;})()"), true, 'Native controls add no row or sidebar padding');
          assert.equal(await js("getComputedStyle(document.querySelector('.sidebar')).backgroundColor"), 'rgba(0, 0, 0, 0)', 'No rounded panel underneath native controls');
          assert.equal(await js("getComputedStyle(document.querySelector('.sidebar')).borderTopColor"), 'rgba(0, 0, 0, 0)', 'No oval border through the controls');
          assert.equal(await js(`document.querySelector('.wordmark').getBoundingClientRect().top>${controlsBottom}`), true, 'Brand stays below native controls at every scale');
          assert.equal(await js(`document.querySelector('#sidebar-toggle').getBoundingClientRect().left>${(window.getWindowButtonPosition().x + 54) / zoom}`), true, 'Toolbar stays clear of the three native 14px controls and their 6px gaps');
          assert.equal(await js("getComputedStyle(document.querySelector('.topbar')).webkitAppRegion"), 'drag');
          assert.equal(await js("document.querySelector('.topbar').parentElement.tagName"), 'MAIN', 'Toolbar remains inside the workspace');
          assert.equal(await js("document.querySelector('.topbar').getBoundingClientRect().left>=document.querySelector('.sidebar').getBoundingClientRect().right"), true, 'Toolbar does not consume the sidebar width');
          assert.equal(await js("document.querySelector('.sidebar').getBoundingClientRect().top<document.querySelector('.topbar').getBoundingClientRect().bottom"), true, 'Sidebar retains the full window height');
          assert.equal(await js("getComputedStyle(document.querySelector('#quick-create')).webkitAppRegion"), 'no-drag');
        }
      }
      window.webContents.setZoomFactor(1);
      window.setWindowButtonPosition({ x: 22, y: 12 });
      await js('renderSidebar()');
    }
    window.setContentSize(800, 600);
    await waitFor('Math.abs(innerWidth - 800) < 2');
    await js('renderSidebar()');
    assert.equal(await js('document.querySelector("#sidebar-toggle").getAttribute("aria-expanded")'), 'false');
    const togglePoint = await js(`(() => {
      const button = document.querySelector('.topbar #sidebar-toggle'), bounds = button.getBoundingClientRect();
      return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2),
        label: button.getAttribute('aria-label'), drag: getComputedStyle(button).webkitAppRegion };
    })()`);
    assert.equal(togglePoint.drag, 'no-drag');
    window.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', x: togglePoint.x, y: togglePoint.y, clickCount: 1 });
    window.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', x: togglePoint.x, y: togglePoint.y, clickCount: 1 });
    await waitFor('document.querySelector("#sidebar-toggle").getAttribute("aria-expanded") === "true"');
    assert.notEqual(await js('document.querySelector("#sidebar-toggle").getAttribute("aria-label")'), togglePoint.label);
    await screenshot('sidebar-toggle-expanded-800x600');
    await js('document.querySelector("#sidebar-toggle").focus()');
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' });
    await waitFor('document.activeElement.id === "sidebar-toggle" && document.activeElement.getAttribute("aria-expanded") === "false"');
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("aria-expanded")'), 'false');
    await screenshot('sidebar-toggle-800x600');
    await js('document.activeElement.blur(); sidebarCollapsed=false; compactSidebarExpanded=false; localPreferences.setItem("aster-sidebar-collapsed", "false")');
    window.setContentSize(1920, 940);
    await waitFor('Math.abs(innerWidth - 1920) < 2');
    await js('renderSidebar()');
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("role")'), 'button');
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("aria-controls")'), 'sidebar');
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("aria-expanded")'), 'true');
    assert.match(await js('document.querySelector("#sidebar-resize").getAttribute("aria-label")'), /Свернуть/);
    await js('document.querySelector("#sidebar-resize").click()');
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("aria-expanded")'), 'false');
    assert.match(await js('document.querySelector("#sidebar-resize").getAttribute("aria-label")'), /Развернуть/);
    await js(`document.querySelector('#sidebar-resize').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("aria-expanded")'), 'true');
    await js(`document.querySelector('#sidebar-resize').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))`);
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("aria-expanded")'), 'false');
    await js(`document.querySelector('#sidebar-resize').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))`);
    assert.equal(await js('document.querySelector("#sidebar-resize").getAttribute("aria-expanded")'), 'true');
    await js(`window.fixtureMessages=structuredClone(state.messages).map(m=>({...m,read:true})); window.fixtureApi=api;void 0;`);
    await js('openMessage(state.messages[0].id)');
    assert.equal(await js(`Math.abs(document.querySelector('.reader-content').getBoundingClientRect().width-document.querySelector('.reader-scroll').clientWidth)<1`), true, 'Mail content must use the full reader width on a wide window');
    await screenshot('mail-light');
    // Preserve every existing action and the original semantic palette.
    assert.equal(await js("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()"), '#6c52c8');
    for (const selector of ['[data-mail-find]', '[data-mail-move]', '[data-action=archive]', '[data-action=delete]', '[data-action=reply]', '[data-action=reply-all]', '[data-action=forward]', '.mail-select', '.message-quick-actions', '.privacy-note', '.sender-detail']) assert.equal(await js(`Boolean(document.querySelector(${JSON.stringify(selector)}))`), true, selector);
    assert.notEqual(await js("getComputedStyle(document.querySelector('.topbar')).backdropFilter"), 'none');
    assert.equal(await js('Boolean(document.querySelector(".reader-toolbar .privacy-note[title]")) && !document.querySelector(".reader-content .privacy-note")'), true, 'Image policy belongs in a compact labelled toolbar indicator');
    // Foreground reads below use manually released promises, with no artificial UI delay.
    await js(`state.demo=false;state.account={server:'https://mail.example.test',username:'fictional@example.test',sessionId:'air-fixture'};window.fixtureReads=[];window.fixtureSummaryReads=[];
      api=async(operation,data={})=>{
        // The day overview reads in parallel with the foreground list/reader.
        // Keep its replies out of the manually released foreground queue.
        if(operation==='messages' && data.folder==='inbox' && data.filter==='unread') {
          fixtureSummaryReads.push(operation);
          return {items:structuredClone(fixtureMessages.filter(message=>!message.read)),more:false};
        }
        if(operation==='calendar' && state.view==='mail') {
          fixtureSummaryReads.push(operation);
          return structuredClone(window.asterDemo.events);
        }
        if(['messages','message','calendar','contacts','eventDetails'].includes(operation))return new Promise((resolve,reject)=>fixtureReads.push({operation,data,resolve,reject}));
        if(operation==='contentImages')return {images:{},errors:{}};
        if(operation==='personPhoto')return null;
        if(operation==='change')return {changeKey:'fictional-key'};
        return [];
      };state.mailViewKey=null;state.selected=null;window.fixtureLoad=loadView();void 0;`);
    assert.equal(await js('Boolean(document.querySelector(".loading-mail[aria-busy=true]"))'), true);
    assert.equal(await js('document.querySelectorAll(".loading-placeholder button,.loading-placeholder input").length'), 0);
    await screenshot('mail-skeleton');
    await js(`fixtureReads.shift().resolve({items:structuredClone(fixtureMessages),more:false});fixtureLoad`);
    assert.equal(await js('Boolean(document.querySelector(".loading-placeholder"))'), false);
    await js('window.fixtureRead=openMessage(state.messages[0].id);void 0');
    assert.equal(await js('Boolean(document.querySelector("#reader .loading-reader"))'), true);
    assert.equal(await js(`Math.abs(document.querySelector('#reader .skeleton-reader').getBoundingClientRect().width-document.querySelector('#reader .skeleton-layout').clientWidth)<1`), true, 'Reader skeleton must use the same full width');
    await screenshot('reader-skeleton');
    assert.deepEqual(await js('fixtureSummaryReads'), ['messages', 'calendar'], 'Background overview reads do not consume foreground replies');
    assert.deepEqual(await js('fixtureReads.map(read=>read.operation)'), ['message'], 'The pending reply belongs to the opened message');
    await js('fixtureReads.shift().resolve({...fixtureMessages[0],meeting:null});fixtureRead');
    assert.equal(await js('Boolean(document.querySelector("#reader .sender-detail"))'), true);
    // Overlapping message reads must not let the first response replace the second.
    await js('window.fixtureOld=openMessage(state.messages[0].id);window.fixtureNew=openMessage(state.messages[1].id);void 0');
    await js('fixtureReads[1].resolve({...fixtureMessages[1],meeting:null});fixtureNew');
    await js('fixtureReads[0].resolve({...fixtureMessages[0],meeting:null});fixtureOld;fixtureReads=[];');
    assert.equal(await js('state.selected.id===fixtureMessages[1].id && !document.querySelector(".loading-placeholder")'), true);
    // Network recovery remains the existing compact waiting state, with no timer.
    await js('window.fixtureRead=openMessage(state.messages[0].id);void 0');
    await js('fixtureReads.shift().reject(Object.assign(new Error("Fictional offline"),{connectionError:true}));fixtureRead');
    assert.equal(await js('Boolean(state.recoverMessage) && !document.querySelector("#reader .loading-placeholder")'), true);
    await js('window.fixtureRead=openMessage(state.messages[0].id);void 0');
    await js('fixtureReads.shift().resolve({...fixtureMessages[0],meeting:null});fixtureRead');
    // Do not mount a skeleton over existing mail during a same-folder refresh.
    await js('window.fixtureReader=document.querySelector("#reader");window.fixtureLoad=loadView();void 0');
    assert.equal(await js('document.querySelector("#reader")===fixtureReader && !document.querySelector(".loading-placeholder")'), true);
    await js('fixtureReads.shift().resolve({items:structuredClone(fixtureMessages),more:false});fixtureLoad');
    // An obsolete folder read cannot replace the calendar or its loading state.
    await js('state.mailViewKey=null;window.fixtureOld=loadView();state.view="calendar";window.fixtureCalendar=loadView();void 0');
    await js('fixtureReads[0].resolve({items:structuredClone(fixtureMessages),more:false});fixtureOld');
    assert.equal(await js('Boolean(document.querySelector(".loading-calendar"))'), true);
    await js('fixtureReads[1].resolve(structuredClone(window.asterDemo.events));fixtureCalendar;fixtureReads=[];');
    assert.equal(await js('Boolean(document.querySelector(".calendar-legend")) && !document.querySelector(".loading-placeholder")'), true);
    // A failed read replaces the skeleton with the existing actionable error.
    await js('state.view="contacts";window.fixtureLoad=loadView();void 0');
    assert.equal(await js('Boolean(document.querySelector(".loading-contacts"))'), true);
    await js('fixtureReads.shift().reject(new Error("Fictional contact failure"));fixtureLoad');
    assert.equal(await js('!document.querySelector(".loading-placeholder") && Boolean(document.querySelector("#workspace [data-action=refresh]"))'), true);
    // Return to demo for editable drafts, screenshots and all responsive layouts.
    await js('api=fixtureApi;state.account=null;state.demo=true;state.view="mail";state.mailViewKey=null;loadView()');
    await js('openMessage(state.messages[0].id)');
    await js(`compose()`);
    await js(`window.fixtureForm=document.querySelector('#compose-form');fixtureForm.elements.subject.value='Fictional draft';window.fixtureEditor=fixtureForm.querySelector('[contenteditable]');fixtureEditor.textContent='Keep this draft';window.fixtureReader=document.querySelector('#reader');renderMessages();`);
    assert.equal(await js('document.querySelector("#reader")===fixtureReader && document.querySelector("#compose-form")===fixtureForm && fixtureEditor.textContent==="Keep this draft"'), true);
    await js(`(async()=>{state.demo=false;state.account={sessionId:'air-inbox',server:'https://mail.example.test',username:'fictional@example.test'};try{await receiveInbox({sessionId:'air-inbox',page:{items:[{...fixtureMessages[1],id:'fictional-new'},...fixtureMessages],more:false}});}finally{state.account=null;state.demo=true;}})()`);
    assert.equal(await js('state.messages[0].id==="fictional-new" && document.querySelector("#reader")===fixtureReader && document.querySelector("#compose-form")===fixtureForm && fixtureEditor.textContent==="Keep this draft" && !document.querySelector(".loading-placeholder")'), true);
    await js(`(async () => {
      const folder = state.folder;
      window.beforeSync = { messages: state.messages, selected: state.selected, offset: state.offset, more: state.more };
      state.demo = false;
      state.account = { sessionId: 'air-inbox', server: 'https://mail.example.test', username: 'fictional@example.test' };
      state.folder = 'sentitems';
      state.selected = { ...state.selected, changeKey: 'old-version' };
      const updated = { ...state.selected, changeKey: 'new-version', subject: 'Updated by another client', html: '', text: 'Updated body', meeting: null };
      api = async (operation, data) => {
        if (operation === 'messages' && data.folder === 'sentitems' && data.refresh) return { items: [updated], more: false };
        if (operation === 'message' && data.id === updated.id && data.changeKey === 'new-version') return updated;
        throw new Error('Unexpected operation: ' + operation);
      };
      try { await receiveInbox({ sessionId: 'air-inbox', page: { items: [], more: false } }); }
      finally { api = fixtureApi; state.account = null; state.demo = true; state.folder = folder; }
    })()`);
    assert.equal(await js(`state.messages[0].subject === 'Updated by another client'
      && document.querySelector('#message-body').textContent === 'Updated body'
      && document.querySelector('#reader') === fixtureReader
      && document.querySelector('#compose-form') === fixtureForm && fixtureEditor.textContent === 'Keep this draft'`), true);
    await js('Object.assign(state, beforeSync); delete window.beforeSync; renderMessages(); renderReader()');
    await screenshot('compose-light');
    await js('setModalDirty(false);document.querySelector("#modal").close()');
    // Respect reduced motion in the actual Chromium runtime.
    await window.webContents.debugger.attach('1.3');
    await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }] });
    await js('settingsModal()');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal"), "::backdrop").backdropFilter'), 'none', 'settings repaint opaquely without a blurred scrolling backdrop');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal")).backgroundColor.includes(" / ")'), false, 'settings keep an opaque surface while panels scroll');
    await screenshot('settings-opaque-light');
    await js('document.querySelector("#modal").close();state.theme="dark";applyTheme();renderReader();settingsModal()');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal")).backgroundColor.includes(" / ")'), false, 'dark settings stay opaque');
    await screenshot('settings-opaque-dark');
    await js('document.querySelector("#modal").close();state.theme="light";applyTheme();compose("new")');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal"), "::backdrop").backdropFilter'), 'none', 'compose repaints opaquely without a blurred scrolling backdrop');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal")).backgroundColor.includes(" / ")'), false, 'compose keeps an opaque surface while its fields scroll');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal .modal-header")).backgroundImage'), 'none', 'the compose header stays a flat opaque surface');
    await js('setModalDirty(false);document.querySelector("#modal").close();modal("Fixture", "", "<p>Fictional</p>")');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal"), "::backdrop").backdropFilter.includes("12px")'), true, 'other dialogs keep the glass backdrop');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal")).backgroundColor.includes(" / ")'), true);
    await js('document.querySelector("#modal").close();settingsModal()');
    await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await js(`(()=>{const holder=document.createElement('div');holder.innerHTML=window.asterLoading.markup('reader','Loading');document.body.append(holder);const animation=getComputedStyle(holder.querySelector('.skeleton-bar'),'::after').animationName;holder.remove();return animation})()`), 'none');
    await window.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
    assert.equal(await js('getComputedStyle(document.querySelector(".topbar")).backdropFilter'), 'none');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal"), "::backdrop").backdropFilter'), 'none');
    assert.equal(await js('getComputedStyle(document.querySelector("#modal")).backgroundColor.includes(" / ")'), false);
    await js('document.querySelector("#modal").close()');
    await window.webContents.debugger.detach();
    for (const theme of ['light', 'dark']) {
      await js(`state.theme=${JSON.stringify(theme)};document.body.classList.toggle('dark',state.theme==='dark');`);
      const palette = await js(`['--bg', '--surface', '--text', '--muted', '--accent'].map(token =>
        getComputedStyle(document.body).getPropertyValue(token).trim())`);
      assert.deepEqual(palette, theme === 'dark'
        ? ['#202124', '#292a2e', '#eceef2', '#a3acbb', '#bba4f4']
        : ['#f5f6f8', '#fff', '#242933', '#626a7c', '#6c52c8']);
      const colors = await js(`(()=>{const node=document.createElement('div');document.body.append(node);const result={};for(const kind of ['pending','accepted','organized','declined']){node.className='event-card event-'+kind;const s=getComputedStyle(node);result[kind]=[s.backgroundColor,s.borderLeftColor,s.color];}node.remove();return result;})()`);
      const originalColors = await js(`(()=>{const sheet=document.querySelector('link[href="air.css"]').sheet;sheet.disabled=true;try{const node=document.createElement('div');document.body.append(node);const result={};for(const kind of ['pending','accepted','organized','declined']){node.className='event-card event-'+kind;const s=getComputedStyle(node);result[kind]=[s.backgroundColor,s.borderLeftColor,s.color];}node.remove();return result;}finally{sheet.disabled=false;}})()`);
      assert.deepEqual(colors, originalColors, `${theme} event fills, rails and text must match the original styles`);
      for (const [width, zoom] of [[1440,1],[1024,1],[760,1],[1440,2]]) {
        window.setContentSize(width, 940); window.webContents.setZoomFactor(zoom);
        await waitFor(`Math.abs(innerWidth-${width/zoom})<2`);
        for (const view of ['mail','calendar','contacts']) {
          await js(`state.view=${JSON.stringify(view)};loadView()`);
          if (view === 'mail') await js('openMessage(state.messages[0].id)');
          await new Promise(resolve => setTimeout(resolve, 120));
          assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'), true, `${view} ${theme} ${width}/${zoom} horizontal overflow`);
          if (view === 'mail') assert.equal(await js(`(()=>{const frame=document.querySelector('.email-frame');return !frame || frame.style.background==='transparent';})()`), true, 'Reader frames add no forced white background');
          assert.equal(await js(`(()=>{const bar=document.querySelector('.topbar'),right=bar.getBoundingClientRect().right;return [...bar.children].every(el=>el.getBoundingClientRect().right<=right+1);})()`), true, `toolbar ${theme} ${width}/${zoom}`);
          if (width === 1440 && zoom === 1) await screenshot(`${view}-${theme}`);
        }
      }
    }
    console.log('PASS: real delayed reads, skeleton success/error/recovery, stale navigation, retained reader/draft, semantic colors, reduced motion/transparency and responsive light/dark screens.');
  } finally {
    window?.destroy();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });

// Real Electron host and independent Node stdio harness; fictional UI data only.
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, MessageChannelMain } = require('electron');
const assert = require('node:assert/strict');
const javascriptLiteral = require('./javascript-literal.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const vm = require('node:vm');
const profile = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'aster-mcp-native-'));
app.setPath('userData', profile);
let warningChoice = 0;
const dialogs = [];
const showMessageBox = dialog.showMessageBox.bind(dialog);
dialog.showMessageBox = (...args) => {
  const options = args.at(-1);
  if (options.type !== 'warning' && options.message !== 'Журнал MCP') return showMessageBox(...args);
  dialogs.push(options);
  return Promise.resolve({ response: options.type === 'warning' ? warningChoice : 0 });
};
// Hold the renderer's first boot request while exercising the real menu/IPC.
let releaseBoot, bootBlocked = false;
const bootGate = new Promise(resolve => { releaseBoot = resolve; });
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => handle(channel, channel === 'aster' ? async (event, operation, ...args) => {
  if (operation === 'setLanguage') { bootBlocked = true; await bootGate; }
  return listener(event, operation, ...args);
} : listener);
require('../desktop/main.cjs');
let child, clipboardBackup;
async function finish(code, error) {
  if (error) console.error(error);
  try {
    child?.kill();
    if (clipboardBackup !== undefined) await clipboard.writeText(clipboardBackup);
    // The fixture owns every window; do not invoke production quit/dirty guards.
    app.removeAllListeners('window-all-closed');
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(error => {
      // Chromium can retain Windows profile handles until process exit.
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
      console.warn(`Temporary fictional profile remains locked until exit: ${error.code}`);
    });
  } catch (failure) { console.error(failure); code = 1; }
  finally { app.exit(code); }
}
async function waitFor(check) {
  for (let i = 0; i < 200; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 30)); }
  throw new Error('MCP native fixture timed out');
}
app.whenReady().then(async () => {
  clipboardBackup = await clipboard.readText();
  await waitFor(() => bootBlocked && Menu.getApplicationMenu()?.getMenuItemById('aster-mcp') && BrowserWindow.getAllWindows().some(window => window.webContents.getURL().endsWith('/src/index.html') && !window.webContents.isLoading()));
  const window = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/src/index.html'));
  const js = async code => {
    const result = await window.webContents.executeJavaScript(`try { ${code} } catch (error) { ({ fixtureError: error.stack }); }`);
    if (result?.fixtureError) throw new Error(result.fixtureError);
    return result;
  };
  const item = Menu.getApplicationMenu().getMenuItemById('aster-mcp');
  assert.equal(item.checked, false);
  await assert.rejects(fs.readFile(path.join(profile, 'mcp-connection.json')), { code: 'ENOENT' });
  Menu.getApplicationMenu().getMenuItemById('aster-mcp-help').click();
  await waitFor(() => js('Boolean(document.querySelector("#settings-panel-mcp") && !document.querySelector("#settings-panel-mcp").hidden && document.querySelector("[data-mcp-config]").value)'));
  assert.equal(await js('document.querySelector("[data-action=mcp-copy]").disabled'), true);
  assert.equal(await js('document.querySelector("[data-action=mcp-copy-instructions]").disabled'), false);
  assert.match(await js('document.querySelector("#settings-panel-mcp").textContent'), /Node.js 22|stdio/);
  releaseBoot();
  await js('document.querySelector("[data-action=mcp-toggle]").click()');
  await waitFor(async () => { try { return Boolean(JSON.parse(await fs.readFile(path.join(profile, 'mcp-connection.json'), 'utf8')).port); } catch { return false; } });
  // The descriptor is published before bridge startup and menu updates finish.
  await waitFor(() => js("window.aster.invoke('mcpState').then(result => result.ok && result.value.enabled && !result.value.changing)"));
  const menu = Menu.getApplicationMenu();
  menu.getMenuItemById('aster-mcp-copy').click();
  const config = JSON.parse(await clipboard.readText()).mcpServers['aster-mail'];
  assert.equal(config.command, 'node'); assert.deepEqual(config.args, [path.join(profile, 'mcp-stdio.cjs')]);
  assert.equal(item.checked, true);
  assert.equal(menu.getMenuItemById('aster-mcp-send-deny').checked, true);
  menu.getMenuItemById('aster-mcp-send-allow').click();
  await waitFor(() => dialogs.length === 1 && menu.getMenuItemById('aster-mcp-send-deny').checked);
  assert.equal(dialogs[0].defaultId, 0);
  await js("window.aster.invoke('setMcpMode',{key:'send',mode:'confirm'})");
  assert.equal(menu.getMenuItemById('aster-mcp-send-confirm').checked, true);
  warningChoice = 1;
  menu.getMenuItemById('aster-mcp-send-allow').click();
  await waitFor(() => menu.getMenuItemById('aster-mcp-send-allow').checked && dialogs.length === 2);
  assert.equal((await js("window.aster.invoke('mcpState')")).value.access.find(({ key }) => key === 'send').mode, 'allow');
  await waitFor(() => js('!document.querySelector("[data-action=mcp-copy]").disabled'));
  clipboard.writeText('fictional-before-copy');
  await js('document.querySelector("[data-action=mcp-copy]").click()');
  await waitFor(async () => (await clipboard.readText()) !== 'fictional-before-copy');
  const copied = await clipboard.readText();
  await waitFor(() => js('document.querySelector("[data-mcp-config]").value === ' + javascriptLiteral(copied)));
  for (const language of ['en', 'ru']) {
    await js(`applyLanguage(${javascriptLiteral(language)});api('setLanguage',{language:${javascriptLiteral(language)}})`);
    for (const format of ['claude', 'claude-desktop', 'codex', 'dsh', 'continue', 'kilo', 'json']) {
      await js(`(() => {const select=document.querySelector('[data-mcp-harness]');select.value=${javascriptLiteral(format)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await waitFor(() => js('Boolean(document.querySelector("[data-mcp-config]").value)'));
      const text = await js('document.querySelector("[data-mcp-config]").value');
      assert.match(text, /mcp-stdio.cjs/);
      if (format === 'codex') assert.match(text, /\[mcp_servers.aster-mail\]/);
      else if (format === 'dsh') { assert.match(text, /@deepseek-ai\/dsh-mcp-client/); assert.match(text, /transport: stdio/); }
      else if (format === 'continue') { assert.match(text, /schema: v1/); assert.match(text, /mcpServers:/); }
      else if (format === 'kilo') assert.deepEqual(JSON.parse(text).mcp['aster-mail'].command, ['node', ...config.args]);
      else assert.deepEqual(JSON.parse(text).mcpServers['aster-mail'].args, config.args);
      clipboard.writeText('fictional-before-copy');
      await js('document.querySelector("[data-action=mcp-copy]").click()');
      await waitFor(async () => (await clipboard.readText()) === text);
      assert.ok(await js('document.querySelector("[data-mcp-guide]").textContent.length > 50'));
      const instructions = await js('document.querySelector("[data-mcp-instructions]").value');
      assert.equal(instructions.split('\n').length, 5); assert.ok(instructions.includes(JSON.stringify(config.args))); assert.match(instructions, /get_account/);
      assert.ok(instructions.startsWith(language === 'en' ? 'Configure' : 'Настрой'));
      assert.ok(instructions.includes(await js("tr('Сохрани остальные настройки; для проверки не отправляй письма и встречи.')")));
      clipboard.writeText('fictional-before-copy');
      await js('document.querySelector("[data-action=mcp-copy-instructions]").click()');
      await waitFor(async () => (await clipboard.readText()) === instructions);
    }
  }
  const denied = await window.webContents.executeJavaScript("window.aster.invoke('mcpState',{format:'unknown'})");
  assert.equal(denied.ok, false);
  await js(`(() => {const select=document.querySelector('[data-mcp-harness]');select.value='codex';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor(() => js('Boolean(document.querySelector("[data-mcp-instructions]").value)'));
  await js('document.querySelector("[data-action=mcp-copy-instructions]").scrollIntoView({ block: "center", behavior: "instant" })');
  await waitFor(() => js(`(() => {
    const button = document.querySelector('[data-action=mcp-copy-instructions]');
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  })()`));
  const helpOutput = path.join(__dirname, '../release/mcp-ui'); await fs.mkdir(helpOutput, { recursive: true });
  await fs.writeFile(path.join(helpOutput, 'mcp-settings.png'), (await window.webContents.capturePage()).toPNG());
  await js('document.querySelector("#modal").close();void 0');
  child = spawn(config.command, config.args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = ''; const replies = new Map(); let id = 0;
  child.stdout.on('data', chunk => { buffer += chunk; let end; while ((end = buffer.indexOf('\n')) >= 0) { const value = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1); replies.get(value.id)?.(value); replies.delete(value.id); } });
  const request = (method, params) => new Promise((resolve, reject) => {
    const requestId = ++id, timer = setTimeout(() => reject(new Error('Independent harness timeout')), 5000);
    replies.set(requestId, value => { clearTimeout(timer); resolve(value); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params })}\n`);
  });
  await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'independent-node-fixture', version: '1' } });
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const exposed = (await request('tools/list')).result.tools;
  assert.equal(exposed.length, 61);
  for (const name of ['list_meetings', 'search_meetings', 'read_meeting', 'get_availability', 'find_meeting_slots', 'create_meeting', 'update_meeting']) assert.ok(exposed.some(tool => tool.name === name));
  assert.deepEqual(JSON.parse((await request('tools/call', { name: 'get_account', arguments: {} })).result.content[0].text), { connected: false, sessionId: null });
  assert.equal((await request('tools/call', { name: 'get_client_settings', arguments: {} })).result.isError, true);
  await js("window.aster.invoke('setMcpMode',{key:'client',mode:'allow'})");
  const settings = (await request('tools/call', { name: 'get_client_settings', arguments: {} })).result;
  assert.equal(settings.isError, false); assert.ok(JSON.parse(settings.content[0].text).notifications);
  assert.equal(JSON.stringify(settings).includes('password'), false);
  menu.getMenuItemById('aster-mcp-journal').click();
  assert.match(dialogs.at(-1).detail, /get_account/);
  assert.match(dialogs.at(-1).detail, /get_client_settings/);
  assert.equal((await request('tools/call', { name: 'read_meeting', arguments: { sessionId: 'retired', id: 'fictional' } })).result.isError, true);
  await js('document.querySelector("[data-action=demo]").click()');
  await waitFor(() => js('Boolean(document.querySelector(".message-open"))'));
  const source = await fs.readFile(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
  const hostSource = source.slice(source.indexOf('function mcpHost()'), source.indexOf('async function setMcpEnabled'));
  const rendererHost = window => vm.runInNewContext(`${hostSource}\nmcpHost()`, { window, MessageChannelMain, client: null, setTimeout, clearTimeout });
  const host = rendererHost(window);
  const sanitized = await host.sanitize('<script>window.mcpUnsafe=true</script><b style="color:red;position:fixed" onclick="evil()">Hello</b><img src="cid:fictional@aster.local"><img src="https://image.invalid/tracker"><a href="javascript:evil()">link</a>', () => {});
  assert.match(sanitized, /color: red/); assert.match(sanitized, /cid:fictional@aster.local/);
  assert.doesNotMatch(sanitized, /script|onclick|position|image.invalid|javascript:/i);
  assert.equal(await js('Boolean(window.mcpUnsafe)'), false);
  await assert.rejects(host.invoke('restore', {}, () => {}), /denied/);
  const closing = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await closing.loadURL('about:blank');
  const interrupted = assert.rejects(rendererHost(closing).sanitize('<b>Fictional draft</b>', () => {}), /renderer request closed/);
  closing.destroy();
  await interrupted;
  await js(`showMailContextMenu(document.querySelector('.message-row'),100,100);document.querySelector('[data-mail-context=rule]').click();void 0`);
  assert.equal(await js('document.querySelector("#mail-rule-form").elements.markRead.checked'), true);
  assert.equal(await js('document.querySelector("#mail-rule-form").elements.move.checked'), false);
  await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const ruleOutput = path.join(__dirname, '../release/mcp-ui'); await fs.mkdir(ruleOutput, { recursive: true });
  await fs.writeFile(path.join(ruleOutput, 'rule-mark-read.png'), (await window.webContents.capturePage()).toPNG());
  await js(`(() => {
    window.mcpOriginalApi=api;window.ruleRequests=[];
    state.demo=false;state.account={sessionId:'rule-fixture',server:'https://mail.example.test',username:'fictional'};
    api=async(operation,data)=>{if(operation!=='createMailRule')throw new Error('Unexpected rule fixture request');ruleRequests.push(data);return true;};
    document.querySelector('#mail-rule-form').requestSubmit();
  })()`);
  await waitFor(() => js('!modalBusy && !document.querySelector("#modal").open'));
  assert.equal(await js('ruleRequests[0].markRead'), true);
  assert.equal(await js('ruleRequests[0].folder'), undefined);
  await js(`(() => {state.demo=true;state.account=null;api=mcpOriginalApi;ruleAfterMove(state.messages[0],'inbox');document.querySelector('#mail-rule-form').elements.markRead.checked=true;})()`);
  assert.equal(await js('document.querySelector("#mail-rule-form").elements.move.checked && document.querySelector("#mail-rule-form").elements.markRead.checked'), true);
  await js('document.querySelector("#modal").close();void 0');
  await js('document.querySelector(".message-open").click()');
  await waitFor(() => js('Boolean(state.selected)'));
  await js(`(() => {
    window.mcpFixtureMessage=JSON.parse(JSON.stringify(state.selected));
    window.mcpReader=document.querySelector('#reader');
    document.querySelector('[data-action=compose]').click();
    window.mcpEditor=document.querySelector('[contenteditable=true]');
    window.mcpDialog=document.querySelector('#modal');
    mcpEditor.textContent='Unsaved fictional draft';
    state.demo=false;state.account={sessionId:'fictional-mcp'};
    api=async operation=>operation==='folders'?[{id:'inbox',name:'Входящие',wellKnown:'inbox'}]:{items:[{...mcpFixtureMessage,id:'after-move'}],more:false};
    return receiveMailboxChange({sessionId:'fictional-mcp',busy:true});
  })()`);
  await js('receiveMailboxChange({sessionId:"fictional-mcp",busy:false})');
  assert.equal(await js('document.querySelector("#reader")===mcpReader'), true);
  assert.equal(await js('document.querySelector("[contenteditable=true]")===mcpEditor && mcpEditor.textContent==="Unsaved fictional draft" && mcpDialog.open'), true);
  assert.equal(await js('state.messages[0].id'), 'after-move');
  const output = path.join(__dirname, '../release/mcp-ui'); await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'preserved-compose.png'), (await window.webContents.capturePage()).toPNG());
  Menu.getApplicationMenu().getMenuItemById('aster-mcp-help').click();
  assert.equal(await js('Boolean(document.querySelector("#compose-form"))'), true);
  await js(`(() => {
    mcpDialog.close();state.demo=true;state.account=null;state.view='calendar';state.selected=null;state.query='';
    return loadView();
  })()`);
  await js(`(() => {
    document.querySelector('[data-action=new-event]').click();
    document.querySelector('#event-form').elements.title.value='Unsaved fictional meeting';
    window.mcpMeetingForm=document.querySelector('#event-form');
    state.demo=false;state.account={sessionId:'fictional-mcp'};
    api=async operation=>operation==='calendar'?[{id:'mcp-event',title:'Updated through MCP',start:new Date().toISOString(),end:new Date(Date.now()+3600000).toISOString(),showAs:'Busy'}]:{};
    return receiveCalendarChange({sessionId:'fictional-mcp',busy:true});
  })()`);
  await js('receiveCalendarChange({sessionId:"fictional-mcp",busy:false})');
  assert.equal(await js('document.querySelector("#event-form")===mcpMeetingForm && mcpMeetingForm.elements.title.value==="Unsaved fictional meeting" && mcpDialog.open'), true);
  assert.equal(await js('state.events[0].id'), 'mcp-event');
  await fs.writeFile(path.join(output, 'preserved-meeting.png'), (await window.webContents.capturePage()).toPNG());
  await js('mcpDialog.close();state.account=null;state.demo=true;window.aster.setUnsavedChanges(false);void 0');
  item.click();
  await waitFor(async () => { try { await fs.stat(path.join(profile, 'mcp-connection.json')); return false; } catch { return true; } });
  await js('settingsModal().then(()=>document.querySelector("#settings-tab-mcp").click())');
  await waitFor(() => js('document.querySelector("[data-mcp-status]").textContent === tr("MCP выключен")'));
  assert.equal(await js('document.querySelector("[data-action=mcp-copy]").disabled'), true);
  assert.equal(await js('document.querySelector("[data-action=mcp-copy-instructions]").disabled'), false);
  assert.equal((await request('tools/call', { name: 'get_account', arguments: {} })).result.isError, true);
  console.log('PASS: native MCP menu, independent stdio harness, mail/calendar tools, disabled access, preserved reader and unsaved mail/meeting drafts.');
}).then(() => finish(0), error => finish(1, error));

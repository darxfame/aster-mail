// Exercise the day overview in real Chromium with fictional mailbox data only.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'aster-day-summary-'));
const baseline = process.argv.includes('--baseline');
app.setPath('userData', profile); app.on('window-all-closed', () => {});
let window;
app.whenReady().then(async () => {
  try {
    window = new BrowserWindow({ width: 1440, height: 900, show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    const js = code => window.webContents.executeJavaScript(code);
    await window.loadFile(path.join(root, 'src/index.html'));
    await js('document.querySelector("[data-action=demo]").click()');
    const output = path.join(root, 'release/day-summary-ui'); await fs.mkdir(output, { recursive: true });
    if (baseline) {
      assert.equal(await js('document.querySelector("#reader").textContent.includes("Место для ваших мыслей")'), true);
      await fs.writeFile(path.join(output, 'before.png'), (await window.webContents.capturePage()).toPNG());
      console.log('PASS: baseline reader is the empty screen.');
      return;
    }
    async function waitFor(expression) {
      for (let i = 0; i < 150; i++) {
        if (await js(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      throw new Error(`Overview did not become ready: ${expression}`);
    }
    await waitFor('Boolean(daySummary?.updated)');
    assert.equal(await js('document.querySelector(".day-summary h2").textContent'), 'Ваш день');
    assert.equal(await js('document.querySelectorAll(".day-mail").length'), 2);
    assert.equal(await js('window.asterDemo.messages.filter(message=>!message.read&&message.folder==="inbox").length'), 2, 'Previewing mail must not mark it read');
    await js(`(() => {
      const start = window.asterCalendar.range(new Date(),'day',timeZone).start;
      const at = (hours,minutes=0) => {const date=civil(start);date.setUTCHours(hours,minutes,0,0);return T.fromWall(date.toISOString().slice(0,19),timeZone,false).toISOString();};
      notificationPreferences.workSchedule={days:[0,1,2,3,4,5,6],start:'09:00',end:'17:00'};
      window.asterDemo.events=[{id:'overview-1',title:'Планирование команды',start:at(9,30),end:at(10,30),showAs:'Busy',response:'Organizer',isOrganizer:true,location:'Переговорная 3'},{id:'overview-2',title:'Обсуждение макетов',start:at(10),end:at(11),showAs:'Busy',response:'Accept',isOrganizer:false},{id:'overview-3',title:'Итоги недели',start:at(13),end:at(13,30),showAs:'Tentative',response:'Tentative',isOrganizer:false},{id:'overview-next',title:'Следующая встреча',start:addDays(at(11),1).toISOString(),end:addDays(at(11,45),1).toISOString(),showAs:'Busy'}];
      resetDaySummary();return refreshDaySummary(true);
    })()`);
    assert.equal(await js('document.querySelectorAll(".day-stats strong")[1].textContent'), '3');
    assert.equal(await js('document.querySelectorAll(".day-stats strong")[2].textContent'), '2 ч');
    assert.equal(await js('document.querySelectorAll(".day-track .day-block").length'), 3, 'Overlapping categories remain visible in separate lanes');
    assert.equal(await js('document.querySelector(".day-rhythm").textContent.includes("25%")'), true);
    assert.equal(await js('document.querySelectorAll(".day-track .day-now").length'), 1);
    const rhythmTime = minute => js(`(() => {
      const now = Date.now;
      Date.now = () => +window.asterWorkSchedule.at(new Date(), ${minute}, timeZone);
      try { updateCurrentTime(); } finally { Date.now = now; }
      const track = document.querySelector('.day-track'), marker = track.querySelector('.day-now');
      return { hidden: marker.hidden, position: marker.style.getPropertyValue('--day-now'), label: track.getAttribute('aria-label') };
    })()`);
    assert.equal((await rhythmTime(539)).hidden, true);
    assert.equal((await rhythmTime(540)).position, '0%');
    const midday = await rhythmTime(780);
    assert.equal(midday.hidden, false);
    assert.equal(midday.position, '50%');
    assert.match(midday.label, /Текущее время: 13:00/);
    assert.equal((await rhythmTime(900)).position, '75%');
    assert.equal((await rhythmTime(1020)).hidden, true);
    await js(`(() => {
      const at = minute => window.asterWorkSchedule.at(new Date(), minute, timeZone);
      window.originalSummaryDay = window.asterDaySummary.day;
      window.asterDaySummary.day = (events, now, zone, work) => originalSummaryDay(events, +at(540), zone, work);
      daySummary.calendar.events.push({id:'unknown', start:at(660).toISOString(), end:at(720).toISOString(), showAs:'Free', showAsKnown:false});
      renderDaySummary();
    })()`);
    assert.equal(await js('document.querySelector(".day-block.unknown")===null'), true);
    assert.equal(await js('getComputedStyle(document.querySelector(".day-block.pending")).backgroundImage.includes("repeating-linear-gradient")'), true);
    for (const kind of ['organized', 'accepted']) {
      assert.equal(await js(`getComputedStyle(document.querySelector('.day-block.${kind}')).backgroundColor === getComputedStyle(document.querySelector('.day-legend .${kind}'),'::before').backgroundColor`), true);
    }
    assert.equal(await js('document.querySelectorAll(".day-stats strong")[2].textContent'), '3 ч');
    assert.equal(await js('document.querySelector(".day-stats").textContent.includes("Время встреч")'), true);
    assert.equal(await js('document.querySelector(".day-window").textContent.includes("13:30–17:00")'), true);
    assert.equal(await js('document.querySelectorAll(".day-stats strong")[3].textContent'), '09:00–09:30');
    assert.equal(await js('document.querySelector(".day-rhythm").textContent.includes("Статус части встреч")'), false);
    await js('daySummary.calendar.events.pop();window.asterDaySummary.day=originalSummaryDay;renderDaySummary();void 0');
    await js('window.expectedOverviewEvent=document.querySelector(".day-meeting").dataset.id;document.querySelector(".day-meeting").click()');
    await waitFor('Boolean(document.querySelector("#modal").open && activeMeeting)');
    assert.equal(await js('activeMeeting.id===expectedOverviewEvent'), true);
    await js('document.querySelector("#modal").close();void 0');
    for (const theme of ['light', 'dark']) {
      await js(`state.theme=${JSON.stringify(theme)};applyTheme();renderDaySummary();void 0`);
      await new Promise(resolve => setTimeout(resolve, 100));
      await rhythmTime(630);
      assert.equal(await js(`(() => {
        const track = document.querySelector('.day-track'), marker = track.querySelector('.day-now');
        const bounds = track.getBoundingClientRect(), line = marker.getBoundingClientRect();
        return line.height === bounds.height && Math.abs(line.left + line.width / 2 - bounds.left - bounds.width * 0.1875) < 1;
      })()`), true, 'Current-time line spans the meeting lanes at the correct position');
      assert.equal(await js('document.querySelector(".day-summary").scrollWidth<=document.querySelector(".day-summary").clientWidth'), true);
      assert.equal(await js('(() => {const values=[...document.querySelectorAll(".day-stats strong")].map(el=>el.getBoundingClientRect().top);return values.length===4 && Math.max(...values)-Math.min(...values)<1;})()'), true, 'All four values share a compact baseline');
      assert.equal(await js('document.querySelector(".day-stats").getBoundingClientRect().height<65'), true, 'Summary metrics use two compact lines');
      assert.equal(await js('document.querySelector(".day-footer").getBoundingClientRect().bottom<=document.querySelector("#reader").getBoundingClientRect().bottom'), true, 'The time zone remains visible without scrolling');
      await fs.writeFile(path.join(output, `${theme}.png`), (await window.webContents.capturePage()).toPNG());
    }
    await js('document.querySelector(".day-mail").click()');
    await waitFor('Boolean(state.selected && document.querySelector("#message-body"))');
    assert.equal(await js('window.asterDemo.messages.find(message=>message.id===state.selected.id).read'), true);
    await js('window.originalBody=document.querySelector("#message-body");renderDaySummary();void 0');
    assert.equal(await js('document.querySelector("#message-body")===originalBody'), true, 'Background summary rendering must preserve the reader');
    await js('compose();void 0');
    await waitFor('Boolean(document.querySelector("#compose-form"))');
    await js('window.originalComposer=document.querySelector("#compose-form");renderDaySummary();void 0');
    assert.equal(await js('document.querySelector("#compose-form")===originalComposer'), true);
    await js('document.querySelector("#modal").close();returnToMailList();void 0');
    await waitFor('Boolean(daySummary?.updated)');
    assert.equal(await js('document.querySelectorAll(".day-mail").length'), 1);
    for (const [width, zoom] of [[1440, 1], [1000, 1], [640, 1], [1280, 2]]) {
      window.setSize(width, 900); window.webContents.setZoomFactor(zoom);
      await new Promise(resolve => setTimeout(resolve, 100));
      await js('document.querySelector("[data-action=day-overview]").click()');
      assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'), true);
      assert.equal(await js('document.querySelector(".day-summary").getBoundingClientRect().width>0'), true, 'Overview is reachable in narrow windows');
      assert.equal(await js('document.querySelector(".day-summary").scrollWidth<=document.querySelector(".day-summary").clientWidth'), true);
      await fs.writeFile(path.join(output, `${width}-${zoom}.png`), (await window.webContents.capturePage()).toPNG());
      await js('returnToMailList();void 0');
    }
    window.setSize(1440, 900); window.webContents.setZoomFactor(1);
    await js('applyLanguage("en");renderDaySummary();void 0');
    assert.equal(await js('document.querySelector(".day-summary h2").textContent'), 'Your day');
    await js('applyLanguage("ru");state.demo=false;state.account={sessionId:"fictional-session"};window.savedApi=api;window.readResolvers=[];api=(op)=>new Promise(resolve=>readResolvers.push({op,resolve}));resetDaySummary();window.pendingOverview=refreshDaySummary(true);void 0');
    await js('state.generation++;readResolvers.forEach(({op,resolve})=>resolve(op==="calendar"?[]:{items:[{id:"stale"}],more:false}));pendingOverview');
    assert.equal(await js('daySummary.mail===undefined'), true, 'Navigation discards delayed reads');
    await js('resetDaySummary();api=savedApi;state.account=null;state.demo=true;void 0');
    assert.equal(await js('daySummary===null'), true);
    await js(`settingsModal(); void 0`);
    await waitFor('Boolean(document.querySelector("#settings-form"))');
    await js(`(() => {
      const form = document.querySelector('#settings-form');
      for (const field of form.querySelectorAll('[name^=day-]')) field.checked = false;
      form.elements.dayNote.value = '<priority>';
      form.elements.mailGrouping.value = 'threads';
      form.elements.undoSendSeconds.value = '5';
      form.requestSubmit();
    })()`);
    await waitFor('!modalBusy && !document.querySelector("#modal").open');
    assert.equal(await js('document.querySelectorAll(".day-stats,.day-columns,.day-rhythm,.day-footer").length'), 0);
    assert.equal(await js('document.querySelector(".day-personal-note").textContent'), '<priority>');
    assert.equal(await js('daySummary===null && undoSendSeconds()===5 && mailThreadsEnabled()'), true);
    await js(`localPreferences.setItem('aster-day-sections', 'shortcuts'); renderDaySummary()`);
    assert.equal(await js('document.querySelectorAll(".day-shortcuts button").length'), 4);
    assert.equal(await js('document.querySelector(".day-columns")'), null);
    await js(`connectedModules = [
      { id: 'fictional.jira', name: 'Jira sprint', enabled: true, error: '', sessionId: 's1', commands: [], views: [{ id: 'today', title: 'Jira sprint', slot: 'day', height: 200 }, { id: 'panel', title: 'Jira', slot: 'panel' }] },
      { id: 'fictional.off', name: 'Off', enabled: false, error: '', sessionId: 's1', commands: [], views: [{ id: 'today', title: 'Off', slot: 'day' }] },
      { id: 'fictional.broken', name: 'Broken', enabled: true, error: 'changed', sessionId: 's1', commands: [], views: [{ id: 'today', title: 'Broken', slot: 'day' }] },
      { id: 'fictional.many', name: 'Many', enabled: true, error: '', sessionId: 's1', commands: [], views: [1, 2, 3, 4].map(n => ({ id: 'd' + n, title: 'Many ' + n, slot: 'day', height: 1000 })) },
    ]; renderDaySummary(); void 0`);
    assert.equal(await js('document.querySelectorAll(".day-modules .module-view-slot").length'), 4, 'Day slot renders at most four module views');
    assert.equal(await js('document.querySelector(".day-modules .module-view-slot").dataset.module'), 'fictional.jira');
    assert.equal(await js('document.querySelector(".day-modules .module-view-slot").dataset.view'), 'today');
    assert.equal(await js('document.querySelector(".day-modules .module-view-slot").style.height'), '200px');
    assert.equal(await js('document.querySelectorAll(".day-modules .module-view-slot")[1].style.height'), '500px');
    assert.equal(await js('document.querySelector(".day-modules").textContent.includes("Off") || document.querySelector(".day-modules").textContent.includes("Broken")'), false);
    assert.equal(await js('document.querySelectorAll(".day-stats,.day-columns,.day-rhythm").length'), 0);
    assert.equal(await js('document.querySelector(".day-modules") !== null && document.querySelector(".day-footer") !== null'), true, 'A day module keeps the overview visible when other sections are off');
    await js(`localPreferences.setItem('aster-day-sections', 'stats,mail,calendar,rhythm,shortcuts'); renderDaySummary(); void 0`);
    assert.equal(await js(`(() => {
      const columns = document.querySelector('.day-columns'), summary = document.querySelector('.day-summary');
      return columns !== null && summary.scrollHeight > summary.clientHeight && columns.getBoundingClientRect().height > 60 && document.querySelector('.day-footer').getBoundingClientRect().height > 0;
    })()`), true, 'A tall day module does not collapse the day overview columns');
    await js(`localPreferences.setItem('aster-day-sections', 'shortcuts'); renderDaySummary(); void 0`);
    await js('applyLanguage("en");renderDaySummary();void 0');
    assert.equal(await js('document.querySelector(".day-modules h3").textContent'), 'Day modules');
    await js('applyLanguage("ru");connectedModules = []; renderDaySummary(); void 0');
    assert.equal(await js('document.querySelector(".day-modules")'), null);
    assert.equal(await js('document.querySelectorAll(".day-shortcuts button").length'), 4);

    await js(`state.messages.slice(0, 2).forEach(message => { message.conversationId = 'fictional-thread'; }); renderMessages()`);
    assert.equal(await js('document.querySelector("[data-action=mail-thread]").getAttribute("aria-expanded")'), 'false');
    await js('document.querySelector("[data-action=mail-thread]").click()');
    assert.equal(await js('document.querySelectorAll(".mail-thread-member").length'), 1);
    await js('document.querySelector(".mail-thread-member .message-open").click()');
    await waitFor('Boolean(state.selected && document.querySelector("#message-body"))');

    await js(`(() => {
      const received = state.selected;
      window.asterDemo.messages.push({ ...received, id: 'thread-sent-fixture', folder: 'sentitems', subject: 'Reply from Sent', read: true });
      document.querySelector('[data-action=mail-conversation]').click();
    })()`);
    assert.match(await js('document.querySelector("[data-conversation-index]").textContent'), /Reply from Sent/);
    await js('document.querySelector("[data-conversation-index]").click()');
    await waitFor('state.selected?.id === "thread-sent-fixture" && Boolean(document.querySelector("#message-body"))');
    assert.equal(await js('state.folder === "inbox" && !state.messages.some(message => message.id === "thread-sent-fixture")'), true);
    await js('document.querySelector("[data-action=important]").click()');
    await waitFor('state.selected?.importance === "High"');
    assert.equal(await js('window.asterDemo.messages.find(message => message.id === "thread-sent-fixture").importance'), 'High');

    await js('localPreferences.setItem("aster-mail-grouping","messages");renderMessages()');
    assert.equal(await js('document.querySelector("[data-action=mail-thread]")'), null);

    window.setSize(760, 570);
    await js(`(async () => {
      await compose();
      const input = document.querySelector('[data-participant-target=to]');
      input.value = 'fictional@example.test';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      window.sentBefore = window.asterDemo.messages.filter(message => message.folder === 'sentitems').length;
      const send = document.querySelector('#compose-form [type=submit]');
      send.scrollIntoView({ block: 'nearest' });
      send.focus({ preventScroll: true });
      send.click();
    })()`);
    await waitFor('Boolean(document.querySelector(".compose-send-delay button"))');
    assert.equal(await js('window.asterDemo.messages.filter(message => message.folder === "sentitems").length === sentBefore'), true);
    assert.equal(await js(`(() => {
      const undo = document.querySelector('.compose-send-delay button'), bounds = undo.getBoundingClientRect();
      return document.activeElement === undo && document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) === undo;
    })()`), true, 'Undo remains visible and clickable after sending from a scrolled dialog');
    await js('document.querySelector(".compose-send-delay button").click()');
    await waitFor('!modalBusy');
    assert.equal(await js('!modalBusy && document.querySelector("#modal").open && document.querySelector("#compose-form").elements.to.value === "fictional@example.test"'), true);
    assert.equal(await js('window.asterDemo.messages.filter(message => message.folder === "sentitems").length === sentBefore'), true);
    await js('sendCompose(false)');
    assert.equal(await js('!document.querySelector("#modal").open && window.asterDemo.messages.filter(message => message.folder === "sentitems").length === sentBefore + 1'), true);

    console.log('PASS: overview counts, overlap scale, read-only previews, message opening, reader/composer preservation, light/dark, narrow/200%, translations and stale-read rejection.');
  } finally { window?.destroy(); await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }); }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });

// Fictional meeting attachments in actual Chromium; never contact a mailbox.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profile = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'aster-meeting-attachments-'));
app.setPath('userData', profile); app.on('window-all-closed', () => {});
let window;
app.whenReady().then(async () => {
  try {
    window = new BrowserWindow({ show: true, width: 1100, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const js = async code => { try { return await window.webContents.executeJavaScript(code); } catch (error) { throw new Error(code.slice(0, 200) + ': ' + error.message); } };
    const waitForViewport = async (width, zoom = 1) => {
      const deadline = Date.now() + 5000;
      const expected = width / zoom;
      while (Date.now() < deadline) {
        if (Math.abs(await js('innerWidth') - expected) <= 2) return;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.fail(`Viewport did not reach ${expected}px, actual width: ${await js('innerWidth')}px`);
    };
    await window.loadFile(path.join(root, 'src/index.html'));
    await js(`document.querySelector('[data-action=demo]').click()`);
    await js(`openMeeting({...window.asterDemo.events[0],attachments:[{id:'agenda',name:'agenda.txt',type:'text/plain',size:40,previewText:'<script>fictional plain text</script>'},{id:'office',name:'agenda.docx',size:40},{id:'picture',name:'picture.png',type:'image/png',size:40,previewUrl:'../assets/icon.png'}]})`);
    assert.equal(await js(`document.querySelectorAll('[data-action=meeting-preview-attachment]').length`), 3);
    assert.equal(await js(`document.querySelectorAll('.meeting-attachments [data-action=attachment]').length`), 3, 'Save remains available');
    const preview = id => js(`handleMeetingAction(document.querySelector('[data-action=meeting-preview-attachment][data-id=${id}]'))`);
    await preview('agenda');
    assert.equal(await js(`document.querySelector('#attachment-preview pre').textContent`), '<script>fictional plain text</script>');
    assert.equal(await js(`document.querySelectorAll('#attachment-preview script').length`), 0);
    const output = path.join(root, 'release/meeting-attachments-ui'); await fs.mkdir(output, { recursive: true });
    for (const theme of ['light', 'dark']) {
      await js(`document.body.classList.toggle('dark', ${theme === 'dark'})`);
      await new Promise(resolve => setTimeout(resolve, 100));
      await fs.writeFile(path.join(output, `${theme}.png`), (await window.webContents.capturePage()).toPNG());
    }
    await js('closeAttachmentPreview()');
    await js(`document.querySelector('.meeting-attachments').scrollIntoView({block:'center'})`);
    await new Promise(resolve => setTimeout(resolve, 100));
    await fs.writeFile(path.join(output, 'meeting-card.png'), (await window.webContents.capturePage()).toPNG());
    assert.equal(await js(`document.querySelector('#modal').open`), true, 'Meeting stays mounted after preview closes');
    await preview('picture');
    assert.equal(await js(`document.querySelector('#attachment-preview img').alt`), 'picture.png');
    await js('closeAttachmentPreview()');
    await preview('office');
    assert.equal(await js(`Boolean(document.querySelector('#attachment-preview'))`), false, 'Office files skip the placeholder preview');
    await js(`closeAttachmentPreview();window.fixtureMeeting=activeMeeting;state.demo=false;state.account={sessionId:'fictional'};window.aster={};window.requests=[];window.originalApi=api;api=async(operation,data)=>{requests.push({operation,data});if(data.action==='open-or-preview')return new Promise(resolve=>window.finishPreview=resolve);return true};void 0`);
    await js(`window.pendingPreview=handleMeetingAction(document.querySelector('[data-action=meeting-preview-attachment][data-id=office]'));void 0`);
    await js(`finishPreview({kind:'external'});pendingPreview`);
    assert.deepEqual(await js('requests.splice(0).map(request => request.data.action)'), ['open-or-preview', 'close']);
    assert.equal(await js(`!document.querySelector('#attachment-preview') && document.querySelector('#modal').open`), true);
    await js(`window.pendingPreview=handleMeetingAction(document.querySelector('[data-action=meeting-preview-attachment][data-id=agenda]'));void 0`);
    assert.equal(await js(`requests[0].data.source.kind`), 'event');
    assert.equal(await js(`requests[0].data.source.id===activeMeeting.id`), true);
    await js(`closeAttachmentPreview();finishPreview({kind:'text',text:'late'});pendingPreview`);
    assert.equal(await js(`Boolean(document.querySelector('#attachment-preview'))`), false, 'Late response cannot restore a closed preview');
    await js(`window.pendingPreview=handleMeetingAction(document.querySelector('[data-action=meeting-preview-attachment][data-id=agenda]'));void 0`);
    await js(`modal('Other view','','');finishPreview({kind:'text',text:'late navigation'});pendingPreview`);
    assert.equal(await js(`Boolean(document.querySelector('#attachment-preview'))`), false);
    await js(`openMeeting(fixtureMeeting)`);
    await js(`window.pendingPreview=handleMeetingAction(document.querySelector('[data-action=meeting-preview-attachment][data-id=picture]'));void 0`);
    await js(`finishPreview({kind:'image',dataURL:'data:text/plain,not-an-image'});pendingPreview`);
    assert.equal(await js(`document.querySelector('#attachment-preview img') === null`), true);
    await js(`closeAttachmentPreview();window.pendingPreview=handleMeetingAction(document.querySelector('[data-action=meeting-preview-attachment][data-id=picture]'));void 0`);
    await js(`finishPreview({kind:'image',dataURL:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII='});pendingPreview`);
    assert.equal(await js(`document.querySelector('#attachment-preview img').alt`), 'picture.png');
    // Existing composer preview remains available.
    await js(`window.aster=null;state.demo=true;state.account=null;api=originalApi;compose('new')`);
    await js(`previewComposeAttachment(new File(['composer text'],'draft.txt',{type:'text/plain'}),null)`);
    assert.equal(await js(`document.querySelector('#attachment-preview pre').textContent`), 'composer text');
    await js(`(() => {
      closeAttachmentPreview(); state.demo = false; state.account = { sessionId: 'fictional', useEws: true };
      requests.length = 0;
      api = async operation => {
        requests.push(operation);
        if (operation === 'eventDetails') return { ...fixtureMeeting, title: 'Fictional meeting', response: 'NoResponseReceived', isOrganizer: false, recurring: true, attachments: [], html: '' };
        if (operation === 'eventConflicts') return { kind: 'unknown', start: fixtureMeeting.start, end: fixtureMeeting.end };
        throw new Error('Unexpected request while opening the meeting');
      };
      return openMeeting(fixtureMeeting);
    })()`);
    const cardGeometry = `(() => {
      const { width, height } = document.querySelector('#modal').getBoundingClientRect();
      return [width, height];
    })()`;
    const ewsSize = await js(cardGeometry);
    await js('state.account.useEws = false; requests.length = 0; openMeeting(fixtureMeeting)');
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts']);
    assert.equal(await js('Boolean(document.querySelector("#meeting-conflicts .meeting-conflicts"))'), false, 'An unknown result does not interrupt the calendar card');
    assert.equal(await js('$("#meeting-conflicts [role=status]").textContent'), await js('tr("Занятость не подтверждена")'));
    assert.equal(await js('document.querySelector(".meeting-card-header h2").textContent'), 'Fictional meeting');
    assert.deepEqual(await js('[...document.querySelectorAll(".meeting-toolbar button")].map(button => button.dataset.action)'),
      ['meeting-local-reminders', 'meeting-edit', 'meeting-reply', 'meeting-reply-all', 'meeting-forward', 'meeting-copy', 'meeting-delete']);
    assert.equal(await js('document.querySelectorAll("#event-rsvp, #meeting-conflicts, #meeting-scope").length'), 3);
    assert.deepEqual(await js(cardGeometry), ewsSize, 'OWA and EWS use the same meeting dialog size');
    await js(`window.pendingMeetingApi = api; api = async (operation, data) => {
      const result = await pendingMeetingApi(operation, data);
      return operation === 'eventDetails' ? { ...result, response: 'Accept' } : result;
    }; requests.length = 0; openMeeting(fixtureMeeting)`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts'], 'An accepted invitation checks availability');
    assert.equal(await js('Boolean(document.querySelector(".meeting-conflicts"))'), false);
    await js(`window.fixtureResponse = ''; window.fixtureCalendarType = 'Occurrence'; api = async (operation, data) => {
      const result = await pendingMeetingApi(operation, data);
      return operation === 'eventDetails' ? { ...result, response: fixtureResponse, calendarType: fixtureCalendarType } : result;
    }; requests.length = 0; openMeeting({ ...fixtureMeeting, response: 'Accept' })`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts'], 'Partial details must not erase a known acceptance');
    assert.equal(await js('$(".meeting-card-header .meeting-status").textContent'), await js('tr("Принято")'));
    await js(`fixtureResponse = 'Unknown'; requests.length = 0; openMeeting({ ...fixtureMeeting, response: 'Accept' })`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts'], 'Unknown must not be interpreted as no reply');
    assert.equal(await js('$(".meeting-card-header .meeting-status").textContent'), await js('tr("Принято")'));
    await js(`fixtureResponse = 'NoResponseReceived'; requests.length = 0; openMeeting({ ...fixtureMeeting, response: 'Accept' })`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts'], 'An explicit fresh response state takes precedence');
    await js(`fixtureCalendarType = 'RecurringMaster'; requests.length = 0; openMeeting(fixtureMeeting)`);
    assert.deepEqual(await js('requests'), ['eventDetails'], 'A recurring series does not request availability');
    assert.equal(await js('Boolean(document.querySelector(".meeting-conflicts"))'), false);
    await js(`fixtureCalendarType = 'Single'; requests.length = 0; openMeeting({ ...fixtureMeeting, calendarType: 'RecurringMaster' })`);
    assert.deepEqual(await js('requests'), ['eventDetails'], 'A series from search stays ineligible when the detail defaults to Single');
    await js('api = pendingMeetingApi; openMeeting(fixtureMeeting)');
    window.setContentSize(1280, 900);
    await waitForViewport(1280);
    const participantsHeight = body => js(`(() => {
      activeMeeting.attendees = Array.from({ length: 60 }, (_, i) => ({ name: 'Participant ' + i }));
      activeMeeting.html = '';
      activeMeeting.body = ${JSON.stringify(body)};
      renderMeetingCard();
      const { width } = document.querySelector('#modal').getBoundingClientRect();
      const list = document.querySelector('.meeting-attendee-scroll');
      return { width, visible: list.clientHeight, total: list.scrollHeight };
    })()`);
    const emptyBody = await participantsHeight('');
    const longBody = await participantsHeight('Fictional agenda\n'.repeat(45));
    assert.ok(emptyBody.width >= 1100, JSON.stringify(emptyBody));
    assert.equal(emptyBody.visible, longBody.visible, 'The people list has its own height regardless of the description');
    assert.ok(emptyBody.visible >= 250 && emptyBody.total > emptyBody.visible, JSON.stringify(emptyBody));
    window.setContentSize(955, 820);
    for (const zoom of [1, 1.5, 2]) {
      window.webContents.setZoomFactor(zoom);
      await waitForViewport(955, zoom);
      const bounds = await js(`(() => {
        const dialog = document.querySelector('#modal');
        const { left, right, width } = dialog.getBoundingClientRect();
        const close = dialog.querySelector('.meeting-card-header [data-action=close]').getBoundingClientRect();
        return { left, right, width, viewport: innerWidth, close: close.right, overflow: dialog.scrollWidth - dialog.clientWidth };
      })()`);
      assert.ok(bounds.left >= 0 && bounds.right <= bounds.viewport && bounds.close <= bounds.right && bounds.overflow <= 1, JSON.stringify({ zoom, ...bounds }));
      assert.ok(bounds.width >= bounds.viewport - 32, JSON.stringify({ zoom, ...bounds }));
    }
    window.webContents.setZoomFactor(1);
    await js(`(() => {
      document.querySelector('#modal').close();
      const { start, end } = fixtureMeeting;
      const invitation = window.asterDemo.messages.find(message => message.meeting);
      state.selected = { ...invitation, meeting: { id: '', start, end } };
      requests.length = 0;
      api = async (operation, data) => {
        if (operation === 'personPhoto') return null;
        requests.push({ operation, data });
        return { kind: 'free', complete: true, start, end };
      };
      return loadReaderMeeting(state.selected, () => true);
    })()`);
    const interval = await js('({ start: fixtureMeeting.start, end: fixtureMeeting.end })');
    assert.deepEqual(await js('requests'), [{ operation: 'eventConflicts', data: interval }]);
    assert.equal(await js('document.querySelector(".meeting-banner .conflict-free strong").textContent === tr("Слот свободен")'), true);
    assert.equal(await js('document.querySelector(".meeting-banner [data-action=rsvp]") === null'), true);
    await js(`(() => {
      state.selected.meeting = { id: '', ...${JSON.stringify(interval)} };
      api = async () => ({ kind: 'unknown', complete: false, ...${JSON.stringify(interval)} });
      return loadReaderMeeting(state.selected, () => true);
    })()`);
    assert.equal(await js('$(".meeting-banner .form-note[role=status]").textContent'), await js('tr("Занятость не подтверждена")'));
    await js(`api = async () => { throw new Error('Calendar temporarily unavailable'); }; loadReaderMeeting(state.selected, () => true)`);
    assert.equal(await js('Boolean($(".meeting-banner")) && !$(".meeting-banner .meeting-conflicts")'), true, 'An unavailable calendar also leaves the invitation readable without a warning');
    await js(`api = async () => ({
      kind: 'busy', complete: false, ...${JSON.stringify(interval)}, conflicts: [{ ...${JSON.stringify(interval)}, title: 'Confirmed overlap' }]
    }); loadReaderMeeting(state.selected, () => true)`);
    assert.equal(await js('$(".meeting-banner .conflict-busy").textContent.includes("Confirmed overlap")'), true);
    await js(`(() => {
      state.selected.meeting = { id: 'linked-invitation', ...${JSON.stringify(interval)} };
      requests.length = 0;
      api = async operation => {
        if (operation === 'personPhoto') return null;
        requests.push(operation);
        if (operation === 'eventConflicts') return { kind: fixtureConflict, complete: fixtureConflict === 'free' };
        if (fixtureResponse === null) throw new Error('Calendar temporarily unavailable');
        return { ...state.selected.meeting, response: fixtureResponse, changeKey: 'fixture' };
      };
      fixtureResponse = 'Accept';
      window.fixtureConflict = 'busy';
      return loadReaderMeeting(state.selected, () => true);
    })()`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts']);
    assert.equal(await js('Boolean(document.querySelector(".meeting-banner .rsvp-answered"))'), true);
    assert.equal(await js('$(".meeting-banner .conflict-busy strong").textContent'), await js('tr("Есть пересечение")'));
    await js(`fixtureResponse = ''; fixtureConflict = 'unknown'; requests.length = 0; loadReaderMeeting(state.selected, () => true)`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts']);
    assert.equal(await js('Boolean(document.querySelector(".meeting-banner .rsvp-answered"))'), true);
    assert.equal(await js('Boolean(document.querySelector(".meeting-banner [role=status]"))'), false);
    await js(`fixtureResponse = 'Unknown'; fixtureConflict = 'free'; requests.length = 0; loadReaderMeeting(state.selected, () => true)`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts']);
    assert.equal(await js('Boolean(document.querySelector(".meeting-banner .rsvp-answered"))'), true);
    assert.equal(await js('$(".meeting-banner .conflict-free strong").textContent'), await js('tr("Слот свободен")'));
    await js(`fixtureResponse = null; requests.length = 0; loadReaderMeeting(state.selected, () => true)`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts']);
    assert.equal(await js('Boolean(document.querySelector(".meeting-banner .rsvp-answered"))'), true);
    await js(`(() => {
      state.selected.meeting = { id: 'linked-invitation', ...${JSON.stringify(interval)} };
      requests.length = 0;
      api = async (operation, data) => {
        if (operation === 'personPhoto') return null;
        requests.push(operation);
        if (operation === 'eventDetails') return { ...state.selected.meeting, response: 'Unknown', changeKey: 'fixture' };
        if (operation === 'eventConflicts') return new Promise(resolve => { window.finishConflicts = resolve; });
        throw new Error('Unexpected request: ' + operation);
      };
      window.pendingConflicts = loadReaderMeeting(state.selected, () => true);
    })()`);
    assert.deepEqual(await js('requests'), ['eventDetails', 'eventConflicts']);
    assert.equal(await js('$(".meeting-banner .form-note[role=status]").textContent'), await js('tr("Проверяем занятость…")'));
    await js(`finishConflicts({ kind: 'busy', complete: false, ...${JSON.stringify(interval)} }); pendingConflicts`);
    assert.equal(await js('$(".meeting-banner .conflict-busy strong").textContent'), await js('tr("Есть пересечение")'));
    assert.equal(await js('document.querySelectorAll(".meeting-banner button[data-action=rsvp]").length'), 4);
    console.log('PASS: meeting previews, responsive dialog, participant scrolling with and without a description, and conflicts for an unlinked invitation.');
  } finally {
    window?.destroy();
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(error => {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });

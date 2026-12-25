// Meeting copy uses fictional demo data and injected IPC only; never real invitations.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
app.setPath('userData', process.argv[2]);
let window;
async function waitFor(expression) {
  for (let i = 0; i < 150; i++) {
    if (await window.webContents.executeJavaScript(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`Meeting copy did not become ready: ${expression}`);
}
app.whenReady().then(async () => {
  let code = 0;
  try {
    window = new BrowserWindow({ width: 1280, height: 900, show: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    const js = async code => {
      const body = code.includes(';') ? `${code};return {value:undefined};` : `return {value:await (${code})};`;
      const result = await window.webContents.executeJavaScript(`(async()=>{try{${body}}catch(error){return {error:error.stack}}})()`);
      if (result.error) throw new Error(result.error);
      return result.value;
    };
    await window.loadFile(path.join(root, 'src/index.html'));
    await js("applyLanguage('ru')");
    await js('document.querySelector("[data-action=demo]").click()');
    await js('timeZone="UTC";state.view="calendar";state.week=new Date("2026-07-14T12:00:00Z");await loadView()');
    await js(`window.sourceMeeting={...structuredClone(window.asterDemo.events[0]),id:'fixture-copy',title:'Fictional review',location:'Room 7',start:'2026-07-14T09:00:00.000Z',end:'2026-07-14T10:30:00.000Z',isOrganizer:true,isMeeting:true,recurring:false,seriesId:undefined,cancelled:false,canModify:true,canDelete:true,attachments:[{id:'a1',name:'fictional.pdf',type:'application/pdf',size:10}],html:'<p>Agenda <b>bold</b></p><img src="https://invalid.example.test/image.png"><script>window.copyInjection=1</script>',body:'',attendees:[{email:'Required@Example.com',name:'Required',role:'required'},{email:'optional@example.com',name:'Optional',role:'optional'},{email:'required@example.com',name:'Duplicate',role:'required'},{email:'room@example.com',name:'Room',role:'resource'},{email:'not-an-email',name:'Broken',role:'required'}]};window.asterDemo.events.push(sourceMeeting);state.week=new Date(sourceMeeting.start);await loadView();window.originalSource=JSON.stringify(sourceMeeting)`);
    await js(`openMeeting(sourceMeeting)`);
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    const toolbar = await js('[...document.querySelectorAll(".meeting-toolbar button")].map(button=>button.dataset.action)');
    assert.equal(toolbar.includes('meeting-copy'), true, 'Meeting dialog offers copy for a non-cancelled meeting');
    assert.equal(toolbar.indexOf('meeting-copy') < toolbar.indexOf('meeting-delete'), true);
    // The demo calendar has no API calls; an injected API must stay unused until submit.
    const before = await js('window.asterDemo.events.length');
    await js('document.querySelector("[data-action=meeting-copy]").click()');
    await waitFor('Boolean(document.querySelector("#event-form")) && !document.querySelector("#event-form").dataset.editing && document.querySelector("#event-form").elements.title.value==="Fictional review"');
    assert.equal(await js('document.querySelector("#modal").classList.contains("meeting-create-dialog")'), true);
    assert.equal(await js('document.querySelector("#modal").classList.contains("meeting-edit-dialog")'), false);
    assert.equal(await js('document.querySelector("#modal .modal-header h2").textContent'), await js('tr("Новая встреча")'));
    assert.deepEqual(await js('["title","location","attendees","body"].map(name=>document.querySelector("#event-form").elements[name].value)'), [
      'Fictional review', 'Room 7', 'Required@Example.com, optional@example.com', 'Agenda bold',
    ]);
    const body = await js('document.querySelector("#event-form").elements.body.value');
    assert.doesNotMatch(body, /<|copyInjection|fictional\.pdf|invalid\.example/);
    assert.equal(await js('typeof window.copyInjection'), 'undefined');
    assert.deepEqual(await js('["start","end"].map(name=>document.querySelector("#event-form").elements[name].value)'), ['2026-07-15T09:00', '2026-07-15T10:30']);
    assert.equal(await js('document.querySelector("#event-form [data-meeting-time=start] [type=date]").value'), '2026-07-15');
    const note = await js('document.querySelector("#event-form [role=status]").textContent');
    assert.match(note, /Копия встречи/); assert.match(note, /Необязательные участники/); assert.match(note, /без корректного email/);
    assert.equal(await js('modalDirty'), true);
    assert.equal(await js('document.activeElement === document.querySelector("#event-form").elements.title'), true);
    assert.equal(await js('window.asterDemo.events.length'), before, 'Opening the copy creates nothing');
    assert.equal(await js('JSON.stringify(sourceMeeting)'), await js('originalSource'), 'Original meeting stays unchanged');
    assert.equal(await js('document.querySelector("#event-form .attachments, #event-form #files")'), null);
    // Closing the filled copy asks before discarding the draft.
    await js('confirm = () => false; window.discardPrompt = 0; window.confirm = message => { discardPrompt++; return false; }; document.querySelector("#modal").dispatchEvent(new Event("cancel", { cancelable: true }))');
    assert.equal(await js('document.querySelector("#modal").open'), true);
    assert.equal(await js('discardPrompt'), 1);
    await js('window.confirm = message => { discardPrompt++; return true; }; document.querySelector("#modal").dispatchEvent(new Event("cancel", { cancelable: true }))');
    await waitFor('!document.querySelector("#modal").open');
    assert.equal(await js('discardPrompt'), 2);

    // Submitting sends one createEvent with the edited time and leaves the source intact.
    await js(`state.demo=false;state.account={server:'https://mail.example.test',username:'fictional',sessionId:'fictional'};window.createCalls=[];api=async(operation,data)=>{
      if(operation==='eventDetails') return {...sourceMeeting,html:'',body:'Agenda text'};
      if(operation==='eventConflicts') return {kind:'free',complete:true,conflicts:[],tentative:[],start:data.start,end:data.end};
      if(operation==='createEvent'){createCalls.push(data);return {id:'created-copy'};}
      if(operation==='events') return [];
      return [];
    };await openMeeting(sourceMeeting)`);
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    await js('document.querySelector("[data-action=meeting-copy]").click()');
    await waitFor('Boolean(document.querySelector("#event-form")) && document.querySelector("#event-form").elements.title.value==="Fictional review"');
    assert.equal(await js('document.querySelector("#event-form").elements.body.value'), 'Agenda text');
    await js(`(() => {
      const form = document.querySelector('#event-form');
      form.elements.title.value = 'Fictional copy edited';
      const start = document.querySelector('[data-meeting-time=start] [data-hour]');
      start.value = '14'; start.dispatchEvent(new Event('input', { bubbles: true }));
      form.requestSubmit();
    })()`);
    await waitFor('createCalls.length === 1 && !document.querySelector("#modal").open');
    assert.deepEqual(await js('createCalls[0]'), {
      title: 'Fictional copy edited', start: '2026-07-15T14:00:00.000Z', end: '2026-07-15T15:30:00.000Z',
      location: 'Room 7', attendees: 'Required@Example.com, optional@example.com', body: 'Agenda text',
    });
    assert.equal(await js('JSON.stringify(sourceMeeting)'), await js('originalSource'), 'Creating the copy does not touch the original');

    // An invitee who cannot modify the meeting can still copy it; the menu entry stays enabled.
    await js(`state.demo=true;state.account=null;window.invited={...structuredClone(sourceMeeting),id:'fixture-invited',isOrganizer:false,canModify:false,canDelete:false,response:'Accepted',organizer:{name:'Organizer',email:'organizer@example.test'},attendees:[...sourceMeeting.attendees,{email:'you@example.com',role:'required'}]};window.asterDemo.events.push(invited);state.week=new Date(invited.start);await loadView();openMeeting(invited)`);
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    assert.equal(await js('document.querySelector("[data-action=meeting-copy]").disabled'), false);
    await js('document.querySelector("#modal").close()');
    await js(`document.querySelector('[data-action=event][data-id=fixture-invited]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:900,clientY:400}))`);
    assert.equal(await js('document.querySelector("[data-calendar-action=meeting-copy]").disabled'), false);
    assert.equal(await js('document.querySelector("[data-calendar-action=meeting-edit]").disabled'), true);
    await js('document.querySelector("[data-calendar-action=meeting-copy]").click()');
    await waitFor('Boolean(document.querySelector("#event-form")) && document.querySelector("#event-form").elements.title.value==="Fictional review"');
    await js('confirm = () => true; document.querySelector("#modal").close()');

    // Cancelled meetings offer no copy in the dialog, the menu or a direct call.
    await js(`window.cancelledMeeting={...structuredClone(sourceMeeting),id:'fixture-cancelled',cancelled:true};window.asterDemo.events.push(cancelledMeeting);state.week=new Date(cancelledMeeting.start);await loadView();openMeeting(cancelledMeeting)`);
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    assert.equal(await js('Boolean(document.querySelector("[data-action=meeting-copy]"))'), false);
    assert.equal(await js('(copyMeeting(), Boolean(document.querySelector("#event-form")))'), false);
    await js('document.querySelector("#modal").close()');
    await js(`document.querySelector('[data-action=event][data-id=fixture-cancelled]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:900,clientY:400}))`);
    assert.equal(await js('document.querySelector("[data-calendar-action=meeting-copy]").disabled'), true);
    console.log('PASS: meeting copy prefill, participant handling, next-day time, dirty draft, single create on submit, invitee access and cancelled meetings.');
  } catch (error) {
    console.error(error);
    code = 1;
  }
  process.send(code, () => process.exit(code));
});

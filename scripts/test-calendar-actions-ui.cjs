// Calendar actions use fictional demo events and injected IPC only; never real invitations.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const javascriptLiteral = require('./javascript-literal.cjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
app.setPath('userData', process.argv[2]);
let window;
async function waitFor(expression) {
  for (let i = 0; i < 150; i++) {
    if (await window.webContents.executeJavaScript(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`Calendar did not become ready: ${expression}`);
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
    await js(`timeZone='UTC';eventModal(new Date('2026-07-14T12:00:00Z'))`);
    const changeMeetingTime = (name, selector, value) => js(`(() => {
      const input = document.querySelector('[data-meeting-time="${name}"] ${selector}');
      input.value = ${javascriptLiteral(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const meetingTimes = () => js(`['start', 'end'].map(name => document.querySelector('#event-form').elements[name].value)`);
    await changeMeetingTime('start', '[data-hour]', '14');
    assert.deepEqual(await meetingTimes(), ['2026-07-14T14:00', '2026-07-14T14:30']);
    await changeMeetingTime('end', '[data-hour]', '15');
    await changeMeetingTime('start', '[type=date]', '');
    assert.deepEqual(await meetingTimes(), ['', '2026-07-14T15:30']);
    await changeMeetingTime('start', '[type=date]', '2026-07-15');
    await changeMeetingTime('start', '[data-minute]', '15');
    assert.deepEqual(await meetingTimes(), ['2026-07-15T14:15', '2026-07-15T15:45']);
    assert.equal(await js(`document.querySelector('[data-meeting-time="end"] [data-minute]').value`), '45');
    await js(`const form = document.querySelector('#event-form'); form.elements.title.value = 'Fictional duration check'; form.requestSubmit()`);
    await waitFor(`!document.querySelector('#modal').open`);
    const created = `window.asterDemo.events.find(event => event.title === 'Fictional duration check')`;
    assert.equal(await js(`${created}.end`), '2026-07-15T15:45:00.000Z');
    await js(`openMeeting(${created})`);
    await js('editMeeting()');
    await changeMeetingTime('start', '[data-hour]', '23');
    assert.deepEqual(await meetingTimes(), ['2026-07-15T23:15', '2026-07-16T00:45']);
    await js(`document.querySelector('#event-form').requestSubmit()`);
    await waitFor(`!modalBusy && ${created}.start === '2026-07-15T23:15:00.000Z'`);
    assert.equal(await js(`${created}.end`), '2026-07-16T00:45:00.000Z');
    await js(`timeZone='America/New_York'; eventModal(new Date('2026-03-08T06:00:00Z'))`);
    await changeMeetingTime('start', '[data-minute]', '45');
    assert.deepEqual(await meetingTimes(), ['2026-03-08T01:45', '2026-03-08T03:15']);
    await js(`document.querySelector('#modal').close()`);
    await js(`timeZone='UTC'`);
    await js(`window.fixtureEvent={...structuredClone(window.asterDemo.events[0]),id:'fixture-occurrence',title:'Вымышленная встреча',isOrganizer:true,isMeeting:true,canDelete:true,recurring:true,calendarType:'Occurrence',seriesId:'fixture-series',attachments:[],attendees:[{email:'fictional@example.test',name:'Участник',role:'required'}]};window.asterDemo.events.push(fixtureEvent,{...structuredClone(fixtureEvent),id:'fixture-other'});state.week=new Date(fixtureEvent.start);state.view='calendar';calendarPreference='week';loadView()`);
    const source = await fs.readFile(path.join(root, 'src/app.js'), 'utf8');
    const navigation = source.slice(source.indexOf('    window.aster.onNavigate(async data => {'), source.indexOf("    try { loginHint = await api('loginHint'); }"));
    await js(`window.navigationTest={onNavigate:callback=>window.navigateFromWidget=callback};${navigation.replace('window.aster.onNavigate', 'window.navigationTest.onNavigate')};void 0`);
    await js(`window.navigationEvent={...structuredClone(fixtureEvent),id:'fixture-navigation',isOrganizer:false,response:'Unknown',recurring:false,seriesId:undefined};window.asterDemo.events.push(navigationEvent)`);
    for (const preference of ['week', 'quarter', 'day', 'auto']) {
      await js(`calendarPreference=${javascriptLiteral(preference)};localPreferences.setItem('aster-calendar-view',calendarPreference);state.view='mail';state.week=new Date('2020-01-01');navigateFromWidget({view:'calendar',date:navigationEvent.start,eventId:navigationEvent.id})`);
      assert.equal(await js('calendarPreference'), preference, 'Opening a meeting preserves the current calendar view');
      assert.equal(await js('document.querySelector("#calendar-mode").value'), preference);
      assert.equal(await js("localPreferences.getItem('aster-calendar-view')"), preference);
      assert.equal(await js('state.week.toISOString()'), await js('new Date(navigationEvent.start).toISOString()'));
      assert.equal(await js('activeMeeting.id'), 'fixture-navigation');
      if (preference === 'week') {
        assert.equal(await js(`document.querySelectorAll('[data-action=rsvp][data-response=AcceptItem]').length`), 2);
        await js(`document.querySelector('[data-action=rsvp][data-send-response=false]').click()`);
        await waitFor(`!document.querySelector('#modal').open && state.events.some(event=>event.id==='fixture-navigation' && event.response==='Accept')`);
        assert.equal(await js('document.querySelector("#calendar-mode").value'), preference, 'Accepting the meeting preserves the calendar view');
      } else await js(`document.querySelector('#modal').close()`);
    }
    await js(`window.asterDemo.events=window.asterDemo.events.filter(event=>event.id!=='fixture-navigation');calendarPreference='week';await loadView()`);
    const menu = () => js(`document.querySelector('[data-action=event][data-id=fixture-occurrence]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:900,clientY:400}))`);
    await menu();
    assert.equal(await js('document.querySelectorAll(".calendar-context-menu [role=menuitem]").length>=6'), true);
    assert.equal(await js('document.querySelector(".calendar-context-menu").contains(document.activeElement)'), true);
    await js('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))');
    assert.equal(await js('Boolean(document.querySelector(".calendar-context-menu"))'), false);
    assert.equal(await js('document.activeElement.dataset.id'), 'fixture-occurrence');
    await menu();
    const output=path.join(root,'release/calendar-actions-ui');await fs.mkdir(output,{recursive:true});
    await new Promise(resolve=>setTimeout(resolve,100));
    await fs.writeFile(path.join(output,'context-menu.png'),(await window.webContents.capturePage()).toPNG());
    await js('document.querySelector("[data-calendar-action=meeting-delete]").click()');
    await waitFor('Boolean(document.querySelector("#meeting-removal-form"))');
    assert.equal(await js('document.querySelector("#modal").textContent.includes("только выбранный повтор")'),true);
    assert.equal(await js('document.querySelector("#modal").textContent.includes("Exchange отправит отмену всем участникам")'),true);
    assert.equal(await js('window.asterDemo.events.some(event=>event.id==="fixture-occurrence")'),true,'Opening confirmation must not remove anything');
    await js('document.querySelector("#meeting-removal-form").requestSubmit()');
    await waitFor('!modalBusy && !document.querySelector("#modal").open');
    assert.equal(await js('window.asterDemo.events.some(event=>event.id==="fixture-occurrence")'),false);
    assert.equal(await js('window.asterDemo.events.some(event=>event.id==="fixture-other")'),true);
    await js('openMeeting(state.events.find(event=>event.id==="fixture-other"))');
    assert.equal(await js('Boolean(document.querySelector("[data-action=meeting-delete]"))'),true);
    await js('document.querySelector("#meeting-scope").value="series";document.querySelector("[data-action=meeting-delete]").click()');
    await waitFor('Boolean(document.querySelector("#meeting-removal-form"))');
    assert.equal(await js('document.querySelector("#modal").textContent.includes("весь ряд")'),true);
    await js('document.querySelector("#meeting-removal-form").requestSubmit()');
    await waitFor('!modalBusy && !document.querySelector("#modal").open');
    assert.equal(await js('window.asterDemo.events.some(event=>event.seriesId==="fixture-series")'),false);
    await js(`window.invited={...structuredClone(fixtureEvent),id:'fixture-invited',isOrganizer:false,recurring:false,seriesId:undefined,
      organizer:{name:'Организатор',email:'organizer@example.test'},
      attendees:[...fixtureEvent.attendees,{email:'you@example.com',role:'required'},{email:'optional@example.test',role:'optional'}]};
      window.asterDemo.events.push(invited);openMeeting(invited)`);
    await js('document.querySelector("[data-action=meeting-reply-all]").click()');
    await waitFor('Boolean(document.querySelector("#compose-form #compose-body[contenteditable]"))');
    assert.deepEqual(await js('["to","cc","subject"].map(name => document.querySelector("#compose-form").elements[name].value)'),
      ['organizer@example.test, fictional@example.test', 'optional@example.test', 'Re: Вымышленная встреча']);
    assert.equal(await js('Boolean(document.querySelector("#files") && document.querySelector("[data-action=save-draft]"))'), true);
    await js('document.querySelector("[data-action=meeting-return]").click()');
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    await js('document.querySelector("[data-action=meeting-reply]").click()');
    await waitFor('Boolean(document.querySelector("#compose-form"))');
    assert.equal(await js('document.querySelector("#compose-form").elements.to.value'), 'organizer@example.test');
    await js('document.querySelector("[data-action=meeting-return]").click()');
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    await js('document.querySelector("[data-action=meeting-forward]").click()');
    await waitFor('Boolean(document.querySelector("#compose-form"))');
    assert.equal(await js('document.querySelector("#compose-form").elements.to.value'), '');
    await js('document.querySelector("[data-action=meeting-return]").click()');
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    await js(`document.querySelector('#modal').close();
      state.demo=false;state.account={server:'https://mail.example.test',username:'fictional',sessionId:'fictional'};
      window.meetingWrites=[];window.occurrence={...invited,recurring:true,changeKey:'occurrence-key'};
      api=async(operation,data)=>{
        if(operation==='eventDetails') return data.scope==='series'
          ? {...occurrence,id:'fixture-master',changeKey:'master-key',title:'Вымышленный ряд'} : occurrence;
        if(operation==='identity') return {emails:['you@example.com']};
        if(operation==='send') { meetingWrites.push(data); return true; }
        return [];
      };
      await openMeeting(occurrence);
      document.querySelector('#meeting-scope').value='series';document.querySelector('[data-action=meeting-reply-all]').click()`);
    await waitFor('Boolean(document.querySelector("#compose-form"))');
    assert.match(await js('document.querySelector("#modal .modal-header").textContent'), /Вымышленный ряд · весь ряд/);
    await fs.writeFile(path.join(output, 'meeting-reply-all.png'), (await window.webContents.capturePage()).toPNG());
    await js(`document.querySelector('#compose-body').innerHTML='<strong>Fictional reply</strong>';
      document.querySelector('#compose-form').requestSubmit()`);
    await waitFor('meetingWrites.length === 1 && !document.querySelector("#modal").open');
    const sentMeeting = await js('meetingWrites[0]');
    assert.equal(sentMeeting.kind, 'reply-all');
    assert.deepEqual(sentMeeting.meeting, {
      reference: { id: 'fixture-invited', changeKey: 'occurrence-key' }, scope: 'series',
      expectedChangeKey: 'master-key', automaticRecipients: false,
    });
    assert.match(sentMeeting.bodyHtml, /<strong>Fictional reply<\/strong>/);
    await js(`state.demo=true;state.account=null;openMeeting(invited)`);
    await js(`state.demo=false;state.account={server:'https://mail.example.test',username:'fictional',sessionId:'fictional'};state.view='mail';api=async (operation,data)=>{if(operation==='respond'){window.rsvpWrite=data;return {status:'accepted'};}return [];};`);
    await js(`document.querySelector('[data-action=rsvp][data-send-response=false]').click()`);
    await waitFor(`window.rsvpWrite && !document.querySelector('#modal').open`);
    assert.deepEqual(await js('window.rsvpWrite'), { ref: { id: 'fixture-invited', changeKey: 'demo-version' }, response: 'AcceptItem', sendResponse: false, scope: 'single' });
    await js(`document.querySelector('#modal-content').insertAdjacentHTML('beforeend', '<select id="meeting-scope"><option>series</option></select>');
      const invitation = document.createElement('div');
      invitation.innerHTML = rsvpButtons('fixture-mail-invite', 'invite-version', false, 'Unknown');
      await handleAction(invitation.querySelector('[data-send-response=false]'));`);
    assert.deepEqual(await js('window.rsvpWrite'), { ref: { id: 'fixture-mail-invite', changeKey: 'invite-version' }, response: 'AcceptItem', sendResponse: false, scope: 'single' });
    await js(`state.demo=true;state.account=null;state.view='calendar';openMeeting(invited)`);
    await js('document.querySelector("[data-action=meeting-delete]").click()');
    await waitFor('Boolean(document.querySelector("#meeting-removal-form"))');
    assert.equal(await js('document.querySelector("#modal").textContent.includes("Ответ организатору не отправляется")'),true);
    await js('document.querySelector("[data-action=meeting-return]").click()');
    await waitFor('document.querySelector("#modal").dataset.meetingCard==="true"');
    await js('activeMeeting.canDelete=false;renderMeetingCard()');
    assert.equal(await js('document.querySelector("[data-action=meeting-delete]").disabled'),true);
    // A lost response leaves the confirmation disabled; another submit cannot repeat the write.
    await js(`document.querySelector('#modal').close();state.demo=false;state.account={server:'https://mail.example.test',username:'fictional',sessionId:'fictional'};window.removeCalls=0;api=async operation=>{if(operation==='eventDetails')return {...invited,changeKey:'fresh'};if(operation==='removeEvent'){removeCalls++;throw new Error('Fictional lost removal response');}return [];};openMeeting(invited)`);
    await js('document.querySelector("[data-action=meeting-delete]").click()');
    await waitFor('Boolean(document.querySelector("#meeting-removal-form"))');
    await js('document.querySelector("#meeting-removal-form").requestSubmit()');
    await waitFor('!modalBusy && Boolean(document.querySelector("#meeting-removal-form .form-error").textContent)');
    assert.equal(await js('document.querySelector("#meeting-removal-form [type=submit]").disabled'),true);
    await js('document.querySelector("#meeting-removal-form").requestSubmit()');
    assert.equal(await js('removeCalls'),1);
    await js(`document.querySelector('#modal').close();
      window.proposalMail = { id: 'proposal', changeKey: 'mail-key', subject: 'New Time Proposed', date: '2026-07-14T12:00:00Z', from: { email: 'fictional@example.test' }, to: [], cc: [], bcc: [], attachments: [], meetingResponse: true, text: 'Fictional proposal' };
      window.proposed = { start: '2026-07-14T14:00:00.000Z', end: '2026-07-14T15:00:00.000Z', calendarId: 'occurrence' };
      window.proposedEvent = { id: 'occurrence', changeKey: 'event-key', start: '2026-07-14T12:00:00.000Z', end: '2026-07-14T13:00:00.000Z', calendarType: 'Occurrence', isOrganizer: true };
      window.proposalCalls = [];
      api = async (operation, data) => {
        if (operation === 'message') return structuredClone(proposalMail);
        if (operation === 'meetingProposal') return structuredClone(proposed);
        if (operation === 'eventDetails') return structuredClone(proposedEvent);
        if (operation === 'updateEvent' || operation === 'move') proposalCalls.push({ operation, data });
        if (operation === 'folders') return [];
        if (operation === 'messages') return { items: [], more: false };
      };
      state.selected = null; state.query = ''; state.folder = 'inbox'; state.view = 'mail';
      state.messages = [proposalMail]; renderMail(); await openMessage(proposalMail.id, state.generation, { markRead: false });`);
    assert.match(await js(`document.querySelector('.meeting-banner').textContent`), /12:00–13:00[\s\S]*14:00–15:00/);
    assert.equal(await js(`Boolean(document.querySelector('[data-action="rsvp"]'))`), false);
    await js(`document.querySelector('[data-action="accept-meeting-time"]').click()`);
    await waitFor(`document.querySelector('.meeting-banner').textContent.includes('Встреча уже стоит на это время')`);
    assert.deepEqual(await js('proposalCalls'), [{ operation: 'updateEvent', data: {
      ref: { id: 'occurrence', changeKey: 'event-key' }, expectedChangeKey: 'event-key', scope: 'single',
      changes: { start: '2026-07-14T14:00:00.000Z', end: '2026-07-14T15:00:00.000Z' }, sendUpdates: 'all',
    } }]);
    await js(`proposedEvent.isOrganizer = false; await openMessage(proposalMail.id, state.generation, { markRead: false });`);
    assert.equal(await js(`document.querySelectorAll('[data-action="accept-meeting-time"], [data-action="decline-meeting-time"]').length`), 0);
    await js(`proposedEvent.isOrganizer = true; await openMessage(proposalMail.id, state.generation, { markRead: false }); document.querySelector('[data-action="decline-meeting-time"]').click();`);
    await waitFor(`proposalCalls.length === 2`);
    assert.deepEqual(await js('proposalCalls[1]'), { operation: 'move', data: { ref: { id: 'proposal', changeKey: 'mail-key' }, folder: 'archive' } });
    await js(`localValues[colleaguesKey()] = JSON.stringify([{ name: 'Ирина из коллег', email: 'irina@example.test' }]);
      state.contacts = [];
      api = async (operation, data) => operation === 'contacts' && data.query === 'Ирина'
        ? new Promise(resolve => { window.finishParticipantSearch = resolve; }) : [];
      eventModal();
      const input = document.querySelector('#event-form input[name="attendees"]');
      input.focus(); input.value = 'Ирина'; input.setSelectionRange(5, 5);
      input.dispatchEvent(new Event('input', { bubbles: true }));`);
    await waitFor(`typeof finishParticipantSearch === 'function'`);
    const suggestions = `Array.from(document.querySelectorAll('#event-form .recipient-option strong'), row => row.textContent)`;
    assert.deepEqual(await js(suggestions), ['Ирина из коллег']);
    const key = name => js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${name}', bubbles: true, cancelable: true }))`);
    await key('ArrowDown');
    await js(`finishParticipantSearch({ items: [
      { name: 'Ирина из Exchange', email: 'exchange@example.test', source: 'directory' },
      { name: 'Дубликат из Exchange', email: 'IRINA@example.test', source: 'directory' }
    ] })`);
    await waitFor(`document.querySelectorAll('#event-form .recipient-option').length === 2`);
    assert.deepEqual(await js(suggestions), ['Ирина из коллег', 'Ирина из Exchange']);
    assert.deepEqual(await js(`[...document.querySelectorAll('#event-form .recipient-option .avatar')].map(a => a.textContent)`), ['ИИ', 'ИИ']);
    await key('Enter');
    assert.equal(await js(`document.querySelector('#event-form').elements.attendees.value`), 'irina@example.test, ');
    console.log('PASS: saved colleagues stay above delayed Exchange results, duplicate addresses are removed, and Enter selects the highlighted colleague.');
    await js(`document.querySelector('#modal').close(); state.demo = true;
      window.avatarMeeting = { ...fixtureEvent, attendees: [{ name: 'Иванова Анна Петровна', email: 'anna@example.test', role: 'required' }] };
      openMeeting(avatarMeeting)`);
    assert.equal(await js(`document.querySelector('.meeting-attendee-scroll .avatar').textContent`), 'ИА');
    const attendeeAvatar = await js(`(() => {
      const avatar = document.querySelector('.meeting-attendee-scroll .avatar'), rect = avatar.getBoundingClientRect()
      const style = getComputedStyle(avatar), response = getComputedStyle(avatar.parentElement.querySelector(':scope > div > span'))
      const range = document.createRange()
      range.selectNodeContents(avatar)
      const text = range.getBoundingClientRect()
      return { display: style.display, placeItems: style.placeItems, marginTop: style.marginTop, fontSize: style.fontSize,
        lineHeight: style.lineHeight, color: style.color, square: Math.abs(rect.width - rect.height) < 1,
        centered: Math.abs((text.left + text.right) / 2 - (rect.left + rect.right) / 2) < 1 && Math.abs((text.top + text.bottom) / 2 - (rect.top + rect.bottom) / 2) < 1,
        responseDisplay: response.display, responseMarginTop: response.marginTop, responseFontSize: response.fontSize }
    })()`);
    assert.deepEqual(attendeeAvatar, { display: 'grid', placeItems: 'center', marginTop: '0px', fontSize: '11px',
      lineHeight: '11px', color: 'rgb(108, 82, 200)', square: true, centered: true,
      responseDisplay: 'block', responseMarginTop: '4px', responseFontSize: '12px' });
    await js('editMeeting()');
    assert.deepEqual(await js(`((avatar) => [avatar.textContent, avatar.dataset.personEmail])(document.querySelector('.participant-card .avatar'))`),
      ['ИА', 'anna@example.test']);
    console.log('PASS: rich meeting replies and forwarding, series scope, meeting duration, proposed time actions, calendar navigation, removal permissions and protection against replay.');
  } catch (error) {
    console.error(error);
    code = 1;
  }
  process.send(code, () => process.exit(code));
});

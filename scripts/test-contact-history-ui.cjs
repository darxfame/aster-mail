// Actual contact card and composer, fictional data and an isolated Electron profile.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
app.setPath('userData', process.argv[2]); app.on('window-all-closed', () => {});
let window;
async function waitFor(expression) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await window.webContents.executeJavaScript(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error(`UI did not become ready: ${expression}`);
}
app.whenReady().then(async () => {
  let code = 0;
  try {
    window = new BrowserWindow({ width: 1280, height: 850, show: false, webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    } });
    const js = code => window.webContents.executeJavaScript(code);
    await window.loadFile(path.join(root, 'src/index.html')); await waitFor('Boolean(document.querySelector("[data-action=demo]"))');
    await js('applyLanguage("ru"); document.querySelector("[data-action=demo]").click()'); await waitFor('state.demo && state.messages.length>0');
    await js(`state.view='contacts';loadView()`);
    assert.equal(await js('Boolean(document.querySelector("#colleagues-list [data-action=open-colleague]"))'), true, 'Pinned colleagues must be clickable');
    assert.equal(await js('$("#colleagues-list .avatar").textContent'), 'АС');
    assert.equal(await js('$(".contact-card .avatar").textContent'), 'АС');
    const output = path.join(root, 'release/contact-history-ui'); await fs.mkdir(output, { recursive: true });
    for (const width of [1280, 640]) {
      window.setSize(width, 850); await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(await js('document.querySelector(".colleagues-panel").scrollWidth<=document.querySelector(".colleagues-panel").clientWidth+1'), true);
      await fs.writeFile(path.join(output, `colleagues-${width}.jpg`), (await window.webContents.capturePage()).toJPEG(85));
    }
    await js("document.body.classList.add('dark')");
    const list = await js(`(() => {
      const { x, y, width, height } = $('#colleagues-list').getBoundingClientRect();
      return { x: Math.ceil(x), y: Math.ceil(y), width: Math.floor(width), height: Math.floor(height) };
    })()`);
    await fs.writeFile(path.join(output, 'avatars-dark.png'), (await window.webContents.capturePage(list)).toPNG());
    await js("document.body.classList.remove('dark')");
    window.setSize(1280, 850);
    await js(`document.querySelector('#colleagues-list [data-action=open-colleague]').click()`);
    await waitFor('Boolean(currentContactCard()) && document.querySelector(".contact-history").getAttribute("aria-busy")!=="true"');
    assert.equal(await js('currentContactCard().person.email===colleagues()[0].email'), true);
    assert.equal(await js('$(".contact-detail .avatar").textContent'), 'АС');
    assert.equal(await js('document.querySelector("[data-action=pin-card-contact]").disabled'), true, 'A pinned colleague is already in colleagues');
    assert.equal(await js('Boolean(document.querySelector(".contact-history-message"))'), true);
    assert.equal(await js('Boolean($(".contact-history > p.form-note:not([role])"))'), false);
    await js(`document.querySelector('[data-action=refresh-card-contact]').click()`);
    await waitFor('document.querySelector("[data-contact-field=status]").textContent.includes("Сведения из справочника")');
    await js(`document.querySelector('[data-history-refresh]').click()`);
    await waitFor('document.querySelector(".contact-history").getAttribute("aria-busy")!=="true"');
    assert.equal(await js('Boolean(document.querySelector(".contact-history-message"))'), true);
    await js(`document.querySelector('[data-action=write-card-contact]').click()`);
    await waitFor('Boolean(document.querySelector("#compose-form"))');
    assert.equal(await js('document.querySelector("#compose-form").elements.to.value'), await js('colleagues()[0].email'));
    await js(`setModalDirty(false);document.querySelector('#modal').close();document.querySelector('#colleagues-list [data-action=plan-colleague]').click()`);
    assert.equal(await js('document.querySelector("#event-form").elements.attendees.value'), await js('colleagues()[0].email'));
    await js(`document.querySelector('#modal').close();window.colleagueCount=colleagues().length;window.otherColleague=colleagues()[1].email;document.querySelectorAll('#colleagues-list [data-action=remove-colleague]')[1].click()`);
    await waitFor('colleagues().length===colleagueCount-1');
    assert.equal(await js('Boolean(currentContactCard())'), false, 'Removing a colleague does not open their card');
    assert.equal(await js('colleagues().some(person=>person.email===otherColleague)'), false);
    const openTeam = (selector, name) => js(`$(${JSON.stringify(selector)}).click();$('#colleague-team-form').elements.name.value=${JSON.stringify(name)}`);
    const saveTeam = () => js('$("#colleague-team-form").requestSubmit()');
    await openTeam('[data-action=new-colleague-team]', 'Дизайн <UI>');
    await saveTeam();
    await waitFor('$("#colleague-team-form .form-error").textContent.includes("Выберите")');
    await js('document.querySelectorAll("#colleague-team-form [name=member]").forEach((input, index) => { input.checked = index < 2; })');
    await saveTeam(); await waitFor('!$("#modal").open');
    assert.deepEqual(await js('[...document.querySelectorAll(".colleague-team h3")].map(h=>h.textContent)'), ['Дизайн <UI>', 'Без команды']);
    await openTeam('[data-action=new-colleague-team]', 'ДИЗАЙН <UI>');
    await js('$("#colleague-team-form [name=member]").checked=true');
    await saveTeam();
    await waitFor('$("#colleague-team-form .form-error").textContent.includes("уже есть")');
    await js('$("#colleague-team-form").elements.name.value="Разработка"');
    await saveTeam(); await waitFor('!$("#modal").open');
    assert.deepEqual(await js('colleagues().map(person=>person.team || "")'), ['Разработка', 'Дизайн <UI>', '']);
    await openTeam('[data-team="Разработка"]', 'Платформа');
    assert.equal(await js('$("#colleague-team-form [name=member]").checked'), true);
    await saveTeam(); await waitFor('!$("#modal").open');
    await js('saveColleagues(colleagues().map(({name,email,company})=>({name,email,company}))).then(()=>loadView())');
    assert.equal(await js('colleagues()[0].team'), 'Платформа');
    for (const width of [1280, 640]) {
      window.setSize(width, 850); await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(await js('$(".colleagues-panel").scrollWidth<=$(".colleagues-panel").clientWidth+1'), true);
      await fs.writeFile(path.join(output, `colleague-teams-${width}.jpg`), (await window.webContents.capturePage()).toJPEG(85));
    }
    window.setSize(1280, 850);
    await openTeam('[data-team="Платформа"]', 'Платформа');
    await new Promise(resolve => setTimeout(resolve, 100));
    await fs.writeFile(path.join(output, 'colleague-team-editor.jpg'), (await window.webContents.capturePage()).toJPEG(85));
    await js('$("#colleague-team-form [value=remove]").click()');
    await waitFor('!$("#modal").open');
    assert.equal(await js('colleagues().length === colleagueCount-1 && !colleagues()[0].team'), true);
    // Colleague tags: chips stay escaped, editing persists, validation and stale-guard hold, search matches tags.
    const tagsByEmail = email => `colleagues().find(person => person.email === '${email}').tags`;
    const chips = '[...document.querySelectorAll("#colleagues-list .colleague-row")].map(row => [...row.querySelectorAll(".colleague-tag")].map(tag => tag.textContent))';
    const editButton = email => `document.querySelector("#colleagues-list [data-action=edit-colleague-tags][data-email='${email}']")`;
    assert.deepEqual(await js(chips), [['Дизайнер'], ['Руководитель продукта'], ['Аналитик']]);
    await js(`${editButton('elena@example.com')}.click()`);
    assert.equal(await js('$("#colleague-tags-form [name=tags]").value'), 'Дизайнер');
    await js(`$("#colleague-tags-form [name=tags]").value="Роль <lead>, Москва\\nроль <LEAD>";$("#colleague-tags-form").requestSubmit()`);
    await waitFor('!$("#modal").open');
    assert.deepEqual(await js(tagsByEmail('elena@example.com')), ['Роль <lead>', 'Москва']);
    assert.deepEqual(await js(chips), [['Роль <lead>', 'Москва'], ['Руководитель продукта'], ['Аналитик']]);
    assert.equal(await js('document.querySelectorAll("#colleagues-list .colleague-tag lead, #colleagues-list .colleague-tag strong").length'), 0, 'Tags are rendered as escaped text');
    assert.equal(await js('colleagues().find(person => person.email === "elena@example.com").company === "Дизайн" && colleagues().find(person => person.email === "anna@example.com").tags.join() === "Руководитель продукта" && colleagues().length === colleagueCount - 1'), true, 'Tag edits keep other fields and colleagues');
    await js(`${editButton('elena@example.com')}.click()`);
    await js('$("#colleague-tags-form [name=tags]").value=Array.from({length:13},(_,i)=>"тег"+i).join(",");$("#colleague-tags-form").requestSubmit()');
    await waitFor('$("#colleague-tags-form .form-error").textContent.includes("до 12 тегов")');
    await js('$("#colleague-tags-form [name=tags]").value="x".repeat(41);$("#colleague-tags-form").requestSubmit()');
    await waitFor('$("#colleague-tags-form .form-error").textContent.includes("до 40 символов")');
    assert.equal(await js('$("#modal").open && colleagues().find(person => person.email === "elena@example.com").tags.length===2'), true);
    await js('saveColleagues(colleagues().map(person=>person.email==="anna@example.com"?{...person,tags:["Руководитель группы"]}:person))');
    await js('$("#colleague-tags-form [name=tags]").value="Аналитик";$("#colleague-tags-form").requestSubmit()');
    await waitFor('$("#colleague-tags-form .form-error").textContent.includes("Список коллег изменился")');
    assert.equal(await js(tagsByEmail('elena@example.com') + '.join()'), 'Роль <lead>,Москва');
    assert.deepEqual(await js(tagsByEmail('anna@example.com')), ['Руководитель группы']);
    await js('$("#modal").close()');
    await js(`(()=>{const input=document.querySelector('#search');input.focus();input.value='москва';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await waitFor("!document.querySelector('#people-search-suggestions').hidden && Boolean(document.querySelector('#people-search-suggestions .people-suggestion'))");
    assert.match(await js('document.querySelector("#people-search-suggestions .people-suggestion").textContent'), /Елена Козлова.*Москва/);
    await js("document.querySelector('#search').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));state.query='';document.querySelector('#search').value='';loadView()");
    for (const width of [1280, 640]) {
      window.setSize(width, 850); await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(await js('$(".colleagues-panel").scrollWidth<=$(".colleagues-panel").clientWidth+1'), true, 'Colleague tags must not overflow at ' + width);
      await fs.writeFile(path.join(output, `colleague-tags-${width}.jpg`), (await window.webContents.capturePage()).toJPEG(85));
    }
    window.setSize(1280, 850);
    await js('document.querySelector("#colleagues-list [data-action=open-colleague][data-email=\'elena@example.com\']").click()');
    await waitFor('Boolean(currentContactCard())');
    assert.deepEqual(await js('[...document.querySelectorAll(".contact-detail .contact-tags .colleague-tag")].map(tag => tag.textContent)'), ['Роль <lead>', 'Москва']);
    await js('document.querySelector("[data-action=edit-card-tags]").click()');
    await waitFor('Boolean(document.querySelector("#colleague-tags-form"))');
    await js('$("#colleague-tags-form [name=tags]").value="";$("#colleague-tags-form").requestSubmit()');
    await waitFor('!$("#modal").open');
    assert.deepEqual(await js(tagsByEmail('elena@example.com')), []);
    assert.equal(await js('document.querySelectorAll("#colleagues-list .colleague-row")[0].querySelectorAll(".colleague-tag").length'), 0);
    assert.equal(await js('colleagues().find(person => person.email === "elena@example.com").company === "Дизайн" && colleagues().length === colleagueCount - 1 && colleagues().find(person => person.email === "elena@example.com").tags.length === 0'), true, 'Clearing tags keeps the rest of the colleague entry');
    await js(`state.view='mail';loadView()`);
    await js(`window.fixtureId=state.messages[0].id;openMessage(fixtureId)`);
    assert.equal(await js('$(".sender-detail > .avatar").textContent'), await js('initials(state.selected.from.name)'));
    await js(`window.originalReader=document.querySelector('#reader');for(let i=0;i<54;i++)window.asterDemo.messages.push({id:'history-'+i,subject:'History '+i,folder:'inbox',date:new Date(Date.now()-i*60000).toISOString(),from:{name:'Anna',email:'anna@example.com'},to:[],cc:[],read:false,text:'Fictional mail',attachments:[]});window.asterDemo.messages.push({id:'wrong-address',subject:'anna@example.com',folder:'inbox',date:new Date().toISOString(),from:{name:'Anna',email:'anna@example.com.other'},to:[],cc:[],bcc:[{email:'anna@example.com'}],read:false});document.querySelector('[data-action=open-mail-person][data-group=from]').click()`);
    await waitFor('Boolean(document.querySelector(".contact-history-message")) && document.querySelector(".contact-history").getAttribute("aria-busy")!=="true"');
    assert.equal(await js('document.querySelectorAll(".contact-history-message").length'), 50);
    assert.equal(await js('Boolean(document.querySelector("[data-history-id=wrong-address]"))'), false);
    assert.equal(await js('originalReader===document.querySelector("#reader")'), true);
    assert.equal(await js('Boolean(document.querySelector("[data-history-more]"))'), false);
    await js(`const dialog=$('#modal');dialog.scrollTop=dialog.scrollHeight-dialog.clientHeight-300`);
    await waitFor('document.querySelectorAll(".contact-history-message").length>50');

    for (const [width, scale] of [[1280, 1], [1280, 2], [640, 1]]) {
      window.setSize(width, 850); window.webContents.setZoomFactor(scale); await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'), true);
      assert.equal(await js('document.querySelector(".contact-history").scrollWidth<=document.querySelector(".contact-history").clientWidth+1'), true);
      await fs.writeFile(path.join(output, `contact-${width}-${scale * 100}.jpg`), (await window.webContents.capturePage()).toJPEG(85));
    }
    window.setSize(1280, 850); window.webContents.setZoomFactor(1);
    await js(`document.querySelector('[data-history-id=history-0]').click()`); await waitFor('state.selected?.id==="history-0"');
    assert.equal(await js('state.selected.read'), false, 'Opening a related original must not mark read');
    await js(`openContactCard({name:'No SMTP',email:''})`);
    assert.equal(await js('$(".contact-history [role=status]").textContent'), 'У контакта нет действительного адреса почты.');
    assert.equal(await js('$("[data-history-refresh]").hidden'), true);
    await js(`document.querySelector('#modal').close();state.demo=false;state.account={sessionId:'fixture-alice'};window.pendingHistory=[];api=async(operation)=>{if(operation==='contactHistory')return new Promise(resolve=>pendingHistory.push(resolve));return {items:[]};};openContactCard({name:'First',email:'one@example.com'})`);
    await waitFor('pendingHistory.length===1');
    await js(`document.querySelector('#modal').close();openContactCard({name:'Second',email:'two@example.com'});pendingHistory[0]({items:[{id:'late',subject:'Wrong person',date:new Date().toISOString(),from:{name:'Wrong',email:'one@example.com'},role:'from'}],nextOffset:50,more:false,checked:1})`);
    await waitFor('pendingHistory.length===2');
    assert.equal(await js('document.querySelectorAll(".contact-history-message").length'), 0);
    await js(`api=async()=>{throw Object.assign(new Error('Access denied'),{userFacing:true});};pendingHistory[1]({items:[{id:'second',subject:'<img src=x onerror=alert(1)>',date:new Date().toISOString(),from:{name:'Second',email:'two@example.com'},role:'to'}],nextOffset:50,more:true,checked:1})`);
    await waitFor('Boolean(document.querySelector("[data-history-id=second]"))');
    assert.equal(await js('Boolean(document.querySelector(".contact-history img"))'), false);
    await waitFor('document.querySelector(".contact-history [role=alert]").textContent==="Не удалось загрузить переписку."');
    assert.equal(await js('document.querySelectorAll(".contact-history-message").length'), 1);
    await js(`api=async(operation)=>{if(operation==='message')return new Promise(resolve=>{window.finishOriginal=resolve;});return {items:[]};};document.querySelector('[data-history-id=second]').click()`); await waitFor('Boolean(window.finishOriginal)');
    await js(`document.querySelector('#modal').close();modal('Other','','<p id="keep-dialog">Keep me</p>');finishOriginal({id:'second'})`);
    assert.equal(await js('Boolean(document.querySelector("#keep-dialog")) && document.querySelector("#modal").open'), true);
    await js(`document.querySelector('#modal').close();api=async(operation)=>{if(operation==='contactHistory')throw Object.assign(new Error('Эта операция требует EWS. Продолжите в браузерном OWA.'),{userFacing:true});return {items:[{email:'two@example.com',name:'Second',company:'Exact company',phone:'123'}]};};openContactCard({name:'Second',email:'two@example.com'},true)`);
    await waitFor('document.querySelector("[data-contact-field=company]").textContent==="Exact company"');
    assert.equal(await js('document.querySelector(".contact-history [role=alert]").textContent'), 'Не удалось загрузить переписку.');
    assert.equal(await js('document.querySelector("[data-action=write-card-contact]").disabled'), false);
    await js(`document.querySelector('#modal').close();state.demo=true;state.account=null;applyLanguage('en');document.body.classList.add('dark');openContactCard({name:'Anna',email:'anna@example.com'})`);
    await waitFor('Boolean(document.querySelector(".contact-history-message"))');
    assert.match(await js('document.querySelector(".contact-history").textContent'), /Correspondence history/);
    await js(`(() => {
      state.demo = false; state.account = { sessionId: 'avatar-fixture' };
      const sample = document.createElement('canvas'); sample.width = sample.height = 64;
      const pixels = sample.getContext('2d');
      const transparent = sample.toDataURL();
      pixels.fillStyle = '#e9e4f5'; pixels.fillRect(0, 0, 64, 64);
      const solid = sample.toDataURL();
      pixels.fillStyle = '#276f59'; pixels.fillRect(0, 0, 32, 64);
      const photo = sample.toDataURL();
      const images = { 'transparent@example.test': transparent, 'solid@example.test': solid,
        'photo@example.test': photo, 'broken@example.test': 'data:image/png;base64,invalid' };
      window.avatarLookups = [];
      api = async (operation, { email }) => {
        if (operation === 'personPhoto') { avatarLookups.push(email); return images[email] || null; }
        return null;
      };
      modal('Avatar fixture', '', '<div id="avatar-fixture">' + [
        ['   ', 'first.last@example.test'], ['Ирина Новикова', 'transparent@example.test'],
        ['Анна Акимова', 'solid@example.test'], ['Мария Романова', 'broken@example.test'],
        ['Иванов-Сидоров Пётр Сергеевич', 'photo@example.test'], ['unknown@example.test', '']
      ].map(([name, email]) => avatar(name, 0, email)).join('') + '</div>');
    })()`);
    await waitFor('avatarLookups.length === 5 && $("#avatar-fixture img")?.complete');
    assert.deepEqual(await js('[...$("#avatar-fixture").children].map(a => [a.textContent, Boolean(a.querySelector("img")), Boolean(a.querySelector("svg"))])'),
      [['', false, true], ['ИН', false, false], ['АА', false, false], ['МР', false, false], ['ИП', true, false], ['', false, true]]);
    assert.equal(await js(`avatar('Ирина Новикова', 0, 'transparent@example.test').split('"')[1] ===
      avatar('И. Новикова', 4, 'TRANSPARENT@example.test').split('"')[1]`), true);
    console.log('PASS: team creation, transfer, rename, removal and saved membership; colleague cards, compose, scheduling and correspondence history; RU/EN and 100%/200%/narrow layouts.');
    console.log('PASS: avatars retain initials for missing, transparent, solid and invalid images and display usable photos.');
  } catch (error) {
    console.error(error);
    code = 1;
  }
  process.send(code, () => process.exit(code));
});

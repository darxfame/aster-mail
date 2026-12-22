function colleagueTeamsHTML(rows, renderRow) {
  const teams = new Map();
  for (const person of rows) {
    const name = typeof person.team === 'string' ? person.team : '';
    if (!teams.has(name)) teams.set(name, []);
    teams.get(name).push(person);
  }
  if (!teams.size || (teams.size === 1 && teams.has(''))) return rows.map(renderRow).join('');
  const names = [...teams.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b));
  if (teams.has('')) names.push('');
  return names.map(name => `<section class="colleague-team"><header><h3>${esc(name || tr('Без команды'))}</h3>${name ? `<button type="button" class="secondary" data-action="edit-colleague-team" data-team="${esc(name)}" aria-label="${esc(`${tr('Изменить команду')} · ${name}`)}">${tr('Изменить')}</button>` : ''}</header>${teams.get(name).map(renderRow).join('')}</section>`).join('');
}

function colleagueTeamModal(team) {
  const people = colleagues();
  if (!people.length) return;
  const account = state.account, key = colleaguesKey(), saved = localPreferences.getItem(key);
  modal(team ? tr('Изменить команду') : tr('Новая команда'), '', `<form id="colleague-team-form">
    <label class="field"><span>${tr('Название команды')}</span><input name="name" value="${esc(team)}" maxlength="80" required autofocus></label>
    <fieldset class="colleague-team-members"><legend>${tr('Участники команды')}</legend>${people.map(person => `<label class="checkbox"><input type="checkbox" name="member" value="${esc(person.email.toLowerCase())}" ${team && person.team === team ? 'checked' : ''}><span>${esc(person.name || person.email)}<small>${esc(person.email)}${person.team && person.team !== team ? ` · ${esc(person.team)}` : ''}</small></span></label>`).join('')}</fieldset>
    ${formError()}<div class="modal-footer"><button class="primary" type="submit">${tr('Сохранить')}</button>${team ? `<button class="secondary danger" type="submit" value="remove" formnovalidate>${tr('Удалить команду')}</button>` : ''}</div>
  </form>`);
  const form = $('#colleague-team-form');
  form?.addEventListener('submit', event => {
    event.preventDefault();
    const removing = event.submitter?.value === 'remove';
    const selected = new Set(new FormData(form).getAll('member'));
    void submitForm(form, async data => {
      if (account !== state.account || key !== colleaguesKey()) throw new Error(tr('Сессия аккаунта завершена'));
      if (saved !== localPreferences.getItem(key)) throw new Error(tr('Список коллег изменился. Откройте команду заново.'));
      const name = data.name.trim();
      if (!removing) {
        if (!name || name.length > 80) throw new Error(tr('Укажите название команды от 1 до 80 символов.'));
        if (!selected.size) throw new Error(tr('Выберите хотя бы одного коллегу.'));
        if (people.some(person => person.team && person.team !== team && person.team.toLowerCase() === name.toLowerCase())) throw new Error(tr('Команда с таким названием уже есть.'));
      }
      const teams = new Map();
      for (const person of people) {
        const email = person.email.toLowerCase();
        if (!removing && selected.has(email)) teams.set(email, name);
        else if (person.team !== team) teams.set(email, person.team);
      }
      await saveColleagues(people, teams);
      if (account !== state.account || key !== colleaguesKey() || !form.isConnected) return;
      $('#modal').close();
      renderColleagues();
    });
  });
}

function colleagueTagsModal(email) {
  const people = colleagues();
  const target = people.find(person => person.email.toLowerCase() === String(email).toLowerCase());
  if (!target) return;
  const account = state.account, key = colleaguesKey(), saved = localPreferences.getItem(key);
  modal(tr('Теги коллеги'), target.name || target.email, `<form id="colleague-tags-form">
    <label class="field"><span>${tr('Теги')}</span><textarea name="tags" rows="3" maxlength="600" placeholder="${tr('Например: руководитель, Москва')}" autocomplete="off" autofocus>${esc((target.tags || []).join(', '))}</textarea></label>
    <p class="form-note">${tr('Разделяйте теги запятыми или переносами строк. По ним работают поиск и подсказки получателей.')}</p>
    ${formError()}<div class="modal-footer"><button class="primary" type="submit">${tr('Сохранить')}</button></div>
  </form>`);
  const form = $('#colleague-tags-form');
  form?.addEventListener('submit', event => {
    event.preventDefault();
    void submitForm(form, async data => {
      if (account !== state.account || key !== colleaguesKey()) throw new Error(tr('Сессия аккаунта завершена'));
      if (saved !== localPreferences.getItem(key)) throw new Error(tr('Список коллег изменился. Откройте теги заново.'));
      const raw = String(data.tags || '').split(/[,;\n]/).map(tag => tag.trim().replace(/\s+/g, ' ')).filter(Boolean);
      if (raw.length > colleagueTagLimit || raw.some(tag => tag.length > colleagueTagLength)) throw new Error(tr('Можно добавить до 12 тегов длиной до 40 символов каждый.'));
      const tags = normalizeColleagueTags(raw);
      await saveColleagues(people.map(person => person.email.toLowerCase() === target.email.toLowerCase() ? { ...person, tags } : person));
      if (account !== state.account || key !== colleaguesKey() || !form.isConnected) return;
      $('#modal').close();
      renderColleagues();
    });
  });
}

// Directory suggestions use the same Exchange GAL lookup as participant inputs.
document.addEventListener('DOMContentLoaded', () => {
  const input = $('#search'), form = $('#search-form'), box = document.createElement('div');
  box.id = 'people-search-suggestions'; box.className = 'people-search-suggestions'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', tr('Люди из каталога Exchange')); form.append(box);
  let sequence = 0, timer, results = [], active = -1;
  const accountKey = () => `${state.demo}|${state.account?.server}|${state.account?.username}`;
  function hide() { sequence++; clearTimeout(timer); box.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; }
  function show(people, note = '') {
    results = people; active = -1;
    const pinned = new Set(colleagues().map(person => person.email.toLowerCase()));
    const tagsOf = person => Array.isArray(person.tags) && person.tags.length ? ` · ${person.tags.join(' · ')}` : '';
    box.innerHTML = people.map((person, index) => `<div class="people-suggestion">${avatar(person.name || person.email, index, person.email)}<button type="button" data-person-select="${index}"><strong>${esc(person.name || person.email)}</strong><small>${esc(person.email)}${esc(tagsOf(person))}</small></button><button type="button" class="secondary" data-person-pin="${index}" ${pinned.has(person.email.toLowerCase()) ? 'disabled' : ''} aria-label="${tr("Добавить в коллеги:")} ${esc(person.name || person.email)}">${pinned.has(person.email.toLowerCase()) ? tr('В коллегах') : tr('+ В коллеги')}</button></div>`).join('') + (note ? `<p class="recipient-note" role="status">${esc(note)}</p>` : '');
    box.hidden = false; input.setAttribute('aria-expanded', 'true');
  }
  async function select(index) { const person = results[index]; if (!person) return; input.value = person.email; state.query = person.email; hide(); await loadView(); }
  input.addEventListener('input', () => {
    hide();
    if (state.view !== 'contacts' || !ready()) return;
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-haspopup', 'dialog'); input.setAttribute('aria-controls', box.id); input.autocomplete = 'off';
    const query = input.value.trim(); if (query.length < 2 || query.length > 254) return;
    const saved = colleagues();
    const local = state.demo ? window.asterDemo.contacts.map(person => saved.find(colleague => colleague.email.toLowerCase() === person.email.toLowerCase()) || person) : [...saved, ...state.contacts];
    show(window.asterRecipients.matches(local, query), tr('Поиск в каталоге…'));
    const current = sequence, fingerprint = accountKey();
    timer = setTimeout(async () => {
      try {
        const result = state.demo ? { items: window.asterRecipients.matches(window.asterDemo.directory.map(person => saved.find(colleague => colleague.email.toLowerCase() === person.email.toLowerCase()) || person), query) } : await api('contacts', { query });
        if (sequence !== current || accountKey() !== fingerprint || state.view !== 'contacts' || input.value.trim() !== query) return;
        const found = window.asterRecipients.matches([...result.items, ...window.asterRecipients.matches(local, query)], '');
        show(found, found.length ? '' : tr('Совпадений не найдено'));
      } catch (error) { if (sequence === current && state.view === 'contacts') show(window.asterRecipients.matches(local, query), `${tr("Каталог недоступен:")} ${errorText(error)}`); }
    }, 250);
  });
  box.addEventListener('pointerdown', event => event.preventDefault());
  box.addEventListener('click', async event => {
    const pin = event.target.closest('[data-person-pin]'), choice = event.target.closest('[data-person-select]');
    if (choice) { void select(Number(choice.dataset.personSelect)).catch(showError); return; }
    if (!pin || pin.disabled) return;
    const person = results[Number(pin.dataset.personPin)], list = colleagues();
    if (!person || list.some(p => p.email.toLowerCase() === person.email.toLowerCase())) return;
    if (list.length >= 50) { toast(tr('Можно закрепить до 50 коллег')); return; }
    try { await saveColleagues([...list, person]); } catch (error) { showError(error); return; }
    show(results); renderColleagues(); void refreshColleagues(); toast(tr('Коллега добавлен'));
  });
  input.addEventListener('keydown', event => {
    if (box.hidden) return;
    if (event.key === 'Escape') { event.preventDefault(); hide(); }
    else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault(); active = results.length ? (active + (event.key === 'ArrowDown' ? 1 : results.length - 1) + results.length) % results.length : -1;
      box.querySelectorAll('.people-suggestion').forEach((row, index) => row.classList.toggle('active', index === active));
    } else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); void select(active).catch(showError); }
  });
  document.addEventListener('pointerdown', event => { if (!form.contains(event.target)) hide(); });
  form.addEventListener('submit', hide);
  document.addEventListener('click', event => { if (event.target.closest('[data-action="view"],[data-action="disconnect"],[data-action="demo"]')) hide(); });

  // Photos are read lazily; the backend caches them only for the current account.
  const watched = new WeakSet(), cache = new Map(), queue = []; let inFlight = 0, photoAccount = accountKey();
  async function decodePhoto(source) {
    const photo = document.createElement('img');
    photo.alt = ''; photo.src = source;
    try { await photo.decode(); } catch { return null; }
    const sample = document.createElement('canvas'); sample.width = sample.height = 8;
    const pixels = sample.getContext('2d');
    pixels.drawImage(photo, 0, 0, 8, 8);
    const { data } = pixels.getImageData(0, 0, 8, 8);
    let first = -1;
    // OWA can return a transparent or solid placeholder as a successful photo.
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 32) continue;
      if (first < 0) first = i;
      else if (data[i] !== data[first] || data[i + 1] !== data[first + 1] || data[i + 2] !== data[first + 2]) return photo;
    }
    return null;
  }
  async function pump() {
    while (inFlight < 4 && queue.length) {
      const { element, email, key } = queue.shift(); if (!element.isConnected || key !== accountKey()) continue;
      inFlight++;
      (async () => {
        try {
          let pending = cache.get(email);
          if (!pending) {
            pending = state.demo ? Promise.resolve(null) : api('personPhoto', { email })
              .then(source => source ? decodePhoto(source) : null).catch(() => null);
            cache.set(email, pending);
          }
          const photo = await pending;
          if (photo && key === accountKey() && element.isConnected) element.append(photo.cloneNode());
        } finally { inFlight--; void pump(); }
      })();
    }
  }
  const visible = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { visible.unobserve(entry.target); queue.push({ element: entry.target, email: entry.target.dataset.personEmail, key: accountKey() }); }
    void pump();
  });
  function scan() {
    if (photoAccount !== accountKey()) { photoAccount = accountKey(); cache.clear(); queue.length = 0; }
    if (!ready()) return;
    document.querySelectorAll('.avatar[data-person-email]').forEach(element => {
      if (!watched.has(element) && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(element.dataset.personEmail)) { watched.add(element); visible.observe(element); }
    });
    if (cache.size > 128) cache.delete(cache.keys().next().value);
  }
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }); scan();
});

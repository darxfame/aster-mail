const tr = require('../src/i18n.js').text;
const P = require('./protocol.cjs');
const calendarEvents = require('./calendar-events.cjs');
const owaCalendar = require('./owa-calendar.cjs');
const availability = require('./availability.cjs');
const soapWrites = new Set(['CreateItem', 'CreateAttachment', 'SendItem', 'UpdateItem', 'MoveItem', 'DeleteItem', 'UpdateInboxRules', 'MarkAllItemsAsRead', 'CreateFolder', 'UpdateFolder', 'MoveFolder', 'EmptyFolder', 'RespondToCalendarEvent', 'SetUserOofSettings']);

function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map(m => [m[1].toLowerCase(), P.decodeHTMLAttribute(m[2] ?? m[3] ?? m[4])]));
}
function checkConnectionStatus(status) {
  if ([408, 425, 429, 500, 502, 503, 504].includes(status)) throw Object.assign(new Error(tr('Соединение с OWA временно недоступно. Повторная проверка выполняется автоматически.')), { connectionError: true, status });
}
function loginForm(html, origin) {
  const action = attributes(html.match(/<form\b[^>]*>/i)?.[0] || '').action || '/owa/auth.owa';
  const url = new URL(action, `${origin}/owa/`);
  if (url.origin !== origin) throw new Error(tr('Форма входа перенаправляет пароль на другой сервер. Такой вход пока не поддерживается.'));
  const fields = new URLSearchParams({ destination: `${origin}/owa/`, flags: '4', forcedownlevel: '0', isUtf8: '1' });
  for (const tag of html.match(/<input\b[^>]*>/gi) || []) {
    const a = attributes(tag);
    if (a.type?.toLowerCase() === 'hidden' && a.name) fields.set(a.name, a.value || '');
  }
  return { url: url.href, fields };
}
class OWAClient {
  constructor(account, transport, cookieToken, clearCookies = async () => {}, imageTransport = null) {
    this.origin = P.normalizeServer(account.server);
    this.account = account;
    this.owaOnly = account.useEws !== true;
    this.transport = transport;
    this.cookieToken = cookieToken;
    this.clearCookies = clearCookies;
    this.canary = null;
    this.mailCache = new (require('./mail-cache.cjs').MailCache)();
    this.imageTransport = imageTransport;
  }
  async token(html = '') {
    const cookie = await this.cookieToken();
    if (cookie) return cookie;
    return html.match(/(?:"canary"\s*:\s*"|canary\s*=\s*["'])([^"']+)/i)?.[1] || null;
  }
  async authenticate() {
    if (this.authRejected) throw new Error(tr('Автоматический вход остановлен после отказа сервера. Подключите аккаунт заново в настройках.'));
    if (this.authentication) return this.authentication;
    this.authentication = this.performAuthentication();
    try { return await this.authentication; } finally { this.authentication = null; }
  }
  async performAuthentication() {
    this.canary = null;
    await this.clearCookies();
    const page = await this.transport(`${this.origin}/owa/`, {});
    checkConnectionStatus(page.status);
    if (page.status === 401) { this.authRejected = true; throw new Error(tr('Сервер отклонил логин или пароль. Проверьте также домен: DOMAIN\\login.')); }
    if (page.status >= 400) throw new Error(`${tr("Страница OWA недоступна (HTTP")} ${page.status}${tr("). Проверьте адрес и VPN.")}`);
    this.canary = await this.token(page.text);
    if (this.canary) return;
    const form = loginForm(page.text, this.origin);
    for (const key of ['username', 'password', 'passwd', 'passwordText']) form.fields.delete(key);
    form.fields.set('username', this.account.username);
    form.fields.set('password', this.account.password);
    form.fields.set('passwordText', '');
    const auth = await this.transport(form.url, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: this.origin, Referer: `${this.origin}/owa/` },
      body: form.fields.toString(),
    });
    checkConnectionStatus(auth.status);
    if (auth.status >= 400) { if ([401, 440].includes(auth.status)) this.authRejected = true; throw new Error(`${tr("Вход не выполнен (HTTP")} ${auth.status}${tr("). Проверьте логин, пароль и VPN.")}`); }
    this.canary = await this.token(auth.text);
    if (!this.canary) {
      const resumed = await this.transport(`${this.origin}/owa/`, {});
      checkConnectionStatus(resumed.status);
      if (resumed.status >= 400) {
        if ([401, 440].includes(resumed.status)) this.authRejected = true;
        throw new Error(`${tr('Вход не выполнен (HTTP')} ${resumed.status}${tr('). Проверьте логин, пароль и VPN.')}`);
      }
      this.canary = await this.token(resumed.text);
    }
    if (!this.canary) { this.authRejected = true; throw new Error(tr('Сервер не выдал OWA CANARY. Возможны неверный пароль, MFA или неподдерживаемая форма входа.')); }
  }
  async call(action, payload, options) {
    try {
      const result = await this.requestJSON(action, payload, options);
      this.onConnectionState?.(this.authRejected ? 'auth-required' : 'connected');
      return result;
    } catch (error) {
      if (this.authRejected) { error.connectionError = true; this.onConnectionState?.('auth-required'); }
      else if (error.connectionError) this.onConnectionState?.('reconnecting');
      throw error;
    }
    finally { if (['CreateItem', 'CreateCalendarEvent', 'CreateAttachment', 'SendItem', 'UpdateItem', 'UpdateCalendarEvent', 'MoveItem', 'DeleteItem'].includes(action)) this.mailCache.clear({ preserveImages: true }); }
  }
  async requestJSON(action, payload, { retry = true, headerBody = false, followRedirects = true, actionName = action } = {}) {
    if (['CreateItem', 'CreateCalendarEvent', 'CreateAttachment', 'UpdateItem', 'UpdateCalendarEvent', 'MoveItem', 'DeleteItem', 'SendItem'].includes(action)) retry = false;
    if (!this.canary) await this.authenticate();
    const body = JSON.stringify(payload);
    const response = await this.transport(`${this.origin}/owa/service.svc?action=${action}&EP=1&ID=-100&AC=1`, {
      method: 'POST', headers: {
        'Content-Type': 'application/json; charset=UTF-8', Accept: '*/*',
        'X-OWA-CANARY': this.canary, Action: action, 'X-OWA-ActionName': actionName,
        'X-OWA-ActionId': '-100', 'X-OWA-Attempt': '1', 'X-Requested-With': 'XMLHttpRequest',
        Origin: this.origin, Referer: `${this.origin}/owa/`,
        ...(headerBody ? { 'X-OWA-UrlPostData': encodeURIComponent(body) } : {}),
      }, body: headerBody ? undefined : body, ...(followRedirects ? {} : { followRedirects: false }),
    });
    if ([401, 440, 449].includes(response.status)) {
      this.canary = null;
      this.onConnectionState?.('reconnecting');
      if (retry) { await this.authenticate(); return this.call(action, payload, { retry: false, headerBody, followRedirects, actionName }); }
      throw Object.assign(new Error(tr('Сессия истекла. Соединение восстанавливается; операция не повторялась.')), { connectionError: true });
    }
    checkConnectionStatus(response.status);
    if (response.status >= (followRedirects ? 400 : 300)) throw Object.assign(new Error(`OWA ${action}: HTTP ${response.status}`), { status: response.status });
    let json;
    try { json = JSON.parse(response.text.replace(/^\uFEFF/, '')); } catch {
      if (/^\s*(?:<!doctype|<html|<form)/i.test(response.text)) {
        this.canary = null; this.onConnectionState?.('reconnecting');
        if (retry) { await this.authenticate(); return this.call(action, payload, { retry: false, headerBody, followRedirects, actionName }); }
      }
      throw Object.assign(new Error(`OWA ${action}${tr(": вместо JSON получена страница входа или неподдерживаемый ответ.")}`), { connectionError: true });
    }
    if (action === 'GetUserAvailabilityInternal' && availability.rows(json, payload.request.Body.MailboxDataArray.length)) return json;
    if (action === 'GetOwaUserConfiguration' && !json.Body && (json.UserSessionSettings || json.SessionSettings)) return P.checkJSON({ Body: json });
    if (['GetMailboxMessageConfiguration', 'GetMailboxAutoReplyConfiguration', 'SetMailboxAutoReplyConfiguration', 'GetInboxRule', 'NewInboxRule', 'SetInboxRule', 'EnableInboxRule', 'DisableInboxRule', 'RemoveInboxRule'].includes(action) && json && typeof json === 'object' && !Array.isArray(json) && !json.Body && !json.error) return P.checkJSON({ Body: json });
    return P.checkJSON(json);
  }
  async ews(action, xml) {
    try { return await this.requestSOAP(action, xml); }
    finally { if (['CreateItem', 'CreateAttachment', 'SendItem', 'UpdateItem', 'MoveItem', 'DeleteItem', 'UpdateInboxRules', 'MarkAllItemsAsRead', 'CreateFolder', 'UpdateFolder', 'MoveFolder'].includes(action)) this.mailCache.clear({ preserveImages: true }); }
  }
  async requestSOAP(action, xml) {
    if (this.account.useEws !== true || this.owaOnly) throw Object.assign(new Error(tr('Действие недоступно при текущем подключении.')), { code: 'ErrorNotSupported' });
    if (!this.canary) await this.authenticate();
    // Sending is deliberately never retried: a lost reply does not mean the server did not send.
    const write = soapWrites.has(action);
    const response = await this.transport(`${this.origin}/EWS/Exchange.asmx`, {
      method: 'POST', headers: {
        'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"http://schemas.microsoft.com/exchange/services/2006/messages/${action}"`,
        'X-OWA-CANARY': this.canary,
      }, body: xml, ...(write ? { followRedirects: false } : {}),
    });
    if ([401, 440, 449].includes(response.status)) this.canary = null;
    if (response.status >= (write ? 300 : 400)) throw Object.assign(new Error(`EWS ${action}: HTTP ${response.status}${tr(". Проверьте доступность /EWS/Exchange.asmx. Операция не повторялась.")}`), { status: response.status });
    return P.parseSOAP(response.text, action);
  }
  async identity() {
    if (!this.identityPromise) this.identityPromise = (async () => {
      const valid = value => typeof value === 'string' && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
      let settings = [];
      try {
        const json = await this.call('GetOwaUserConfiguration', P.request('GetOwaUserConfiguration', {}));
        settings = P.walk(json, value => value.UserSessionSettings || value.SessionSettings)
          .flatMap(value => [value.SessionSettings, value.UserSessionSettings]).filter(Boolean);
      } catch { /* A UPN login remains usable if the server restricts configuration reads. */ }
      const addresses = settings.flatMap(value => [value.UserEmailAddress, value.UserPrincipalName]);
      const emails = [...new Set([...addresses, this.account.username].filter(valid).map(value => value.toLowerCase()))];
      return { email: addresses.find(valid) || emails[0] || '', emails };
    })();
    const result = await this.identityPromise;
    // A temporary configuration failure must not disable replies until the next login.
    if (!result.emails.length) this.identityPromise = null;
    return result;
  }

  async folderOperation(data) { return require('./folder-actions.cjs').run(this, data); }
  async mailBatch(data) { return require('./mail-batch.cjs').run(this, data); }
  async folders(data = {}) { return this.mailCache.get('folders', () => this.fetchFolders(), { ttl: 60000, refresh: data.refresh === true }); }
  async fetchFolders() {
    const aliases = ['inbox', 'sentitems', 'drafts', 'archive', 'deleteditems', 'junkemail', ...P.synchronizationFolders];
    const known = await Promise.allSettled(aliases.map(async alias => {
      const result = await this.call('GetFolder', P.request('GetFolder', { FolderShape: P.typed('FolderResponseShape', { BaseShape: 'AllProperties' }), FolderIds: [P.folder(alias)] }));
      const folder = P.walk(result, o => o.FolderId?.Id && typeof o.DisplayName === 'string')[0];
      return folder ? { ...folder, wellKnown: alias } : null;
    }));
    const folders = new Map();
    // Synchronization folders, like archive, may legitimately be absent. Failed
    // identity reads must still prevent treating a system folder as user-owned.
    const optional = new Set(['archive', ...P.synchronizationFolders]);
    const systemIdentityKnown = known.every((result, index) => result.status === 'fulfilled' ? Boolean(result.value) : optional.has(aliases[index]) && /\bErrorFolderNotFound\b/.test(result.reason?.message || ''));
    for (const result of known) if (result.status === 'fulfilled' && result.value) folders.set(result.value.FolderId.Id, result.value);
    let offset = 0;
    while (offset < 1000) {
      const result = await this.call('FindFolder', P.request('FindFolder', {
        FolderShape: P.typed('FolderResponseShape', { BaseShape: 'AllProperties' }),
        ParentFolderIds: [P.folder('msgfolderroot')], Traversal: 'Deep', Paging: P.paging(offset),
      }));
      const page = P.walk(result, o => o.FolderId?.Id && typeof o.DisplayName === 'string');
      for (const folder of page.filter(o => !o.FolderClass || o.FolderClass === 'IPF.Note')) folders.set(folder.FolderId.Id, { ...folder, wellKnown: folders.get(folder.FolderId.Id)?.wellKnown });
      const root = P.walk(result, o => o.RootFolder)[0]?.RootFolder;
      if (!root || root.IncludesLastItemInRange !== false || !page.length) break;
      const next = Number(root.IndexedPagingOffset);
      offset = Number.isFinite(next) && next > offset ? next : offset + 50;
    }
    return [...folders.values()].map(o => ({ id: o.FolderId.Id, changeKey: o.FolderId.ChangeKey, parentId: o.ParentFolderId?.Id || '', wellKnown: o.wellKnown || '', systemIdentityKnown, name: o.DisplayName, unread: o.UnreadCount || 0, total: o.TotalCount || 0 }));
  }
  async inboxStatus() {
    const result = await this.call('GetFolder', P.request('GetFolder', { FolderShape: P.typed('FolderResponseShape', { BaseShape: 'AllProperties' }), FolderIds: [P.folder('inbox')] }));
    const folder = P.walk(result, value => value.FolderId?.Id && Number.isInteger(value.UnreadCount))[0];
    return folder ? { id: folder.FolderId.Id, unread: folder.UnreadCount, total: folder.TotalCount } : null;
  }
  async messages({ folder = 'inbox', offset = 0, filter = 'all', refresh = false }) {
    return this.mailCache.get(`list:${folder}:${offset}:${filter}`, () => this.fetchMessages({ folder, offset, filter }), { refresh });
  }
  async fetchMessages({ folder, offset, filter }) {
    const json = await this.call('FindItem', P.findItems(folder, offset, filter));
    const root = P.walk(json, o => o.RootFolder)[0]?.RootFolder;
    if (!root) throw new Error(tr('OWA FindItem: в ответе нет списка писем'));
    return { items: (root.Items || []).filter(o => o.ItemId?.Id).map(P.message), more: root.IncludesLastItemInRange === false, total: root.TotalItemsInView };
  }
  async message(ref) {
    return this.mailCache.get(`message:${ref.id}:${ref.changeKey || ''}`, () => this.fetchMessage(ref), { ttl: 300000, refresh: ref.refresh === true });
  }
  async fetchMessage(ref) {
    const json = await this.call('GetItem', P.getItems([ref]));
    const o = P.walk(json, o => o.ItemId?.Id && (o.Subject !== undefined || o.NormalizedBody || o.Body))[0];
    if (!o) throw new Error(tr('Письмо не найдено'));
    return P.message(o);
  }
  async meetingProposal({ id }) {
    const fields = ['AssociatedCalendarItemId', 'ProposedStart', 'ProposedEnd', 'IsOutOfDate'];
    if (this.owaOnly) {
      const response = await this.call('GetItem', P.request('GetItem', {
        ItemShape: P.typed('ItemResponseShape', { BaseShape: 'AllProperties', AdditionalProperties: fields.map(P.property) }),
        ItemIds: [P.item({ id })],
      }));
      const reply = P.walk(response, item => item.ItemId?.Id === id)[0];
      return reply ? P.meetingTimeProposal(reply) : null;
    }
    const properties = fields.map(field => `<t:FieldURI FieldURI="meeting:${field}"/>`).join('');
    const response = await this.ews('GetItem', P.soap(`<m:GetItem><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties>${properties}</t:AdditionalProperties></m:ItemShape><m:ItemIds><t:ItemId Id="${P.escapeXML(id)}"/></m:ItemIds></m:GetItem>`));
    const reply = P.walk(response, item => item.MeetingResponse?.ItemId?.['@_Id'] === id)[0]?.MeetingResponse;
    return reply ? P.meetingTimeProposal(reply) : null;
  }
  async change(data) {
    if (data.field === 'Importance') {
      if (!['High', 'Normal'].includes(data.value)) throw new Error('Invalid message value');
      const id = data.ref?.id;
      if (typeof id !== 'string' || !id || id.length > 16000) throw new Error('Invalid item reference');
      const current = await this.call('GetItem', P.request('GetItem', {
        ItemShape: P.typed('ItemResponseShape', { BaseShape: 'IdOnly' }),
        ItemIds: [P.item({ id })],
      }));
      const changeKey = P.walk(current, item => item.ItemId?.Id === id)[0]?.ItemId.ChangeKey;
      if (!changeKey) throw new Error(tr('Exchange не вернул версию письма'));
      if (this.owaOnly) {
        const result = await this.call('UpdateItem', P.update({ id, changeKey }, data.field, data.value), { retry: false, followRedirects: false });
        const codes = P.walk(result, item => item.ResponseCode === 'NoError');
        if (codes.length !== 1) throw new Error('OWA UpdateItem: unconfirmed response');
        const updated = P.walk(result, item => item.ItemId?.Id === id)[0]?.ItemId;
        return { id, changeKey: updated?.ChangeKey || changeKey };
      }
      const result = await this.ews('UpdateItem', P.importanceSOAP({ id, changeKey }, data.value));
      const updated = P.walk(result, item => item.ItemId?.['@_Id'] === id)[0]?.ItemId;
      return { id, changeKey: updated?.['@_ChangeKey'] || changeKey };
    }
    const json = await this.call('UpdateItem', P.update(data.ref, data.field, data.value), { retry: false, followRedirects: false });
    const updated = P.walk(json, o => o.ItemId?.Id)[0]?.ItemId;
    return updated ? { id: updated.Id, changeKey: updated.ChangeKey } : data.ref;
  }
  async conversation({ id }) {
    if (typeof id !== 'string' || !id || id.length > 4096 || /[\x00-\x1f]/.test(id)) throw new Error('Invalid conversation ID');
    const limit = 200;
    const fields = ['item:Subject', 'item:DateTimeReceived', 'item:DateTimeSent', 'item:ParentFolderId', 'message:From'];
    if (this.owaOnly) {
      const result = await this.call('GetConversationItems', P.request('GetConversationItems', {
        Conversations: [P.typed('ConversationRequestType', { ConversationId: P.item({ id }), SyncState: '' })],
        ItemShape: P.typed('ItemResponseShape', {
          BaseShape: 'IdOnly', BodyType: 'Text', FilterHtmlContent: true,
          AdditionalProperties: fields.map(field => P.property(field.split(':')[1])),
        }),
        ShapeName: 'ItemPart', SortOrder: 'DateOrderDescending', MaxItemsToReturn: limit, FoldersToIgnore: [P.folder('drafts')],
      }, 'V2016_06_24'), { headerBody: true, actionName: 'GetConversationItemsAction' });
      const matches = P.walk(result, item => Array.isArray(item.ConversationNodes) && (!item.ConversationId?.Id || item.ConversationId.Id === id));
      if (matches.length !== 1) throw new Error(tr('Exchange не вернул письма беседы.'));
      const entries = matches[0].ConversationNodes.flatMap(node => Array.isArray(node.Items) ? node.Items : []);
      const unique = new Map();
      for (const item of entries) {
        if (typeof item?.ItemId?.Id !== 'string' || item.IsDraft === true || unique.has(item.ItemId.Id)) continue;
        unique.set(item.ItemId.Id, P.message({ ...item, ConversationId: { Id: id }, IsRead: true }));
      }
      return { items: [...unique.values()].slice(0, limit), limited: entries.length >= limit };
    }
    const result = await this.ews('GetConversationItems', P.soap(`<m:GetConversationItems><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties>${fields.map(field => `<t:FieldURI FieldURI="${field}"/>`).join('')}</t:AdditionalProperties></m:ItemShape><m:FoldersToIgnore><t:DistinguishedFolderId Id="drafts"/></m:FoldersToIgnore><m:MaxItemsToReturn>${limit}</m:MaxItemsToReturn><m:SortOrder>TreeOrderDescending</m:SortOrder><m:Conversations><t:Conversation><t:ConversationId Id="${P.escapeXML(id)}"/></t:Conversation></m:Conversations></m:GetConversationItems>`));
    const nodes = P.walk(result, value => Object.hasOwn(value, 'ConversationNodes'))[0]?.ConversationNodes;
    if (nodes === undefined) throw new Error(tr('Exchange не вернул письма беседы.'));
    const entries = P.walk(nodes, item => typeof item.ItemId?.['@_Id'] === 'string');
    const unique = new Map();
    for (const item of entries) {
      const key = item.ItemId['@_Id'];
      if (!unique.has(key)) unique.set(key, P.message({ ...item, ItemId: { Id: key, ChangeKey: item.ItemId['@_ChangeKey'] },
        ParentFolderId: { Id: item.ParentFolderId?.['@_Id'] }, ConversationId: { Id: id }, IsRead: true }));
    }
    return { items: [...unique.values()].slice(0, limit), limited: entries.length >= limit };
  }
  async mailRules() { return require('./mail-rules.cjs').list(this); }
  async changeMailRule(data) { return require('./mail-rules.cjs').change(this, data); }
  async createMailRule(data) { return require('./mail-rules.cjs').create(this, data); }
  async move(data) {
    await this.call('MoveItem', P.request('MoveItem', { ItemIds: [P.item(data.ref)], ToFolderId: P.target(data.folder) }), { retry: false, followRedirects: false });
    return true;
  }
  async outgoing(data, save) {
    if (this.owaOnly && !data.meeting) {
      await require('./owa-outgoing.cjs').create(this, data, save);
      return true;
    }
    const attachments = data.attachments || [];
    if (!Array.isArray(attachments) || attachments.length > 100) throw new Error(tr('Слишком много вложений'));
    let size = 0;
    for (const a of attachments) {
      if (typeof a.name !== 'string' || !a.name || a.name.length > 500 || typeof a.content !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(a.content)) throw new Error(tr('Некорректное вложение'));
      if (a.inline !== undefined && typeof a.inline !== 'boolean') throw new Error(tr('Некорректное inline-вложение'));
      if (a.inline) {
        if (typeof a.contentId !== 'string' || !/^[a-zA-Z0-9@._-]{1,160}$/.test(a.contentId)) throw new Error(tr('Некорректный Content-ID подписи'));
        calendarEvents.imageData({ ContentType: a.type, Content: a.content });
      }
      size += Buffer.from(a.content, 'base64').length;
    }
    if (size > 20 * 1024 * 1024) throw new Error(tr('Суммарный размер вложений превышает 20 МБ'));
    const meeting = data.meeting;
    const hasRecipients = [data.to, data.cc, data.bcc].some(value => P.emails(value || '').length);
    const automaticRecipients = meeting?.automaticRecipients === true && ['reply', 'reply-all'].includes(data.kind) && !hasRecipients;
    if ((!save || meeting) && !automaticRecipients && !hasRecipients) throw new Error(tr('Укажите получателя'));
    if (meeting) {
      if (!['single', 'series'].includes(meeting.scope)) throw new Error('Invalid meeting scope');
      if (data.kind === 'forward' && !P.emails(data.to || '').length) throw new Error(tr('Укажите получателей'));
      const current = await this.eventDetails({ ...meeting.reference, scope: meeting.scope });
      calendarEvents.assertCanMessage(current, data.kind);
      if (!meeting.expectedChangeKey || current.changeKey !== meeting.expectedChangeKey) throw new Error(tr('Встреча изменилась на сервере. Откройте карточку заново перед отправкой.'));
      if (this.owaOnly) return owaCalendar.message(this, current, data, { save, automaticRecipients });
      data = { ...data, reference: { id: current.id, changeKey: current.changeKey } };
    } else if (data.reference && ['reply', 'reply-all', 'forward'].includes(data.kind)) {
      const current = await this.message({ ...data.reference, refresh: true });
      if (!current.changeKey) throw new Error(tr('Exchange не вернул ChangeKey исходного письма. Обновите письмо перед отправкой.'));
      data = { ...data, reference: { id: current.id, changeKey: current.changeKey } };
    }
    const xml = P.sendSOAP(data, save || attachments.length > 0, { automaticRecipients, explicitRecipients: Boolean(meeting) });
    let response;
    try { response = await this.ews('CreateItem', xml); }
    catch (error) {
      const message = `${error.message}${tr("\nРезультат операции может быть неизвестен. Проверьте «Черновики»")}${save ? '' : tr(' и «Отправленные»')} ${tr("в OWA перед повтором. Операция не повторялась.")}`;
      if (!save && !attachments.length) throw require('./send-outcome.cjs').writeError(error, message, {});
      throw require('./send-outcome.cjs').writeError(error, message);
    }
    if (!attachments.length) return true;
    const draft = P.walk(response, o => o.ItemId?.['@_Id'])[0]?.ItemId;
    const draftID = draft?.['@_Id'];
    if (!draftID) throw new Error(tr('Черновик создан, но сервер не вернул его ID. Проверьте папку «Черновики».'));
    let sendAttempted = false;
    try {
      if (!draft['@_ChangeKey']) throw new Error(tr('Exchange не вернул ChangeKey черновика'));
      const attached = await this.ews('CreateAttachment', P.soap(`<m:CreateAttachment><m:ParentItemId Id="${P.escapeXML(draftID)}" ChangeKey="${P.escapeXML(draft['@_ChangeKey'])}"/><m:Attachments>${attachments.map(a => `<t:FileAttachment><t:Name>${P.escapeXML(a.name)}</t:Name><t:ContentType>${P.escapeXML(a.type || 'application/octet-stream')}</t:ContentType>${a.inline ? `<t:ContentId>${P.escapeXML(a.contentId)}</t:ContentId>` : ''}<t:IsInline>${a.inline === true}</t:IsInline><t:Content>${a.content}</t:Content></t:FileAttachment>`).join('')}</m:Attachments></m:CreateAttachment>`));
      const latest = P.walk(attached, o => o['@_RootItemChangeKey']).at(-1);
      if (!save && (!latest?.['@_RootItemChangeKey'] || latest['@_RootItemId'] !== draftID)) throw new Error(tr('Exchange не вернул актуальный ChangeKey черновика после вложений'));
      if (!save) {
        const request = P.soap(`<m:SendItem SaveItemToFolder="true"><m:ItemIds><t:ItemId Id="${P.escapeXML(draftID)}" ChangeKey="${P.escapeXML(latest['@_RootItemChangeKey'])}"/></m:ItemIds><m:SavedItemFolderId><t:DistinguishedFolderId Id="sentitems"/></m:SavedItemFolderId></m:SendItem>`);
        sendAttempted = true;
        await this.ews('SendItem', request);
      }
    } catch (error) {
      const message = `${error.message}${tr("\nЧерновик уже создан. Проверьте «Черновики» и «Отправленные» перед повторной отправкой.")}`;
      if (sendAttempted) throw require('./send-outcome.cjs').writeError(error, message, { draftId: draftID });
      throw require('./send-outcome.cjs').writeError(error, message);
    }
    return true;
  }
  async send(data) { return this.outgoing(data, false); }
  async draft(data) { return this.outgoing(data, true); }
  async editDraft(data) {
    return this.owaOnly ? require('./owa-outgoing.cjs').edit(this, data) : require('./mail-drafts.cjs').run(this, data);
  }
  async search(data) {
    if (data.folder !== undefined && (typeof data.folder !== 'string' || data.folder.length > 16000 || /[\u0000-\u001f]/.test(data.folder) || data.folder && !data.folder.trim())) throw new Error(tr('Проверьте папку поиска.'));
    if ((!data.kind || data.kind === 'mail') && data.folder && typeof data.query === 'string' && data.query.trim() === '*') {
      return this.searchObjects({ ...data, kind: 'mail' });
    }
    if (data.kind && data.kind !== 'mail') return this.searchObjects(data);
    // Search sessions must not be ended while another request still uses them.
    const task = (this.searchQueue || Promise.resolve()).then(() => this.performSearch(data));
    this.searchQueue = task.catch(() => {});
    return task;
  }
  async searchObjects({ query, kind, offset = 0, folder }) {
    if (!['calendar', 'contacts'].includes(kind) && !(kind === 'mail' && folder)) throw new Error(tr('Неизвестный тип объектов поиска'));
    if (typeof query !== 'string' || !query.trim() || query.length > 2000 || !Number.isSafeInteger(offset) || offset < 0) throw new Error(tr('Проверьте поисковый запрос'));
    // Use the OWA JSON FindItem transport; no EWS connection or calendar date window.
    const payload = kind === 'mail' ? P.findItems(folder, offset) : P.request('FindItem', {
      ParentFolderIds: [P.folder(kind)], Traversal: 'Shallow', Paging: P.paging(offset),
      ItemShape: P.typed('ItemResponseShape', { BaseShape: 'AllProperties' }),
      QueryString: P.typed('QueryStringType', { Value: query.trim() }),
    }, 'Exchange2016');
    const json = await this.call('FindItem', payload);
    const root = P.walk(json, value => value.RootFolder)[0]?.RootFolder;
    if (root?.Items === undefined && root?.TotalItemsInView === 0 && root.IncludesLastItemInRange !== false) {
      return { items: [], more: false, nextOffset: offset };
    }
    if (!root || !Array.isArray(root.Items)) throw new Error(tr('OWA FindItem: неподдерживаемый формат результатов поиска'));
    const items = root.Items.filter(value => value.ItemId?.Id).map(kind === 'mail' ? P.message : kind === 'calendar' ? calendarEvents.normalize : P.contact);
    const more = root.IncludesLastItemInRange === false;
    const nextOffset = Number(root.IndexedPagingOffset);
    if (more && (!items.length || Number.isFinite(nextOffset) && nextOffset <= offset)) throw new Error(tr('OWA FindItem: сервер не продвинул страницу поиска'));
    return { items, more, nextOffset: Number.isSafeInteger(nextOffset) && nextOffset > offset ? nextOffset : offset + root.Items.length };
  }
  async performSearch({ query, offset = 0, folder }) {
    if (typeof query !== 'string' || !query.trim() || query.length > 2000 || !Number.isSafeInteger(offset) || offset < 0) throw new Error(tr('Введите поисковый запрос'));
    const scope = [P.typed('PrimaryMailboxSearchScopeType', {
      FolderScope: P.typed('SearchFolderScopeType', { BaseFolderId: P.folder(folder || 'msgfolderroot') }),
      ...(folder ? { IsDeepTraversal: false } : {}),
    })];
    if (!offset || !this.searchSession || this.searchQuery !== query || this.searchFolder !== folder) {
      if (this.searchSession) await this.call('EndSearchSession', P.request('EndSearchSession', { SearchSessionId: this.searchSession }));
      this.searchSession = require('node:crypto').randomUUID(); this.searchQuery = query; this.searchFolder = folder;
      await this.call('StartSearchSession', P.request('StartSearchSession', {
        SearchSessionId: this.searchSession, WarmupOptions: 16777215, SuggestionTypes: 1,
        SearchScope: scope, IdFormat: 'EwsId', ApplicationId: 'Owa',
      }));
    }
    const json = await this.call('ExecuteSearch', P.request('ExecuteSearch', {
      ApplicationId: 'Owa', SearchSessionId: this.searchSession, SearchScope: scope, Query: query.trim(),
      SearchRefiners: null, SearchRestrictions: null, IdFormat: 'EwsId', RetrieveRefiners: offset === 0,
      MaxRefinersCountPerRefinerType: 5, ItemTypes: 'MailItems', ResultRowOffset: offset,
      ResultRowCount: 50, MaxResultsCountHint: 250, MaxPreviewLength: 160, PropertySetName: 'Owa16',
      SortOrder: 'DateTime', IncludeDeleted: folder === 'deleteditems', Scenario: 'MailSearch',
    }, 'V2016_06_15'));
    if (!Object.hasOwn(json.Body, 'SearchResults')) throw new Error(tr('OWA ExecuteSearch: неподдерживаемый формат результатов'));
    return { items: (json.Body.SearchResults?.Items || []).filter(o => o.ItemId?.Id).map(P.message), more: Boolean(json.Body.SearchResults?.MoreResultsAvailable) };
  }
  async calendarView({ start, end }) {
    const json = await this.call('GetCalendarView', P.request('GetCalendarView', {
      CalendarId: P.target('calendar'), RangeStart: new Date(start).toISOString().slice(0, 19), RangeEnd: new Date(end).toISOString().slice(0, 19),
    }, 'V2017_08_18'), { headerBody: true });
    if (!Array.isArray(json.Body.Items)) throw new Error(tr('OWA GetCalendarView: неподдерживаемый формат календаря'));
    return json.Body;
  }
  async calendar(range) {
    const { Items } = await this.calendarView(range);
    return Items.filter(o => o.ItemId?.Id).map(calendarEvents.normalize);
  }

  async event(ref, { details = false, scope = 'single' } = {}) {
    const eventId = scope === 'series' ? P.typed('RecurringMasterItemId', { OccurrenceId: ref.id }) : P.item(ref);
    const json = await this.call('GetCalendarEvent', P.request('GetCalendarEvent', {
      EventIds: [eventId],
      ItemShape: P.typed('ItemResponseShape', {
        BaseShape: 'AllProperties', BodyType: details ? 'HTML' : 'Text', MaximumBodySize: details ? 0 : 65536,
        ...(details ? { FilterHtmlContent: true } : {}),
      }),
    }, details ? 'V2_75' : 'V2017_08_18'), details ? { headerBody: true, actionName: 'GetCalendarEventAction' } : undefined);
    const o = P.walk(json, o => o.ItemId?.Id && o.Subject !== undefined)[0];
    if (!o) throw new Error(tr('Встреча не найдена'));
    const detail = calendarEvents.normalize(o);
    return { ...detail, ref: { id: detail.id, changeKey: detail.changeKey } };
  }
  async eventDetails(data) {
    const scope = data.scope || 'single';
    if (!['single', 'series'].includes(scope)) throw new Error(tr('Некорректная ссылка на встречу'));
    if (scope === 'series') {
      const occurrence = await this.eventDetails({ ...data, scope: 'single' });
      if (occurrence.calendarType === 'RecurringMaster') return occurrence;
      if (!occurrence.recurring) throw new Error(tr('Эта встреча не является частью ряда'));
    }
    if (this.owaOnly) {
      const ref = { id: data.id };
      let detail;
      try { detail = await this.event(data, { details: true, scope }); }
      catch (error) {
        if (scope !== 'single') throw error;
        if (data.changeKey && error.code === 'ErrorInvalidChangeKey') return this.eventDetails({ ...data, changeKey: undefined });
        if (![404, 405, 501].includes(error.status) && !['ErrorInvalidServerVersion', 'ErrorNotImplemented'].includes(error.code)) throw error;
        const item = await this.owaEventItem(ref, true);
        if (!item) throw new Error(tr('Exchange не вернул карточку календаря'));
        const detail = calendarEvents.normalize(item);
        return { ...detail, ref: { id: detail.id, changeKey: detail.changeKey } };
      }
      if (data.includeDescription && !detail.hasDescription) {
        try {
          const item = await this.owaEventItem({ id: detail.id });
          if (item && (!detail.changeKey || item.ItemId.ChangeKey === detail.changeKey)) {
            const { html, body, hasDescription } = calendarEvents.normalize(item);
            if (hasDescription) Object.assign(detail, { html, body, hasDescription });
          }
        } catch { /* The calendar card is still usable if Exchange rejects the optional body read. */ }
      }
      return detail;
    }
    const response = await this.ews('GetItem', calendarEvents.getSOAP(data, scope));
    const o = P.walk(response, o => o.ItemId?.['@_Id'] && o.Start !== undefined)[0];
    if (!o) throw new Error(tr('Exchange не вернул карточку календаря'));
    const detail = calendarEvents.normalize(o);
    if (!detail.changeKey) throw new Error(tr('Exchange не вернул версию встречи'));
    return { ...detail, ref: { id: detail.id, changeKey: detail.changeKey } };
  }
  async owaEventItem(ref, requireTimes = false) {
    const json = await this.call('GetItem', P.getItems([ref]), { headerBody: true, actionName: 'GetMailItem' });
    return P.walk(json, item => item.ItemId?.Id === ref.id && (!requireTimes || item.Start !== undefined && item.End !== undefined))[0];
  }
  async eventConflicts(data) {
    const C = require('./meeting-conflicts.cjs');
    const { analyze } = require('../src/meeting-conflicts.js');
    const meeting = data.ref ? await this.eventDetails(data.ref) : { start: data.start, end: data.end };
    let result = analyze(meeting, [], false);
    if (!meeting.cancelled && this.owaOnly) {
      const range = C.range(meeting);
      if (range) {
        let entries = [];
        try {
          const view = await this.calendarView(range);
          entries = view.Items.filter(item => item?.ItemId?.Id);
          const complete = C.calendarViewComplete(view, entries);
          result = analyze(meeting, entries.map(calendarEvents.normalize), complete);
        } catch (error) {
          if (error.connectionError) throw error;
        }
        if (!result.complete) {
          try { result = C.normalizeOwa(await this.call('FindItem', C.owaQuery(range), { headerBody: true, actionName: 'Browse_All' }), meeting, entries) || result; }
          catch { /* Keep any overlaps from the calendar view. */ }
        }
        if (result.kind === 'unknown') {
          try {
            const { email } = await this.identity();
            if (email) {
              const [own] = await this.availability({ ...range, emails: email }, { browserRequest: true });
              // Busy blocks can include the meeting being inspected. Only all-free data can attest to an empty interval.
              if (own && !own.error && own.blocks.length === 0) result = analyze(meeting, [], true);
            }
          } catch { /* Leave the interval unknown when Exchange also rejects free/busy. */ }
        }
      }
    } else if (!meeting.cancelled) {
      const payload = C.query(meeting);
      if (payload) result = C.normalize(await this.ews('FindItem', payload), meeting);
    }
    return { ...result, id: meeting.id, changeKey: meeting.changeKey, cancelled: meeting.cancelled };
  }
  async updateEvent(data) {
    const current = await this.eventDetails({ ...data.ref, scope: data.scope || 'single' });
    if (!data.expectedChangeKey || current.changeKey !== data.expectedChangeKey) throw new Error(tr('Встреча изменилась на сервере. Откройте карточку заново перед сохранением.'));
    if (this.owaOnly) return owaCalendar.update(this, current, data.changes, data.sendUpdates);
    await this.ews('UpdateItem', calendarEvents.updateSOAP(current, data.changes, data.sendUpdates));
    return true;
  }
  async removeEvent(data) {
    const current = await this.eventDetails({ ...data.ref, scope: data.scope || 'single' });
    if (!data.expectedChangeKey || current.changeKey !== data.expectedChangeKey) throw new Error(tr('Встреча изменилась на сервере. Откройте карточку заново перед сохранением.'));
    if (this.owaOnly) return owaCalendar.remove(this, current);
    const request = calendarEvents.removeRequest(current);
    await this.ews(request.action, request.xml);
    return true;
  }
  async eventMessage(data) {
    const current = await this.eventDetails({ ...data.ref, scope: data.scope || 'single' });
    if (this.owaOnly) {
      const { kind, body, to } = data;
      return owaCalendar.message(this, current, { kind, body, to }, { automaticRecipients: kind !== 'forward' });
    }
    await this.ews('CreateItem', calendarEvents.messageSOAP(current, data));
    return true;
  }
  async eventImage(data) {
    const current = await this.eventDetails(data.ref);
    const attachment = current.attachments.find(a => a.id === data.id);
    if (!attachment || attachment.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(attachment.type)) throw new Error(tr('Недоступное изображение'));
    const checked = require('./raster-images.cjs').inspect(await this.readContentAttachment(data.id));
    return { dataURL: checked.dataURL, decodedBytes: checked.decodedBytes };
  }
  async readContentAttachment(id) {
    if (this.owaOnly) {
      const bytes = await this.attachment(id);
      if (bytes.length > 5 * 1024 * 1024) throw new Error(tr('Изображение превышает 5 МБ'));
      return { ContentType: require('./raster-images.cjs').rasterType(bytes), Content: bytes.toString('base64') };
    }
    const response = await this.ews('GetAttachment', P.soap(`<m:GetAttachment><m:AttachmentIds><t:AttachmentId Id="${P.escapeXML(id)}"/></m:AttachmentIds></m:GetAttachment>`));
    const image = P.walk(response, o => o.Content !== undefined && o.ContentType !== undefined)[0];
    if (!image) throw new Error(tr('Exchange не вернул изображение'));
    return image;
  }
  async contentImages(data, settings) {
    if (!['message', 'event'].includes(data.kind)) throw new Error(tr('Некорректный тип содержимого'));
    const current = data.kind === 'event' ? await this.eventDetails({ ...data.ref, includeDescription: true }) : await this.message(data.ref);
    const images = require('./content-images.cjs');
    const allowed = images.imagePolicy(this.origin, settings, data.allowRemote === true);
    return images.load(current, id => this.mailCache.get(`image:attachment:${id}`, async () => {
      const image = await this.readContentAttachment(id);
      calendarEvents.imageData(image);
      return image;
    }, { ttl: 300000 }), this.imageTransport ? url => this.mailCache.get(`image:remote:${JSON.stringify([url, settings?.imageAllow, settings?.imageDeny, settings?.blockExternalImages === true, data.allowRemote === true])}`, async () => {
      const image = await this.imageTransport(url, allowed); calendarEvents.imageData(image); return image;
    }, { ttl: 300000 }) : null, this.origin, { inlineOnly: data.inlineOnly === true, allowed });
  }

  async createEvent(data) {
    if (this.owaOnly) return owaCalendar.create(this, data);
    await this.ews('CreateItem', P.eventSOAP(data));
    return true;
  }
  async respond(data) {
    if (!['AcceptItem', 'TentativelyAcceptItem', 'DeclineItem'].includes(data.response)) throw new Error('Invalid RSVP');
    if (data.sendResponse !== undefined && (typeof data.sendResponse !== 'boolean' || data.sendResponse === false && data.response !== 'AcceptItem')) throw new Error('Invalid RSVP delivery option');
    const sendResponse = data.sendResponse !== false;
    const current = this.owaOnly || data.scope === 'series' ? await this.eventDetails({ ...data.ref, scope: data.scope }) : await this.event(data.ref);
    if (current.isOrganizer === true) throw new Error(tr('Организатор не отвечает на собственное приглашение'));
    if (current.cancelled) return { status: 'cancelled' };
    const latest = current.ref;
    const ref = `<t:ReferenceItemId Id="${P.escapeXML(latest.id)}"${latest.changeKey ? ` ChangeKey="${P.escapeXML(latest.changeKey)}"` : ''}/>`;
    try {
      const occurrence = data.scope === 'series' && current.id !== data.ref.id ? data.ref : null;
      if (this.owaOnly) await owaCalendar.respond(this, current, data.response, sendResponse, occurrence);
      else await this.ews('CreateItem', P.soap(`<m:CreateItem MessageDisposition="${sendResponse ? 'SendAndSaveCopy' : 'SaveOnly'}"><m:Items><t:${data.response}>${ref}</t:${data.response}></m:Items></m:CreateItem>`));
    } catch (error) {
      // Cancellation can race the read above; do not retry or pretend a response was sent.
      if (['ErrorCalendarIsCancelledForAccept', 'ErrorCalendarIsCancelledForDecline', 'ErrorCalendarIsCancelledForTentative'].includes(error.code)) return { status: 'cancelled' };
      throw error;
    }
    return { status: sendResponse ? 'sent' : 'accepted' };
  }
  async availability(data, { browserRequest = false } = {}) {
    const request = availability.query(data);
    const response = await this.call('GetUserAvailabilityInternal', request.payload,
      browserRequest ? { actionName: 'GetUserAvailabilityInternalAction' } : { headerBody: true });
    return availability.normalize(response, request);
  }
  async contacts({ query = '', offset = 0 }) {
    if (query.trim()) return require('./directory.cjs').search(this, query);
    const json = await this.call('FindItem', P.request('FindItem', {
      ParentFolderIds: [P.folder('contacts')], Traversal: 'Shallow', Paging: P.paging(offset),
      ItemShape: P.typed('ItemResponseShape', { BaseShape: 'AllProperties' }),
    }));
    const root = P.walk(json, o => o.RootFolder)[0]?.RootFolder;
    if (!root) throw new Error(tr('OWA FindItem: в ответе нет контактов'));
    return { items: (root.Items || []).map(P.contact), more: root.IncludesLastItemInRange === false };
  }
  async createContact(data) {
    const email = P.emails(data.email)[0];
    if (typeof data.name !== 'string' || !data.name.trim() || !email) throw new Error(tr('Укажите имя и email'));
    if (this.owaOnly) {
      const response = await this.call('CreateItem', P.request('CreateItem', {
        SavedItemFolderId: P.target('contacts'),
        Items: [P.typed('Contact', {
          DisplayName: data.name, GivenName: data.name, CompanyName: data.company || '',
          EmailAddresses: [{ Key: 'EmailAddress1', EmailAddress: email, RoutingType: 'SMTP' }],
          ...(data.phone ? { PhoneNumbers: [{ Key: 'BusinessPhone', PhoneNumber: data.phone }] } : {}),
        })],
      }), { retry: false, followRedirects: false });
      if (P.walk(response, item => item.ResponseCode === 'NoError').length !== 1) throw new Error('OWA CreateItem: unconfirmed contact');
      return true;
    }
    await this.ews('CreateItem', P.soap(`<m:CreateItem><m:SavedItemFolderId><t:DistinguishedFolderId Id="contacts"/></m:SavedItemFolderId><m:Items><t:Contact><t:DisplayName>${P.escapeXML(data.name)}</t:DisplayName><t:GivenName>${P.escapeXML(data.name)}</t:GivenName><t:CompanyName>${P.escapeXML(data.company)}</t:CompanyName><t:EmailAddresses><t:Entry Key="EmailAddress1">${P.escapeXML(email)}</t:Entry></t:EmailAddresses>${data.phone ? `<t:PhoneNumbers><t:Entry Key="BusinessPhone">${P.escapeXML(data.phone)}</t:Entry></t:PhoneNumbers>` : ''}</t:Contact></m:Items></m:CreateItem>`));
    return true;
  }
  async personPhoto({ email }) {
    if (P.emails(email).length !== 1) throw new Error(tr('Укажите один адрес'));
    this.photoCache ||= new Map();
    const key = email.toLowerCase(), saved = this.photoCache.get(key);
    if (saved && saved.expires > Date.now()) return saved.image;
    let image = null;
    try {
      let photo;
      if (this.owaOnly) {
        if (!this.canary) await this.authenticate();
        const url = new URL('/owa/service.svc/s/GetPersonaPhoto', this.origin);
        url.search = new URLSearchParams({ email, size: 'HR64x64' });
        const response = await this.transport(url.href, { binary: true, followRedirects: false, headers: { 'X-OWA-CANARY': this.canary } });
        if (response.status === 200 && Buffer.isBuffer(response.buffer) && response.buffer.length <= 1024 * 1024) {
          photo = { PictureData: response.buffer.toString('base64') };
        }
      } else {
        const result = await this.ews('GetUserPhoto', P.soap(`<m:GetUserPhoto><m:Email>${P.escapeXML(email)}</m:Email><m:SizeRequested>HR64x64</m:SizeRequested></m:GetUserPhoto>`));
        photo = P.walk(result, value => value.PictureData)[0];
      }
      if (photo) {
        const bytes = Buffer.from(photo.PictureData, 'base64');
        const type = photo.ContentType || (bytes[0] === 137 ? 'image/png' : bytes[0] === 255 ? 'image/jpeg' : bytes.toString('ascii', 0, 3) === 'GIF' ? 'image/gif' : 'image/webp');
        image = require('./raster-images.cjs').inspect({ ContentType: type, Content: photo.PictureData }, 256 * 256).dataURL;
      }
    } catch { /* A missing/private photo keeps initials; do not fail the meeting. */ }
    if (this.photoCache.size >= 128) this.photoCache.delete(this.photoCache.keys().next().value);
    this.photoCache.set(key, { image, expires: Date.now() + 30 * 60000 });
    return image;
  }
  async signature(_input, settings) {
    const signature = this.owaOnly
      ? P.signatureFromOwa(await this.call('GetMailboxMessageConfiguration', {}, { headerBody: true }))
      : P.signatureFromConfiguration(await this.ews('GetUserConfiguration', P.soap('<m:GetUserConfiguration><m:UserConfigurationName Name="OWA.UserOptions"><t:DistinguishedFolderId Id="root"/></m:UserConfigurationName><m:UserConfigurationProperties>Dictionary</m:UserConfigurationProperties></m:GetUserConfiguration>')));
    signature.html = signature.html.replace(/(<img\b[^>]*\bsrc\s*=\s*)(["'])([^"']*)\2/gi, (all, prefix, quote, src) => {
      if (!src.startsWith('/') || src.startsWith('//')) return all;
      return `${prefix}${quote}${this.origin}${src}${quote}`;
    });
    const images = require('./content-images.cjs');
    const allowed = images.imagePolicy(this.origin, settings);
    const loaded = await images.load({ html: signature.html, attachments: [] }, null, async src => {
      if (!this.imageTransport) throw new Error(tr('Внешние изображения недоступны'));
      return this.imageTransport(src, allowed);
    }, this.origin, { allowed });
    return { ...signature, ...loaded };
  }
  async attachment(id) {
    if (typeof id !== 'string' || !id || id.length > 16000) throw new Error(tr('Некорректное вложение'));
    if (!this.canary) await this.authenticate();
    const url = new URL(`${this.origin}/owa/service.svc/s/GetFileAttachment`);
    url.searchParams.set('id', id); url.searchParams.set('X-OWA-CANARY', this.canary);
    const response = await this.transport(url.href, { binary: true });
    if ([401, 440, 449].includes(response.status)) this.canary = null;
    if (response.status !== 200 || !Buffer.isBuffer(response.buffer)) throw new Error(`${tr("Вложение: HTTP")} ${response.status}${tr(". Обновите подключение и попробуйте снова.")}`);
    return response.buffer;
  }
}
module.exports = { OWAClient, loginForm };

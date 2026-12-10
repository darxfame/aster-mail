const tr = require('../src/i18n.js').text;
const P = require('./protocol.cjs');
const { createHash } = require('node:crypto');
const textFields = ['name', 'sender', 'subject', 'body', 'exceptSubject', 'exceptBody', 'folder', 'copyFolder', 'importance'];
const booleanFields = ['markRead', 'stopProcessing', 'enabled', 'sentOnlyToMe', 'hasAttachments', 'exceptHasAttachments', 'exceptSentOnlyToMe'];
const allowedChanges = [...textFields, ...booleanFields, 'priority'];
const mailboxAddress = /^[^\s<>@,;]+@[^\s<>@,;]+$/;
const invalidRule = () => new Error(tr('Укажите название, хотя бы одно условие и действие правила.'));
const phrases = value => String(value || '').split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
const importanceValues = ['', 'Low', 'Normal', 'High'];
const addressFields = ['Name', 'EmailAddress', 'RoutingType', 'MailboxType'];
const isInternal = address => address?.RoutingType === 'EX';
const validAddress = address => only(address, addressFields) && Object.values(address).every(value => typeof value === 'string' && value.length <= 4096 && !/[\x00-\x1f\x7f]/.test(value)) &&
  typeof address.EmailAddress === 'string' && (isInternal(address)
    ? /^\/o=.+\/cn=.+$/i.test(address.EmailAddress)
    : (!address.RoutingType || address.RoutingType === 'SMTP') && mailboxAddress.test(address.EmailAddress));
const serializeAddress = address => `<t:Address>${addressFields.filter(key => address[key]).map(key => `<t:${key}>${P.escapeXML(address[key])}</t:${key}>`).join('')}</t:Address>`;
const smtpAddresses = value => P.emails(value || '').map(EmailAddress => ({ EmailAddress }));
function createSOAP(data, priority, id = '', addresses = smtpAddresses(data.sender)) {
  const name = String(data.name || '').trim();
  const [subject, body, exceptSubject, exceptBody] = ['subject', 'body', 'exceptSubject', 'exceptBody'].map(key => phrases(data[key]));
  if (!name || name.length > 100 || /[\x00-\x1f]/.test(name) || addresses.length > 20 || !addresses.every(validAddress) ||
    !addresses.length && !subject.length && !body.length && !data.sentOnlyToMe && !data.hasAttachments ||
    [subject, body, exceptSubject, exceptBody].some(values => values.length > 20 || values.some(value => value.length > 200 || /[\x00-\x1f]/.test(value))) ||
    !importanceValues.includes(data.importance ?? '') ||
    booleanFields.some(key => data[key] !== undefined && typeof data[key] !== 'boolean') ||
    ['folder', 'copyFolder'].some(key => data[key] !== undefined && (typeof data[key] !== 'string' || data[key].length > 16000 || /[\x00-\x1f]/.test(data[key]))) ||
    !data.folder && !data.copyFolder && !data.markRead && !data.stopProcessing && !data.importance ||
    !Number.isSafeInteger(priority) || priority < 0 || priority > 2147483647) throw invalidRule();
  const folder = value => ['inbox', 'drafts', 'sentitems', 'deleteditems', 'junkemail', 'archive'].includes(value)
    ? `<t:DistinguishedFolderId Id="${value}"/>` : `<t:FolderId Id="${P.escapeXML(value)}"/>`;
  const strings = (tag, values) => values.length ? `<t:${tag}>${values.map(value => `<t:String>${P.escapeXML(value)}</t:String>`).join('')}</t:${tag}>` : '';
  const flag = (tag, enabled) => enabled ? `<t:${tag}>true</t:${tag}>` : '';
  const conditions = strings('ContainsBodyStrings', body) + strings('ContainsSubjectStrings', subject) +
    (addresses.length ? `<t:FromAddresses>${addresses.map(serializeAddress).join('')}</t:FromAddresses>` : '') +
    flag('HasAttachments', data.hasAttachments) + flag('SentOnlyToMe', data.sentOnlyToMe);
  const exceptions = strings('ContainsBodyStrings', exceptBody) + strings('ContainsSubjectStrings', exceptSubject) +
    flag('HasAttachments', data.exceptHasAttachments) + flag('SentOnlyToMe', data.exceptSentOnlyToMe);
  const actions = `${data.copyFolder ? `<t:CopyToFolder>${folder(data.copyFolder)}</t:CopyToFolder>` : ''}${flag('MarkAsRead', data.markRead)}${data.importance ? `<t:MarkImportance>${data.importance}</t:MarkImportance>` : ''}${data.folder ? `<t:MoveToFolder>${folder(data.folder)}</t:MoveToFolder>` : ''}${flag('StopProcessingRules', data.stopProcessing)}`;
  const operation = id ? 'SetRuleOperation' : 'CreateRuleOperation';
  return updateSOAP(`<t:${operation}><t:Rule>${id ? `<t:RuleId>${P.escapeXML(id)}</t:RuleId>` : ''}<t:DisplayName>${P.escapeXML(name)}</t:DisplayName><t:Priority>${priority}</t:Priority><t:IsEnabled>${data.enabled !== false}</t:IsEnabled><t:Conditions>${conditions}</t:Conditions>${exceptions ? `<t:Exceptions>${exceptions}</t:Exceptions>` : ''}<t:Actions>${actions}</t:Actions></t:Rule></t:${operation}>`);
}
function updateSOAP(operation) {
  return P.soap(`<m:UpdateInboxRules><m:RemoveOutlookRuleBlob>false</m:RemoveOutlookRuleBlob><m:Operations>${operation}</m:Operations></m:UpdateInboxRules>`);
}
async function createRule(client, data) {
  if (client.owaOnly) return createOwaRule(client, data);
  const input = Object.fromEntries(allowedChanges.filter(key => Object.hasOwn(data, key)).map(key => [key, data[key]]));
  createSOAP(input, 0); // Validate before any request.
  const { rules, outlookRuleBlobExists } = await readRules(client);
  if (outlookRuleBlobExists) throw new Error(tr('Exchange хранит совместимые правила Outlook. Чтобы не удалить их, создайте новое правило в OWA.'));
  const priorities = rules.map(rule => Number(rule.Priority));
  if (priorities.some(p => !Number.isSafeInteger(p) || p < 0)) throw new Error(tr('Exchange вернул некорректные приоритеты правил'));
  await client.ews('UpdateInboxRules', createSOAP(input, Math.max(-1, ...priorities) + 1));
  return true;
}
const array = value => value == null ? [] : Array.isArray(value) ? value : [value];
const bool = value => ['true', '1'].includes(String(value).toLowerCase());
const only = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
const empty = value => value == null || value === '' || only(value, []);
const revision = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const ruleAddresses = rule => array(rule.Conditions?.FromAddresses?.Address);
const internalDisplayName = address => address.Name || tr('Внутренний отправитель Exchange');
const protectedMessages = {
  outlook: 'В ящике есть клиентские правила Outlook. Редактируйте правила через OWA или Outlook, чтобы сохранить их.',
  server: 'Exchange сообщает, что правило повреждено или недоступно через EWS. Проверьте его в OWA или Outlook.',
  unsupported: 'В этом правиле есть условия или действия, которые Aster пока не редактирует. Откройте правило в OWA или Outlook.',
};
function describe(value) {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).filter(([key]) => !key.startsWith('@_')).map(([key, field]) => {
    if (key === 'FromAddresses') {
      return { key, values: array(field?.Address).map(address => isInternal(address) ? internalDisplayName(address) : address?.Name || address?.EmailAddress || '').filter(Boolean) };
    }
    const values = [];
    const collect = item => {
      if (item && typeof item === 'object') {
        for (const [name, child] of Object.entries(item)) if (!name.startsWith('@_') || name === '@_Id') collect(child);
      } else if (item != null && item !== '') values.push(String(item));
    };
    collect(field);
    return { key, values };
  });
}
function normalize(rule, blocked) {
  const { Conditions: conditions, Exceptions: exceptions, Actions: actions } = rule;
  const addresses = ruleAddresses(rule);
  const validPhrases = (object, key) => {
    const value = object?.[key];
    if (value === undefined) return true;
    const values = array(value?.String);
    return only(value, ['String']) && values.length > 0 && values.every(text =>
      typeof text === 'string' && text && text.trim() === text && !/[\x00-\x1f]/.test(text));
  };
  // Keep unknown predicate values read-only so an edit cannot change their semantics.
  const validAttachmentFlag = object => object?.HasAttachments === undefined || bool(object.HasAttachments);
  const phraseText = value => array(value?.String).join('\n');
  const folderId = value => value?.FolderId || value?.DistinguishedFolderId;
  const validFolder = value => value === undefined || only(value, ['FolderId', 'DistinguishedFolderId']) && Object.keys(value).length === 1 && only(folderId(value), ['@_Id', '@_ChangeKey']) && Boolean(folderId(value)['@_Id']);
  const data = {
    name: rule.DisplayName, sender: addresses.filter(address => !isInternal(address)).map(address => address?.EmailAddress || '').join(', '),
    subject: phraseText(conditions?.ContainsSubjectStrings), body: phraseText(conditions?.ContainsBodyStrings),
    exceptSubject: phraseText(exceptions?.ContainsSubjectStrings), exceptBody: phraseText(exceptions?.ContainsBodyStrings),
    hasAttachments: bool(conditions?.HasAttachments), exceptHasAttachments: bool(exceptions?.HasAttachments), exceptSentOnlyToMe: bool(exceptions?.SentOnlyToMe),
    importance: importanceValues.includes(actions?.MarkImportance) ? actions.MarkImportance : '',
    folder: folderId(actions?.MoveToFolder)?.['@_Id'] || '', copyFolder: folderId(actions?.CopyToFolder)?.['@_Id'] || '',
    markRead: bool(actions?.MarkAsRead), stopProcessing: bool(actions?.StopProcessingRules), sentOnlyToMe: bool(conditions?.SentOnlyToMe),
  };
  const validBoolean = value => value === undefined || ['true', 'false', '0', '1'].includes(String(value).toLowerCase());
  const serverBlocked = bool(rule.IsNotSupported) || bool(rule.IsInError);
  let editable = !blocked && !serverBlocked && only(rule, ['RuleId', 'DisplayName', 'Priority', 'IsEnabled', 'IsNotSupported', 'IsInError', 'Conditions', 'Exceptions', 'Actions'])
    && typeof data.name === 'string' && data.name === data.name.trim()
    && rule.IsEnabled !== undefined && validBoolean(rule.IsEnabled) && validBoolean(rule.IsNotSupported) && validBoolean(rule.IsInError)
    && only(conditions, ['FromAddresses', 'ContainsSubjectStrings', 'ContainsBodyStrings', 'SentOnlyToMe', 'HasAttachments']) && validBoolean(conditions.SentOnlyToMe) && validAttachmentFlag(conditions)
    && (conditions.FromAddresses === undefined || only(conditions.FromAddresses, ['Address']) && addresses.length > 0
      && addresses.every(validAddress))
    && validPhrases(conditions, 'ContainsSubjectStrings') && validPhrases(conditions, 'ContainsBodyStrings')
    && (empty(exceptions) || only(exceptions, ['ContainsSubjectStrings', 'ContainsBodyStrings', 'HasAttachments', 'SentOnlyToMe'])
      && validPhrases(exceptions, 'ContainsSubjectStrings') && validPhrases(exceptions, 'ContainsBodyStrings')
      && validAttachmentFlag(exceptions) && validBoolean(exceptions.SentOnlyToMe))
    && only(actions, ['MoveToFolder', 'CopyToFolder', 'MarkAsRead', 'StopProcessingRules', 'MarkImportance'])
    && validBoolean(actions.MarkAsRead) && validBoolean(actions.StopProcessingRules)
    && (actions.MarkImportance === undefined || importanceValues.slice(1).includes(actions.MarkImportance))
    && validFolder(actions.MoveToFolder) && validFolder(actions.CopyToFolder);
  try { createSOAP(data, Number(rule.Priority), '', addresses); } catch { editable = false; }
  const internalSenders = addresses.flatMap((address, index) => isInternal(address) ? [{ index, name: internalDisplayName(address) }] : []);
  const reason = blocked ? 'outlook' : serverBlocked ? 'server' : 'unsupported';
  return {
    id: String(rule.RuleId), revision: revision(rule), priority: Number(rule.Priority), enabled: bool(rule.IsEnabled),
    ...data, internalSenders, editable: Boolean(editable),
    ...(!editable ? { readOnlyReason: reason, details: { conditions: describe(conditions), exceptions: describe(exceptions), actions: describe(actions) } } : {}),
  };
}
async function readRules(client) {
  const configuration = await client.ews('GetInboxRules', P.soap('<m:GetInboxRules/>'));
  const outlookRuleBlobExists = P.walk(configuration, value => bool(value.OutlookRuleBlobExists)).length > 0;
  const rules = P.walk(configuration, value => value.RuleId !== undefined && value.Priority !== undefined);
  return { rules, outlookRuleBlobExists };
}
function owaRuleRequest(action, fields, write = false) {
  const { Header } = P.request(action, {});
  return P.typed(`${action}Request`, { Header, ...fields,
    ...(write ? { AlwaysDeleteOutlookRulesBlob: false, Force: false } : {}) });
}
function owaRuleFailed(data) {
  return P.walk(data.Body, value => value.WasSuccessful === false || Array.isArray(value.ErrorRecords) && value.ErrorRecords.length > 0).length > 0;
}
const owaFields = {
  name: 'Name', sender: 'From', subject: 'SubjectContainsWords', body: 'BodyContainsWords',
  exceptSubject: 'ExceptIfSubjectContainsWords', exceptBody: 'ExceptIfBodyContainsWords',
  folder: 'MoveToFolder', copyFolder: 'CopyToFolder', importance: 'MarkImportance',
  markRead: 'MarkAsRead', stopProcessing: 'StopProcessingRules', sentOnlyToMe: 'SentOnlyToMe',
  hasAttachments: 'HasAttachment', exceptHasAttachments: 'ExceptIfHasAttachment',
  exceptSentOnlyToMe: 'ExceptIfSentOnlyToMe', priority: 'Priority',
};
const owaRuleProperties = new Set([
  ...Object.values(owaFields), '__type', 'Identity', 'RuleId', 'RuleIdentity', 'DisplayName', 'Description',
  'Enabled', 'IsEnabled', 'IsNotSupported', 'InError', 'IsInError', 'SupportedByTask', 'MailboxOwnerId', 'ObjectState', 'IsValid',
]);
const phraseFields = ['subject', 'body', 'exceptSubject', 'exceptBody'];
function owaValues(rule) {
  return Object.fromEntries(Object.entries(owaFields).map(([field, key]) => {
    const value = rule[key];
    if (field === 'sender') return [field, (Array.isArray(value) ? value : []).map(sender => sender?.SmtpAddress).filter(Boolean).join(', ')];
    if (phraseFields.includes(field)) return [field, (Array.isArray(value) ? value : []).join('\n')];
    if (field === 'folder' || field === 'copyFolder') return [field, value?.RawIdentity || ''];
    if (booleanFields.includes(field)) return [field, value === true];
    return [field, value ?? ''];
  }));
}
async function owaEdits(client, input) {
  const folders = (input.folder || input.copyFolder) ? await client.folders({ refresh: true }) : [];
  return Object.fromEntries(Object.entries(input).filter(([field]) => Object.hasOwn(owaFields, field)).map(([field, value]) => {
    if (phraseFields.includes(field)) value = phrases(value).length ? phrases(value) : null;
    if (field === 'sender') value = value ? smtpAddresses(value).map(({ EmailAddress }) => P.typed('PeopleIdentity', {
      DisplayName: EmailAddress, SmtpAddress: EmailAddress, RoutingType: 'SMTP',
    })) : null;
    if (field === 'folder' || field === 'copyFolder') {
      const folder = folders.find(entry => entry.id === value || entry.wellKnown === value);
      if (value && !folder) throw new Error(tr('Папка назначения не найдена. Обновите список папок.'));
      value = folder ? P.typed('Identity', { RawIdentity: folder.id, DisplayName: folder.name }) : null;
    }
    if (field === 'name') value = value.trim();
    if (field === 'importance' && !value) value = null;
    return [owaFields[field], value];
  }));
}
async function readOwaRules(client) {
  const data = await client.call('GetInboxRule', owaRuleRequest('GetInboxRule'), { headerBody: true, actionName: 'GetInboxRuleAction' });
  const lists = P.walk(data.Body, value => [value.InboxRules, value.InboxRule, value.Rules, value.Output].some(Array.isArray));
  const unsupported = () => new Error(tr('OWA вернул неподдерживаемый список правил. Откройте правила в браузере.'));
  if (owaRuleFailed(data) || lists.length !== 1) throw unsupported();
  const rawRules = [lists[0].InboxRules, lists[0].InboxRule, lists[0].Rules, lists[0].Output].find(Array.isArray);
  const outlookRuleBlobExists = P.walk(data.Body, value => bool(value.OutlookRuleBlobExists)).length > 0;
  const rules = rawRules.map(rule => {
    const id = rule?.Identity?.RawIdentity ?? rule?.RuleId?.Id ?? rule?.RuleId ?? rule?.Identity;
    const name = rule?.DisplayName ?? rule?.Name;
    const enabled = rule?.IsEnabled ?? rule?.Enabled;
    const priority = rule?.Priority;
    if (typeof id !== 'string' || !id || id.length > 16000 || typeof name !== 'string' || typeof enabled !== 'boolean' || !Number.isSafeInteger(priority) || priority < 0) throw unsupported();
    const identity = typeof rule.Identity?.RawIdentity === 'string' && typeof rule.Identity.DisplayName === 'string'
      ? { DisplayName: rule.Identity.DisplayName, RawIdentity: rule.Identity.RawIdentity } : null;
    const editable = Boolean(identity && !outlookRuleBlobExists && !bool(rule.IsNotSupported) && !bool(rule.InError) &&
      !bool(rule.IsInError) && rule.SupportedByTask !== false && (rule.MarkAsRead === undefined || typeof rule.MarkAsRead === 'boolean'));
    const values = { ...owaValues(rule), name, enabled, priority };
    const markRead = values.markRead;
    const conditions = [
      ...describe(rule.Conditions),
      ...describe({ FromAddresses: { Address: (Array.isArray(rule.From) ? rule.From : []).map(value => ({ Name: value?.DisplayName, EmailAddress: value?.SmtpAddress })) } }).filter(entry => entry.values.length),
      ...describe(rule.SubjectContainsWords ? { ContainsSubjectStrings: rule.SubjectContainsWords } : null),
    ];
    const actions = [
      ...describe(rule.Actions),
      ...describe(rule.MoveToFolder?.RawIdentity ? { MoveToFolder: rule.MoveToFolder.RawIdentity } : null),
      ...describe(markRead ? { MarkAsRead: true } : null),
      ...describe(rule.StopProcessingRules === true ? { StopProcessingRules: true } : null),
    ];
    const hasUnknownFields = Object.entries(rule).some(([field, value]) => !owaRuleProperties.has(field) &&
      !empty(value) && value !== false && !(Array.isArray(value) && !value.length));
    let full = editable && !hasUnknownFields && (!rule.From || Array.isArray(rule.From) && rule.From.every(person =>
      (!person.RoutingType || person.RoutingType === 'SMTP') && mailboxAddress.test(person.SmtpAddress || '')));
    try { createSOAP(values, values.priority); } catch { full = false; }
    return { identity, item: { ...values, id, editable, revision: revision(rule),
      ...(full ? {} : editable ? { owaMarkRead: true } : { readOnlyReason: outlookRuleBlobExists ? 'outlook' : 'owa' }),
      internalSenders: [], details: { conditions, exceptions: describe(rule.Exceptions), actions } } };
  });
  if (new Set(rules.map(({ item }) => item.id)).size !== rules.length) throw unsupported();
  return { rules, outlookRuleBlobExists };
}
async function list(client) {
  if (client.owaOnly) {
    const { rules, outlookRuleBlobExists } = await readOwaRules(client);
    return { items: rules.map(({ item }) => item).sort((a, b) => a.priority - b.priority), outlookRuleBlobExists, owa: true };
  }
  const { rules, outlookRuleBlobExists } = await readRules(client);
  const items = rules.map(rule => normalize(rule, outlookRuleBlobExists));
  return { items: items.sort((a, b) => a.priority - b.priority), outlookRuleBlobExists };
}
async function writeOwaRule(client, action, fields, verify) {
  const request = owaRuleRequest(action, ['NewInboxRule', 'SetInboxRule'].includes(action) ? { InboxRule: P.typed('InboxRule', fields) } : fields, true);
  if (encodeURIComponent(JSON.stringify(request)).length > 7000) throw invalidRule();
  try {
    const result = await client.call(action, request, { headerBody: true, actionName: `${action}Action`, retry: false, followRedirects: false });
    if (owaRuleFailed(result)) throw new Error(tr('OWA отклонил изменение правила.'));
    const { rules } = await readOwaRules(client);
    if (!verify(rules)) throw new Error(tr('OWA не подтвердил изменение правила.'));
    return true;
  } catch (error) {
    throw new Error(`${error.message}\n${tr('Проверьте правила в OWA перед повтором. Операция не повторялась.')}`, { cause: error });
  }
}
async function createOwaRule(client, data) {
  if (data.enabled === false) throw new Error(tr('Эти условия или действия можно настроить в браузерном OWA.'));
  const input = Object.fromEntries(allowedChanges.filter(key => key !== 'priority' && Object.hasOwn(data, key)).map(key => [key, data[key]]));
  createSOAP(input, 0);
  const { rules, outlookRuleBlobExists } = await readOwaRules(client);
  if (outlookRuleBlobExists) throw new Error(tr(protectedMessages.outlook));
  const priority = Math.max(-1, ...rules.map(({ item }) => item.priority)) + 1;
  if (priority > 2147483647) throw invalidRule();
  const before = new Set(rules.map(({ item }) => item.id));
  const patch = await owaEdits(client, input);
  const expected = owaValues(patch);
  const fields = Object.keys(input).filter(field => Object.hasOwn(owaFields, field));
  return writeOwaRule(client, 'NewInboxRule', {
    SubjectContainsWords: null, SentTo: null, From: null, StopProcessingRules: false, MarkAsRead: false,
    ...patch, Priority: priority,
  }, updated => updated.filter(({ item }) => !before.has(item.id) && item.enabled &&
    fields.every(field => item[field] === expected[field])).length === 1);
}
async function prepareOwaChange(client, data) {
  if (data.removeInternalSenders?.length) throw invalidRule();
  const { rules } = await readOwaRules(client);
  const current = rules.find(({ item }) => item.id === data.id);
  if (!current || current.item.revision !== data.revision) throw new Error(tr('Правило изменилось. Загрузите список заново.'));
  if (!current.item.editable) throw new Error(tr('В этом режиме другие изменения правила доступны в браузерном OWA.'));
  if (data.action === 'delete') {
    if (current.item.owaMarkRead) throw new Error(tr('В этом режиме другие изменения правила доступны в браузерном OWA.'));
    return { rule: current.item, identity: current.identity };
  }
  const changes = Object.fromEntries(Object.entries(data.changes).filter(([field, value]) => value !== current.item[field]));
  if (current.item.owaMarkRead && Object.keys(changes).some(field => !['markRead', 'enabled'].includes(field))) throw new Error(tr('В этом режиме другие изменения правила доступны в браузерном OWA.'));
  const rule = { ...current.item, ...changes };
  if (!rule.owaMarkRead) createSOAP(rule, rule.priority);
  const { enabled, ...fields } = changes;
  return { rule, identity: current.identity, enabled, fields };
}
function validateChange(data) {
  if (!data || !['update', 'delete'].includes(data.action) || typeof data.id !== 'string' || !data.id || data.id.length > 16000 || /[\x00-\x1f]/.test(data.id) || !/^[a-f0-9]{64}$/.test(data.revision)) throw new Error(tr('Некорректное изменение правила'));
  if (data.action === 'delete' && (data.changes !== undefined || data.removeInternalSenders !== undefined)) throw new Error(tr('Некорректное изменение правила'));
  if (data.action === 'update') {
    const removals = data.removeInternalSenders;
    if (removals !== undefined && (!Array.isArray(removals) || removals.length > 20 || removals.some(index => !Number.isInteger(index) || index < 0 || index >= 20))) throw invalidRule();
    if (!data.changes || typeof data.changes !== 'object' || Array.isArray(data.changes)) throw new Error(tr('Некорректное изменение правила'));
    const entries = Object.entries(data.changes);
    if (!entries.length || entries.some(([key, value]) => !allowedChanges.includes(key) ||
      textFields.includes(key) && typeof value !== 'string' || booleanFields.includes(key) && typeof value !== 'boolean' ||
      key === 'priority' && (!Number.isSafeInteger(value) || value < 0 || value > 2147483647))) throw new Error(tr('Некорректное изменение правила'));
  }
}
async function prepare(client, data) {
  validateChange(data);
  if (client.owaOnly) return prepareOwaChange(client, data);
  const { rules, outlookRuleBlobExists } = await readRules(client);
  const original = rules.find(rule => String(rule.RuleId) === data.id);
  if (!original || revision(original) !== data.revision) throw new Error(tr('Правило изменилось. Загрузите список заново.'));
  const rule = normalize(original, outlookRuleBlobExists);
  if (!rule.editable) throw new Error(tr(protectedMessages[rule.readOnlyReason]));
  if (data.action === 'delete') return { rule };
  const remove = new Set(data.removeInternalSenders);
  if ([...remove].some(index => !rule.internalSenders.some(sender => sender.index === index))) throw invalidRule();
  const retained = ruleAddresses(original).filter((_, index) => !remove.has(index));
  const updated = { ...rule, ...data.changes, internalSenders: rule.internalSenders.filter(sender => !remove.has(sender.index)) };
  const addresses = updated.sender === rule.sender ? retained : [
    ...retained.filter(isInternal),
    ...smtpAddresses(updated.sender).map(address => retained.find(entry => !isInternal(entry) && entry.EmailAddress === address.EmailAddress) || address),
  ];
  const xml = createSOAP(updated, updated.priority, rule.id, addresses);
  return { rule: updated, xml };
}
async function prepareChange(client, data) { return (await prepare(client, data)).rule; }
async function changeRule(client, data) {
  const { rule, xml, identity, enabled, fields } = await prepare(client, data);
  if (client.owaOnly) {
    if (data.action === 'delete') return writeOwaRule(client, 'RemoveInboxRule', { Identity: identity }, rules => !rules.some(({ item }) => item.id === rule.id));
    const toggle = (on, current) => writeOwaRule(client, on ? 'EnableInboxRule' : 'DisableInboxRule', { Identity: current }, rules =>
      rules.some(({ item }) => item.id === rule.id && item.enabled === on));
    let updatedIdentity = identity;
    if (enabled === false) await toggle(false, identity);
    if (Object.keys(fields).length) {
      const patch = await owaEdits(client, fields);
      const expected = owaValues(patch);
      await writeOwaRule(client, 'SetInboxRule', { Identity: identity, ...patch }, rules => {
        const updated = rules.find(({ item }) => item.id === rule.id && Object.keys(fields).every(field => item[field] === expected[field]));
        if (updated?.identity) updatedIdentity = updated.identity;
        return Boolean(updated);
      });
    }
    if (enabled === true) await toggle(true, updatedIdentity);
    return true;
  }
  const request = data.action === 'delete'
    ? updateSOAP(`<t:DeleteRuleOperation><t:RuleId>${P.escapeXML(rule.id)}</t:RuleId></t:DeleteRuleOperation>`)
    : xml;
  await client.ews('UpdateInboxRules', request);
  return true;
}
async function write(client, operation, data) {
  if (client.mailRulesWriting) throw new Error(tr('Изменение правил уже выполняется.'));
  client.mailRulesWriting = true;
  try { return await operation(client, data); }
  finally { client.mailRulesWriting = false; }
}
module.exports = { createSOAP, create: (client, data) => write(client, createRule, data), list, change: (client, data) => write(client, changeRule, data), prepareChange, validateChange };

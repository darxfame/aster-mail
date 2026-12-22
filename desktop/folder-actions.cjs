const tr = require('../src/i18n.js').text;
const P = require('./protocol.cjs');
const known = new Set(['inbox', 'sentitems', 'drafts', 'archive', 'deleteditems', 'junkemail', 'msgfolderroot', ...P.synchronizationFolders]);
const reference = id => known.has(id) ? `<t:DistinguishedFolderId Id="${id}"/>` : `<t:FolderId Id="${P.escapeXML(id)}"/>`;
async function writeOwa(client, action, fields) {
  const response = await client.call(action, P.request(action, fields, 'Exchange2016'), { retry: false, followRedirects: false });
  if (P.walk(response, item => item.ResponseCode === 'NoError').length !== 1) throw new Error(`OWA ${action}: unconfirmed response`);
}
async function runOwa(client, data, folder, name) {
  const id = P.folder(data.folder);
  if (data.action === 'empty') return writeOwa(client, 'EmptyFolder', { FolderIds: [id], DeleteType: 'SoftDelete', DeleteSubFolders: true });
  if (data.action === 'read') return writeOwa(client, 'MarkAllItemsAsRead', { FolderIds: [id], ReadFlag: true, SuppressReadReceipts: true });
  if (data.action === 'create') return writeOwa(client, 'CreateFolder', {
    ParentFolderId: P.typed('TargetFolderId', { BaseFolderId: id }), Folders: [P.typed('Folder', { FolderClass: 'IPF.Note', DisplayName: name })],
  });
  const result = await client.call('GetFolder', P.request('GetFolder', {
    FolderIds: [P.folder(folder.id)], FolderShape: P.typed('FolderResponseShape', { BaseShape: 'IdOnly' }),
  }));
  const current = P.walk(result, item => item.FolderId?.Id === folder.id)[0]?.FolderId;
  if (!current?.ChangeKey) throw new Error(tr('Exchange не вернул версию папки'));
  if (data.expectedChangeKey && data.expectedChangeKey !== current.ChangeKey) throw new Error(tr('Папка изменилась на сервере. Обновите список перед изменением.'));
  const FolderId = P.typed('FolderId', { Id: current.Id, ChangeKey: current.ChangeKey });
  if (data.action === 'trash') return writeOwa(client, 'MoveFolder', { FolderIds: [FolderId], ToFolderId: P.target('deleteditems') });
  await writeOwa(client, 'UpdateFolder', { FolderChanges: [P.typed('FolderChange', {
    FolderId, Updates: [P.typed('SetFolderField', { Path: P.property('DisplayName'), Folder: P.typed('Folder', { DisplayName: name }) })],
  })] });
}
async function run(client, data) {
  if (!['read', 'create', 'rename', 'trash', 'empty'].includes(data.action) || typeof data.folder !== 'string' || !data.folder || data.folder.length > 16000 || /[\x00-\x1f]/.test(data.folder)) throw new Error(tr('Некорректная операция с папкой'));
  if (data.action === 'empty' && data.folder !== 'deleteditems') throw new Error(tr('Очистить можно только системную корзину'));
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (['create', 'rename'].includes(data.action) && (!name || name.length > 255 || /[\x00-\x1f]/.test(name))) throw new Error(tr('Укажите название папки от 1 до 255 символов'));
  const folder = data.action === 'empty' ? null : (await client.folders()).find(folder => folder.id === data.folder || folder.wellKnown === data.folder);
  if (!folder && data.action !== 'empty' && !(data.action === 'create' && data.folder === 'msgfolderroot')) throw new Error(tr('Папка не найдена. Обновите список папок.'));
  if (['rename', 'trash'].includes(data.action) && (known.has(data.folder) || folder.wellKnown)) throw new Error(tr('Системную папку нельзя переименовать или переместить в корзину'));
  if (['rename', 'trash'].includes(data.action) && folder.systemIdentityKnown !== true) throw new Error(tr('Не удалось определить системные папки. Обновите список перед изменением папки.'));
  try {
    if (client.owaOnly) { await runOwa(client, data, folder, name); return true; }
    if (data.action === 'empty') {
      await client.ews('EmptyFolder', P.soap(`<m:EmptyFolder DeleteType="SoftDelete" DeleteSubFolders="true"><m:FolderIds>${reference('deleteditems')}</m:FolderIds></m:EmptyFolder>`));
    } else if (data.action === 'read') {
      await client.ews('MarkAllItemsAsRead', P.soap(`<m:MarkAllItemsAsRead><m:ReadFlag>true</m:ReadFlag><m:SuppressReadReceipts>true</m:SuppressReadReceipts><m:FolderIds>${reference(data.folder)}</m:FolderIds></m:MarkAllItemsAsRead>`));
    } else if (data.action === 'create') {
      await client.ews('CreateFolder', P.soap(`<m:CreateFolder><m:ParentFolderId>${reference(data.folder)}</m:ParentFolderId><m:Folders><t:Folder><t:FolderClass>IPF.Note</t:FolderClass><t:DisplayName>${P.escapeXML(name)}</t:DisplayName></t:Folder></m:Folders></m:CreateFolder>`));
    } else {
      const detail = await client.ews('GetFolder', P.soap(`<m:GetFolder><m:FolderShape><t:BaseShape>AllProperties</t:BaseShape></m:FolderShape><m:FolderIds>${reference(folder.id)}</m:FolderIds></m:GetFolder>`));
      const current = P.walk(detail, value => value.FolderId?.['@_Id'] === folder.id)[0]?.FolderId;
      if (!current?.['@_ChangeKey']) throw new Error(tr('Exchange не вернул версию папки'));
      if (data.expectedChangeKey && data.expectedChangeKey !== current['@_ChangeKey']) throw new Error(tr('Папка изменилась на сервере. Обновите список перед изменением.'));
      const ref = `<t:FolderId Id="${P.escapeXML(folder.id)}" ChangeKey="${P.escapeXML(current['@_ChangeKey'])}"/>`;
      if (data.action === 'rename') {
        await client.ews('UpdateFolder', P.soap(`<m:UpdateFolder><m:FolderChanges><t:FolderChange>${ref}<t:Updates><t:SetFolderField><t:FieldURI FieldURI="folder:DisplayName"/><t:Folder><t:DisplayName>${P.escapeXML(name)}</t:DisplayName></t:Folder></t:SetFolderField></t:Updates></t:FolderChange></m:FolderChanges></m:UpdateFolder>`));
      } else {
        await client.ews('MoveFolder', P.soap(`<m:MoveFolder><m:ToFolderId><t:DistinguishedFolderId Id="deleteditems"/></m:ToFolderId><m:FolderIds>${ref}</m:FolderIds></m:MoveFolder>`));
      }
    }
    return true;
  } catch (error) { throw require('./send-outcome.cjs').writeError(error, `${error.message}${tr("\nОперация не повторялась. Обновите список папок перед новой попыткой.")}`); }
  finally { client.mailCache.clear({ preserveImages: true }); }
}
module.exports = { run };

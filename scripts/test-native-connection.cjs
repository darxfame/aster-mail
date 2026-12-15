const { app, net, session } = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const hostRoot = process.env.ASTER_PACKAGED_APP || path.join(__dirname, '..');
const { createTransport } = require(path.join(hostRoot, 'desktop/transport.cjs'));
const { OWAClient } = require(path.join(hostRoot, 'desktop/owa.cjs'));

// No real account, network destination or system certificate changes.
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-connection-test-'));
app.setPath('userData', profile);
app.whenReady().then(async () => {
  let server;
  try {
    let posts = 0;
    let attachmentReads = 0;
    let ewsRequests = 0;
    let sentIdentityReads = 0;
    let humanReplyReads = 0;
    let createdMeeting;
    let invitationResponse = 'NoResponseReceived';
    let overlap = false;
    let invitationWrites = 0;
    const invitation = { ItemId: { Id: 'fictional-meeting', ChangeKey: 'fresh' }, Subject: 'Fictional meeting',
      Start: '2026-10-29T10:00:00Z', End: '2026-10-29T11:00:00Z' };
    let autoReply = { AutoReplyState: 0, ExternalAudience: 0, InternalMessage: '<p>Automatic reply</p>', ExternalMessage: '' };
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=', 'base64');
    const inboxRules = [{ Identity: { RawIdentity: 'rule1', DisplayName: 'rule1' }, Name: 'Synthetic rule', Priority: 0, Enabled: true, MarkAsRead: false }];
    server = http.createServer(async (request, response) => {
      let text;
      let status = 200;
      const requestURL = new URL(request.url, 'http://127.0.0.1');
      if (requestURL.pathname === '/owa/service.svc/s/GetFileAttachment') {
        attachmentReads++;
        assert.equal(requestURL.searchParams.get('id'), 'picture+/');
        assert.equal(requestURL.searchParams.get('X-OWA-CANARY'), 'fictional-token');
        response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': png.length });
        response.end(png);
        return;
      }
      if (request.url === '/owa/auth.owa') {
        posts++;
        assert.equal(request.method, 'POST');
        text = '"canary":"fictional-token"';
      } else if (request.url === '/owa/') text = '<form action="/owa/auth.owa"></form>';
      else if (request.url === '/EWS/Exchange.asmx') {
        ewsRequests++;
        assert.equal(request.method, 'POST');
        const action = request.headers.soapaction;
        if (action.endsWith('/GetInboxRules"')) {
          status = 404;
          response.setHeader('content-type', 'text/html; private=fictional-header');
          text = '<html>fictional-private-rule</html>';
        } else {
          assert.ok(action.endsWith('/GetUserConfiguration"'));
          response.setHeader('content-type', 'text/xml');
          text = '<Envelope><ResponseCode>ErrorFictionalPrivateCode</ResponseCode></Envelope>';
        }
      } else {
        const action = request.headers.action;
        if (action === 'GetInboxRule') {
          const payload = JSON.parse(decodeURIComponent(request.headers['x-owa-urlpostdata']));
          assert.deepEqual(Object.keys(payload), ['__type', 'Header']);
          assert.equal(payload.__type, 'GetInboxRuleRequest:#Exchange');
          assert.equal(payload.Header.RequestServerVersion, 'Exchange2013');
          assert.equal(payload.Header.TimeZoneContext.TimeZoneDefinition.Id, 'UTC');
          text = JSON.stringify({ Output: inboxRules });
        } else if (['NewInboxRule', 'SetInboxRule'].includes(action)) {
          const payload = JSON.parse(decodeURIComponent(request.headers['x-owa-urlpostdata']));
          assert.equal(payload.__type, `${action}Request:#Exchange`);
          assert.equal(payload.AlwaysDeleteOutlookRulesBlob, false);
          assert.equal(payload.Force, false);
          if (action === 'NewInboxRule') {
            assert.equal(payload.InboxRule.From[0].SmtpAddress, 'sender@example.test');
            inboxRules.push({ ...payload.InboxRule, Identity: { RawIdentity: 'rule2', DisplayName: 'rule2' }, Priority: 1, Enabled: true });
          } else {
            assert.deepEqual(payload.InboxRule, { __type: 'InboxRule:#Exchange', Identity: { RawIdentity: 'rule1', DisplayName: 'rule1' }, MarkAsRead: true });
            inboxRules[0].MarkAsRead = true;
          }
          text = JSON.stringify({ WasSuccessful: true });
        } else if (action === 'GetMailboxMessageConfiguration') {
          assert.equal(request.headers['x-owa-urlpostdata'], '%7B%7D');
          text = JSON.stringify({ SignatureText: 'Synthetic signature', AutoAddSignature: true });
        } else if (action === 'GetMailboxAutoReplyConfiguration') {
          assert.equal(request.headers['x-owa-urlpostdata'], '%7B%7D');
          text = JSON.stringify({ Options: autoReply });
        } else if (['SetMailboxAutoReplyConfiguration', 'CreateItem', 'CreateAttachment', 'SendItem', 'CreateFolder'].includes(action)) {
          let data = '';
          for await (const chunk of request) data += chunk;
          const { Body, Options } = JSON.parse(data);
          let result = { ResponseCode: 'NoError' };
          if (action === 'SetMailboxAutoReplyConfiguration') {
            assert.equal(Options.AutoReplyState, 1);
            assert.equal(Options.InternalMessage, '<p>Automatic reply</p>');
            autoReply = Options;
          } else if (action === 'CreateItem') {
            if (Body.Items[0].__type === 'Contact:#Exchange') {
              assert.equal(Body.SavedItemFolderId.BaseFolderId.Id, 'contacts');
              assert.equal(Body.Items[0].EmailAddresses[0].EmailAddress, 'contact@example.test');
            } else if (Body.MessageDisposition === 'SaveOnly') result.Items = [{ ItemId: { Id: 'mail-draft', ChangeKey: 'draft-key' } }];
          } else if (action === 'CreateAttachment') {
            assert.equal(Body.ParentItemId.ChangeKey, 'draft-key');
            assert.equal(Body.Attachments[0].Name, 'test.txt');
            result.Attachments = [{ AttachmentId: { RootItemId: 'mail-draft', RootItemChangeKey: 'file-key' } }];
          } else if (action === 'SendItem') assert.equal(Body.ItemIds[0].ChangeKey, 'file-key');
          else assert.equal(Body.Folders[0].DisplayName, 'Fictional folder');
          text = JSON.stringify(action === 'SetMailboxAutoReplyConfiguration' ? { WasSuccessful: true } : { Body: result });
        } else if (action === 'CreateCalendarEvent' || action === 'UpdateCalendarEvent') {
          let data = '';
          for await (const chunk of request) data += chunk;
          const payload = JSON.parse(data), { Body } = payload;
          assert.equal(payload.Header.TimeZoneContext.TimeZoneDefinition.Id, 'UTC');
          if (action === 'CreateCalendarEvent') {
            assert.equal(payload.__type, 'CreateItemJsonRequest:#Exchange');
            assert.equal(Body.SendMeetingInvitations, 'SendToNone');
            assert.equal(Body.SavedItemFolderId.BaseFolderId.Id, 'calendar');
            const [item] = Body.Items;
            assert.equal(item.StartTimeZoneId, 'UTC');
            assert.equal(item.EndTimeZoneId, 'UTC');
            assert.equal(item.RequiredAttendees, undefined);
            createdMeeting = { ...item, Start: item.Start + 'Z', End: item.End + 'Z',
              ItemId: { Id: 'created-meeting', ChangeKey: 'created-key' }, MyResponseType: 'Organizer' };
          } else {
            assert.equal(payload.__type, 'UpdateCalendarEventJsonRequest:#Exchange');
            assert.equal(Body.ConflictResolution, 'NeverOverwrite');
            assert.deepEqual(Body.EventId, Body.ItemChange.ItemId);
            const { Id, ChangeKey } = Body.EventId;
            if (Id === 'created-meeting') {
              assert.equal(ChangeKey, createdMeeting.ItemId.ChangeKey);
              const updates = new Map(Body.ItemChange.Updates.map(field => [field.Path.FieldURI, field.Item]));
              createdMeeting.Start = updates.get('Start').Start + 'Z';
              createdMeeting.End = updates.get('End').End + 'Z';
              createdMeeting.ItemId.ChangeKey = 'moved-key';
            } else {
              assert.equal(Id, 'fictional-series');
              assert.equal(ChangeKey, 'fresh');
              assert.equal(Body.SendCalendarInvitationsOrCancellations, 'SendToNone');
              assert.equal(Body.ItemChange.Updates[0].Item.ReminderMinutesBeforeStart, 10);
            }
          }
          text = JSON.stringify({ Body: { ResponseMessages: { Items: [{ ResponseCode: 'NoError' }] } } });
        } else if (action === 'GetConversationItems') {
          assert.equal(request.headers['x-owa-actionname'], 'GetConversationItemsAction');
          const { Body } = JSON.parse(decodeURIComponent(request.headers['x-owa-urlpostdata']));
          assert.equal(Body.Conversations[0].ConversationId.Id, 'fictional-thread');
          assert.equal(Body.MaxItemsToReturn, 200);
          const Conversation = { ConversationNodes: [{ Items: [{ ItemId: { Id: 'mail', ChangeKey: 'key' },
            Subject: 'Fictional picture', DateTimeReceived: '2026-10-29T10:00:00Z' }] }] };
          text = JSON.stringify({ Body: { ResponseMessages: { Items: [{ ResponseCode: 'NoError', Conversation }] } } });
        } else if (action === 'UpdateItem') {
          let data = '';
          for await (const chunk of request) data += chunk;
          const { Body } = JSON.parse(data);
          const [change] = Body.ItemChanges;
          assert.equal(change.ItemId.Id, 'mail');
          assert.equal(change.ItemId.ChangeKey, 'key');
          assert.equal(change.Updates[0].Path.FieldURI, 'Importance');
          assert.equal(change.Updates[0].Item.Importance, 'High');
          text = JSON.stringify({ Body: { ResponseCode: 'NoError', Items: [{ ItemId: { Id: 'mail', ChangeKey: 'new-key' } }] } });
        } else if (action === 'GetCalendarView') {
          const Items = [{ ...invitation, FreeBusyType: invitationResponse === 'Accept' ? 'Busy' : 'Tentative' }];
          if (overlap) Items.push({ ...invitation, ItemId: { Id: 'another-meeting' }, Subject: 'Overlap', FreeBusyType: 'Busy' });
          text = JSON.stringify({ Body: { Items } });
        } else if (action === 'RespondToCalendarEvent') {
          invitationWrites++;
          let data = '';
          for await (const chunk of request) data += chunk;
          const { Body, Header } = JSON.parse(data);
          assert.equal(Header.RequestServerVersion, 'Exchange2013');
          assert.equal(Body.EventId.Id, invitation.ItemId.Id);
          assert.equal(Body.EventId.ChangeKey, invitation.ItemId.ChangeKey);
          assert.equal(Body.Response, 'Accept');
          assert.equal(Body.SendResponse, false);
          assert.equal(Body.Notes.Value, '<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"></head><body></body></html>');
          invitationResponse = 'Accept';
          text = JSON.stringify({ Body: { ResponseCode: 'NoError' } });
        } else if (action === 'FindItem') {
          assert.equal(request.headers['x-owa-actionname'], 'Browse_All');
          const { Body, Header } = JSON.parse(decodeURIComponent(request.headers['x-owa-urlpostdata']));
          assert.equal(Header.TimeZoneContext.TimeZoneDefinition.Id, 'UTC');
          assert.deepEqual(Body.ParentFolderIds.map(folder => folder.Id), ['calendar']);
          assert.equal(Body.Paging.__type, 'CalendarPageView:#Exchange');
          const RootFolder = { IncludesLastItemInRange: true, TotalItemsInView: 0 };
          text = JSON.stringify({ Body: { ResponseMessages: { Items: [{ ResponseCode: 'NoError', RootFolder }] } } });
        } else if (action === 'GetCalendarEvent') {
          assert.equal(request.headers['x-owa-actionname'], 'GetCalendarEventAction');
          const { Header, Body } = JSON.parse(decodeURIComponent(request.headers['x-owa-urlpostdata']));
          assert.equal(Header.RequestServerVersion, 'V2_75');
          assert.equal(Header.TimeZoneContext.TimeZoneDefinition.Id, 'UTC');
          const series = Body.EventIds[0].__type === 'RecurringMasterItemId:#Exchange';
          assert.equal(Body.ItemShape.BodyType, 'HTML');
          if (!series && Body.EventIds[0].Id === 'created-meeting') {
            text = JSON.stringify({ Body: { Items: [createdMeeting] } });
          } else {
            assert.equal(series ? Body.EventIds[0].OccurrenceId : Body.EventIds[0].Id, 'fictional-meeting');
            text = JSON.stringify({ Body: { Items: [{
              ...invitation, ItemId: { Id: series ? 'fictional-series' : 'fictional-meeting', ChangeKey: 'fresh' },
              CalendarItemType: series ? 'RecurringMaster' : 'Occurrence',
              MyResponseType: invitationResponse,
              Body: { BodyType: 'HTML', Value: '<p>Agenda</p><img src="cid:picture">' },
              Organizer: { Mailbox: { EmailAddress: 'organizer@example.test' } },
              RequiredAttendees: [{ Mailbox: { EmailAddress: 'guest@example.test' } }],
              Attachments: [{ AttachmentId: { Id: 'picture+/' }, ContentId: 'picture', Size: png.length, ContentType: 'image/png' }],
            }] } });
          }
        } else if (action === 'GetFolder') {
          let data = '';
          for await (const chunk of request) data += chunk;
          const { Body } = JSON.parse(data);
          if (Body.FolderIds?.[0]?.Id === 'sentitems') {
            if (Body.FolderShape.BaseShape === 'IdOnly') sentIdentityReads++;
            text = JSON.stringify({ Body: { Folders: [{ FolderId: { Id: 'fictional-sent-folder' }, DisplayName: 'Fictional sent' }] } });
          } else text = JSON.stringify({ Body: { ResponseCode: 'NoError' } });
        } else if (action === 'FindPeople') {
          let data = '';
          for await (const chunk of request) data += chunk;
          const { Body } = JSON.parse(data);
          assert.equal(Body.QueryString, 'colleague');
          assert.equal(Body.ParentFolderId.BaseFolderId.Id, 'directory');
          text = JSON.stringify({ Body: { ResultSet: [], People: [{ DisplayName: 'Fictional colleague',
            EmailAddress: { EmailAddress: 'colleague@example.test', RoutingType: 'SMTP' } }] } });
        } else if (action === 'GetUserAvailabilityInternal') {
          const { request: payload } = JSON.parse(decodeURIComponent(request.headers['x-owa-urlpostdata']));
          assert.equal(payload.Header.TimeZoneContext.TimeZoneDefinition.Id, 'UTC');
          assert.deepEqual(payload.Body.MailboxDataArray.map(person => person.Email.Address), ['colleague@example.test']);
          text = JSON.stringify({ Body: { FreeBusyResponseArray: [{ FreeBusyView: { MergedFreeBusy: '0214' } }] } });
        } else if (action === 'ExecuteSearch') {
          let data = '';
          for await (const chunk of request) data += chunk;
          const { Body } = JSON.parse(data);
          assert.equal(Body.Query, '(from:"contact@example.test" OR to:"contact@example.test" OR cc:"contact@example.test")');
          text = JSON.stringify({ Body: { SearchResults: { Items: [{ ItemId: { Id: 'history-mail' } }] } } });
        } else if (action === 'GetItem') {
          let items;
          if (!request.headers['x-owa-urlpostdata']) {
            let data = '';
            for await (const chunk of request) data += chunk;
            const { Body } = JSON.parse(data);
            if (Body.ItemIds[0].Id === 'history-mail') {
              assert.equal(Body.ItemShape.BaseShape, 'IdOnly');
              const fields = Body.ItemShape.AdditionalProperties.map(field => field.FieldURI);
              items = [{ ItemId: { Id: 'history-mail', ChangeKey: 'fresh' }, Subject: 'Fictional correspondence' }];
              if (fields.length !== 1) {
                assert.ok(fields.includes('CcRecipients'));
                Object.assign(items[0], { IsDraft: false, CcRecipients: [{ EmailAddress: 'contact@example.test' }] });
              } else assert.deepEqual(fields, ['Subject']);
            } else if (['sent-source', 'automatic-response', 'human-response'].includes(Body.ItemIds[0].Id)) {
              const fields = Body.ItemShape.AdditionalProperties.map(field => field.FieldURI);
              assert.equal(Body.ItemShape.BaseShape, 'IdOnly');
              assert.ok(fields.includes('InternetMessageHeaders') && fields.includes('References') && fields.includes('IsFromMe'));
              assert.ok(['Body', 'MimeContent', 'Attachments'].every(field => !fields.includes(field)));
              items = Body.ItemIds.map(({ Id }) => ({
                ItemId: { Id }, Subject: 'Fictional follow-up', ItemClass: 'IPM.Note', IsDraft: false,
                ...(Id === 'human-response' && ++humanReplyReads === 1 ? {} : { IsFromMe: Id === 'sent-source' }),
                ...(Id === 'sent-source' ? {
                  ParentFolderId: { Id: 'fictional-sent-folder' }, InternetMessageId: '<sent@example.test>', DateTimeSent: '2026-10-29T10:00:00Z',
                } : {
                  DateTimeReceived: '2026-10-29T11:00:00Z',
                  InternetMessageHeaders: [{ HeaderName: 'References', Value: '<sent@example.test>' },
                    ...(Id === 'automatic-response' ? [{ HeaderName: 'Auto-Submitted', Value: 'auto-replied' }] : [])],
                }),
              }));
            }
          }
          text = JSON.stringify({ Body: { Items: items || [{ ItemId: { Id: 'mail', ChangeKey: 'key' }, Subject: 'Fictional picture',
            Body: { BodyType: 'HTML', Value: '<img src="cid:picture"><img src="/owa/service.svc/s/GetFileAttachment?id=picture%2B%2F&amp;X-OWA-CANARY=stale">' },
            Attachments: [{ AttachmentId: { Id: 'picture+/' }, ContentId: 'picture', Size: png.length, ContentType: 'application/octet-stream' }] }] } });
        } else text = JSON.stringify({ Body: { ResponseCode: 'NoError' } });
      }
      const body = zlib.gzipSync(text);
      response.writeHead(status, { 'content-encoding': 'gzip', 'content-length': body.length });
      response.end(body);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `https://127.0.0.1:${server.address().port}`;
    const accountSession = session.fromPartition('connection-test', { cache: false });
    const order = [];
    // Only this test maps the synthetic HTTPS origin to its loopback HTTP fixture.
    // Requests still use the actual Electron ClientRequest/IncomingMessage lifecycle.
    const transport = createTransport({ request(options) {
      assert.equal(new URL(options.url).origin, origin);
      const request = net.request({ ...options, url: options.url.replace(/^https:/, 'http:') });
      const setHeader = request.setHeader.bind(request);
      request.setHeader = (name, value) => setHeader(name, /^(?:origin|referer)$/i.test(name) ? value.replace(/^https:/, 'http:') : value);
      for (const name of ['close', 'response']) request.on(name, () => order.push(name));
      return request;
    } }, { server: origin, username: 'fictional', password: 'fictional' }, accountSession, new AbortController().signal);
    const client = new OWAClient({ server: origin, username: 'fictional', password: 'fictional' }, transport, async () => null);
    await client.authenticate();
    assert.equal(client.canary, 'fictional-token');
    assert.equal(posts, 1);
    await client.call('GetFolder', { Body: {} });
    assert.equal(posts, 1);
    assert.equal(order.filter(event => event === 'response').length, 3);
    console.log('PASS: native Electron form login, gzip response and first authenticated read');
    console.log(`Request lifecycle: ${order.join(' → ')}`);
    const { diagnose } = require('./owa-diagnostics/probe.cjs');
    const report = await diagnose({ server: origin, username: 'fictional', password: 'fictional', useEws: true }, transport, async () => null);
    assert.deepEqual(report, { schema: 1, checks: [
      { operation: 'OWA login', result: 'ok', requests: [{ method: 'GET', http: 200, type: 'unspecified' }, { method: 'POST', http: 200, type: 'unspecified' }] },
      { operation: 'OWA GetFolder', result: 'ok', requests: [{ method: 'POST', http: 200, type: 'unspecified' }] },
      { operation: 'EWS GetInboxRules', result: 'failed', requests: [{ method: 'POST', http: 404, type: 'html' }] },
      { operation: 'EWS GetUserConfiguration', result: 'failed', requests: [{ method: 'POST', http: 200, type: 'xml' }] },
    ] });
    assert.equal(posts, 2);
    const disconnected = await diagnose({ server: origin, username: 'fictional', password: 'fictional' }, async () => {
      throw Object.assign(new Error('private data'), { code: 'ERR_CONNECTION_RESET' });
    }, async () => null);
    assert.deepEqual(disconnected.checks[0], {
      operation: 'OWA login', result: 'failed', requests: [{ method: 'GET' }], code: 'ERR_CONNECTION_RESET',
    });
    assert.ok(disconnected.checks.slice(1).every(check => check.result === 'skipped' && !check.requests.length));
    console.log('PASS: native OWA/EWS diagnostics with a 404 and no raw data in the report');
    const ewsBeforeOwa = ewsRequests;
    const owa = new OWAClient({ server: origin, username: 'fictional', password: 'fictional', useEws: false }, transport, async () => null);
    await owa.authenticate();
    const rules = await owa.mailRules();
    assert.equal(rules.owa, true);
    assert.equal(rules.items[0].name, 'Synthetic rule');
    assert.equal(rules.items[0].owaMarkRead, true);
    const rule = rules.items[0];
    await owa.createMailRule({ name: 'New fictional rule', sender: 'sender@example.test', markRead: true });
    await owa.changeMailRule({ action: 'update', id: rule.id, revision: rule.revision, changes: { markRead: true } });
    await assert.rejects(owa.changeMailRule({ action: 'update', id: rule.id, revision: rule.revision, changes: { markRead: false } }), /Правило изменилось/);
    assert.equal((await owa.signature()).text, 'Synthetic signature');
    assert.equal(await owa.send({ to: 'recipient@example.test', subject: 'Fictional', body: 'Test' }), true);
    assert.equal(await owa.send({ to: 'recipient@example.test', subject: 'With file', body: 'Test',
      attachments: [{ name: 'test.txt', content: 'eA==' }] }), true);
    assert.equal(await owa.createContact({ name: 'Fictional contact', email: 'contact@example.test' }), true);
    assert.deepEqual((await owa.contacts({ query: 'colleague' })).items.map(person => person.email), ['colleague@example.test']);
    const [availability] = await owa.availability({ emails: 'colleague@example.test', start: invitation.Start, end: invitation.End });
    assert.deepEqual(availability.blocks.map(block => block.type), ['Busy', 'Tentative', 'NoData']);
    const history = require(path.join(hostRoot, 'desktop/contact-history.cjs'));
    const historyPage = await history.read(owa, { email: 'contact@example.test' }, () => {});
    assert.deepEqual(historyPage.items.map(item => [item.id, item.subject, item.role]),
      [['history-mail', 'Fictional correspondence', 'cc']]);
    const { subjects } = require(path.join(hostRoot, 'desktop/mail-reminders.cjs'));
    const due = '2099-01-02T10:00:00Z';
    assert.deepEqual(await subjects(owa, [{ id: 'history-mail', token: 'fictional', due, notifiedAt: null }]),
      [{ id: 'history-mail', subject: 'Fictional correspondence' }]);
    const { WaitingReplies } = require(path.join(hostRoot, 'desktop/waiting-replies.cjs'));
    const store = { data: {}, async save(patch) { Object.assign(this.data, patch); } };
    const waiting = new WaitingReplies(owa, store, () => {});
    await waiting.track({ id: 'sent-source', due });
    assert.equal(sentIdentityReads, 1);
    const inboxPage = [{ id: 'automatic-response' }, { id: 'human-response' }];
    await waiting.scan(inboxPage);
    assert.equal(waiting.checkedAt, null);
    assert.equal(waiting.entries()[0].replyId, null);
    assert.ok(waiting.error);
    await waiting.scan(inboxPage);
    assert.equal(humanReplyReads, 2);
    const [tracked] = (await waiting.list()).entries;
    assert.equal(tracked.subject, 'Fictional follow-up');
    assert.equal(tracked.replyId, 'human-response');
    assert.equal(await owa.folderOperation({ action: 'create', folder: 'msgfolderroot', name: 'Fictional folder' }), true);
    const replies = require(path.join(hostRoot, 'desktop/auto-replies.cjs'));
    const reply = await replies.read(owa);
    assert.equal(await replies.save(owa, { revision: reply.revision, state: 'Enabled', audience: 'None' }), true);
    assert.equal((await replies.read(owa)).state, 'Enabled');
    assert.equal((await owa.conversation({ id: 'fictional-thread' })).items[0].subject, 'Fictional picture');
    assert.deepEqual(await owa.change({ ref: { id: 'mail', changeKey: 'stale' }, field: 'Importance', value: 'High' }),
      { id: 'mail', changeKey: 'new-key' });
    const images = await owa.contentImages({ kind: 'message', ref: { id: 'mail', changeKey: 'key' } });
    assert.equal(attachmentReads, 1);
    assert.equal(Object.keys(images.images).length, 2);
    assert.ok(Object.values(images.images).every(image => image === `data:image/png;base64,${png.toString('base64')}`));
    const event = await owa.eventDetails({ id: 'fictional-meeting', changeKey: 'stale' });
    assert.equal(event.html, '<p>Agenda</p><img src="cid:picture">');
    assert.equal(event.ref.changeKey, 'fresh');
    assert.equal(event.response, 'NoResponseReceived');
    assert.equal(event.attendees[0].email, 'guest@example.test');
    assert.equal((await owa.eventDetails({ ...event.ref, scope: 'series' })).id, 'fictional-series');
    assert.equal(await owa.updateEvent({ ref: event.ref, scope: 'series', expectedChangeKey: 'fresh',
      changes: { reminder: 10 } }), true);
    assert.equal(await owa.createEvent({ title: 'Calendar transport fixture',
      start: '2026-10-29T13:00:00+03:00', end: '2026-10-29T14:00:00+03:00' }), true);
    const created = await owa.eventDetails({ id: 'created-meeting' });
    assert.equal(created.title, 'Calendar transport fixture');
    assert.equal(Date.parse(created.start), Date.parse('2026-10-29T10:00:00Z'));
    assert.equal(await owa.updateEvent({ ref: created.ref, expectedChangeKey: created.ref.changeKey,
      changes: { start: '2026-10-30T16:30:00+03:00', end: '2026-10-30T17:30:00+03:00' } }), true);
    const moved = await owa.eventDetails({ id: 'created-meeting' });
    assert.equal(moved.ref.changeKey, 'moved-key');
    assert.equal(Date.parse(moved.start), Date.parse('2026-10-30T13:30:00Z'));
    assert.equal(Date.parse(moved.end) - Date.parse(moved.start), 60 * 60 * 1000);
    const check = () => owa.eventConflicts({ ref: event.ref });
    assert.equal((await check()).kind, 'free', 'Pending invitation itself is excluded');
    overlap = true;
    assert.deepEqual((await check()).conflicts.map(item => item.id), ['another-meeting']);
    assert.deepEqual(await owa.respond({ ref: event.ref, response: 'AcceptItem', sendResponse: false }), { status: 'accepted' });
    assert.equal((await owa.eventDetails(event.ref)).response, 'Accept');
    assert.deepEqual((await check()).conflicts.map(item => item.id), ['another-meeting'], 'Accepted invitation itself is still excluded');
    overlap = false;
    assert.equal((await check()).kind, 'free');
    assert.equal(invitationWrites, 1);
    assert.equal((await owa.eventImage({ id: 'picture+/', ref: event.ref })).dataURL, images.images['cid:picture']);
    assert.equal((await owa.contentImages({ kind: 'event', ref: event.ref })).images['cid:picture'], images.images['cid:picture']);
    await assert.rejects(owa.ews('GetInboxRules', ''), { code: 'ErrorNotSupported' });
    assert.equal(ewsRequests, ewsBeforeOwa);
    assert.equal(posts, 3);
    console.log('PASS: native OWA-only mail, calendar, contacts, correspondence, reminders and reply tracking with no EWS requests');
    await accountSession.closeAllConnections();
  } finally {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });

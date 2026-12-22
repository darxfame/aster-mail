## MODIFIED Requirements

### Requirement: Send ordering and no retry after uncertain write

For OWA default mode, a message with attachments SHALL be saved as a draft, attachments SHALL be added with the last `RootItemChangeKey`, and the message SHALL then be sent once in that order. A send SHALL never be retried after an uncertain response; failures that leave a draft SHALL be reported with an explicit draft warning.

#### Scenario: Attachments are added before sending

- **WHEN** the user sends a new message with attachments in OWA default mode
- **THEN** the client performs save-draft, `CreateAttachment` and `SendItem` once each in that order, using the latest draft version

#### Scenario: Attachment upload fails after draft creation

- **WHEN** `CreateAttachment` fails after the draft was saved
- **THEN** the client reports that the draft already exists, does not send, and the send is not retried

#### Scenario: Lost response after send

- **WHEN** the send request fails after it may have reached the server
- **THEN** the composer reports an unknown result, keeps the draft warning and offers checking the outcome instead of resending

#### Scenario: Definitive rejection is not reported as an uncertain send

- **WHEN** a send or attachment write fails with a definitive Exchange rejection such as `ErrorAccessDenied`, `ErrorInvalidRecipients`, `ErrorMessageSizeExceeded` or an HTTP 4xx status other than 408
- **THEN** the error keeps its `code` and `status` and is not marked with an uncertain-send outcome

#### Scenario: Transport failure keeps connection metadata through the wrapper

- **WHEN** an outgoing OWA write fails because the connection was lost or the server returned a status
- **THEN** the error reported to the renderer still carries `connectionError`, `code` and `status` from the underlying transport error

### Requirement: Server drafts and editing drafts

The client SHALL save and continue server drafts with `MessageDisposition: SaveOnly`, SHALL require the expected draft version and reject stale versions (`ConflictResolution: NeverOverwrite`), SHALL preserve existing draft attachments and fields not supplied in an update, and SHALL only edit ordinary mail drafts (`IPM.Note`).

#### Scenario: Stale draft change key is rejected

- **WHEN** the draft changed on the server since it was opened
- **THEN** saving or sending is rejected and the user is asked to reopen the draft

#### Scenario: Updating a draft preserves omitted fields and attachments

- **WHEN** an update supplies changes but omits fields or existing attachments
- **THEN** the omitted fields and attachments remain in the draft

#### Scenario: Non-ordinary draft cannot be edited in place

- **WHEN** the referenced item is not an ordinary mail draft
- **THEN** editing is rejected and the user is directed to continue in OWA

#### Scenario: Truncated EWS draft is rejected for editing

- **WHEN** an EWS `GetItem` read of the draft marks the item or its body with `IsTruncated="true"`
- **THEN** opening or writing the draft is rejected and the user is directed to continue editing in OWA without any UpdateItem, CreateAttachment or SendItem request

#### Scenario: EWS draft write does not follow redirects

- **WHEN** an EWS `UpdateItem`, `CreateAttachment` or `SendItem` for a draft receives an HTTP 3xx status
- **THEN** the transport does not follow the redirect and the write is reported as failed once with the status preserved

#### Scenario: Draft write failure keeps transport metadata

- **WHEN** a draft save or send write fails because the connection was lost or the server returned a status
- **THEN** the error reported to the composer still carries `connectionError`, `code` and `status` from the underlying transport error and the write is not repeated

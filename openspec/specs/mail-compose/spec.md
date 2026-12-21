# Mail Compose and Sending

## Purpose

Defines composing new mail, replies, reply-all, forwards, server drafts, attachments, detached editor windows, local draft recovery and the uncertain-send outcome check.

## Requirements

### Requirement: New message, reply, reply-all and forward modes

The client SHALL compose new messages and replies, reply-all and forwards. Replies and forwards SHALL reference the source item with a fresh `ChangeKey`; the reply recipient selection SHALL use the same rules as the normal composer and SHALL NOT expose the original Bcc.

#### Scenario: Reply uses a fresh reference

- **WHEN** the user replies to or forwards a message
- **THEN** the client reads the source item for its current version and sends with `ReferenceItemId` using that version

#### Scenario: Reply-all excludes own addresses

- **WHEN** the user selects reply-all
- **THEN** the account's own addresses are excluded from the recipient lists and Bcc is never auto-filled

### Requirement: Outgoing format and attachment validation

The client SHALL send plain text or sanitized HTML within the shared formatting allowlist, SHALL accept up to 100 attachments up to 20 MiB in total, and SHALL reject malformed or oversized attachments before any network request.

#### Scenario: Attachments exceeding 20 MiB are rejected locally

- **WHEN** the total attachment size exceeds 20 MiB or an attachment payload is malformed
- **THEN** the send is rejected before any Exchange request is made

#### Scenario: HTML body uses the allowlist

- **WHEN** the user sends formatted mail with pasted markup
- **THEN** only allowlisted tags, attributes and styles are sent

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

### Requirement: Send outcome check reads mailboxes only

After an uncertain send, the client SHALL offer checking whether the message was sent by reading Sent Items and Drafts for the message identifier and timing, and SHALL only report `sent` when the server's message identifier matches. The check SHALL NOT send the message again.

#### Scenario: Message identifier confirms delivery

- **WHEN** the sent folder contains a non-draft item with the same internet message identifier
- **THEN** the check reports `sent`

#### Scenario: Only subject and time match

- **WHEN** candidates match by subject and time but the internet message identifier does not match any of them
- **THEN** the check reports candidates, not `sent`, and never resends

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

### Requirement: Local encrypted draft recovery

The client SHALL autosave unfinished messages as encrypted local recovery copies bound to the account, bounded to six copies and 30 MB each, SHALL clear them on logout, explicit local reset or confirmed server save, and SHALL NOT restore a copy for another account.

#### Scenario: Recovery copies are removed after confirmed write

- **WHEN** the message is saved or sent and the server confirms it
- **THEN** its local recovery copy is removed

#### Scenario: Copy limit reached

- **WHEN** six recovery copies exist and a seventh distinct draft is autosaved
- **THEN** the new save is refused with a limit message

#### Scenario: Copy from another account is not listed

- **WHEN** recovery files belong to a different account owner
- **THEN** they are not shown and are removed for owners no longer current

### Requirement: Detached compose windows

Detached editors SHALL be bound to the account session and main frame, SHALL allow only the compose IPC operations, SHALL receive the payload in memory only after the new window acknowledges readiness, SHALL preserve the source on failure, SHALL confirm dirty editors before closing, and SHALL NOT close during an active server write.

#### Scenario: Transfer happens after readiness

- **WHEN** the user detaches the composer
- **THEN** the compose window acknowledges readiness first and only then receives the snapshot; on failure the original composer remains open

#### Scenario: Dirty detached window is confirmed

- **WHEN** the user closes a dirty detached editor
- **THEN** a confirmation dialog appears and the window closes only after consent

#### Scenario: Server write blocks closing

- **WHEN** a send or draft write is in progress in the detached editor
- **THEN** closing is prevented until the write completes

#### Scenario: Only one editor per draft

- **WHEN** the same server draft or recovery copy is already open in a detached window
- **THEN** opening it again in another detached window is rejected

### Requirement: Undo send delay

When the user configured an Undo Send delay (5–30 seconds), the client SHALL hold the send for that delay with a visible countdown and cancel option, and cancelling SHALL return the message to editing without any server write.

#### Scenario: Cancel during delay

- **WHEN** the user cancels during the Undo Send delay
- **THEN** no send request is made and the composer returns to editing

#### Scenario: Delay expires

- **WHEN** the delay elapses without cancellation
- **THEN** the client proceeds with the normal send flow once

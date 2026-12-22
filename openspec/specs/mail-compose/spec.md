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

#### Scenario: Definitive rejection is not reported as an uncertain send

- **WHEN** a send or attachment write fails with a definitive Exchange rejection such as `ErrorAccessDenied`, `ErrorInvalidRecipients`, `ErrorMessageSizeExceeded` or an HTTP 4xx status other than 408
- **THEN** the error keeps its `code` and `status` and is not marked with an uncertain-send outcome

#### Scenario: Transport failure keeps connection metadata through the wrapper

- **WHEN** an outgoing OWA write fails because the connection was lost or the server returned a status
- **THEN** the error reported to the renderer still carries `connectionError`, `code` and `status` from the underlying transport error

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

#### Scenario: Truncated EWS draft is rejected for editing

- **WHEN** an EWS `GetItem` read of the draft marks the item or its body with `IsTruncated="true"`
- **THEN** opening or writing the draft is rejected and the user is directed to continue editing in OWA without any UpdateItem, CreateAttachment or SendItem request

#### Scenario: EWS draft write does not follow redirects

- **WHEN** an EWS `UpdateItem`, `CreateAttachment` or `SendItem` for a draft receives an HTTP 3xx status
- **THEN** the transport does not follow the redirect and the write is reported as failed once with the status preserved

#### Scenario: Draft write failure keeps transport metadata

- **WHEN** a draft save or send write fails because the connection was lost or the server returned a status
- **THEN** the error reported to the composer still carries `connectionError`, `code` and `status` from the underlying transport error and the write is not repeated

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

### Requirement: Compose dialog sizing, recipient disclosure and persisted expand state

The compose dialog SHALL open compact by default, collapse Cc and Bcc behind the existing recipient disclosure toggles unless they already contain addresses, auto-expand in short or high-scale windows, and persist the user's expand toggle choice in account-local preferences through the existing account-local store.

#### Scenario: Compose opens compact with Cc and Bcc collapsed

- **WHEN** the user opens a new message without Cc or Bcc addresses
- **THEN** the dialog is at most 680 px high and 860 px wide, the Cc and Bcc fields are hidden behind «Показать копию» / «Показать скрытую копию» toggles, and the hidden original inputs remain in the form so their values are submitted when added

#### Scenario: Existing Cc or Bcc addresses stay visible

- **WHEN** compose opens from reply-all, forward, a draft or a restored snapshot with Cc or Bcc addresses
- **THEN** those recipient fields are shown with their addresses and the toggles report `aria-expanded="true"`

#### Scenario: Expand toggle is remembered per account

- **WHEN** the user toggles «Развернуть окно» to expanded and opens compose again in the same account
- **THEN** the dialog reopens expanded, and the preference is saved through the account-local preference store rather than `localStorage` or Exchange

#### Scenario: Short window or high scale expands automatically

- **WHEN** the compose dialog opens in a window shorter than 700 px or at interface scale 150% or higher
- **THEN** it expands to fill the available working area without changing the saved preference

#### Scenario: Detached compose window stays full-window

- **WHEN** compose is detached into its own window
- **THEN** the dialog fills the native window, the expand toggle and its persistence do not apply to that window, and send ordering and the no-retry policy for uncertain sends are unchanged

### Requirement: Plain-text sent body keeps its spacing after server re-indentation

The client SHALL serialize the plain-text editor body so every space run, tab and line break the user typed is preserved in the sent HTML, SHALL wrap the body in a normal-white-space container so server re-indentation between tags does not add visible spaces or breaks, and SHALL keep rich-text formatting serialization unchanged.

#### Scenario: Repeated spaces inside a plain line survive sending

- **WHEN** the user writes two or more consecutive spaces or a leading/trailing space in a plain-text line and sends the message
- **THEN** the outgoing body HTML keeps those spaces inside a pre-wrap span and the sent message shows the same spacing in sent items and OWA

#### Scenario: Server re-indents outgoing tags

- **WHEN** Exchange re-indents the sent body HTML between block tags
- **THEN** the outer normal-white-space wrapper prevents the added indentation from rendering as visible spaces or extra line breaks

#### Scenario: Rich formatting is not altered

- **WHEN** the body contains formatted rich text from the allowlisted toolbar
- **THEN** the sent HTML keeps its existing formatting and no extra whitespace wrappers are introduced for ordinary single-space text

### Requirement: Code block and collapsible code block editing

The compose editor SHALL show visible toolbar buttons for a code block and a collapsible code block, SHALL insert allowlisted `pre`/`code` content or a `details`/`summary` wrapper around it, SHALL turn selected text into escaped code, and SHALL serialize collapsible blocks without `open` so recipients see them collapsed by default.

#### Scenario: Selected text becomes a code block

- **WHEN** the user selects text and clicks «Блок кода»
- **THEN** the selected text becomes escaped plain text inside a `pre`/`code` block and the caret is placed at the end of the code

#### Scenario: Empty code block receives a typing position

- **WHEN** the user clicks «Блок кода» with a collapsed caret
- **THEN** an empty `pre`/`code` block is inserted and the caret is inside the code element

#### Scenario: Collapsible code block opens for editing

- **WHEN** the user clicks «Сворачиваемый блок кода»
- **THEN** a `details` element with an editable localized placeholder summary and a `pre`/`code` block is inserted open in the editor and the summary placeholder is selected for renaming

#### Scenario: Outgoing collapsible block is closed and allowlisted

- **WHEN** the editor serializes a message or draft containing a collapsible code block
- **THEN** the outgoing HTML contains allowlisted `details`, `summary`, `pre` and `code` without the `open` attribute, and scripts, event handlers and unsafe links remain removed

#### Scenario: Plain-text code block keeps its spacing

- **WHEN** a plain-text editor contains an inserted code block with indentation, tabs or line breaks and the message is read for sending
- **THEN** the code block keeps its line breaks, tabs and repeated spaces in outgoing HTML

### Requirement: Compose dialog rendering stays opaque while scrolling and changing focus

The compose dialog and detached compose window SHALL render their dialog surface and header as opaque theme surfaces with no blurred backdrop, in light and dark themes and at every transparency preference, so scrolling the fields and moving focus to the signature preview or footer do not recomposite translucent layers. Inline compose SHALL keep its existing dialog dimensions and the backdrop SHALL keep its existing dim colour.

#### Scenario: Inline compose opens opaque without a blurred backdrop

- **WHEN** the user opens a new message in the main window in light or dark theme
- **THEN** the dialog background equals the opaque `--surface` token, its `::backdrop` has `backdrop-filter: none`, and the modal header uses the opaque `--surface2` colour with no gradient image

#### Scenario: Scrolling compose fields keeps the dialog surface and position stable

- **WHEN** the user scrolls the compose fields down and then back up with a long message body and signature preview
- **THEN** the fields scroll with the dialog open, and the dialog bounds, opaque surface, header colour, scroll position and signature preview height remain unchanged apart from the intended scrolling

#### Scenario: Clicking outside the editor onto the signature preview or footer keeps compose stable

- **WHEN** the user clicks the signature preview inside the compose message or the footer below the fields
- **THEN** focus moves as before without closing the dialog, and the dialog bounds, opaque surface, header, scroll position and signature preview height remain unchanged

#### Scenario: Detached compose window uses the same opaque rendering

- **WHEN** the compose is detached into its own window and the user scrolls or clicks the signature preview and footer there
- **THEN** the dialog fills the native window with the opaque `--surface` background, no blurred backdrop and the flat opaque header, and behaves like inline compose in light and dark themes

#### Scenario: Reduced transparency and non-compose dialogs keep their contracts

- **WHEN** the system prefers reduced transparency or the user opens a non-compose dialog
- **THEN** compose stays opaque without a blurred backdrop at every transparency preference, while other dialogs keep the shared translucent glass backdrop and surface

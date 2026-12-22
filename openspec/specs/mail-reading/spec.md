# Mail Reading

## Purpose

Defines how Aster Mail lists folders and messages, renders message content safely, searches mail, shows conversations and loads attachments and images in the reader.

## Requirements

### Requirement: Folder tree and message list paging

The client SHALL show the mailbox folder tree with unread and total counts, SHALL list messages in pages of up to 50 sorted by received date, and SHALL run the unread and flagged filters on the server rather than filtering loaded pages locally.

#### Scenario: Unread filter is a server query

- **WHEN** the user selects the unread filter in a folder
- **THEN** the client requests the folder with the server-side unread view filter and shows the returned page

#### Scenario: System folder identity is known before changes

- **WHEN** the folder list is returned
- **THEN** it records whether every system folder identity was confirmed so folder rename or move-to-trash actions can be offered safely

### Requirement: Safe message rendering

The client SHALL sanitize message HTML with an allowlist of elements, attributes and inline styles, SHALL render it in an iframe with scripts disabled, SHALL let only parent code handle link clicks, and SHALL NOT mount unsanitized mail markup in the reader.

#### Scenario: Scripts and forms are stripped

- **WHEN** a message body contains `<script>`, event handler attributes or forms
- **THEN** the rendered message contains none of them and the allowlisted formatting survives

#### Scenario: Links open through the parent

- **WHEN** the user activates a link inside a rendered message
- **THEN** the parent opens the validated external URL in the system browser instead of navigating the message frame

### Requirement: In-message find without altering content

The reader SHALL provide find-in-message across text nodes (including text split by inline formatting) with match highlighting and keyboard navigation, SHALL reset on message or account change, and SHALL NOT modify the stored or displayed HTML or make network requests.

#### Scenario: Find across formatting boundaries

- **WHEN** the query matches text split across differently formatted spans
- **THEN** the finder highlights the match and reports the match count and current index

#### Scenario: Find resets when another message opens

- **WHEN** the user opens a different message or switches accounts
- **THEN** the find state is cleared

### Requirement: Mailbox search and object search

The client SHALL search mail with Exchange search paging, SHALL support searching the current folder or the whole mailbox, and SHALL search calendar items and contacts as independent groups whose errors and pages do not block one another. Date filters SHALL use UTC consistently with the search dialog text, and demo filtering SHALL apply the same UTC day boundaries as the server query. Contact results and demo contact search SHALL also match personal colleague tags.

#### Scenario: Search returns paged results with more flag

- **WHEN** the server reports more results after a page
- **THEN** the client offers loading the next page using the server's offset and discards responses overtaken by a newer query

#### Scenario: One search source fails

- **WHEN** the calendar or contacts search fails while mail search succeeds
- **THEN** the failure is shown only for that group with a retry action and mail results remain visible

#### Scenario: Folder wildcard lists all objects in that folder

- **WHEN** search is run for the current folder with the wildcard query
- **THEN** the client lists that folder's objects with paging instead of performing a text search

#### Scenario: Date filter day boundary is UTC

- **WHEN** a mail received at 00:30 UTC is searched with a date filter set to that UTC day while the local timezone is on the previous day
- **THEN** the message is included in the results, and a message at 23:30 UTC of the previous day is not

#### Scenario: Contact search matches personal tags

- **WHEN** the user searches contact objects or filters demo contacts by a colleague's personal tag
- **THEN** matching colleagues are included and the tag is shown with the contact metadata

### Requirement: Conversation and contact history views

The client SHALL group loaded messages by Exchange conversation id when conversation view is enabled, SHALL load conversation items across folders up to 200 results excluding drafts, and SHALL show correspondence history with a contact verified by From, To and Cc metadata.

#### Scenario: Conversation view loads cross-folder items

- **WHEN** the user opens the full conversation from a message
- **THEN** the client requests conversation items excluding drafts and marks the result as limited when the page is full

#### Scenario: History match is verified by metadata

- **WHEN** history search returns candidate messages for a contact
- **THEN** the client confirms the address appears in From, To or Cc before listing the message

### Requirement: Reader memory cache with account scope

The client SHALL cache mail data only in account-local memory with bounded entries and bytes, SHALL NOT cache failed reads or persist payloads, SHALL discard an in-flight read that resolves after cache invalidation or account retirement, and SHALL bypass an existing in-flight read when the caller explicitly requests a refresh.

#### Scenario: Mailbox write invalidates list and message caches

- **WHEN** a mutation such as read/unread, move, update, rule or calendar write succeeds
- **THEN** cached lists and messages are cleared while cached images are preserved until logout or explicit cache reset

#### Scenario: Stale in-flight read does not repopulate the cache

- **WHEN** a cache read was started before invalidation and completes afterwards
- **THEN** its value is returned to the caller if still valid but is not stored in the cache

#### Scenario: Logout or reset clears everything

- **WHEN** the account is disconnected or the user explicitly clears the mail cache
- **THEN** cached mail entries and images are removed from memory

#### Scenario: Refresh bypasses an in-flight read

- **WHEN** a background poll or another caller requests a read with `refresh: true` while an older read for the same key is still pending
- **THEN** the caller receives the result of a new read, not the older pending one, and only the result from the current cache generation is stored

### Requirement: Attachment and content image loading in the reader

The reader SHALL load inline images only from the opened message's own attachments and verified raster content, SHALL load external images through a separate session without Exchange cookies or credentials, and SHALL apply the configured image policy with per-domain denial and optional blocking.

#### Scenario: Inline image must belong to the message

- **WHEN** a message references a `cid:` image that is not one of its attachments
- **THEN** the image is not requested and a placeholder is shown

#### Scenario: Blocked external image

- **WHEN** external image blocking is enabled and the image host is not the OWA server or an allowed domain
- **THEN** the image is not requested until the user explicitly loads it

#### Scenario: Denied domain applies to redirects

- **WHEN** an image request redirects to a host on the denied list
- **THEN** the redirect is refused

#### Scenario: Tracked image is not requested

- **WHEN** a message references a Google Analytics collect pixel
- **THEN** the client does not request it

### Requirement: Account change discards stale mail view state

The renderer SHALL key the rendered mail list by account session and demo identity, SHALL re-render or clear the list when the account or session changes, and SHALL discard state-change results that arrive after an account change or navigation.

#### Scenario: Switching accounts does not show the previous list

- **WHEN** the user switches to another account, logs out, or leaves demo mode while the mail list is showing
- **THEN** the previous account's message rows are not kept in the list and late responses for the previous session are rejected

#### Scenario: Star or importance result after navigation is ignored

- **WHEN** an unread, flagged or importance change resolves after the user switched accounts, changed the list filter or navigated away
- **THEN** the renderer does not apply the result to the previous view or adjust the current list offset

### Requirement: Code blocks and collapsible sections in messages

The reader SHALL render sanitized `pre`, `code`, `details` and `summary` elements inside the script-free message frame, SHALL wrap code blocks within the message width while preserving whitespace, SHALL preserve an author-provided `open` attribute on `details`, and SHALL NOT permit scripts, event handlers or navigation from these elements.

#### Scenario: Closed collapsible section shows its summary

- **WHEN** a message contains a `details` element without `open` holding a `summary` and a `pre`/`code` block
- **THEN** the reader shows the summary, keeps the code hidden until the user activates the summary, and performs the toggle without scripts

#### Scenario: Author-open collapsible section starts expanded

- **WHEN** a message contains a `details` element with the `open` attribute
- **THEN** the reader shows the summary and code content initially expanded

#### Scenario: Unsafe markup inside a collapsible section is stripped

- **WHEN** a message contains `details` or `summary` markup with a script, event handler attribute or unsafe link
- **THEN** the script, event handler and unsafe link are removed while the disclosure and code markup survive

#### Scenario: Long code lines stay within the frame

- **WHEN** a code block contains lines longer than a narrow reader width
- **THEN** the lines wrap inside the code block and the reader frame has no horizontal overflow

### Requirement: Collapsed attachment disclosure in the reader

The reader SHALL show a message's attachments inside a disclosure that is collapsed by default for any number of files, with a summary showing the localized attachment label and count, and SHALL reveal all attachments as compact rows with preview and Save As actions when expanded.

#### Scenario: Attachments start collapsed

- **WHEN** the reader opens a message with one or more attachments
- **THEN** the attachment rows are hidden, the disclosure is closed, and the summary shows the attachment count without taking the space of the attachment list

#### Scenario: Expanding shows all attachments

- **WHEN** the user opens the attachment disclosure
- **THEN** every attachment appears once as a compact row with its file extension, preview control and Save As control

#### Scenario: Preview works from the expanded disclosure

- **WHEN** the user activates an attachment preview after expanding the disclosure
- **THEN** the existing preview panel opens for that attachment and the reader returns to its previous position and scroll state when the preview closes

### Requirement: Compact reader header for recipients and attachments

The reader SHALL keep the sender and recipient name and address on one line with a small gap whenever the name fits the available width, SHALL wrap them only when the name is long or the reader is narrow, and SHALL keep the recipient block, recipient rows and the attachment section compact, placing the collapsed attachment summary directly below the «Кому / Копия» line.

#### Scenario: Short names stay beside their addresses

- **WHEN** the reader shows a sender or recipient whose name is short enough to fit on the same line as its address
- **THEN** the name and address share one baseline separated by a small gap, and the sender avatar, name, address and date fit in one compact row in a wide reader

#### Scenario: Long names wrap without horizontal overflow

- **WHEN** a sender or recipient name is too long for the remaining width, or the reader pane is narrow
- **THEN** the address moves to the next line inside the reader content, the row grows vertically, and no horizontal scrolling or overflow appears

#### Scenario: Collapsed attachments sit next to the recipient line

- **WHEN** the reader shows a message with recipient groups and attachments and the recipient groups are collapsed
- **THEN** the attachment summary sits directly below the «Кому / Копия» summary line with a small vertical gap, and each expanded recipient row stays a single compact row with the name and address on one line when they fit

#### Scenario: Expanded blocks stay compact

- **WHEN** the user expands a recipient group or the attachment disclosure
- **THEN** the expanded rows use compact heights with a small gap between the recipient block and the attachment section, and the message body still starts below the attachments summary

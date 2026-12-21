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

The client SHALL search mail with Exchange search paging, SHALL support searching the current folder or the whole mailbox, and SHALL search calendar items and contacts as independent groups whose errors and pages do not block one another.

#### Scenario: Search returns paged results with more flag

- **WHEN** the server reports more results after a page
- **THEN** the client offers loading the next page using the server's offset and discards responses overtaken by a newer query

#### Scenario: One search source fails

- **WHEN** the calendar or contacts search fails while mail search succeeds
- **THEN** the failure is shown only for that group with a retry action and mail results remain visible

#### Scenario: Folder wildcard lists all objects in that folder

- **WHEN** search is run for the current folder with the wildcard query
- **THEN** the client lists that folder's objects with paging instead of performing a text search

### Requirement: Conversation and contact history views

The client SHALL group loaded messages by Exchange conversation id when conversation view is enabled, SHALL load conversation items across folders up to 200 results excluding drafts, and SHALL show correspondence history with a contact verified by From, To and Cc metadata.

#### Scenario: Conversation view loads cross-folder items

- **WHEN** the user opens the full conversation from a message
- **THEN** the client requests conversation items excluding drafts and marks the result as limited when the page is full

#### Scenario: History match is verified by metadata

- **WHEN** history search returns candidate messages for a contact
- **THEN** the client confirms the address appears in From, To or Cc before listing the message

### Requirement: Reader memory cache with account scope

The client SHALL cache mail data only in account-local memory with bounded entries and bytes, SHALL NOT cache failed reads or persist payloads, and SHALL discard an in-flight read that resolves after cache invalidation or account retirement.

#### Scenario: Mailbox write invalidates list and message caches

- **WHEN** a mutation such as read/unread, move, update, rule or calendar write succeeds
- **THEN** cached lists and messages are cleared while cached images are preserved until logout or explicit cache reset

#### Scenario: Stale in-flight read does not repopulate the cache

- **WHEN** a cache read was started before invalidation and completes afterwards
- **THEN** its value is returned to the caller if still valid but is not stored in the cache

#### Scenario: Logout or reset clears everything

- **WHEN** the account is disconnected or the user explicitly clears the mail cache
- **THEN** cached mail entries and images are removed from memory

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

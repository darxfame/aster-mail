## MODIFIED Requirements

### Requirement: Mailbox search and object search

The client SHALL search mail with Exchange search paging, SHALL support searching the current folder or the whole mailbox, and SHALL search calendar items and contacts as independent groups whose errors and pages do not block one another. Date filters SHALL use UTC consistently with the search dialog text, and demo filtering SHALL apply the same UTC day boundaries as the server query.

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

## ADDED Requirements

### Requirement: Account change discards stale mail view state

The renderer SHALL key the rendered mail list by account session and demo identity, SHALL re-render or clear the list when the account or session changes, and SHALL discard state-change results that arrive after an account change or navigation.

#### Scenario: Switching accounts does not show the previous list

- **WHEN** the user switches to another account, logs out, or leaves demo mode while the mail list is showing
- **THEN** the previous account's message rows are not kept in the list and late responses for the previous session are rejected

#### Scenario: Star or importance result after navigation is ignored

- **WHEN** an unread, flagged or importance change resolves after the user switched accounts, changed the list filter or navigated away
- **THEN** the renderer does not apply the result to the previous view or adjust the current list offset

## MODIFIED Requirements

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

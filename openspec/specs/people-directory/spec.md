# People and Directory

## Purpose

Defines recipient editing and directory suggestions, colleague lists, the Exchange GAL search with its EWS compatibility fallback, contact avatars and personal contact creation.

## Requirements

### Requirement: Recipient input and directory suggestions

The client SHALL suggest directory entries while typing recipients, SHALL preserve other comma-, semicolon- or newline-separated recipients when inserting a suggestion, SHALL discard stale suggestion responses, and SHALL never let ambiguous names silently replace an exact address.

#### Scenario: Suggestion replaces only the current token

- **WHEN** the user picks a directory suggestion for part of the recipient field
- **THEN** only the current recipient token is replaced and the other recipients are kept

#### Scenario: Stale suggestions are discarded

- **WHEN** an older suggestion response arrives after a newer query was typed
- **THEN** the older response is ignored

### Requirement: Directory search scope and fallback

The client SHALL search the corporate directory via the OWA `FindPeople` request, and in EWS compatibility mode SHALL fall back to read-only `ResolveNames` with `ActiveDirectoryContacts` scope only when OWA reports the operation unsupported. Access and transport errors SHALL NOT be hidden.

#### Scenario: OWA directory search unsupported in EWS mode

- **WHEN** `FindPeople` returns an unsupported-operation code and EWS compatibility mode is on
- **THEN** the client performs the `ResolveNames` fallback and marks the provider as `ews`

#### Scenario: Directory transport error surfaces

- **WHEN** the directory search fails with a connection or authorization error
- **THEN** the error is reported to the user and no fallback hides it

#### Scenario: Directory unavailable in OWA mode

- **WHEN** `FindPeople` is unsupported and EWS compatibility mode is off
- **THEN** the user is told the directory is unavailable and can type an address manually

### Requirement: Contact avatars and card enrichment

The client SHALL lazily load contact photos only for addresses on screen, SHALL cache photos per account with bounded memory, SHALL ignore transparent or solid placeholder photos, and SHALL enrich a contact card from the directory only when the SMTP address matches.

#### Scenario: Placeholder photo falls back to initials

- **WHEN** the server returns a transparent or solid-color placeholder image
- **THEN** the avatar shows initials instead of the placeholder

#### Scenario: Photo cache is per account

- **WHEN** the account changes
- **THEN** cached photos for the previous account are cleared

### Requirement: Colleagues list stored in the local encrypted profile

The user SHALL be able to pin colleagues and group them into named teams stored in the account's encrypted local profile, and colleague data SHALL be cleared for other accounts. Each colleague SHALL also carry optional personal tags (role, city) stored in the same encrypted profile entry.

#### Scenario: Team edit validates input

- **WHEN** a team is saved with an empty name, duplicate name or no members
- **THEN** the save is rejected with a validation message

#### Scenario: Personal tags are bounded and normalized

- **WHEN** tags are saved for a colleague
- **THEN** they are trimmed, internal whitespace is collapsed, duplicates are removed case-insensitively, at most 12 tags of at most 40 characters each are kept, and tags are stored with the rest of the colleague entry without losing its team, company or other colleagues

#### Scenario: Tag validation rejects oversized input

- **WHEN** the user submits more than 12 tags or a tag longer than 40 characters
- **THEN** the save is rejected with a validation message and the stored tags stay unchanged

#### Scenario: Concurrent colleague change is not overwritten

- **WHEN** the colleague list changes in the encrypted profile while the tag editor is open
- **THEN** the save is rejected with a message asking to reopen the tags and the newer list is kept

### Requirement: Personal contact creation

The client SHALL create personal contacts from the contact card using Exchange `CreateItem`, SHALL NOT replay the creation after an uncertain result, and SHALL report the result so the user can check the contact list instead of retrying. The main-process IPC boundary SHALL validate contact fields before requesting Exchange, and a failed creation SHALL preserve the underlying transport `connectionError`, `code` and HTTP `status`.

#### Scenario: Uncertain contact creation is not retried

- **WHEN** the `CreateItem` response for a contact is lost or uncertain
- **THEN** the client reports the unknown result and performs no automatic retry

#### Scenario: Malformed contact fields are rejected at IPC

- **WHEN** a contact creation request omits required string fields or supplies non-string values
- **THEN** the request is rejected before any Exchange request is made

#### Scenario: Contact write failure keeps transport metadata

- **WHEN** creating a personal contact fails because the connection dropped or the server returned a status
- **THEN** the reported error keeps `connectionError`, `code` and `status` and the creation is not repeated

### Requirement: Colleague tags are editable from colleagues and contact cards

Colleagues SHALL show their tags as escaped text chips in the colleague list, SHALL offer a tag editor from each colleague row and from the contact card of a pinned colleague, and SHALL keep tag text rendered as text without interpreting markup.

#### Scenario: Tags show as chips and stay escaped

- **WHEN** a colleague has tags containing markup characters
- **THEN** each tag renders as a separate chip with its literal text and no child elements from the tag text are created

#### Scenario: Tags are edited and cleared

- **WHEN** the user opens the tag editor from a colleague row or a pinned contact card, saves tags and later clears them
- **THEN** the chips update immediately, the cleared state removes the tags property from the colleague entry and other colleague fields stay intact

#### Scenario: Demo keeps tags in memory only

- **WHEN** tags are edited in demo mode
- **THEN** the change applies for the session and is never persisted to renderer storage or Exchange

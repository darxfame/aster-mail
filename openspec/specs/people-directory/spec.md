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

The user SHALL be able to pin colleagues and group them into named teams stored in the account's encrypted local profile, and colleague data SHALL be cleared for other accounts.

#### Scenario: Team edit validates input

- **WHEN** a team is saved with an empty name, duplicate name or no members
- **THEN** the save is rejected with a validation message

### Requirement: Personal contact creation

The client SHALL create personal contacts from the contact card using Exchange `CreateItem`, SHALL NOT replay the creation after an uncertain result, and SHALL report the result so the user can check the contact list instead of retrying.

#### Scenario: Uncertain contact creation is not retried

- **WHEN** the `CreateItem` response for a contact is lost or uncertain
- **THEN** the client reports the unknown result and performs no automatic retry

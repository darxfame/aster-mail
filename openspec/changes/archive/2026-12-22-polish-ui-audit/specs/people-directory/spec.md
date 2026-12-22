## MODIFIED Requirements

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

## ADDED Requirements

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

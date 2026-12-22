## MODIFIED Requirements

### Requirement: Encrypted account-local data only

The client SHALL store account-local profile data (signature, colleagues with optional tags, quick replies, reminders, waiting replies, layout preferences, module state) only in the encrypted local store protected by system encryption (safeStorage or the bundled Keychain helper), SHALL reject saving when secure encryption is unavailable, and SHALL keep compose-expanded and settings-seen layout preferences out of renderer localStorage.

#### Scenario: Unsafe Linux backend is refused

- **WHEN** the only available encryption backend is a plain-text fallback
- **THEN** saves are refused with a secure-storage-unavailable message

#### Scenario: Owner-scoped local data

- **WHEN** the saved local profile belongs to a different server and login than the current account
- **THEN** its data is not loaded and the stale file is removed

#### Scenario: Compose size and settings-seen preferences are account-local and encrypted

- **WHEN** the user toggles the compose expand state or opens the settings dialog while signed in
- **THEN** the new layout preference is saved through the guarded local save in the encrypted account-local profile, no legacy `aster-` `localStorage` key is written, and no Exchange request is made

#### Scenario: Demo keeps layout preferences in memory only

- **WHEN** the user toggles the compose expand state or opens settings in demo mode
- **THEN** the preference applies for the session, is not persisted to disk and is discarded when the demo ends or the account changes

#### Scenario: Local preference save failure is reported without replay

- **WHEN** saving the compose expand state fails in the account-local store
- **THEN** the existing error path reports the failure, the in-memory choice remains usable, and the local save is not replayed and no Exchange write is attempted

## ADDED Requirements

### Requirement: Settings seen marker persists only after the first settings dialog closes

The settings seen marker SHALL be written to the account-local encrypted profile once when the first-open settings dialog closes, SHALL NOT be written again on later closes, and SHALL NOT be cleared or rewritten by scrolling or switching sections.

#### Scenario: Closing the first settings dialog records the marker

- **WHEN** the settings dialog is opened for the first time after the audit update and then closed
- **THEN** the seen marker is saved once through the account-local preference store and no renderer localStorage key is written

#### Scenario: Later closes do not rewrite the marker

- **WHEN** the settings dialog is opened again and closed
- **THEN** the seen marker is not written again and no markers are rendered

### Requirement: Colleague tags persist in the encrypted account profile

Colleague tags SHALL be saved only inside the account-scoped encrypted local colleague entry, SHALL be cleared on logout or account retirement like the rest of the colleague data, and SHALL roll back the in-memory value when the guarded local save fails without retrying or contacting Exchange.

#### Scenario: Tag save failure rolls back

- **WHEN** the guarded local save fails while saving colleague tags
- **THEN** the previous stored value is restored, the error is reported through the existing error path and no Exchange request is attempted

#### Scenario: Tags stay scoped to the account

- **WHEN** a different account connects or the previous account retires
- **THEN** its colleague tags are not visible and the previous profile data is removed

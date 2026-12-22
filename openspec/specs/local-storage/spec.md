# Local Storage and Account Lifecycle

## Purpose

Defines what Aster Mail stores locally, how it is encrypted and scoped to an account, and what happens to local data on logout, account switch and explicit reset.

## Requirements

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

### Requirement: Serialized disk mutations and atomic writes

Disk mutations SHALL run through one queue so logout deletion cannot be overtaken by an older save, writes SHALL be atomic (temporary file, then rename) with owner-only permissions, and failed encryption or decryption SHALL leave the previous file intact.

#### Scenario: Logout cannot be overtaken by delayed save

- **WHEN** a delayed save and a logout run concurrently
- **THEN** the queue orders them and no data is written after logout cleanup

#### Scenario: Write fails midway

- **WHEN** writing the temporary file fails
- **THEN** the existing stored file is unchanged and the temporary file is removed

### Requirement: Legacy plaintext preferences are discarded

The renderer SHALL delete legacy `localStorage` entries whose keys start with `aster-` (except the interface language) on startup instead of importing them, SHALL keep renderer preferences only through the main process, and SHALL NOT write new legacy `localStorage` keys such as the sidebar collapse state.

#### Scenario: Legacy renderer preferences removed

- **WHEN** the app starts with legacy `aster-` entries in `localStorage`
- **THEN** they are removed and never sent to Exchange or the local profile

#### Scenario: Mini sidebar expand writes through local preferences

- **WHEN** the user expands the compact sidebar mini month
- **THEN** the preference is written through the main-process `localPreferences` bridge and the renderer state is updated, and no `aster-sidebar-collapsed` legacy key is written directly to `localStorage`

### Requirement: Account retirement clears transient data

Logout and account switch SHALL clear account caches, renderer corporate data (messages, contacts, events, selections, signatures, drafts, meetings), module runtimes, image sessions and temporary attachment copies, SHALL reset transient renderer operation flags and modal state, and SHALL preserve module-owned settings after switching accounts.

#### Scenario: Renderer state cleared on logout

- **WHEN** the user logs out
- **THEN** list, selection, opened message, signature, draft, meeting and search state are cleared, and the demo user data is not shown to the next account

#### Scenario: Account switch preserves module settings

- **WHEN** the account changes
- **THEN** module runtimes and pending module writes are retired while module-owned settings remain in the separate module profile

#### Scenario: Pending renderer operations do not block the next account

- **WHEN** an account is replaced or retired while a mail refresh, batch operation, planner request or modal is active
- **THEN** pending flags and modal state are reset or closed and results that resolve afterwards are ignored by the previous account's generation

#### Scenario: Language is stored with settings

- **WHEN** the user changes the interface language
- **THEN** the language is saved in the encrypted settings record through the serialized local-save path and survives reconnect

### Requirement: Explicit local reset

The user SHALL be able to reset local data (saved password, signature, colleagues, settings and module profile) through an explicit confirmation while disconnected; an account switch SHALL NOT silently delete module settings.

#### Scenario: Reset requires disconnection and confirmation

- **WHEN** the user confirms reset while no account is connected
- **THEN** local credentials, local data, temporary files, module profile and theme selection are removed

#### Scenario: Reset refused while connected

- **WHEN** reset is requested while an account is still connected or connecting
- **THEN** the request is refused and asks to disconnect first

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

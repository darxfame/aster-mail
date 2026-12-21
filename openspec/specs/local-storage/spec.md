# Local Storage and Account Lifecycle

## Purpose

Defines what Aster Mail stores locally, how it is encrypted and scoped to an account, and what happens to local data on logout, account switch and explicit reset.

## Requirements

### Requirement: Encrypted account-local data only

The client SHALL store account-local profile data (signature, colleagues, quick replies, reminders, waiting replies, layout preferences, module state) only in the encrypted local store protected by the system encryption (safeStorage or the bundled Keychain helper), and SHALL reject saving when secure encryption is unavailable.

#### Scenario: Unsafe Linux backend is refused

- **WHEN** the only available encryption backend is a plain-text fallback
- **THEN** saves are refused with a secure-storage-unavailable message

#### Scenario: Owner-scoped local data

- **WHEN** the saved local profile belongs to a different server and login than the current account
- **THEN** its data is not loaded and the stale file is removed

### Requirement: Serialized disk mutations and atomic writes

Disk mutations SHALL run through one queue so logout deletion cannot be overtaken by an older save, writes SHALL be atomic (temporary file, then rename) with owner-only permissions, and failed encryption or decryption SHALL leave the previous file intact.

#### Scenario: Logout cannot be overtaken by delayed save

- **WHEN** a delayed save and a logout run concurrently
- **THEN** the queue orders them and no data is written after logout cleanup

#### Scenario: Write fails midway

- **WHEN** writing the temporary file fails
- **THEN** the existing stored file is unchanged and the temporary file is removed

### Requirement: Legacy plaintext preferences are discarded

The renderer SHALL delete legacy `localStorage` entries whose keys start with `aster-` (except the interface language) on startup instead of importing them, and SHALL keep renderer preferences only through the main process.

#### Scenario: Legacy renderer preferences removed

- **WHEN** the app starts with legacy `aster-` entries in `localStorage`
- **THEN** they are removed and never sent to Exchange or the local profile

### Requirement: Account retirement clears transient data

Logout and account switch SHALL clear account caches, renderer corporate data (messages, contacts, events, selections, signatures, drafts, meetings), module runtimes, image sessions and temporary attachment copies, and SHALL preserve module-owned settings after switching accounts.

#### Scenario: Renderer state cleared on logout

- **WHEN** the user logs out
- **THEN** list, selection, opened message, signature, draft, meeting and search state are cleared, and the demo user data is not shown to the next account

#### Scenario: Account switch preserves module settings

- **WHEN** the account changes
- **THEN** module runtimes and pending module writes are retired while module-owned settings remain in the separate module profile

### Requirement: Explicit local reset

The user SHALL be able to reset local data (saved password, signature, colleagues, settings and module profile) through an explicit confirmation while disconnected; an account switch SHALL NOT silently delete module settings.

#### Scenario: Reset requires disconnection and confirmation

- **WHEN** the user confirms reset while no account is connected
- **THEN** local credentials, local data, temporary files, module profile and theme selection are removed

#### Scenario: Reset refused while connected

- **WHEN** reset is requested while an account is still connected or connecting
- **THEN** the request is refused and asks to disconnect first

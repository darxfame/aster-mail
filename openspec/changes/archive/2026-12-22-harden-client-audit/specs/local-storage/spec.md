## MODIFIED Requirements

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

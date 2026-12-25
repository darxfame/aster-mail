## ADDED Requirements

### Requirement: Module notifications require permission and a valid payload

A module with the `notifications` permission MAY request a system notification through `notifications.show` with a non-empty title and body. The host SHALL reject calls without the permission and calls with a missing, empty, oversized or control-character title or body before showing anything.

#### Scenario: Notification permission enforced

- **WHEN** a module without the `notifications` permission calls `notifications.show`
- **THEN** the host rejects the call and no system notification appears

#### Scenario: Valid and invalid module notification payloads

- **WHEN** a module calls `notifications.show` with a missing, empty, oversized or control-character title or body
- **THEN** the host rejects the call and no notification appears

### Requirement: Module notifications are private, deduplicated and bounded

The host SHALL apply notification privacy mode to module alerts without replay, SHALL deduplicate and rate-limit repeated calls in memory scoped to the module profile session without persisting notification content, and SHALL work without an Exchange account. Shown alerts SHALL close when the module stops or is disabled, the account retires, local data resets or privacy hides notifications. A click SHALL open "Your Day" only while the creating module session is current.

#### Scenario: Module alert is shown once per content

- **WHEN** a module calls `notifications.show` twice with the same title and body in the same module session
- **THEN** the host shows one notification and ignores the duplicate without throwing

#### Scenario: Privacy mode suppresses module content

- **WHEN** notification privacy is enabled and a module calls `notifications.show`
- **THEN** the host shows no module notification and does not replay it when privacy ends

#### Scenario: Stale module alert does not navigate

- **WHEN** the user clicks a module notification after the module was disabled, removed or restarted
- **THEN** the host does not navigate

#### Scenario: Module alerts close when the module stops or the account retires

- **WHEN** the module is disabled or removed, local data is reset or the account retires
- **THEN** the host closes its active module notifications and clears their in-memory deduplication records

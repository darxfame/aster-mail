## ADDED Requirements

### Requirement: Meeting alert reminder intervals follow override, common and Exchange precedence

Meeting alerts SHALL fire for each effective reminder interval of a meeting: the per-occurrence Aster override when present (an empty override disables Aster alerts for that occurrence), otherwise the configured common Aster intervals when non-empty, otherwise the Exchange per-event reminder (or the general default when the event has no reminder fields). Users SHALL be able to configure up to 16 common intervals from 0 to 1440 minutes.

#### Scenario: Common intervals fire several alerts

- **WHEN** common Aster intervals 60, 15 and 0 are configured and one hour remains before a meeting
- **THEN** the tracker schedules all three thresholds and shows one coalesced alert when a poll crosses them

#### Scenario: Invalid stored intervals are dropped

- **WHEN** stored common intervals contain non-integer, negative, above-1440 or more than 16 entries
- **THEN** the invalid set is ignored and the Exchange reminder is used instead

#### Scenario: Empty custom selection disables the occurrence

- **WHEN** the user saves an empty custom reminder list for one occurrence
- **THEN** no Aster alert fires for that occurrence while other meetings keep their common or Exchange reminders

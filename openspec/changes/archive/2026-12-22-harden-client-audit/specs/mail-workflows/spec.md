## ADDED Requirements

### Requirement: Meeting reminder lead time fallback

When the shared meeting reminder selection is enabled but contains no lead times, the client SHALL fall back to the reminder lead time of each meeting item instead of suppressing reminders for that meeting.

#### Scenario: Empty shared selection uses the item lead time

- **WHEN** the shared meeting reminder selection is an empty list and a meeting without a per-meeting override has its item reminder lead time
- **THEN** the meeting reminder alert fires at the item lead time

#### Scenario: Explicit selection is not replaced

- **WHEN** the shared meeting reminder selection contains at least one lead time
- **THEN** reminders use the selected lead times and do not add the item lead time

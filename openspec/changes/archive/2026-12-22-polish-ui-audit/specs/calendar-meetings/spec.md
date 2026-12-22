## ADDED Requirements

### Requirement: Meeting reminder normalization and display

Meeting details SHALL parse Exchange reminder fields conservatively (missing, empty or non-integer values SHALL fall back to the default 15-minute reminder instead of 0), SHALL validate reminder edits as integers from 0 to 40320 minutes, and the meeting card SHALL show the effective reminder that will actually be used: a per-occurrence Aster override, otherwise the configured common Aster reminder intervals, otherwise the Exchange per-event reminder, or «выключено» when reminders are disabled.

#### Scenario: Missing reminder field is not a zero-minute reminder

- **WHEN** Exchange returns a meeting without a valid reminder value
- **THEN** the card shows the 15-minute default instead of «0 мин»

#### Scenario: Common reminder intervals are shown for organizer meetings

- **WHEN** common Aster reminder intervals such as 60, 15 and 0 minutes are configured and the meeting has no per-occurrence override
- **THEN** the meeting card lists all configured intervals («За час, За 15 мин, В момент начала») instead of the Exchange default

#### Scenario: Per-occurrence override wins

- **WHEN** the user set custom Aster reminder intervals for an exact occurrence (or disabled them with an empty selection)
- **THEN** the card shows those intervals or «выключено», and clearing the override falls back to the common intervals or the Exchange reminder

#### Scenario: Exchange reminder is used when no common intervals exist

- **WHEN** no common Aster intervals and no override exist
- **THEN** the card shows the Exchange reminder in minutes, or «выключено» when the event reminder is not set

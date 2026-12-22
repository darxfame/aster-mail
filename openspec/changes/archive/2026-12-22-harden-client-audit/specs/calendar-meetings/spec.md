## MODIFIED Requirements

### Requirement: Calendar range reading and display

The client SHALL read calendar events for a range with a bounded window, SHALL show day, week and quarter layouts with overlap columns, SHALL NOT derive participation from opening an event, and SHALL re-fetch calendar events when the configured timezone changes instead of re-rendering a window loaded for the previous timezone.

#### Scenario: Overlapping meetings are laid out in columns

- **WHEN** two or more meetings overlap in time
- **THEN** the layout assigns non-overlapping columns so neither hides the other

#### Scenario: Opening an invitation does not change response

- **WHEN** the user opens an invitation on a day or week view without choosing a response
- **THEN** no RSVP request is sent

#### Scenario: Timezone change reloads the range

- **WHEN** the user saves a different interface timezone in settings
- **THEN** the client requests calendar events again for the range in the new timezone before repainting the calendar

### Requirement: Calendar invitation message actions

The client SHALL let the user reply, reply-all and forward meeting invitations and propose a new time for an individual meeting through the existing Exchange forms, and SHALL NOT send meeting messages automatically from modules. Invitation message replies SHALL be tracked as server writes, SHALL block account retirement while in flight, SHALL publish `calendar.changed` after success, and SHALL NOT be replayed after an uncertain result.

#### Scenario: Meeting reply uses reference to the meeting

- **WHEN** the user replies to a meeting invitation
- **THEN** the reply references the meeting item with its current version

#### Scenario: Invitation reply is tracked as a server write

- **WHEN** the user sends a reply, reply-all or forward for a meeting invitation
- **THEN** the request is counted as an active server write while in flight, a successful write publishes `calendar.changed`, and an uncertain failure is reported without retrying and keeps the transport `connectionError`, `code` and `status`

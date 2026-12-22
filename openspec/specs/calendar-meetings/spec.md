# Calendar and Meetings

## Purpose

Defines how Aster Mail reads the calendar, displays meetings, responds to invitations, creates and edits meetings and their occurrences, distinguishes occurrences from series, and preserves duration and organizer permissions.

## Requirements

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

### Requirement: Invitation response and recurring scope

The client SHALL send Accept, Tentative or Decline responses, SHALL distinguish a single occurrence from the whole series, SHALL refuse to respond as organizer, SHALL treat a race with cancellation as cancelled rather than an error to retry, and SHALL NOT retry an uncertain response.

#### Scenario: Organizer cannot respond to own invitation

- **WHEN** the opened meeting marks the account as organizer
- **THEN** RSVP actions are not offered and a direct response request is refused

#### Scenario: Response to an occurrence versus series

- **WHEN** the user responds to a recurring meeting
- **THEN** the client targets only the chosen occurrence unless the user explicitly chose the series

#### Scenario: Invitation cancelled on server

- **WHEN** the server reports the meeting was cancelled during the response
- **THEN** the client shows the meeting as cancelled and does not resend the response

### Requirement: Meeting creation and edit version check

Creating and editing meetings SHALL use the current `ChangeKey` (or series master version for a series scope), SHALL reject stale versions before writing, SHALL allow invitees to change only `reminder` and `reminderSet` (enforced in the backend), and SHALL NOT replay writes after an uncertain result.

#### Scenario: Stale meeting version is rejected

- **WHEN** the meeting changed on the server since it was opened
- **THEN** the save is refused and the user is asked to reopen the meeting

#### Scenario: Invitee changes only reminders

- **WHEN** a non-organizer attempts to change time, title, location, body or attendees
- **THEN** the backend rejects the change; reminder fields remain allowed

#### Scenario: Moving start without end preserves duration

- **WHEN** a meeting is moved to a new start time without an explicit end
- **THEN** the end is recalculated so the original duration is preserved

#### Scenario: Only specific fields may be sent to changed attendees

- **WHEN** the update mode is "changed" attendees only
- **THEN** only attendee, reminder, showAs or sensitivity changes are allowed; time, place, title or body changes require notifying everyone

### Requirement: Meeting removal and forwarding

The client SHALL cancel an organizer's meeting with attendees (sending cancellations) versus deleting a plain appointment with `MoveToDeletedItems` without sending cancellations, and SHALL respect forwarding permission when forwarding a meeting.

#### Scenario: Organizer cancels a meeting

- **WHEN** the organizer removes a meeting that has attendees
- **THEN** the client sends a cancellation rather than a plain delete

#### Scenario: Forwarding forbidden by organizer

- **WHEN** the meeting forbids forwarding
- **THEN** the forward action is refused

### Requirement: Conflict indication is conservative

When meeting conflicts are computed, the client SHALL treat Busy and OOF as conflicts, Tentative as a warning, SHALL consider only the specific occurrence and interval (not the whole series), and SHALL report "free" only when the calendar data is complete; unknown or truncated data SHALL NOT be reported as free.

#### Scenario: Incomplete calendar data yields unknown

- **WHEN** the conflict check could not read a complete calendar window
- **THEN** the result is reported as uncertain, not free

#### Scenario: Occurrence is excluded by identity

- **WHEN** the meeting being checked appears in its own range
- **THEN** it is excluded from conflicts by its id without excluding other occurrences of the same series

### Requirement: Joining an online meeting

The client SHALL open a meeting join link only from approved HTTPS URLs in the organizer-approved origins or validated links, and SHALL refuse cancelled meetings.

#### Scenario: Cancelled meeting has no join action

- **WHEN** the meeting is cancelled
- **THEN** joining is refused

### Requirement: Calendar invitation message actions

The client SHALL let the user reply, reply-all and forward meeting invitations and propose a new time for an individual meeting through the existing Exchange forms, and SHALL NOT send meeting messages automatically from modules. Invitation message replies SHALL be tracked as server writes, SHALL block account retirement while in flight, SHALL publish `calendar.changed` after success, and SHALL NOT be replayed after an uncertain result.

#### Scenario: Meeting reply uses reference to the meeting

- **WHEN** the user replies to a meeting invitation
- **THEN** the reply references the meeting item with its current version

#### Scenario: Invitation reply is tracked as a server write

- **WHEN** the user sends a reply, reply-all or forward for a meeting invitation
- **THEN** the request is counted as an active server write while in flight, a successful write publishes `calendar.changed`, and an uncertain failure is reported without retrying and keeps the transport `connectionError`, `code` and `status`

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

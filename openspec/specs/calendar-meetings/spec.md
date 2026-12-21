# Calendar and Meetings

## Purpose

Defines how Aster Mail reads the calendar, displays meetings, responds to invitations, creates and edits meetings and their occurrences, distinguishes occurrences from series, and preserves duration and organizer permissions.

## Requirements

### Requirement: Calendar range reading and display

The client SHALL read calendar events for a range with a bounded window, SHALL show day, week and quarter layouts with overlap columns, and SHALL NOT derive participation from opening an event.

#### Scenario: Overlapping meetings are laid out in columns

- **WHEN** two or more meetings overlap in time
- **THEN** the layout assigns non-overlapping columns so neither hides the other

#### Scenario: Opening an invitation does not change response

- **WHEN** the user opens an invitation on a day or week view without choosing a response
- **THEN** no RSVP request is sent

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

The client SHALL let the user reply, reply-all and forward meeting invitations and propose a new time for an individual meeting through the existing Exchange forms, and SHALL NOT send meeting messages automatically from modules.

#### Scenario: Meeting reply uses reference to the meeting

- **WHEN** the user replies to a meeting invitation
- **THEN** the reply references the meeting item with its current version

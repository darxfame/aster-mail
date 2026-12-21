# Availability and Common Slots

## Purpose

Defines how Aster Mail reads colleagues' free/busy status and computes common free slots, always treating unknown availability as not free.

## Requirements

### Requirement: Free/busy query limits

The client SHALL query Exchange free/busy for up to 50 participants (including the current user for MCP checks) over a period of at most 7 days, and SHALL reject larger requests before calling Exchange.

#### Scenario: Too many participants

- **WHEN** a free/busy request contains more than 50 distinct email addresses
- **THEN** the request is rejected without contacting Exchange

#### Scenario: Period longer than seven days

- **WHEN** the requested period exceeds 7 days or ends before it starts
- **THEN** the request is rejected

### Requirement: Unknown availability is never free

The client SHALL return an error or unknown state for a participant with missing or failed free/busy data, SHALL treat a slot as available only when every participant has known data covering the whole requested interval and no non-free block overlaps it, and SHALL include the current user in availability checks.

#### Scenario: Participant lookup failed

- **WHEN** Exchange returns no data or an error code for one participant
- **THEN** that participant's status is unknown and no common free slot may include them

#### Scenario: Current user address unknown

- **WHEN** the current user's address cannot be determined
- **THEN** the availability result marks the current user as unknown rather than omitting them

### Requirement: Status derivation from busy blocks

The client SHALL derive a person's current status (free, busy or unknown) from merged free/busy blocks, treating Free as available, NoData as unknown, and Busy, OOF, Tentative and WorkingElsewhere as blocking for the period they cover.

#### Scenario: Free interval

- **WHEN** no non-free block overlaps the current time within the known window
- **THEN** the status is free with the time until the next block

#### Scenario: NoData inside the window

- **WHEN** the active block type is NoData
- **THEN** the status is unknown

### Requirement: Common slot suggestions within working hours

The client SHALL suggest up to six common free slots on a given civil date and explicit IANA timezone, at 15-minute steps between 09:00 and 18:00 local time, considering the full meeting duration and timezone offset changes, and SHALL require re-checking before creating a meeting.

#### Scenario: Slot fits whole meeting duration

- **WHEN** a 60-minute meeting would fit starting from a candidate slot
- **THEN** the slot is suggested only if every participant is free for the entire 60 minutes

#### Scenario: DST change on the suggested date

- **WHEN** the suggested date crosses a daylight-saving transition in the chosen timezone
- **THEN** slot boundaries follow the IANA wall-time rules of that timezone

### Requirement: Conflict scope restriction

Conflict checks SHALL evaluate only the specific meeting occurrence over its interval, SHALL NOT exclude an entire recurring series and SHALL NOT change RSVP state.

#### Scenario: Check performs reads only

- **WHEN** the user checks conflicts for an invitation
- **THEN** the client performs read requests only and changes no meeting participation

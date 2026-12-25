## ADDED Requirements

### Requirement: Copy a meeting into a new meeting draft

A non-cancelled meeting SHALL offer a copy action in the meeting dialog and the calendar menu that opens the new-meeting form prefilled with its title, location, participant emails and plain-text description, defaulted to the next day at the same wall-clock time with the original duration. Opening the copy SHALL NOT write to Exchange or change the original; only form submission creates the meeting through the existing OWA/EWS path. Cancelled meetings SHALL NOT offer it.

#### Scenario: Copy from the meeting dialog prefills a new meeting

- **WHEN** the user opens a non-cancelled meeting with a title, location, participants and description and chooses the copy action
- **THEN** the new-meeting form opens, not the edit dialog, with the title, location, attendee addresses and plain-text description prefilled, start set to the next day at the same wall-clock time in the configured time zone and end preserving the original duration
- **THEN** the form shows a note that this is a copy and the original stays unchanged, and closing asks before discarding the prefilled draft
- **THEN** no Exchange request is made and no invitation is sent until the user submits the form

#### Scenario: Invitee can copy a meeting they cannot modify

- **WHEN** the account is not the organizer or the meeting reports `canModify: false`
- **THEN** the copy action is offered in the meeting dialog and enabled in the calendar context menu while editing remains restricted as before

#### Scenario: Cancelled meeting offers no copy

- **WHEN** the meeting is cancelled
- **THEN** the copy action is not shown in the meeting dialog, is disabled in the calendar context menu, and a direct copy action is refused

#### Scenario: Optional and resource participants are handled and disclosed

- **WHEN** the meeting attendees include required, optional and resource entries, or an entry without a valid email address
- **THEN** required and optional addresses are prefilled in the attendee field, deduplicated regardless of case, resource entries are excluded, and the form note states that optional attendees were merged and that attendees without a valid email were not copied

#### Scenario: Description formatting and attachments are not copied

- **WHEN** the meeting description is HTML or the meeting has attachments
- **THEN** the description field receives plain text with tags and images removed, and attachments are not added to the new-meeting form

#### Scenario: Submitting the copy creates a new meeting without touching the original

- **WHEN** the user edits the prefilled form at another time and submits it
- **THEN** exactly one `createEvent` request is sent with the edited title, location, body, attendees and ISO start and end, in the same shape for OWA and EWS, the new meeting appears in the calendar, and the original meeting and its participants remain unchanged
- **THEN** an uncertain create result shows the existing warning and is not retried

#### Scenario: Recurring occurrence copies as a standalone meeting

- **WHEN** the user copies an occurrence opened from a recurring meeting
- **THEN** the prefilled form describes a standalone meeting at the shifted time and no series change is requested

#### Scenario: Missing source time keeps the form default and says so

- **WHEN** the opened meeting has no valid start and end
- **THEN** the form keeps its default time slots and the note asks the user to check the date and time

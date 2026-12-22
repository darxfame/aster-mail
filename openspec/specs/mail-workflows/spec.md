# Mail Workflows

## Purpose

Defines workflow features built on top of mail: inbox rules, automatic replies, quick replies, local mail reminders, waiting-for-reply tracking, signatures, mail-to-meeting conversion and in-app mail display options.

## Requirements

### Requirement: Inbox rule listing and safe editing

The client SHALL list Exchange inbox rules, SHALL distinguish editable, partially editable and read-only rules, SHALL protect Outlook client rules (rule blob) from modification, SHALL append new rules without deleting existing ones and SHALL NOT replay a rule write after an uncertain result. Default OWA mode creates new rules only in the enabled state; creating a disabled rule is possible only through EWS compatibility mode.

#### Scenario: Outlook rules block new rule creation

- **WHEN** the mailbox has Outlook client rules (`OutlookRuleBlobExists`)
- **THEN** new rule creation is refused locally and the user is told to create it in OWA or Outlook

#### Scenario: Unsupported rule is read-only

- **WHEN** a rule has unsupported conditions, actions or fields
- **THEN** it is shown read-only, and only a safely recognized mark-as-read change may be offered when applicable

#### Scenario: Rule change with uncertain result

- **WHEN** a rule create or update request fails or its response is uncertain
- **THEN** the client says the operation was not repeated and asks the user to check rules in OWA

### Requirement: Automatic replies with revision check

The client SHALL read and save Exchange automatic reply settings (state, external audience, schedule and formatted text) only when the settings are unchanged since they were loaded, SHALL reject external audience values disallowed by Exchange policy and SHALL NOT replay a save after an uncertain result.

#### Scenario: Settings changed elsewhere

- **WHEN** the saved revision differs from the server's current settings before save
- **THEN** the save is rejected and the user is asked to reload

#### Scenario: External audience restricted by policy

- **WHEN** the requested external audience exceeds the server's allowed value
- **THEN** the save is rejected with a policy message

#### Scenario: OWA reply HTML preserved

- **WHEN** an automatic reply was edited in OWA with allowed formatting and the user did not edit it
- **THEN** its HTML is preserved on save

### Requirement: Quick replies in the local profile

The user SHALL be able to store up to 30 quick replies with 64 KB total, each title up to 100 characters and body up to 8000 characters, in the local encrypted profile, and insert them into a message from the composer.

#### Scenario: Too many quick replies

- **WHEN** more than 30 quick replies or more than 64 KB are saved
- **THEN** the save is rejected with a limit message

### Requirement: Local mail reminders

The user SHALL be able to set a local reminder for a message at a future time; reminders are stored in the encrypted account profile, claimed before delivery so a restart does not replay them, suppressed by notification privacy, and removed on logout.

#### Scenario: Reminder fires once

- **WHEN** the reminder time passes
- **THEN** the reminder is marked notified before the system notification is shown and is not shown again after restart

#### Scenario: Privacy hides reminder

- **WHEN** notification privacy is active at the reminder time
- **THEN** no notification is delivered and the due reminder remains in the list

### Requirement: Waiting-for-reply tracking

The user SHALL be able to mark an outgoing sent message with an internet message id as "waiting for reply" with a due time; a reply is recognized only from messages that reference the sent message id, are from someone else, are not drafts or automated, and arrived after sending. Up to 30 entries are stored in the encrypted account profile.

#### Scenario: Reply detected by References header

- **WHEN** an incoming message references the tracked message id in In-Reply-To or References
- **THEN** the waiting entry is marked answered

#### Scenario: Automated or own message is ignored

- **WHEN** the new message is automated, a draft or from the account itself
- **THEN** it does not satisfy the waiting entry

#### Scenario: Tracking limit

- **WHEN** a 31st waiting entry is saved
- **THEN** the save is rejected with a limit message

### Requirement: Signature sync

The client SHALL read the server signature (OWA configuration in default mode, EWS user configuration in compatibility mode), SHALL load only verified inline images for it, and SHALL add it to new messages or replies according to server flags. Failure to load signature images SHALL be reported rather than sending a broken signature silently.

#### Scenario: Server signature images fail to load

- **WHEN** signature images could not be loaded during compose
- **THEN** the compose reports the failure and asks the user to refresh or disable signature sync before sending

### Requirement: Mail to meeting conversion

The client SHALL let the user create a meeting from a message, prefilling title, body and participants, and SHALL require the existing meeting form submission; it SHALL NOT create the meeting automatically.

#### Scenario: Convert message opens meeting form

- **WHEN** the user chooses to create a meeting from a message
- **THEN** a new meeting form opens with the message subject and body prefilled and nothing is written until the user submits

### Requirement: Reader display options without altering content

Conversation view, undo-send delay and "Your day" sections SHALL be configurable in general settings and stored in the encrypted account profile; UI preferences SHALL NOT change mailbox content or participant status.

#### Scenario: Settings change does not alter messages

- **WHEN** the user changes conversation view or day sections
- **THEN** only the display and grouping of loaded data change and no Exchange write is made

### Requirement: Meeting reminder lead time fallback

When the shared meeting reminder selection is enabled but contains no lead times, the client SHALL fall back to the reminder lead time of each meeting item instead of suppressing reminders for that meeting.

#### Scenario: Empty shared selection uses the item lead time

- **WHEN** the shared meeting reminder selection is an empty list and a meeting without a per-meeting override has its item reminder lead time
- **THEN** the meeting reminder alert fires at the item lead time

#### Scenario: Explicit selection is not replaced

- **WHEN** the shared meeting reminder selection contains at least one lead time
- **THEN** reminders use the selected lead times and do not add the item lead time

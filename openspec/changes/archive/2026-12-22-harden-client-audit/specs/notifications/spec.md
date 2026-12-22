## MODIFIED Requirements

### Requirement: Bounded in-memory notification deduplication

The client SHALL deduplicate mail and meeting alerts in memory scoped to the current account, SHALL bound preview and alert queues, SHALL NOT persist notification content, SHALL start a fresh baseline on connect so existing mail does not alert, SHALL bind every alert navigation target to the account `sessionId`, and SHALL close stale alerts when the account session changes or retires.

#### Scenario: Existing unread messages do not alert on first poll

- **WHEN** the account connects and the first inbox poll returns existing unread messages
- **THEN** they form the baseline and no new-mail alert is shown for them

#### Scenario: Meeting alert fires once per threshold

- **WHEN** a meeting reminder threshold is crossed
- **THEN** the alert is shown once for that meeting, start time and threshold even if later polls still fall inside the window

#### Scenario: Missed thresholds coalesce after sleep

- **WHEN** several reminder thresholds for one meeting were missed while the computer slept
- **THEN** one alert is shown after wake instead of one per missed threshold

#### Scenario: Click on a stale alert does not navigate

- **WHEN** the user clicks a mail or meeting alert created for a previous account session
- **THEN** the navigation request is ignored and the current account view is not changed

#### Scenario: Account change closes stale alerts

- **WHEN** the account is disconnected or switched
- **THEN** active alert notifications from the previous session are closed

### Requirement: Notification content privacy default

System notifications SHALL show preview text (sender, subject and snippet) by default and SHALL hide mail content and show only generic text when the user disables preview; closing an alert SHALL NOT change the message's read state or a meeting's RSVP.

#### Scenario: Preview enabled by default

- **WHEN** a new mail alert is shown with the default notification settings and notification privacy is not active
- **THEN** the title and body show the sender, subject and preview text of the newest new message

#### Scenario: Preview disabled

- **WHEN** preview is disabled and a new mail alert is shown
- **THEN** the title and body contain only generic text and no subject, sender or snippet

#### Scenario: Dismissing an alert

- **WHEN** the user closes a notification card
- **THEN** no read or RSVP change is sent to Exchange

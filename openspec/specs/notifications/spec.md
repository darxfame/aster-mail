# Mail Polling and Notifications

## Purpose

Defines desktop notifications for new mail and upcoming meetings, their deduplication, privacy behavior and the macOS tray widget that shows upcoming meetings and the day schedule.

## Requirements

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

### Requirement: Mail and meeting polling cadence

The client SHALL poll mail and mail reminders every 15 seconds and meeting notifications on the existing cadence independent of mail, and SHALL skip alerts when the account retired or the poll is overtaken by a mailbox write.

#### Scenario: Background inbox update keeps reader and composer mounted

- **WHEN** the 15-second inbox poll returns a new snapshot
- **THEN** the reader and open compose dialog stay mounted and the list updates without losing the current message

#### Scenario: Poll overtaken by a mailbox write

- **WHEN** a mailbox write invalidates the cache while a poll is in flight
- **THEN** the poll does not publish its stale snapshot as a new alert

### Requirement: Notification privacy

When privacy mode is active (manual presentation mode or a configured background app is detected), the client SHALL hide personal content before it reaches widgets, IPC, tray menus, tooltips or system notifications, and SHALL NOT replay suppressed cards or sounds when privacy ends. Automatic detection SHALL be conservative: unknown detection counts as hidden.

#### Scenario: Privacy hides content before IPC

- **WHEN** a new mail alert arrives while privacy is active
- **THEN** only a generic notification without sender, subject or preview is shown and widget data contains no meeting title

#### Scenario: Detection fails

- **WHEN** the background application check fails or is unavailable
- **THEN** alerts are treated as hidden until a successful check

#### Scenario: Privacy turned off

- **WHEN** privacy mode is turned off
- **THEN** previously suppressed alerts and sounds are not replayed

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

### Requirement: Tray widget for meetings and day schedule

The tray widget SHALL show ongoing and upcoming meetings with countdowns and the day schedule using the configured timezone and work schedule, SHALL open from the tray on the supported platforms, SHALL respond only to the widget sender on its restricted IPC channel, and SHALL hide personal meeting content while privacy is active.

#### Scenario: Widget renders upcoming meetings

- **WHEN** the widget is opened with calendar data for the day
- **THEN** it shows upcoming non-cancelled meetings with their countdown and the day grid, hiding titles under privacy

#### Scenario: Widget IPC from foreign sender is rejected

- **WHEN** an IPC message arrives at the widget channel from a sender other than the widget window
- **THEN** the request is rejected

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

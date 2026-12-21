# Mail Polling and Notifications

## Purpose

Defines desktop notifications for new mail and upcoming meetings, their deduplication, privacy behavior and the macOS tray widget that shows upcoming meetings and the day schedule.

## Requirements

### Requirement: Bounded in-memory notification deduplication

The client SHALL deduplicate mail and meeting alerts in memory scoped to the current account, SHALL bound preview and alert queues, SHALL NOT persist notification content, and SHALL start a fresh baseline on connect so existing mail does not alert.

#### Scenario: Existing unread messages do not alert on first poll

- **WHEN** the account connects and the first inbox poll returns existing unread messages
- **THEN** they form the baseline and no new-mail alert is shown for them

#### Scenario: Meeting alert fires once per threshold

- **WHEN** a meeting reminder threshold is crossed
- **THEN** the alert is shown once for that meeting, start time and threshold even if later polls still fall inside the window

#### Scenario: Missed thresholds coalesce after sleep

- **WHEN** several reminder thresholds for one meeting were missed while the computer slept
- **THEN** one alert is shown after wake instead of one per missed threshold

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

System notifications SHALL hide mail content by default and show preview text only when the user enables it; closing an alert SHALL NOT change the message's read state or a meeting's RSVP.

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

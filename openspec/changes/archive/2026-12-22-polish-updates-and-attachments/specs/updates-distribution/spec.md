## ADDED Requirements

### Requirement: Safe Markdown rendering of release notes

The client SHALL render release notes as escaped Markdown with headings, lists, code, emphasis and `https:` links, SHALL keep raw HTML as visible text, SHALL route link activations through the confirmed external-link flow, and SHALL NOT execute or inject release-note markup.

#### Scenario: Markdown renders as formatted content

- **WHEN** a stable release body contains headings, bullet lists, inline code, bold text and an `https:` link
- **THEN** the update dialog shows formatted headings, lists, code, bold text and a link control instead of raw Markdown characters

#### Scenario: Unsafe content stays text

- **WHEN** a release body contains `<script>`, event-handler HTML, an image tag or a `javascript:` link
- **THEN** no script, event handler or image is created, the markup appears only as escaped text and the unsafe link is not activatable

#### Scenario: Notes stay mounted during progress changes

- **WHEN** download progress, pause, retry or status changes arrive while the user reads release notes
- **THEN** the notes disclosure, scroll position and keyboard focus are preserved, and changing to another release version resets the disclosure

### Requirement: Persisted latest release notes after updating

The client SHALL retain the latest stable release version and notes in the per-user updates directory with owner-only permissions, SHALL expose them in the update state after restart, and SHALL show them in the updates dialog when the installed version is current, without triggering automatic update prompts.

#### Scenario: Notes remain after the update is installed

- **WHEN** the installed version equals or is newer than the latest stable release reported by GitHub
- **THEN** the update state includes that release's notes and the updates dialog shows them with the release version

#### Scenario: Missing or malformed notes file is ignored

- **WHEN** the stored notes file is absent, unreadable or has invalid fields
- **THEN** startup and update checks continue normally and the state reports no persisted notes

#### Scenario: Stored notes do not prompt

- **WHEN** only persisted release notes are present and no newer release is available
- **THEN** no automatic update prompt opens

# Updates and Distribution

## Purpose

Defines how Aster Mail checks for, downloads and opens stable releases from GitHub, how release manifests and installers are verified, and the platform release constraints for macOS and Windows builds.

## Requirements

### Requirement: Stable GitHub release check with verified installer metadata

The client SHALL check only stable releases of the configured GitHub repository over HTTPS allowed GitHub/CDN hosts, SHALL require an installer asset for the current platform and architecture with a positive size within the manifest limit and a `sha256:` digest, and SHALL keep update traffic separate from OWA traffic and credentials.

#### Scenario: No suitable installer asset

- **WHEN** the latest release lacks a matching asset name, size or digest for this platform and architecture
- **THEN** the check fails with an error and no update is offered

#### Scenario: Draft or pre-release is ignored

- **WHEN** the latest GitHub release is a draft or pre-release
- **THEN** it is not offered as an update

#### Scenario: Only allowed GitHub hosts are contacted

- **WHEN** an update or download request would go to a host outside the allowed GitHub and CDN hostnames
- **THEN** the request is refused

### Requirement: Signed update manifest verification

When a signed update manifest is configured, the client SHALL fetch it from the release, verify its signature against trusted keys, and SHALL require that the manifest version, asset name, size and SHA-256 match the release asset and be newer than the installed version; an expired manifest SHALL block the download.

#### Scenario: Installer does not match signed manifest

- **WHEN** the manifest signature and fields do not match the release installer
- **THEN** the update is rejected and not offered for download

#### Scenario: Expired manifest

- **WHEN** the manifest's expiry time has passed
- **THEN** downloading the installer is refused

### Requirement: Download with verification, resume, pause and bounded retry

Installer download SHALL verify the final size and SHA-256 before it becomes ready, SHALL support resume with HTTP Range validation (200, 206, 416), pause, continue and cancel, SHALL retry only transient network failures a bounded number of times, and SHALL NOT retry TLS, range, hash or disk errors.

#### Scenario: Partial download resumes

- **WHEN** a paused or interrupted download resumes from a partial file of the same installer
- **THEN** the client requests the remaining range, validates the range response, and verifies the complete file's size and SHA-256 at the end

#### Scenario: Hash mismatch

- **WHEN** the downloaded file's size or SHA-256 differs from the release metadata
- **THEN** the download is rejected and not treated as ready

#### Scenario: Cancelled download cancels opening

- **WHEN** the user cancels a download or closes the update prompt
- **THEN** no installer is launched

### Requirement: Automatic check cadence and prompt queueing

Automatic update checks SHALL be on by default and configurable, SHALL retry failed checks after one minute, SHALL honor a six-hour interval after a successful check, and SHALL queue update prompts behind open or dirty dialogs. The app SHALL NEVER auto-quit or silently replace itself.

#### Scenario: Successful check throttles next automatic check

- **WHEN** an automatic check succeeded less than six hours ago without error
- **THEN** the next automatic check is skipped

#### Scenario: Failed check retries sooner

- **WHEN** the last automatic check failed
- **THEN** the next automatic attempt may run after one minute

#### Scenario: Prompt waits for dirty dialog

- **WHEN** an update becomes available while a dirty compose or dialog is open
- **THEN** the update prompt is deferred until the dialog closes

### Requirement: Explicit installer launch with platform rules

An installer SHALL be opened only after an explicit user action, SHALL not replace or auto-quit the unsigned app, and SHALL follow platform rules: Windows runs the NSIS installer detached without a shell and never replays a failed launch; macOS restart updates SHALL require a valid installed app signed with the persistent signing identity and serve the verified ZIP only to Squirrel through a loopback token-scoped server.

#### Scenario: macOS restart update from modified or unsigned app

- **WHEN** the installed macOS app fails signature verification or does not carry the persistent signing certificate
- **THEN** the restart update is refused

#### Scenario: Closing the installer prompt cancels launching

- **WHEN** the user closes the update prompt after download and before opening the installer
- **THEN** the installer is not launched

#### Scenario: Windows launch failure is not replayed

- **WHEN** launching the Windows installer fails
- **THEN** the failure is reported and the launch is not retried automatically

### Requirement: Platform release constraints

Packages SHALL preserve the macOS 13.0 deployment target for Electron, the frozen Keychain helper and all bundled native code, SHALL target macOS Apple Silicon and Windows x64, and packaged macOS builds SHALL pass the compatibility verification during signing.

#### Scenario: Bundled binary requires a newer macOS

- **WHEN** a Mach-O binary in the packaged app requires macOS newer than 13.0 or `LSMinimumSystemVersion` is not `13.0`
- **THEN** the compatibility verification fails the build

### Requirement: Every main-branch push carries a new version tag

Every push to `main` or `master` SHALL include a new annotated version tag on the final commit, with package version, lockfile and displayed fallback versions synchronized and Russian release notes updated in the same commit; existing release tags SHALL never be reused, moved or overwritten.

#### Scenario: Version and tag are created atomically

- **WHEN** a contributor pushes to a main branch as authorized by the repository rules
- **THEN** the pushed commit and its new `v<version>` tag are pushed together and both remote refs are verified

### Requirement: Docs-only README pushes skip the release workflow

A fast-forward push to `main` or `master` whose commits since `origin/main` change only root README files (`README.md`, `README.ru.md`, `README.<lang>.md`) SHALL be allowed without a version bump, release notes, tag or atomic push, but only when the specific docs commit is pushed rather than the whole `dev` branch.

#### Scenario: Docs-only README push is allowed

- **WHEN** a contributor pushes a commit whose diff against `origin/main` changes only root README files and that commit is a fast-forward descendant of `origin/main`
- **THEN** the push is allowed without a version bump, release notes or a new version tag

#### Scenario: Docs-only push with other files is rejected

- **WHEN** a push to a main branch would change any file other than root README files since `origin/main`, or would not fast-forward
- **THEN** the push is refused unless it follows the release-tag workflow

### Requirement: Release signing keys stay outside the checkout

Release signing keys SHALL be stored outside the repository checkout, the repository ignore rules SHALL exclude the release keys file, and no file from the release keys location SHALL be bundled into a packaged build.

#### Scenario: Release keys file is ignored by git

- **WHEN** the repository is checked for the release keys file name
- **THEN** the committed `.gitignore` rule excludes it and the file is not tracked

#### Scenario: Release keys are never bundled

- **WHEN** a macOS or Windows package is built
- **THEN** the packaged resources contain no release keys file from the checkout or the developer key store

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

# Module Platform (API 1)

## Purpose

Defines the sandbox for third-party Aster Mail modules (API 1), their package validation and installation, declared permissions and brokered network access, theme packages, and the boundary between the host SDK in this repository and provider packages in the separate modules repository.

## Requirements

### Requirement: Modules are untrusted packages validated before execution

The host SHALL validate a module package (manifest, `files` list, types, permissions, paths, size limits) and its SHA-256 digest before any code runs, SHALL accept only declared files, SHALL reject symlinks, path escapes and unsupported file types, and SHALL snapshot the package into a host-owned copy on installation.

#### Scenario: Undeclared or unsafe file is rejected

- **WHEN** a package contains a file not listed in `files`, a symlink, a path traversal or an unsupported extension
- **THEN** validation or installation fails before any module code is executed

#### Scenario: Package exceeds limits

- **WHEN** a package has more than 200 files, more than 10 MiB total or a manifest over 16 KB
- **THEN** the package is rejected

#### Scenario: Unknown manifest fields or API version

- **WHEN** the manifest has unknown keys, an unsupported `apiVersion`, invalid type or invalid permission names
- **THEN** the manifest is rejected

### Requirement: Module code runs only in a sandboxed runtime

Module source SHALL never be required or evaluated in main, preload or Node; module code SHALL run as a browser ES module in a separate hidden window and UI views in separate `WebContentsView`s with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, a private session and a narrow bridge, and direct network and file access SHALL be blocked.

#### Scenario: Module page cannot reach the network directly

- **WHEN** module HTML or JS attempts a direct network request or WebRTC
- **THEN** the request is blocked by CSP, the isolated session and the loopback proxy that rejects all requests

#### Scenario: Module UI cannot access the main app

- **WHEN** module UI code runs
- **THEN** it has no access to `window.aster`, main-app DOM, Electron, Node, Exchange cookies or arbitrary network, only the module bridge

### Requirement: Capability-declared broker access

The host SHALL expose broker RPC only for capabilities and methods declared in the manifest, SHALL enforce limits on RPC size, concurrency, rate and duration, SHALL reject stale or foreign senders, and SHALL give modules no ability to send mail or invitations or edit saved meetings. User-gesture-gated broker methods SHALL require a separate user-gesture confirmation recorded by the main-process IPC handler for the main frame, not just a truthy command or mount context.

#### Scenario: Undeclared capability call is denied

- **WHEN** a module calls a broker method whose permission it did not declare
- **THEN** the host rejects the call with a permission error

#### Scenario: Rate or concurrency limit exceeded

- **WHEN** a module exceeds 32 concurrent requests or 40 calls per second
- **THEN** the host rejects surplus calls with a `rate-limit` error

#### Scenario: Module cannot send or edit saved events

- **WHEN** a module attempts to send mail, send invitations or modify a saved meeting
- **THEN** no such capability exists in API 1 and the attempt is rejected

### Requirement: Brokered network uses an isolated session and HTTPS origins

Module network requests SHALL go through the host broker in a session separate from Exchange cookies and credentials, SHALL be limited to declared HTTPS origins and declared `x-*` headers, SHALL not follow redirects or retry, and SHALL return bounded JSON responses with safe error codes. Network origins requesting host authority SHALL require a user-gesture confirmation; declared private or loopback origins remain permitted because modules are pre-approved by the public catalog.

#### Scenario: Undeclared origin is refused

- **WHEN** a module requests an origin not listed in its manifest `networkOrigins`
- **THEN** the broker rejects the request

#### Scenario: Uncertain network result

- **WHEN** a brokered request times out or fails ambiguously
- **THEN** the module receives a `network-unknown` error and the host does not retry the request

#### Scenario: Error response hides service body

- **WHEN** a brokered request returns HTTP 4xx or 5xx
- **THEN** the module gets a safe `http-error` status code without the service response body or host stack

### Requirement: Installation, enablement and catalog lifecycle

The host SHALL install and enable a package only after an explicit user action that discloses its permissions, SHALL store installed packages under the user profile with their provenance and digest, and SHALL require re-confirmation when an update adds capabilities. Public catalog browsing SHALL work without an Exchange account; Exchange-dependent SDK operations SHALL require an active account.

#### Scenario: No code runs before consent

- **WHEN** the user selects a package for installation but has not yet confirmed
- **THEN** no module code has executed

#### Scenario: Catalog install requires explicit Connect click

- **WHEN** a module from the approved catalog is chosen
- **THEN** it is installed only by an explicit Connect action on its card and the catalog revision, commit, manifest and digest are revalidated first

#### Scenario: Module settings work before Exchange login

- **WHEN** no Exchange account is connected
- **THEN** module catalog, installation and module-owned settings still work while Exchange SDK calls fail until login

#### Scenario: Approved catalog install passes the verified digest

- **WHEN** an installation runs from an explicit Connect click on an approved catalog card
- **THEN** the module host receives the verified package digest for the install and the installed record matches that digest

### Requirement: Theme packages are declarative palettes

A module of type `theme` SHALL contain only `module.json` with a validated `palette` (base mode and ten color roles meeting 4.5:1 contrast), SHALL have no runtime, files or permissions, and SHALL be selected per light/dark mode in shared appearance settings; disabling or removing the theme SHALL revert to the standard palette.

#### Scenario: Low-contrast palette is rejected

- **WHEN** a theme palette fails the contrast or format validation
- **THEN** the package is rejected

#### Scenario: Disabling a theme reverts palettes

- **WHEN** the enabled theme module is disabled or removed while selected
- **THEN** the host resets the selected palette for that mode and refreshes open windows

### Requirement: Account retirement and events isolation

On account change or logout the host SHALL close module runtimes and views, cancel network requests, reject pending commands and clear session memory, while preserving module-owned settings in the independent encrypted module profile. Modules SHALL receive events only with the `events` permission and own event topics are prefixed with the module id so core topics cannot be forged.

#### Scenario: Old module response cannot reach a new account

- **WHEN** the account changes while a module command or request is pending
- **THEN** the pending work is rejected and no result is delivered to the new account or draft

#### Scenario: Module cannot forge a core event topic

- **WHEN** a module publishes an event
- **THEN** the host prefixes the topic with `<module-id>.` and a core topic such as `calendar.changed` cannot be forged

### Requirement: Provider code stays in the modules repository

Service integrations, provider-specific authentication and protocols SHALL live in the separate `aster-mail-modules` repository, never in this repository; the host SDK SHALL stay generic and new SDK capabilities are trust-boundary changes. Generic host features added to the SDK (`day.views`, `workspace.views`, `notifications.show`, `network.basic-auth`, `network.origin-grants-any`, `mail.draft`) SHALL be listed in the catalog host feature list.

#### Scenario: New SDK capability is a trust-boundary change

- **WHEN** a change adds a new SDK capability or permission
- **THEN** it is reviewed and tested on both denied and authorized paths, including the sandbox, before release

#### Scenario: The sandbox demo fixture is never auto-enabled

- **WHEN** the application starts in production
- **THEN** the synthetic `examples/modules/sandbox-demo` package is not installed or enabled automatically

### Requirement: User gesture gate for sensitive module actions

The host SHALL record a separate user-gesture confirmation only in the main-window main-frame IPC handler for an explicit user action, and SHALL check that flag for `network.requestOrigin`, `auth.signOut` and module sign-in; a command or mount context alone SHALL NOT satisfy the gate.

#### Scenario: Command context alone does not satisfy the gesture gate

- **WHEN** a module invokes `network.requestOrigin` or `auth.signOut` from a command, mount or `invoke` entry with a truthy context but no fresh main-frame gesture
- **THEN** the host rejects the call

#### Scenario: Main-frame gesture authorizes the gate

- **WHEN** the user triggers the module action from the main window main frame and the module then requests an optional origin or signs out
- **THEN** the gate passes for that action only, subject to the origin declaration and optional-origin confirmation checks

#### Scenario: View command cannot bypass the gesture gate

- **WHEN** a module view tries to call a gesture-gated broker method without a main-frame gesture
- **THEN** the host rejects the call even though the view has a mount context



### Requirement: Module views can open in the left-menu workspace

A module manifest SHALL be able to declare a view with `"slot": "workspace"`. The client SHALL show one tab in the left view switcher, next to the calendar, for each workspace view of a connected, enabled module without an error, in module order and at most four tabs, and SHALL open the selected view in the workspace area.

#### Scenario: Workspace view appears as a left-menu tab

- **WHEN** a connected module is enabled without errors and declares a view with `"slot": "workspace"` and a title
- **THEN** the left view switcher shows a tab labelled with the view title, and the tab is marked active while that view is selected

#### Scenario: Selecting the tab opens the view full-size

- **WHEN** the user selects a workspace tab
- **THEN** the workspace area mounts that module view, the mail quick-create button is hidden, and the mail search is cleared

#### Scenario: Missing module or view falls back to mail

- **WHEN** the selected workspace view's module is disabled, removed or has an error while the view is active
- **THEN** the tabs update, the view is no longer shown and the mail view is opened

#### Scenario: Disabled or failed modules have no workspace tabs

- **WHEN** a module is disconnected, disabled or reports an error
- **THEN** its workspace views do not appear in the left view switcher

#### Scenario: Manifest rejects unknown view slots

- **WHEN** a module manifest declares a view slot other than `panel`, `meeting.create`, `day` or `workspace`
- **THEN** the manifest is rejected

### Requirement: Module external links require approved origin and confirmation

The host SHALL allow `ui.openExternal` only for modules with the `ui` permission, only with an open interface, only for HTTPS URLs without userinfo whose origin is explicitly approved (declared or granted, not an optional-origin rule alone), and SHALL show a native confirmation before opening the link in the default browser. A mounted day or workspace view SHALL be able to call it without a command context; the open interface requirement still applies.

#### Scenario: Module without the permission cannot open links

- **WHEN** a module lacking the `ui` permission calls `ui.openExternal`
- **THEN** the host rejects the call with `permission-denied`

#### Scenario: Unapproved or invalid links are rejected

- **WHEN** a module requests a non-HTTPS, userinfo-bearing, malformed, oversized or unapproved-origin link
- **THEN** the host rejects the call without showing a dialog or opening a browser

#### Scenario: Confirmed approved link opens in the default browser

- **WHEN** a module with the `ui` permission requests an HTTPS link on an approved origin and the user confirms the native dialog
- **THEN** the host opens exactly that URL with the system browser and returns `true`, and cancellation returns `false` without opening it

#### Scenario: Mounted view opens links without a command context

- **WHEN** a day or workspace view calls `ui.openExternal` directly with no command context for an approved HTTPS link and the user confirms the dialog while the main window is open
- **THEN** the host opens that URL in the default browser and returns `true`

#### Scenario: Retired session or closed interface blocks external links

- **WHEN** the account session is retired or the main window is missing or destroyed before or during the confirmation
- **THEN** the host rejects the call and does not open the link

### Requirement: Module reminder email drafts

A module with the `mail.draft` permission SHALL be able to call `mail.composeDraft` with exactly `to`, `subject` and `text` to open the standard new-message compose dialog prefilled with one email recipient, a subject and a plain-text body. The host SHALL reject invalid input, a retired account session or a missing main window, and SHALL never send or save the message; only the user SHALL submit it.

#### Scenario: Module without the permission cannot open a draft

- **WHEN** a module lacking the `mail.draft` permission calls `mail.composeDraft`
- **THEN** the host rejects the call with `permission-denied` and opens no compose dialog

#### Scenario: Invalid draft input is rejected

- **WHEN** a module calls `mail.composeDraft` with missing or extra fields, a malformed or multiple-recipient address, an empty or multi-line subject, a subject over 500 characters, an empty text, text over 8000 characters or control characters
- **THEN** the host rejects the call and opens no compose dialog

#### Scenario: Prefilled draft opens for the user to send

- **WHEN** a module with the `mail.draft` permission calls `mail.composeDraft` with a valid recipient, subject and text while its account session is active and the main window is open
- **THEN** the standard new-message compose dialog opens prefilled with that recipient, subject and text, and nothing is sent or saved until the user submits it

#### Scenario: Busy editor or closed interface blocks the draft

- **WHEN** another dialog is busy, the user declines to discard unsaved changes, the account session is retired or the main window is missing or destroyed
- **THEN** no compose dialog opens and no message is sent

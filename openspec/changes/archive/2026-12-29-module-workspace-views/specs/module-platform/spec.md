## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Provider code stays in the modules repository

Service integrations, provider-specific authentication and protocols SHALL live in the separate `aster-mail-modules` repository, never in this repository; the host SDK SHALL stay generic and new SDK capabilities are trust-boundary changes. Generic host features added to the SDK (`day.views`, `workspace.views`, `notifications.show`, `network.basic-auth`, `network.origin-grants-any`, `mail.draft`) SHALL be listed in the catalog host feature list.

#### Scenario: New SDK capability is a trust-boundary change

- **WHEN** a change adds a new SDK capability or permission
- **THEN** it is reviewed and tested on both denied and authorized paths, including the sandbox, before release

#### Scenario: The sandbox demo fixture is never auto-enabled

- **WHEN** the application starts in production
- **THEN** the synthetic `examples/modules/sandbox-demo` package is not installed or enabled automatically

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

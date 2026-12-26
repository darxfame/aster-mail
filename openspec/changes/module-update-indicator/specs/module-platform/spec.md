## ADDED Requirements

### Requirement: Available module update is visible in the main window

When an installed module has a newer compatible version in the approved catalog, the main window SHALL show a visible indicator in the status bar with a localized label and a tooltip naming the module and version. The indicator SHALL be hidden when no such update exists and SHALL NOT install, enable or change any module.

#### Scenario: Newer compatible catalog package shows the indicator

- **WHEN** the approved catalog lists version 1.1.0 of a module whose installed version is 1.0.0 and the package is compatible
- **THEN** the status bar button `data-action="module-updates"` is visible with the `update-available` class, the localized text "Module update" and a tooltip naming the module and 1.1.0

#### Scenario: No newer compatible package hides the indicator

- **WHEN** the installed version equals the catalog version, or the catalog version is older or marked incompatible, and no other installed module has an update
- **THEN** the status bar update button is hidden and has no text

#### Scenario: Installed update hides the indicator

- **WHEN** the user completes the existing confirmed update and the installed version matches the catalog version
- **THEN** the status bar update button is hidden

#### Scenario: Indicator opens the Modules settings or reports an open dialog

- **WHEN** the user clicks the indicator and no dialog is open
- **THEN** Settings opens with the Modules tab selected; if another dialog is open or busy, the existing toast asks to finish working in the open dialog and no settings form opens

#### Scenario: Background check is silent and language-aware

- **WHEN** the catalog check fails, returns after the account changed, or the interface language changes
- **THEN** a failed or stale check shows no error and keeps the previous indicator state, and a language change re-renders the indicator label in the new language

# Interface and Platforms

## Purpose

Defines shared UI behavior across macOS and Windows: localization, themes and palettes, scale, navigation, safe demo mode, and platform-specific window integration.

## Requirements

### Requirement: Shared UI for macOS and Windows

Shared features, fixes and UI changes SHALL apply to both macOS and Windows in the same change, preferring shared code and styles; a change may target only one platform only when it addresses a platform-specific issue or native integration and must state which platform it affects.

#### Scenario: Platform-scoped change is stated

- **WHEN** a change modifies only macOS or only Windows behavior
- **THEN** the change description names the affected platform and the reason it is platform-specific

#### Scenario: Shared theme and scale apply to all windows

- **WHEN** the user changes theme, language or interface scale
- **THEN** the main window, detached compose windows and widget apply the same settings, and the scale is applied to each window's zoom

### Requirement: Localization of UI strings only

Application-owned UI strings SHALL live in the shared dictionary with a Russian source key and English translation, SHALL switch between Russian and English without network requests, and mailbox content, contact names, user folder names and protocol identifiers SHALL NOT be translated.

#### Scenario: Language switch changes only UI strings

- **WHEN** the user switches the interface language
- **THEN** labels, dates, notifications and widget text change language while subjects, sender names and folder names stay as returned by Exchange

### Requirement: Light and dark themes with palette support

The client SHALL support light and dark themes, 80–200% interface scale and custom appearance palettes from enabled theme modules, SHALL fall back to the standard palette when a selected palette's module is unavailable, and SHALL keep text contrast accessible.

#### Scenario: Selected palette module disabled

- **WHEN** the module providing the selected palette is disabled or removed
- **THEN** the host reverts to the standard palette for that mode and notifies open windows

### Requirement: Safe demo mode with fictional data

The browser preview and in-app demo SHALL use fictional data only, SHALL NOT connect to Exchange or require an account, and real Exchange connections SHALL be available only in the desktop app.

#### Scenario: Demo never talks to Exchange

- **WHEN** the user opens the demo in the preview or in the app
- **THEN** all mail, calendar, contacts and modules shown are fictional and no Exchange request is made

### Requirement: Window security for main, widget and compose windows

Main, widget, compose and preview windows SHALL use `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`, SHALL deny new windows and navigation, and SHALL expose only the narrowly scoped preload bridge.

#### Scenario: Window open and navigation are denied

- **WHEN** any page tries to open a new window or navigate the main frame
- **THEN** the attempt is blocked and external links are handled through the validated open-link path

#### Scenario: Untrusted IPC is rejected

- **WHEN** an IPC message arrives on the main channel from a frame other than the main frame of the expected sender window
- **THEN** the request is rejected

### Requirement: Platform window integration

Windows SHALL use native window controls in the shared toolbar with the shared theme-aware title bar overlay; macOS SHALL use the standard system frame while keeping the shared toolbar layout and responsive behavior at 80–200% scale.

#### Scenario: Windows title bar follows theme

- **WHEN** the theme changes on Windows
- **THEN** the title bar overlay colors update to match the theme

#### Scenario: Short window keeps primary actions reachable

- **WHEN** the main window is resized to a short height at higher interface scale
- **THEN** dialogs stay within the working area and bottom actions remain reachable

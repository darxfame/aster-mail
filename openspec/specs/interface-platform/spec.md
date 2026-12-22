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

Application-owned UI strings SHALL live in the shared dictionary with a Russian source key and English translation, SHALL switch between Russian and English without network requests, and mailbox content, contact names, user folder names, protocol identifiers and module-supplied command titles SHALL NOT be translated. The interface language SHALL be persisted through the same notification/settings preference record that is restored on connect.

#### Scenario: Language switch changes only UI strings

- **WHEN** the user switches the interface language
- **THEN** labels, dates, notifications and widget text change language while subjects, sender names and folder names stay as returned by Exchange

#### Scenario: Language choice persists through the settings source

- **WHEN** the user switches the interface language and reconnects the account
- **THEN** the saved preference stores the same language and the restored interface language matches it

#### Scenario: Module command title is shown verbatim

- **WHEN** a module registers a command with a title and the UI renders its button
- **THEN** the title is shown as supplied by the module and not replaced with a dictionary entry

### Requirement: Light and dark themes with palette support

The client SHALL support light and dark themes, 80–200% interface scale and custom appearance palettes from enabled theme modules, SHALL fall back to the standard palette when a selected palette's module is unavailable, and SHALL keep text contrast accessible.

#### Scenario: Selected palette module disabled

- **WHEN** the module providing the selected palette is disabled or removed
- **THEN** the host reverts to the standard palette for that mode and notifies open windows

#### Scenario: Audited component pairs meet AA contrast in both themes

- **WHEN** the demo is rendered in light and in dark theme
- **THEN** the compose demo notice, availability free/busy/summary, invitation tag, selected mini-calendar day, event-card text, version label, danger button, demo banner and status-bar text each have a text/background contrast ratio of at least 4.5:1

#### Scenario: Semantic contrast tokens are theme-scoped

- **WHEN** the theme switches between light and dark
- **THEN** semantic text tokens (muted-strong, success, warning, danger, tag, notice, version) resolve to theme-appropriate values and custom palettes override only the SDK tokens without breaking their contrast

### Requirement: Safe demo mode with fictional data

The browser preview and in-app demo SHALL use fictional data only, SHALL NOT connect to Exchange or require an account, and real Exchange connections SHALL be available only in the desktop app.

#### Scenario: Demo never talks to Exchange

- **WHEN** the user opens the demo in the preview or in the app
- **THEN** all mail, calendar, contacts and modules shown are fictional and no Exchange request is made

### Requirement: Window security for main, widget and compose windows

Main, widget, compose and preview windows SHALL use `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`, SHALL deny new windows and navigation, and SHALL expose only the narrowly scoped preload bridge. The packaged application menu SHALL omit the reload and developer-tools view menu.

#### Scenario: Window open and navigation are denied

- **WHEN** any page tries to open a new window or navigate the main frame
- **THEN** the attempt is blocked and external links are handled through the validated open-link path

#### Scenario: Untrusted IPC is rejected

- **WHEN** an IPC message arrives on the main channel from a frame other than the main frame of the expected sender window
- **THEN** the request is rejected

#### Scenario: Packaged menu omits reload and developer tools

- **WHEN** the application menu is built in a packaged build
- **THEN** it contains no `viewMenu` items such as Reload, Force Reload or Toggle Developer Tools, while an unpacked source launch keeps them

### Requirement: Platform window integration

Windows SHALL use native window controls in the shared toolbar with the shared theme-aware title bar overlay; macOS SHALL use the standard system frame while keeping the shared toolbar layout and responsive behavior at 80–200% scale.

#### Scenario: Windows title bar follows theme

- **WHEN** the theme changes on Windows
- **THEN** the title bar overlay colors update to match the theme

#### Scenario: Short window keeps primary actions reachable

- **WHEN** the main window is resized to a short height at higher interface scale
- **THEN** dialogs stay within the working area and bottom actions remain reachable

### Requirement: Dynamic UI attributes are escaped or validated

Renderer code SHALL escape dynamic text and numeric attribute values inserted into HTML templates, or validate that those values are finite numbers before interpolation.

#### Scenario: Module view height is numeric

- **WHEN** a module reports a non-numeric or missing height for its embedded view
- **THEN** the host does not interpolate the raw value into the style attribute

#### Scenario: Update progress and unread count are safe

- **WHEN** update progress or a folder unread count is rendered
- **THEN** only a finite number or an escaped value is placed in the attribute

### Requirement: DST-aware clock labels

Calendar and widget day grids SHALL build hour labels from local wall-clock dates so that hours skipped or repeated by a daylight-saving transition are labeled correctly.

#### Scenario: Spring-forward day skips an hour

- **WHEN** the day grid renders a day where clocks move forward by one hour
- **THEN** the skipped hour is not labeled as a normal distinct hour and the labels follow the local wall-clock time

#### Scenario: Fall-back day repeats an hour

- **WHEN** the day grid renders a day where clocks move back by one hour
- **THEN** the repeated hour is labeled consistently with the local wall-clock time

### Requirement: Minimum readable type scale in service UI

Service text and metadata in the main window SHALL be at least 11 px, readable metadata such as previews, sender addresses and contact addresses SHALL be at least 12 px, and 8–9 px text SHALL be limited to decorative headings that do not carry sole information.

#### Scenario: Service text respects the minimum size

- **WHEN** the inbox list, calendar, contacts, reader and status bar render in the demo
- **THEN** no informative text is below 11 px and metadata previews/addresses are at least 12 px

#### Scenario: No horizontal overflow at extreme scale

- **WHEN** the interface scale is 80% or 200% at 1280×800 and the window is 480×760
- **THEN** mail list, reader, calendar, contacts, compose and settings have no horizontal overflow

### Requirement: Minimum target size for interactive controls

Each interactive control SHALL provide an effective target of at least 24×24 px, achieved with padding or a transparent hit area without changing the visual density, checkboxes in settings SHALL be at least 20×20 px or use a full clickable label row, and resize handles SHALL keep a 6–8 px visual strip with a 12 px grab zone.

#### Scenario: Small controls expose a 24 px target

- **WHEN** the inbox, calendar, contacts, compose or settings view is rendered
- **THEN** folder and mini-calendar arrows, day-overview actions, search submit, open-calendar link, version button, demo-banner connect button, account button, compose summaries/selects and attachment picker have an effective target of at least 24×24 px

#### Scenario: Sidebar and mail-list resize handles have a grab zone

- **WHEN** the user presses the pointer near the edge of the sidebar or mail list
- **THEN** the separator becomes draggable within a 12 px grab zone while the visible strip remains 6–8 px

#### Scenario: Settings checkboxes are reachable

- **WHEN** a settings checkbox row is displayed
- **THEN** the checkbox control is at least 20×20 px or the whole label row toggles it

### Requirement: Compact dialogs with reachable primary actions

The compose dialog SHALL default to at most 680 px height and 860 px width with tighter field chrome, the settings dialog SHALL stay tall (at most 760 px, viewport-limited), and in both dialogs the primary actions SHALL remain visible and reachable in short windows, narrow widths and 80–200% interface scale.

#### Scenario: Compose dialog opens compact by default

- **WHEN** the user opens a new message in a 1280×800 window
- **THEN** the compose dialog height is at most 680 px and width at most 860 px, the fields scroll independently and the send footer stays visible

#### Scenario: Short window keeps primary actions reachable

- **WHEN** the main window is resized to 640 px height or the interface scale is 200%
- **THEN** both dialogs stay within the working area and the send, save and settings footer actions remain visible

#### Scenario: Settings dialog keeps its height and navigation fallback

- **WHEN** settings is opened at 900 px width and at 480 px width
- **THEN** at 900 px it fits the viewport with a vertical section navigation and reachable footer actions, and at 480 px the section picker is visible, the dialog fits the viewport and the footer actions remain reachable

### Requirement: Settings search, wide-window section navigation and new-setting markers

Settings SHALL provide a search field that filters sections and settings across tabs, opens the first matching panel, highlights matches and supports clearing with Escape; on wide dialogs sections SHALL be reachable from a vertical navigation column; recently added settings SHALL be marked as new until the user views the marked section, and the seen state SHALL persist when the first-open dialog closes.

#### Scenario: Search finds a setting across tabs

- **WHEN** the user types a query that matches a setting in another section
- **THEN** the matching section is selected, matching controls are highlighted and a live status announces the result count

#### Scenario: Search finds nothing

- **WHEN** the query matches no setting
- **THEN** the dialog shows «Ничего не найдено» and leaves the current section usable

#### Scenario: Wide settings uses a vertical section navigation

- **WHEN** the settings dialog is opened on a wide window
- **THEN** sections are listed in a vertical column next to the scrolling panel and selecting one keeps the existing tab semantics

#### Scenario: New settings are marked until seen

- **WHEN** a settings dialog is opened for the first time after the audit update
- **THEN** recently added sections and controls show a «Новое» marker and a «Что нового» note in «Общие»

#### Scenario: Markers clear when the section is viewed

- **WHEN** the user selects a marked section, scrolls its panel or picks it in the section picker
- **THEN** its «Новое» markers are removed immediately without closing settings, and closing the first-open dialog persists the seen marker so reopening shows no markers

#### Scenario: Markers stay cleared after reopening

- **WHEN** the seen marker is already saved and settings is reopened
- **THEN** no «Новое» markers or «Что нового» note are rendered

### Requirement: Sidebar edge control exposes honest semantics

The sidebar edge control SHALL act as a collapse/expand toggle button that exposes `aria-expanded`, keeps pointer drag-to-collapse and keyboard keys, and SHALL NOT claim adjustable separator semantics it does not implement.

#### Scenario: Screen reader hears a toggle button

- **WHEN** the sidebar is expanded and the user focuses the sidebar edge control
- **THEN** it has role button, `aria-controls="sidebar"`, `aria-expanded="true"` and a label describing collapsing

#### Scenario: Pointer and keyboard toggle work

- **WHEN** the user drags the edge past the threshold, clicks it, or presses ArrowLeft/Home/ArrowRight/End
- **THEN** the sidebar collapses or expands accordingly and `aria-expanded` follows the state

### Requirement: Readable status bar and version control

The status bar SHALL show its text and version/update control at 11 px or larger with at least 4.5:1 contrast, SHALL display the «aster mail» brand label next to the version control, and the version/update button SHALL provide a 24×24 px target while remaining the entry point to updates.

#### Scenario: Status bar is readable in both themes

- **WHEN** the status bar is rendered in light and dark theme
- **THEN** its status text, draft-recovery button, «aster mail» brand label and version control meet 4.5:1 and the version button is at least 24×24 px

#### Scenario: Brand label stays visible

- **WHEN** the main window renders the status bar with or without a draft-recovery button
- **THEN** the «aster mail» label is visible between the draft-recovery button and the version control and does not wrap or collide with them

### Requirement: Demo and preview load without a spurious error banner

The browser preview and in-app demo SHALL load their scripts without 404 responses and SHALL NOT show the generic application-error banner for a single failed resource during demo boot; real Exchange and API failures SHALL still be reported.

#### Scenario: Preview welcome screen has no error banner

- **WHEN** the preview server serves the demo and the welcome screen opens
- **THEN** every script referenced by `src/index.html` responds 200 and the error banner stays hidden

#### Scenario: Single resource failure does not mask demo boot

- **WHEN** one resource fails to load while the demo is starting
- **THEN** the generic error banner is not shown for that resource failure, while an API failure in a connected account still reports its error

### Requirement: Settings dialog layout stays stable while scrolling

The settings dialog SHALL render on an opaque surface without a blurred backdrop, SHALL keep the dialog bounds, header, section navigation and footer fixed while its settings panel scrolls, and SHALL confine scrolling to the panel so the dialog never appears to close or flicker during scrolling.

#### Scenario: Scrolling settings does not repaint the backdrop

- **WHEN** the user scrolls any settings panel in a window with reduced-transparency effects available
- **THEN** the dialog background is opaque, the backdrop has no blur filter and the dialog bounds do not move or flicker

#### Scenario: Long MCP section scrolls inside the panel

- **WHEN** the MCP section is scrolled to its end
- **THEN** the dialog stays open, the navigation column and footer stay in place and only the panel content moves

### Requirement: Wide settings dialog with persistent section navigation

The settings dialog SHALL be at most 1000 px wide and 760 px high within the viewport, SHALL show a 220 px vertical section navigation column on wide dialog containers, and SHALL keep the section picker as the fallback on narrow or short containers.

#### Scenario: Wide window uses the wider dialog and column navigation

- **WHEN** settings opens in a 1280×800 window
- **THEN** the dialog is at most 1000 px wide and 760 px high, sections are listed in a 220 px left column and the panel scrolls independently

#### Scenario: Narrow container falls back to the picker

- **WHEN** the dialog container is narrower than the wide breakpoint or shorter than 421 px
- **THEN** the section picker replaces the navigation column and the footer actions remain reachable

### Requirement: Auto-replies rich-text editor reserves an editing area

The auto-replies rich-text editor SHALL provide a contenteditable editing area at least 180 px high and SHALL keep its formatting toolbar and editor within the dialog width without horizontal overflow.

#### Scenario: Auto-replies editor has room to type

- **WHEN** the auto-replies section is opened at 1280 px and at 640 px window width
- **THEN** the editor contenteditable area is at least 180 px high, its toolbar is visible and the section has no horizontal overflow

### Requirement: Sidebar scrollbar stays hidden until interaction

The left sidebar scroll pane SHALL hide its scrollbar thumb while idle, SHALL show it only on keyboard focus or active scrolling, SHALL NOT keep it visible because the pointer rests over the sidebar, and SHALL fade it out after scrolling stops; scrolling content SHALL keep a gutter between the thumb and folder counts.

#### Scenario: Scrollbar fades after scrolling stops

- **WHEN** the user scrolls the sidebar with the wheel and the pointer stays over the sidebar
- **THEN** the thumb is visible during the scroll and transparent again within about a second after the last scroll event

#### Scenario: Idle sidebar shows no thumb

- **WHEN** the sidebar is not keyboard-focused and not scrolling, even with the pointer over it or after clicking a folder
- **THEN** no scrollbar thumb is drawn and folder counts keep a gutter from the scrollbar edge

### Requirement: MCP settings section layout

The MCP settings section SHALL present connection status in an overview card with the enable toggle, SHALL organize setup steps as numbered cards with expandable details, SHALL group tool permissions in a responsive grid with per-mode styling, and SHALL keep code snippets in scrollable monospace blocks without horizontal page overflow.

#### Scenario: MCP overview shows connection state

- **WHEN** the MCP section is opened with MCP disabled and then enabled
- **THEN** the overview card shows the off state with the enable action first, and after enabling shows the on state with the numbered setup cards

#### Scenario: Narrow window keeps MCP readable

- **WHEN** the MCP section renders at 640 px window width
- **THEN** the permissions grid collapses to one column, code blocks scroll horizontally inside themselves and the dialog has no horizontal overflow

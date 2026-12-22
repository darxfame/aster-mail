## MODIFIED Requirements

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

## ADDED Requirements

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

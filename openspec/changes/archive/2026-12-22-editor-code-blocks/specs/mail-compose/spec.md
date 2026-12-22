## ADDED Requirements

### Requirement: Code block and collapsible code block editing

The compose editor SHALL show visible toolbar buttons for a code block and a collapsible code block, SHALL insert allowlisted `pre`/`code` content or a `details`/`summary` wrapper around it, SHALL turn selected text into escaped code, and SHALL serialize collapsible blocks without `open` so recipients see them collapsed by default.

#### Scenario: Selected text becomes a code block

- **WHEN** the user selects text and clicks «Блок кода»
- **THEN** the selected text becomes escaped plain text inside a `pre`/`code` block and the caret is placed at the end of the code

#### Scenario: Empty code block receives a typing position

- **WHEN** the user clicks «Блок кода» with a collapsed caret
- **THEN** an empty `pre`/`code` block is inserted and the caret is inside the code element

#### Scenario: Collapsible code block opens for editing

- **WHEN** the user clicks «Сворачиваемый блок кода»
- **THEN** a `details` element with an editable localized placeholder summary and a `pre`/`code` block is inserted open in the editor and the summary placeholder is selected for renaming

#### Scenario: Outgoing collapsible block is closed and allowlisted

- **WHEN** the editor serializes a message or draft containing a collapsible code block
- **THEN** the outgoing HTML contains allowlisted `details`, `summary`, `pre` and `code` without the `open` attribute, and scripts, event handlers and unsafe links remain removed

#### Scenario: Plain-text code block keeps its spacing

- **WHEN** a plain-text editor contains an inserted code block with indentation, tabs or line breaks and the message is read for sending
- **THEN** the code block keeps its line breaks, tabs and repeated spaces in outgoing HTML

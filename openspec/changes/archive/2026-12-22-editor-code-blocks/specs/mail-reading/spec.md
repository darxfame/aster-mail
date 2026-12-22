## ADDED Requirements

### Requirement: Code blocks and collapsible sections in messages

The reader SHALL render sanitized `pre`, `code`, `details` and `summary` elements inside the script-free message frame, SHALL wrap code blocks within the message width while preserving whitespace, SHALL preserve an author-provided `open` attribute on `details`, and SHALL NOT permit scripts, event handlers or navigation from these elements.

#### Scenario: Closed collapsible section shows its summary

- **WHEN** a message contains a `details` element without `open` holding a `summary` and a `pre`/`code` block
- **THEN** the reader shows the summary, keeps the code hidden until the user activates the summary, and performs the toggle without scripts

#### Scenario: Author-open collapsible section starts expanded

- **WHEN** a message contains a `details` element with the `open` attribute
- **THEN** the reader shows the summary and code content initially expanded

#### Scenario: Unsafe markup inside a collapsible section is stripped

- **WHEN** a message contains `details` or `summary` markup with a script, event handler attribute or unsafe link
- **THEN** the script, event handler and unsafe link are removed while the disclosure and code markup survive

#### Scenario: Long code lines stay within the frame

- **WHEN** a code block contains lines longer than a narrow reader width
- **THEN** the lines wrap inside the code block and the reader frame has no horizontal overflow

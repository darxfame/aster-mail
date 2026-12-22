## ADDED Requirements

### Requirement: Collapsed attachment disclosure in the reader

The reader SHALL show a message's attachments inside a disclosure that is collapsed by default for any number of files, with a summary showing the localized attachment label and count, and SHALL reveal all attachments as compact rows with preview and Save As actions when expanded.

#### Scenario: Attachments start collapsed

- **WHEN** the reader opens a message with one or more attachments
- **THEN** the attachment rows are hidden, the disclosure is closed, and the summary shows the attachment count without taking the space of the attachment list

#### Scenario: Expanding shows all attachments

- **WHEN** the user opens the attachment disclosure
- **THEN** every attachment appears once as a compact row with its file extension, preview control and Save As control

#### Scenario: Preview works from the expanded disclosure

- **WHEN** the user activates an attachment preview after expanding the disclosure
- **THEN** the existing preview panel opens for that attachment and the reader returns to its previous position and scroll state when the preview closes

### Requirement: Compact reader header for recipients and attachments

The reader SHALL keep the sender and recipient name and address on one line with a small gap whenever the name fits the available width, SHALL wrap them only when the name is long or the reader is narrow, and SHALL keep the recipient block, recipient rows and the attachment section compact, placing the collapsed attachment summary directly below the «Кому / Копия» line.

#### Scenario: Short names stay beside their addresses

- **WHEN** the reader shows a sender or recipient whose name is short enough to fit on the same line as its address
- **THEN** the name and address share one baseline separated by a small gap, and the sender avatar, name, address and date fit in one compact row in a wide reader

#### Scenario: Long names wrap without horizontal overflow

- **WHEN** a sender or recipient name is too long for the remaining width, or the reader pane is narrow
- **THEN** the address moves to the next line inside the reader content, the row grows vertically, and no horizontal scrolling or overflow appears

#### Scenario: Collapsed attachments sit next to the recipient line

- **WHEN** the reader shows a message with recipient groups and attachments and the recipient groups are collapsed
- **THEN** the attachment summary sits directly below the «Кому / Копия» summary line with a small vertical gap, and each expanded recipient row stays a single compact row with the name and address on one line when they fit

#### Scenario: Expanded blocks stay compact

- **WHEN** the user expands a recipient group or the attachment disclosure
- **THEN** the expanded rows use compact heights with a small gap between the recipient block and the attachment section, and the message body still starts below the attachments summary

## MODIFIED Requirements

### Requirement: Move, archive and trash

The client SHALL move messages to a chosen user folder, archive or Deleted Items using `MoveItem`, and SHALL NOT permanently delete messages. The main-process IPC boundary SHALL validate the target folder identifier and item reference before forwarding the request.

#### Scenario: Move to user folder

- **WHEN** the user drags or sends a message to a user folder
- **THEN** the client issues `MoveItem` to that folder id and refreshes the affected folder counts

#### Scenario: No permanent deletion

- **WHEN** any message deletion action is requested
- **THEN** the message is moved to Deleted Items rather than permanently deleted

#### Scenario: Invalid move target is rejected at IPC

- **WHEN** a move request reaches the main process without a string item reference or with a missing or non-string target folder identifier
- **THEN** the request is rejected before any Exchange request is made

### Requirement: Folder operations with system folder protection

The client SHALL support creating, renaming and moving user folders to Deleted Items, marking all items in a folder read with read receipts suppressed, and emptying only the system Trash with soft delete and subfolder deletion, SHALL protect system folders by identity, and SHALL check the expected folder version before renaming or trashing. A failed folder write SHALL keep the underlying transport `connectionError`, `code` and HTTP `status` so connection health reflects the real cause.

#### Scenario: System folder cannot be renamed or trashed

- **WHEN** the target folder is a known or confirmed system folder
- **THEN** rename and move-to-trash are rejected locally

#### Scenario: Unknown system folder identity blocks risky changes

- **WHEN** the folder list could not confirm system folder identities
- **THEN** renaming or trashing a folder is rejected with a refresh hint

#### Scenario: Mark all read suppresses receipts

- **WHEN** the user marks a whole folder read
- **THEN** the request suppresses read receipts

#### Scenario: Empty trash does not permanently delete

- **WHEN** the user empties the system Trash
- **THEN** the client requests a soft delete that includes subfolders and refuses for any folder other than Trash

#### Scenario: Folder changed on the server

- **WHEN** the folder version differs from the expected version before rename or trash
- **THEN** the operation is rejected and asks the user to refresh the folder list

#### Scenario: Folder write transport failure keeps its cause

- **WHEN** a folder rename, move or empty request fails because the connection dropped or the server returned a status
- **THEN** the reported error keeps `connectionError`, `code` and `status`, the operation is not repeated, and the account-scoped connection indicator reflects the failure

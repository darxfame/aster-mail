# Mail Actions

## Purpose

Defines message state changes, moves, batch processing and folder operations that write to Exchange, including how uncertain results are reported without replaying mutations.

## Requirements

### Requirement: Single message state changes

The client SHALL support marking messages read or unread, toggling flag and setting importance through `UpdateItem`, SHALL request a fresh version (`ChangeKey`) where the operation needs one, and SHALL NOT retry a failed mutation.

#### Scenario: Read state and flag update

- **WHEN** the user marks a message read, unread, flagged or important
- **THEN** the client sends one `UpdateItem` with the current item version and updates the item's version from the response

#### Scenario: Failure is not retried

- **WHEN** `UpdateItem` fails or its response is uncertain
- **THEN** the client reports the error and performs no second write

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

### Requirement: Batch processing up to 100 messages

The client SHALL process read, unread, archive, trash and move actions for 1–100 distinct loaded messages sequentially, SHALL stop at the first unconfirmed result, and SHALL report done, uncertain and skipped items separately without retry, read receipts or permanent deletion.

#### Scenario: Stop after uncertain first failure

- **WHEN** the second message in a batch fails or returns an uncertain result
- **THEN** the remaining messages are reported as skipped, the failed item as uncertain with a hint to check OWA, and no item is retried

#### Scenario: Selection does not mark messages read

- **WHEN** the user selects messages in the list
- **THEN** selection alone changes no message state and the selection is cleared on scope or account change

#### Scenario: More than 100 messages are rejected

- **WHEN** a batch request contains more than 100 messages or duplicate ids
- **THEN** the request is rejected before any Exchange call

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

### Requirement: Rules for user-initiated folder creation from a message

The client SHALL create a mail rule for future incoming messages from an exact sender when the user chooses the rule action on a message, using the rule creation contract described in mail-workflows.

#### Scenario: Rule action targets the sender address

- **WHEN** the user chooses to create a rule for the selected message's sender
- **THEN** the rule prompt is prefilled with that sender's exact email address

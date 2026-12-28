## ADDED Requirements

### Requirement: Module reminder email drafts

A module with the `mail.draft` permission SHALL be able to call `mail.composeDraft` with exactly `to`, `subject` and `text` to open the standard new-message compose dialog prefilled with one email recipient, a subject and a plain-text body. The host SHALL reject invalid input, a retired account session or a missing main window, and SHALL never send or save the message; only the user SHALL submit it.

#### Scenario: Module without the permission cannot open a draft

- **WHEN** a module lacking the `mail.draft` permission calls `mail.composeDraft`
- **THEN** the host rejects the call with `permission-denied` and opens no compose dialog

#### Scenario: Invalid draft input is rejected

- **WHEN** a module calls `mail.composeDraft` with missing or extra fields, a malformed or multiple-recipient address, an empty or multi-line subject, a subject over 500 characters, an empty text, text over 8000 characters or control characters
- **THEN** the host rejects the call and opens no compose dialog

#### Scenario: Prefilled draft opens for the user to send

- **WHEN** a module with the `mail.draft` permission calls `mail.composeDraft` with a valid recipient, subject and text while its account session is active and the main window is open
- **THEN** the standard new-message compose dialog opens prefilled with that recipient, subject and text, and nothing is sent or saved until the user submits it

#### Scenario: Busy editor or closed interface blocks the draft

- **WHEN** another dialog is busy, the user declines to discard unsaved changes, the account session is retired or the main window is missing or destroyed
- **THEN** no compose dialog opens and no message is sent

## MODIFIED Requirements

### Requirement: Provider code stays in the modules repository

Service integrations, provider-specific authentication and protocols SHALL live in the separate `aster-mail-modules` repository, never in this repository; the host SDK SHALL stay generic and new SDK capabilities are trust-boundary changes. Generic host features added to the SDK (`day.views`, `notifications.show`, `network.basic-auth`, `network.origin-grants-any`, `mail.draft`) SHALL be listed in the catalog host feature list.

#### Scenario: New SDK capability is a trust-boundary change

- **WHEN** a change adds a new SDK capability or permission
- **THEN** it is reviewed and tested on both denied and authorized paths, including the sandbox, before release

#### Scenario: The sandbox demo fixture is never auto-enabled

- **WHEN** the application starts in production
- **THEN** the synthetic `examples/modules/sandbox-demo` package is not installed or enabled automatically

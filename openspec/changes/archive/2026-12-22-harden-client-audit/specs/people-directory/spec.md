## MODIFIED Requirements

### Requirement: Personal contact creation

The client SHALL create personal contacts from the contact card using Exchange `CreateItem`, SHALL NOT replay the creation after an uncertain result, and SHALL report the result so the user can check the contact list instead of retrying. The main-process IPC boundary SHALL validate contact fields before requesting Exchange, and a failed creation SHALL preserve the underlying transport `connectionError`, `code` and HTTP `status`.

#### Scenario: Uncertain contact creation is not retried

- **WHEN** the `CreateItem` response for a contact is lost or uncertain
- **THEN** the client reports the unknown result and performs no automatic retry

#### Scenario: Malformed contact fields are rejected at IPC

- **WHEN** a contact creation request omits required string fields or supplies non-string values
- **THEN** the request is rejected before any Exchange request is made

#### Scenario: Contact write failure keeps transport metadata

- **WHEN** creating a personal contact fails because the connection dropped or the server returned a status
- **THEN** the reported error keeps `connectionError`, `code` and `status` and the creation is not repeated

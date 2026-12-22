## ADDED Requirements

### Requirement: Local profile tools return bounded personal data

MCP tools that read or write the local signature, colleagues and reminders SHALL validate their inputs with bounded schemas and SHALL treat colleague tags as optional bounded strings (at most 12 tags of at most 80 characters each), rejecting unknown fields, control characters and over-limit lists before touching the account profile.

#### Scenario: Colleague tags round-trip through the local profile

- **WHEN** an agent calls `set_colleagues` with people carrying optional tags and then `get_colleagues`
- **THEN** the tags are returned with each colleague and the profile is saved through the guarded account-local path

#### Scenario: Invalid tags are rejected

- **WHEN** a colleague update supplies 13 tags, an unknown field or a tag containing a control character
- **THEN** the call is rejected with a validation error and the stored colleague list is unchanged

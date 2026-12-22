# MCP Agent Access

## Purpose

Defines the local stdio MCP server that exposes the current Exchange session to a trusted agent on the same computer, including access classes and modes, per-call confirmation, rate limiting, auditing and the account-session binding.

## Requirements

### Requirement: Opt-in local stdio server using the current Exchange session

MCP SHALL be disabled by default, SHALL be enabled explicitly in settings, SHALL run as a local stdio server for a harness on the same computer, and SHALL use the current Exchange session of the running app without giving the agent the Exchange password. Settings and module browsing SHALL work before Exchange login, but tools requiring Exchange SHALL fail until an account is connected.

#### Scenario: MCP disabled by default

- **WHEN** the user has not enabled MCP
- **THEN** no MCP server accepts requests and access remains off

#### Scenario: No connected account

- **WHEN** the agent calls `get_account` with no Exchange connection
- **THEN** the tool reports `connected: false` and other account tools fail until login

#### Scenario: Source-launch flag is ignored in a packaged build

- **WHEN** a packaged build starts with `--mcp` on the command line and MCP was not enabled in settings
- **THEN** no MCP server is started and the stored enablement preference stays unchanged

#### Scenario: Manual enablement persists across launches

- **WHEN** the user enables MCP in settings and restarts the app without the flag
- **THEN** MCP starts again from the saved preference

### Requirement: Access classes and deny/confirm/allow modes

Tools SHALL be grouped into access classes (connection, mail read, mail write, send, calendar read, calendar write, rules, client) each with modes `deny`, `confirm` or `allow`; the defaults SHALL allow connection, mail read and calendar read and deny other classes. A call requiring several classes SHALL satisfy all of its required permissions.

#### Scenario: Denied class blocks the tool

- **WHEN** a tool belongs to a class whose mode is `deny`
- **THEN** the call is rejected without contacting Exchange

#### Scenario: Composite tool needs every class

- **WHEN** a tool requires more than one class and any class is denied
- **THEN** the call is rejected

#### Scenario: Confirmation asked in the app

- **WHEN** a class is in `confirm` mode
- **THEN** the app asks for consent in its own dialog and proceeds only on approval; a rejection returns a cancelled error

### Requirement: Account session binding

Each tool call SHALL carry the current `sessionId` obtained from `get_account`; after an account switch older sessions SHALL be rejected, and MCP SHALL retire permissions and active calls on logout or account change.

#### Scenario: Stale session id after account switch

- **WHEN** an agent reuses a `sessionId` from a previous account
- **THEN** the call is rejected and the agent is told to call `get_account` again

### Requirement: Rate limit and audit log

The server SHALL enforce a global limit of 180 tool calls per rolling minute including denials and cancellations, SHALL keep an in-memory audit log of up to 500 events over 24 hours, and SHALL NOT log message bodies, subjects or attachments; recipients SHALL be stripped from the log on account change or logout.

#### Scenario: Rate limit exceeded

- **WHEN** more than 180 calls occur in one rolling minute
- **THEN** further calls fail with a rate-limit error

#### Scenario: Account change strips recipients

- **WHEN** the account is retired or changed
- **THEN** recipients recorded in the audit log are removed and old entries remain without addresses

### Requirement: Mail send and calendar writes are controlled by the harness and classes

Mail sends and calendar operations exposed over MCP SHALL have no additional Aster confirmation beyond the configured class mode, SHALL NOT retry writes after an uncertain result, and SHALL require explicit `expectedChangeKey` for meeting updates and `scope` (single or series).

#### Scenario: Uncertain MCP write

- **WHEN** an MCP send or calendar write fails ambiguously
- **THEN** the tool returns an uncertain-result error without retrying and the agent must inspect Exchange before another attempt

#### Scenario: Meeting update version check

- **WHEN** `update_meeting` supplies an `expectedChangeKey` that differs from the server version
- **THEN** the update is rejected

### Requirement: Attachments transferred without arbitrary local paths

Agents SHALL provide attachment bytes either by asking the user to select files or by uploading base64 chunks up to 1 MiB each into account-owned memory (up to 20 MiB total, 100 handles, 30-minute lifetime), SHALL NOT supply arbitrary local filesystem paths, and handles SHALL be cleared on account change, MCP disable or logout. Attachment reads and actions SHALL verify the source item and account.

#### Scenario: Upload offset mismatch

- **WHEN** a chunk arrives with an offset different from the decoded byte length so far, or total memory would exceed 20 MiB
- **THEN** the upload is rejected

#### Scenario: Handle belongs to another account

- **WHEN** an attachment handle is used by a different account or after expiry
- **THEN** the call is rejected

#### Scenario: Opening an attachment requires confirmation

- **WHEN** `attachment_action` requests opening a file in the system application
- **THEN** the app asks for confirmation and uses the bounded temporary-copy path with active types blocked

### Requirement: Developer source-launch flag does not bypass opt-in

The `--mcp` command-line flag SHALL enable MCP only when the app is unpacked (source launch), SHALL have no effect in a packaged build, and SHALL NOT persist the manual enablement preference.

#### Scenario: Packaged build ignores the flag

- **WHEN** a packaged build starts with `--mcp` and MCP was not enabled in settings
- **THEN** no MCP server is started and the stored preference stays disabled

#### Scenario: Unpacked launch does not persist

- **WHEN** the app is started from source with `--mcp` and the user has not enabled MCP in settings
- **THEN** the server runs for that launch only and the stored preference remains disabled

### Requirement: Local profile tools return bounded personal data

MCP tools that read or write the local signature, colleagues and reminders SHALL validate their inputs with bounded schemas and SHALL treat colleague tags as optional bounded strings (at most 12 tags of at most 80 characters each), rejecting unknown fields, control characters and over-limit lists before touching the account profile.

#### Scenario: Colleague tags round-trip through the local profile

- **WHEN** an agent calls `set_colleagues` with people carrying optional tags and then `get_colleagues`
- **THEN** the tags are returned with each colleague and the profile is saved through the guarded account-local path

#### Scenario: Invalid tags are rejected

- **WHEN** a colleague update supplies 13 tags, an unknown field or a tag containing a control character
- **THEN** the call is rejected with a validation error and the stored colleague list is unchanged

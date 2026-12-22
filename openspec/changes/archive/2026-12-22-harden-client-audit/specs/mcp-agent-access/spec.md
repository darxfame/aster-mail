## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Developer source-launch flag does not bypass opt-in

The `--mcp` command-line flag SHALL enable MCP only when the app is unpacked (source launch), SHALL have no effect in a packaged build, and SHALL NOT persist the manual enablement preference.

#### Scenario: Packaged build ignores the flag

- **WHEN** a packaged build starts with `--mcp` and MCP was not enabled in settings
- **THEN** no MCP server is started and the stored preference stays disabled

#### Scenario: Unpacked launch does not persist

- **WHEN** the app is started from source with `--mcp` and the user has not enabled MCP in settings
- **THEN** the server runs for that launch only and the stored preference remains disabled

# Exchange Connection

## Purpose

Defines how Aster Mail connects to Exchange over HTTPS OWA/EWS, authenticates on the same origin, maintains account-scoped sessions, and recovers connection health without replaying mutations.

## Requirements

### Requirement: HTTPS-only server addresses and same-origin traffic

The client SHALL accept only HTTPS OWA server addresses (normalized to the origin, without embedded credentials, query, fragment or a path other than `/owa/`), SHALL reject any request to an origin other than the connected server, and SHALL NOT expose or accept an option that permits plain HTTP.

#### Scenario: Invalid server address is rejected

- **WHEN** the user enters an `http://` address, address with credentials, query or fragment, or a path other than `/owa/`
- **THEN** the client rejects the address with a validation error and performs no connection attempt

#### Scenario: Plain HTTP cannot be requested through an option

- **WHEN** renderer validation or the OWA client receives a server address that was previously accompanied by an `allowHttp` option or field
- **THEN** the option is ignored or absent and the address still must be `https://`

#### Scenario: Login form pointing to another origin

- **WHEN** the OWA login page contains a form action on a different origin or over HTTP
- **THEN** authentication fails locally and the username and password are not sent

#### Scenario: Request to a foreign origin is blocked

- **WHEN** any code path tries to fetch a URL outside the connected server origin through the account transport
- **THEN** the transport rejects the request before sending it

### Requirement: Same-origin form and NTLM authentication

The client SHALL authenticate through the OWA form login on the same origin (preserving hidden fields and URL-encoding credentials) or same-server NTLM challenge, and SHALL use the canary returned by the server for subsequent OWA requests.

#### Scenario: Form login obtains a canary

- **WHEN** the server returns the OWA login document and accepts the submitted credentials
- **THEN** the client stores the returned canary and uses it as `X-OWA-CANARY` on later service calls

#### Scenario: Rejected credentials stop automatic login

- **WHEN** the server answers the form POST or the initial page with HTTP 401 or 440
- **THEN** the client marks the session `auth-required` and does not submit the rejected credentials again

### Requirement: Read retry on expired session, never for mutations

Expired OWA sessions (HTTP 401, 440 or 449) SHALL trigger re-authentication and one retry for read operations only. Mutations such as `CreateItem`, `UpdateItem`, `MoveItem`, `DeleteItem`, `SendItem`, `CreateAttachment`, calendar writes and rule writes SHALL NOT be retried or replayed, and SHALL NOT follow HTTP redirects; a redirect status on a mutation SHALL be reported as a failed write.

#### Scenario: Expired session retries a read once

- **WHEN** a read request such as `FindItem` receives HTTP 440 in default OWA mode
- **THEN** the client re-authenticates and performs that read once more

#### Scenario: Mutation with an expired session is reported, not repeated

- **WHEN** a message change, move or send receives HTTP 440 or loses its response after transmission
- **THEN** the client returns an error stating the result may be unknown and that the operation was not repeated

#### Scenario: EWS mutation does not follow redirects

- **WHEN** an EWS compatibility-mode write (`CreateItem`, `CreateAttachment`, `SendItem`, `UpdateItem`, `MoveItem`, `DeleteItem`, `UpdateInboxRules`, `MarkAllItemsAsRead`, `CreateFolder`, `UpdateFolder`, `MoveFolder`, `EmptyFolder`, `RespondToCalendarEvent` or `SetUserOofSettings`) receives an HTTP 3xx redirect status
- **THEN** the transport does not follow it and the client reports the write as failed with the redirect status and without a replay

#### Scenario: HTML login page instead of JSON is not an empty result

- **WHEN** an OWA service request returns an HTML page instead of JSON
- **THEN** reads retry once after re-authentication and, if it persists, fail with an unsupported-response error rather than an empty list

### Requirement: Connection health and recovery through the existing poll

The client SHALL report account-scoped connection health as `connected`, `reconnecting` or `auth-required` in the compact header indicator, SHALL retry transient failures only through the existing 15-second OWA poll, and SHALL NOT replay mutations or replace open composers for transient connection loss. A wrapped write failure SHALL preserve the underlying transport `connectionError`, `code` and HTTP `status` so connection health is reported from the real cause.

#### Scenario: Transient network failure shows reconnecting

- **WHEN** an OWA request fails with a timeout, an interrupted connection or a temporary gateway status (500, 502, 503, 504)
- **THEN** the header shows the reconnecting state, the reader and open composer remain mounted, and the next poll confirms recovery

#### Scenario: Wrapped write failure keeps connection metadata

- **WHEN** a send, draft, folder or calendar write fails because the connection dropped or the server returned a status
- **THEN** the reported error still carries `connectionError`, `code` (when present) and `status` (when present), and the account-scoped connection indicator reflects the network failure

#### Scenario: Gateway failure after login is not credential rejection

- **WHEN** the server returns HTTP 503 after a successful login
- **THEN** the session is not marked `auth-required`, credentials are not resubmitted and the next poll checks the connection

#### Scenario: Rejected authorization requires reconnecting the account

- **WHEN** the server rejects the canary or the session with 401/440/449 and re-authentication is rejected
- **THEN** the header shows `auth-required` and asks the user to reconnect the account in settings

### Requirement: Account session identity and retirement

Each connected account SHALL have a unique session id. Renderer requests, detached compose windows, module runtimes, MCP calls and system alerts SHALL carry and validate that session, and logout or account switch SHALL abort pending requests, wait for active server writes, reject new server writes while disconnecting, retire runtimes and discard stale responses.

#### Scenario: Late response after account switch is discarded

- **WHEN** a renderer request sent for the previous account resolves after another account has connected
- **THEN** the response is rejected with a session-ended error and is not shown

#### Scenario: Logout waits for active server writes

- **WHEN** the user disconnects while a send, draft, folder, rule, contact or calendar write is still in flight
- **THEN** the disconnect is refused with a message asking to wait for the operation to finish, and the account remains connected

#### Scenario: New writes are rejected while disconnecting

- **WHEN** a server write arrives after disconnect has started and before retirement finishes
- **THEN** the write is rejected without contacting Exchange and the disconnect continues

#### Scenario: Logout retires the account

- **WHEN** the user disconnects the account with no active server writes
- **THEN** pending requests are aborted, account caches and renderer corporate data are cleared, module runtimes and MCP access retire, open dirty editors require confirmation first, and a connection attempt during disconnecting is refused

#### Scenario: Superseded login cannot replace the current account

- **WHEN** a new connection attempt starts while an older attempt is still authenticating
- **THEN** the older attempt cannot publish its client, credentials or session after the newer attempt begins

### Requirement: Encrypted credential and login-hint storage

The client SHALL encrypt saved credentials, login hints and account-local data with the system-protected store (`safeStorage`, plus the bundled macOS Keychain helper in packaged macOS builds), SHALL persist the Exchange password only when the user explicitly opts in, and SHALL remove stored data on explicit logout or local reset.

#### Scenario: Password is saved only with the remember option

- **WHEN** the user connects without enabling "remember password"
- **THEN** only the encrypted login hint (server, username and connection mode) is stored and the password is not persisted

#### Scenario: Secure storage unavailable

- **WHEN** system encryption is unavailable
- **THEN** the client refuses to save credentials or local data and reports that secure storage is unavailable

#### Scenario: Logout blocks automatic restore before cleanup

- **WHEN** the user logs out and local file cleanup cannot be completed
- **THEN** the client reports that deletion cannot be guaranteed and does not restore the saved account on the next start

### Requirement: OWA default with explicit EWS compatibility mode

OWA JSON service calls SHALL be the default transport. EWS SOAP SHALL be used only when the user enabled the compatibility mode for that account (stored per server and login); a failed or unsupported OWA operation SHALL NOT silently switch the transport.

#### Scenario: OWA failure in default mode does not send EWS

- **WHEN** an operation is unsupported over OWA while EWS compatibility mode is off
- **THEN** the client reports the limitation for that operation and does not call `/EWS/Exchange.asmx`

#### Scenario: EWS mode is remembered for the same account

- **WHEN** the user enables "Use EWS for compatibility" and reconnects to the same server and login
- **THEN** subsequent operations use EWS SOAP and the setting is reused from the login hint

#### Scenario: Exchange application errors fail the operation

- **WHEN** OWA or EWS returns HTTP 200 with a nested `ResponseCode` other than `NoError`
- **THEN** the client fails the operation with that Exchange code instead of returning partial or empty data

### Requirement: UTC timezone consistency

The client SHALL send OWA request bodies with a UTC timezone context, SHALL keep OWA UTC header fields and wall-time request fields consistent, and SHALL normalize returned Exchange instants to UTC in shared date code.

#### Scenario: Calendar instants are normalized to UTC

- **WHEN** Exchange returns event times as ISO strings without a zone designator
- **THEN** the shared time helpers treat them as UTC and the UI converts them to the configured IANA timezone

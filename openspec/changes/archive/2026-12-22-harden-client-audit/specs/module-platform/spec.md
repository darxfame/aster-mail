## MODIFIED Requirements

### Requirement: Capability-declared broker access

The host SHALL expose broker RPC only for capabilities and methods declared in the manifest, SHALL enforce limits on RPC size, concurrency, rate and duration, SHALL reject stale or foreign senders, and SHALL give modules no ability to send mail or invitations or edit saved meetings. User-gesture-gated broker methods SHALL require a separate user-gesture confirmation recorded by the main-process IPC handler for the main frame, not just a truthy command or mount context.

#### Scenario: Undeclared capability call is denied

- **WHEN** a module calls a broker method whose permission it did not declare
- **THEN** the host rejects the call with a permission error

#### Scenario: Rate or concurrency limit exceeded

- **WHEN** a module exceeds 32 concurrent requests or 40 calls per second
- **THEN** the host rejects surplus calls with a `rate-limit` error

#### Scenario: Module cannot send or edit saved events

- **WHEN** a module attempts to send mail, send invitations or modify a saved meeting
- **THEN** no such capability exists in API 1 and the attempt is rejected

### Requirement: Brokered network uses an isolated session and HTTPS origins

Module network requests SHALL go through the host broker in a session separate from Exchange cookies and credentials, SHALL be limited to declared HTTPS origins and declared `x-*` headers, SHALL not follow redirects or retry, and SHALL return bounded JSON responses with safe error codes. Network origins requesting host authority SHALL require a user-gesture confirmation; declared private or loopback origins remain permitted because modules are pre-approved by the public catalog.

#### Scenario: Undeclared origin is refused

- **WHEN** a module requests an origin not listed in its manifest `networkOrigins`
- **THEN** the broker rejects the request

#### Scenario: Uncertain network result

- **WHEN** a brokered request times out or fails ambiguously
- **THEN** the module receives a `network-unknown` error and the host does not retry the request

#### Scenario: Error response hides service body

- **WHEN** a brokered request returns HTTP 4xx or 5xx
- **THEN** the module gets a safe `http-error` status code without the service response body or host stack

### Requirement: Installation, enablement and catalog lifecycle

The host SHALL install and enable a package only after an explicit user action that discloses its permissions, SHALL store installed packages under the user profile with their provenance and digest, and SHALL require re-confirmation when an update adds capabilities. Public catalog browsing SHALL work without an Exchange account; Exchange-dependent SDK operations SHALL require an active account.

#### Scenario: No code runs before consent

- **WHEN** the user selects a package for installation but has not yet confirmed
- **THEN** no module code has executed

#### Scenario: Catalog install requires explicit Connect click

- **WHEN** a module from the approved catalog is chosen
- **THEN** it is installed only by an explicit Connect action on its card and the catalog revision, commit, manifest and digest are revalidated first

#### Scenario: Module settings work before Exchange login

- **WHEN** no Exchange account is connected
- **THEN** module catalog, installation and module-owned settings still work while Exchange SDK calls fail until login

#### Scenario: Approved catalog install passes the verified digest

- **WHEN** an installation runs from an explicit Connect click on an approved catalog card
- **THEN** the module host receives the verified package digest for the install and the installed record matches that digest

## ADDED Requirements

### Requirement: User gesture gate for sensitive module actions

The host SHALL record a separate user-gesture confirmation only in the main-window main-frame IPC handler for an explicit user action, and SHALL check that flag for `network.requestOrigin`, `auth.signOut` and module sign-in; a command or mount context alone SHALL NOT satisfy the gate.

#### Scenario: Command context alone does not satisfy the gesture gate

- **WHEN** a module invokes `network.requestOrigin` or `auth.signOut` from a command, mount or `invoke` entry with a truthy context but no fresh main-frame gesture
- **THEN** the host rejects the call

#### Scenario: Main-frame gesture authorizes the gate

- **WHEN** the user triggers the module action from the main window main frame and the module then requests an optional origin or signs out
- **THEN** the gate passes for that action only, subject to the origin declaration and optional-origin confirmation checks

#### Scenario: View command cannot bypass the gesture gate

- **WHEN** a module view tries to call a gesture-gated broker method without a main-frame gesture
- **THEN** the host rejects the call even though the view has a mount context

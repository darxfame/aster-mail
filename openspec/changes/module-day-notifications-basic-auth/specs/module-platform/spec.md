## ADDED Requirements

### Requirement: Day view slots in the day summary

A module view MAY declare the `day` slot in its manifest. The "Your Day" summary SHALL render up to four `day` view slots of enabled, non-error modules as isolated host views and SHALL keep the overview visible when only day module views are shown. Only the "Your Day" summary SHALL mount `day` views; the panel and meeting form SHALL not mount them.

#### Scenario: Day view slot is rendered inside the day summary

- **WHEN** an enabled module without an error declares views with the `day` slot
- **THEN** the "Your Day" summary renders at most four of those view slots, each mounted by the host as an isolated view, without page navigation

#### Scenario: Day view slot is mounted only in the day summary

- **WHEN** a module declares a view with the `day` slot and the panel or meeting form renders module views
- **THEN** that view is mounted only inside the "Your Day" summary and package validation still rejects unknown slots

### Requirement: Basic credentials in brokered network requests

A brokered `network.request` MAY carry `basic` credentials with `username` and `password`. The host SHALL validate both as non-empty strings without control characters or colons and send them as `Authorization: Basic` only to a declared HTTPS origin in the isolated session. `basic` SHALL be rejected together with `bearer` or a stored session token, and malformed values SHALL be rejected.

#### Scenario: Basic credential sent only to the declared origin

- **WHEN** a module with network permission calls `network.request` with `basic` credentials for a declared HTTPS origin
- **THEN** the host sends an `Authorization: Basic` header built from the credentials to that origin in the isolated session

#### Scenario: Basic credential combined or malformed

- **WHEN** a module passes `basic` together with `bearer` or a stored session token, or with an empty, non-string or line-breaking value
- **THEN** the host refuses the request without sending a network request

## MODIFIED Requirements

### Requirement: Provider code stays in the modules repository

Service integrations, provider-specific authentication and protocols SHALL live in the separate `aster-mail-modules` repository, never in this repository; the host SDK SHALL stay generic and new SDK capabilities are trust-boundary changes. Generic host features added to the SDK (`day.views`, `notifications.show`, `network.basic-auth`) SHALL be listed in the catalog host feature list.

#### Scenario: New SDK capability is a trust-boundary change

- **WHEN** a change adds a new SDK capability or permission
- **THEN** it is reviewed and tested on both denied and authorized paths, including the sandbox, before release

#### Scenario: The sandbox demo fixture is never auto-enabled

- **WHEN** the application starts in production
- **THEN** the synthetic `examples/modules/sandbox-demo` package is not installed or enabled automatically

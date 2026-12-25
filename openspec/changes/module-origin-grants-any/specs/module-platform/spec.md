## ADDED Requirements

### Requirement: Wildcard optional origin rule for public HTTPS hosts

A manifest with the `network` permission MAY declare the optional-origin rule `{ "domain": "*", "includeSubdomains": true }`. The host SHALL accept it only with `includeSubdomains: true`, without extra keys or duplicates. It SHALL match only an exact HTTPS origin, without a port, whose hostname is a valid DNS name with two or more labels and an alphabetic top-level domain. The rule alone SHALL grant no network access.

#### Scenario: Custom HTTPS server is granted only after confirmation

- **WHEN** a module with the wildcard rule requests an origin such as `https://jira.example.net` from a user gesture and the user approves the native dialog
- **THEN** the exact origin is stored as that account's grant and becomes a brokered origin, while the wildcard rule itself adds no origin to the manifest

#### Scenario: Non-DNS or non-HTTPS origin does not match the wildcard rule

- **WHEN** a module requests or stores a grant for `http://jira.example.net`, an origin with a port, path, userinfo, query string or fragment, `https://localhost`, an IP literal or a hostname containing `*`
- **THEN** the host rejects the origin and changes no network access

#### Scenario: Wildcard rule requires its host feature and valid shape

- **WHEN** a manifest declares the wildcard rule with `includeSubdomains: false`, extra keys or a duplicate, or the catalog lists the wildcard rule without host feature `network.origin-grants-any`
- **THEN** manifest or catalog validation fails

#### Scenario: Grant summaries describe the wildcard rule without a mask

- **WHEN** the host shows the permissions or grant summary of a module with the wildcard rule
- **THEN** the summary shows the localized text "any HTTPS server" instead of `*, *.*`

## MODIFIED Requirements

### Requirement: Provider code stays in the modules repository

Service integrations, provider-specific authentication and protocols SHALL live in the separate `aster-mail-modules` repository, never in this repository; the host SDK SHALL stay generic and new SDK capabilities are trust-boundary changes. Generic host features added to the SDK (`day.views`, `notifications.show`, `network.basic-auth`, `network.origin-grants-any`) SHALL be listed in the catalog host feature list.

#### Scenario: New SDK capability is a trust-boundary change

- **WHEN** a change adds a new SDK capability or permission
- **THEN** it is reviewed and tested on both denied and authorized paths, including the sandbox, before release

#### Scenario: The sandbox demo fixture is never auto-enabled

- **WHEN** the application starts in production
- **THEN** the synthetic `examples/modules/sandbox-demo` package is not installed or enabled automatically

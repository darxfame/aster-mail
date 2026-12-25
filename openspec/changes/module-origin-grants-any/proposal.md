# Proposal

## Why

A module that talks to a service installed by the user on an arbitrary HTTPS domain, such as Jira Server or Data Center at `jira.example.net`, cannot declare that domain in `optionalOrigins`: rules accept only a fixed domain family (`*.atlassian.net`) or exact origins in `networkOrigins`. The user cannot approve an exact HTTPS origin that the manifest cannot name. The host needs one generic rule for "any public HTTPS host with a DNS name" that still requires the native per-origin confirmation and keeps all traffic isolated.

## What Changes

- Allow one wildcard rule `{domain:"*",includeSubdomains:true}` in manifest and catalog `optionalOrigins`. It matches only exact HTTPS origins whose hostname is a valid DNS name (two or more labels with an alphabetic TLD), and keeps rejecting ports, paths, userinfo, query, fragment, single-label names, IP literals and masks.
- Keep the existing per-origin flow unchanged: no traffic before the user approves the exact origin through `network.requestOrigin` in a user-gesture action; the grant is stored per module profile and account (up to eight), widens only broker and service origins, and is removed with the module. The grant dialog shows the exact origin, not `*`.
- Add host feature `network.origin-grants-any` to the host feature list; the modules catalog requires it when a wildcard optional-origin rule is present and rejects the wildcard rule without it.
- Show the wildcard rule as "any HTTPS server" in permission and grant summaries using `src/i18n.js`.

Explicitly out of scope: automatic access to any host without a grant, private, loopback or IP hosts, non-HTTPS origins, provider code in this repository, the Jira module update itself (owned by `aster-mail-modules`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `module-platform`: adds the wildcard optional-origin rule to manifest validation and matching, the `network.origin-grants-any` host feature, and the display of the rule in grant summaries.

## Impact

Affected code: `desktop/modules.cjs`, `src/modules-ui.js`, `src/i18n.js`, `docs/modules/development.md`, `test/modules.test.cjs`, `test/module-sdk.test.cjs`, `test/module-catalog.test.cjs`. Both macOS and Windows are affected: the same main-process validator, broker and renderer code run on both platforms. Security boundaries: the wildcard rule never grants traffic; every requested origin is still confirmed by the user for the exact HTTPS origin, requires a user gesture, is bound to the module profile and account, cannot carry masks, ports, paths or userinfo, and does not move service credentials between origins. Verification: `npm run check`, `npm test`, `npm run test:modules`, `npm run test:module-sdk`, `npm run test:day-summary`, `OPENSPEC_TELEMETRY=0 openspec validate --all --strict`. Windows native verification cannot run on macOS and is reported as not run. The modules repository covers the catalog validator and the Jira module.

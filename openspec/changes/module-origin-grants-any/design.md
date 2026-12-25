# Design

## Context

`desktop/modules.cjs` validates `optionalOrigins` rules as a fixed domain family and `optionalOriginMatches` matches a requested origin only against the rule domain or its subdomains. `network.requestOrigin` in `desktop/module-host.cjs` requires a user gesture, rejects origins that do not match (`Адрес сервиса не разрешён модулем`), limits grants to eight per account, stores exact origins in the encrypted module record (`originGrants`), and `effectiveManifest` adds the granted origins to broker, auth and meeting origins. The catalog validator in `aster-mail-modules/scripts/catalog.cjs` mirrors the manifest rule and requires `network.origin-grants` whenever `optionalOrigins` is present.

## Goals / Non-Goals

**Goals**

- One generic wildcard rule that lets a module request a native grant for an arbitrary public HTTPS DNS host.
- Reuse the existing exact-origin grant flow, gesture gate, per-account storage, update re-confirmation and cleanup without a new broker method or record field.
- Gate catalog publication with a new host feature so older clients show the module as incompatible instead of crashing on the wildcard rule.

**Non-Goals**

- Granting access without a native confirmation, or auto-approving any host.
- Matching IP literals, single-label names, local hostnames, ports, paths, userinfo, query or fragment.
- Provider logic or Jira code in this repository.

## Decisions

### Wildcard rule shape and validation

The wildcard rule is `{ "domain": "*", "includeSubdomains": true }`. `manifest()` accepts `domain === '*'` only with `includeSubdomains === true`, rejects extra keys and duplicates like any other rule, and keeps the existing 8-rule limit and the `network` permission requirement. The modules catalog validator and `catalog.schema.json` follow the same rule. Other domain rules are unchanged.

### Matching stays exact-origin only

`optionalOriginMatches` treats `rule.domain === '*'` as matching `url.hostname` against the same DNS-name regular expression used for domain rules: two or more labels, each valid, with an alphabetic TLD. `origin(value) === value` and `!url.port` already reject non-HTTPS, userinfo, paths, query, fragment and ports, and `origin()` rejects masks. The requested origin is never stored as a pattern: the record keeps the exact approved origin string and the grant dialog shows that exact origin.

### Host feature and old clients

`network.origin-grants-any` is added to `M.features`, `featureNames` in `aster-mail-modules/scripts/catalog.cjs` and the catalog schema feature enum. The catalog requires it when any wildcard rule is present. An older client that does not know the feature rejects the catalog entry as incompatible and never parses the wildcard rule; a client that knows the feature still asks the user for every exact origin.

### Display

`grantSummary` in `desktop/modules.cjs` and `moduleCatalogGrants` in `src/modules-ui.js` render the wildcard rule with the new `src/i18n.js` key `любой HTTPS-сервер`, keeping the English dictionary aligned.

## Risks / Trade-offs

- A module that declares the wildcard rule asks the user to confirm any public HTTPS host; the native dialog shows the exact origin and the module permissions, so the user keeps the final decision.
- Older installed clients cannot install a module whose catalog entry requires `network.origin-grants-any` until they update; the entry stays visible with a disabled button.
- The DNS-name check accepts any public hostname including hosts whose certificates do not match; TLS validation in the isolated session still rejects an invalid certificate.

## Verification Limits

- All checks run on macOS (Apple Silicon). Windows x64 shares the same code and cannot be verified natively here.
- No real Jira server or Exchange mailbox is contacted; tests use fictional payloads and injected transports and fake Electron objects.

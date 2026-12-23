---
paths:
  - "desktop/module-*.cjs"
  - "desktop/module-runtime.mjs"
  - "desktop/modules.cjs"
  - "src/modules-ui.js"
  - "src/module-bridge.js"
  - "scripts/test-native-modules.cjs"
  - "scripts/test-native-module-sdk.cjs"
  - "scripts/check-module.cjs"
  - "scripts/preview-modules.cjs"
  - "openspec/specs/**"
---

# Module platform

- Module providers live in the separate `aster-mail-modules` repository. Do not
  implement or import provider code in this repository.
- Module source must never be required or evaluated in main, preload or Node.
  Run module code only inside the sandboxed, context-isolated module runtime.
- Keep API 1 surface stable: no direct network or filesystem access from module
  code, no Exchange cookies or credentials in module sessions, and no workers or
  native code in API 1.
- Module install and sign-in stay in the native client UI. The MCP tools must
  never install modules, grant permissions or change module settings.
- Preserve manifest signature and permission checks; a module update must not
  silently expand permissions. Keep banned-module handling and safe mode.
- Run `npm run test:modules` after module platform changes and `npm test` for
  the shared unit suite.

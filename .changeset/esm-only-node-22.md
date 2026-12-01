---
'@b-jones-rfd/sp-rest-connect': major
---

**ESM only, and Node.js 22.12 or later.**

**Breaking changes**

- **ESM only.** The package is `"type": "module"` and publishes one ES module build; the CommonJS build and the `import`/`require` conditions are gone. ESM projects need no change. On Node 22.12 and later a CommonJS project can still `require('@b-jones-rfd/sp-rest-connect')`, without a warning.
- **Node.js 22.12 or later.** `engines.node` is `>=22.12.0`, and Node 20 is no longer supported. Upgrade Node first.

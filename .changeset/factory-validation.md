---
'@b-jones-rfd/sp-rest-connect': major
---

Every factory checks its options

- **`validateSiteConnectionOptions` checks more:** that the options are an object, plus `domain`, `workstation`, `agentOptions` and `retry` (`retries`, `baseDelayMs`, `maxDelayMs`, `retryOn`). Every message names the option and the value it got, but never the password.
- **Every factory takes an optional `ConnectionContext`**, reads included (`getListContents(options, context)`), so one context can be shared across all of them. `createSiteConnection` passes its own to every action.

**Breaking changes**

- **Standalone action factories and `createConnectionContext` now throw a `TypeError` for malformed options**, as `createSiteConnection` always has. Before, they returned an action that failed when called. Fix the options; the message names the one that's wrong.

---
'@b-jones-rfd/sp-rest-connect': major
---

**NTLM through `@b-jones-rfd/ntlm-handshake`.**

The built-in NTLMv2 transport is replaced by `@b-jones-rfd/ntlm-handshake`, the package's first runtime dependency. New action `testConnection`. New failure codes `PROTOCOL` and `INVALID_REQUEST`. NTLM-related `error` messages are worded differently; branch on `code`, not on the text.

**Breaking changes**

- **`hostname` is replaced by `workstation`, which defaults to `''`.** Rename the option. To keep sending the host name, set `workstation: os.hostname()`.
- **`getAuthToken` is removed.** Use `testConnection()` to check credentials.
- **`username` is split on `DOMAIN\user` and `user@domain`.** An explicit `domain` still wins.
- **An empty `password` throws a `TypeError`** when the connection or factory is created.
- **Requests time out after 30 s without data by default** (per handshake leg); before, there was no timeout. A per-call `timeout` must be a positive integer, and `0` or less is an `INVALID_REQUEST` failure.
- **`FailureCode` gains `PROTOCOL` and `INVALID_REQUEST`.** Add both to any exhaustive `switch`. A server that can't do NTLMv2 is now `PROTOCOL`, not `UNKNOWN`.
- **A write whose first leg SharePoint doesn't challenge fails with `PROTOCOL`.** Before, its body was never sent and the unauthenticated answer was returned as a success.

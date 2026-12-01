---
'@b-jones-rfd/sp-rest-connect': major
---

Per-call options are checked before anything is sent

- **Malformed options are an `INVALID_REQUEST` failure** naming the option, returned before any request: a missing or empty `listName`, `folder`, `fileName`, `viewXml` or `nextLink`; an `spId` that isn't a positive integer; a `payload` or `patch` of the wrong type; a malformed `params`, `binary`, `contentLength`, `requestDigest` or batch sub-request; a `maxPages` that isn't a positive integer; a `timeout` that isn't a positive integer; a `signal` that isn't an `AbortSignal`. `null` options count as none.
- **Options an action doesn't take are ignored.** Before, extra keys were passed through to the transport, so an untyped caller could change the request's URL, headers or credentials.

**Breaking changes**

- **Calls that used to be sent with a malformed value are now refused with `INVALID_REQUEST`**, and non-object `payload`s, which were `UNKNOWN`, are `INVALID_REQUEST` too. Check the values you pass, and handle `INVALID_REQUEST` where you handled `UNKNOWN`.

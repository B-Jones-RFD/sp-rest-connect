---
'@b-jones-rfd/sp-rest-connect': major
---

Caller-supplied targets are resolved by URL rules and refused as `INVALID_REQUEST`

- **`getNextPage` and `batch` refuse a target on another origin, or one carrying user info, with `INVALID_REQUEST`** before anything is sent (was `UNKNOWN`, and user info wasn't checked). Messages never repeat the user info.
- **`nextLink` and batch `path` are resolved against the site URL by URL rules.** A relative `nextLink` now works.

**Breaking changes**

- **A batch `path` that starts with `/` now means the server root**, not the site. Drop the leading slash (`_api/web/…`) to stay under the site.
- **A refused `nextLink` or batch `path` is `INVALID_REQUEST`, not `UNKNOWN`.**

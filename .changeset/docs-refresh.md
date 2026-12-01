---
'@b-jones-rfd/sp-rest-connect': patch
---

Documentation brought up to date

- **API reference:** every option type and member now has JSDoc. Each action factory links its SharePoint REST reference and documents the `TypeError` it throws. The broken `Page.nextLink` link is fixed.
- **README:** `parse`, the per-list next-page actions, batch path resolution, option checks, a complete Migrating to 6.0, and Contributing (bug reports welcome as GitHub issues).
- **SECURITY.md:** 6.x is supported, and 5.x gets security fixes until 2027-06-01. The scope notes cover credential handling, refused targets and logging.

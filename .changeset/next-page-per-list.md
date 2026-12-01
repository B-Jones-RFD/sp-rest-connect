---
'@b-jones-rfd/sp-rest-connect': minor
---

`getNextListContentsPage` and `getNextFolderContentsPage`

- **New actions `getNextListContentsPage` and `getNextFolderContentsPage`**, as connection methods and standalone factories. They follow a `nextLink` like `getNextPage`, which stays, and report failures under their own names. `getAllListContents`, `iterateListContents` and the folder equivalents now use them, so a failing later page reads `Error in getNextListContentsPage: …` (or `…FolderContentsPage`).

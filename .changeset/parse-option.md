---
'@b-jones-rfd/sp-rest-connect': minor
---

Optional `parse` to check the items a read returns

- **New per-call `parse?: (item: unknown) => T`** on `getListContents`, `getAllListContents`, `iterateListContents`, `getFolderContents`, `getAllFolderContents`, `iterateFolderContents`, `getNextPage`, `queryListItems` and `getListItem`, and on `addListItem` for the created item. `T` is inferred from it. When `parse` throws, the call fails with `PARSE` and names the item (`item 3 rejected by parse: …`). A schema library's `parse` fits as is. Without `parse`, items are returned unchecked as before.
- New exported type: `ParseOptions`.

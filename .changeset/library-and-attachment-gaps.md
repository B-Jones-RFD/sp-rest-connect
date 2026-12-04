---
'@b-jones-rfd/sp-rest-connect': minor
---

Library, attachment and list-schema actions

- **`overwrite` on `addDocumentToLibrary`.** Pass `overwrite: false` to upload only when the name is free; the check and the write are one call. It defaults to `true`, so existing calls still replace a file with the same name.
- **New `isFileExistsFailure(failure)`.** SharePoint refuses an `overwrite: false` upload over an existing file with an `HTTP` 400, like any other bad request; this tells that refusal apart, by SharePoint's error code.
- **New action `checkDocumentExistsInLibrary`.** Resolves to `true` or `false` without downloading the file. A missing file is a successful `false`; any other error stays a `Failure`.
- **New action `ensureFolderInLibrary`.** Creates every missing folder in a path, from the top down, and succeeds when the path already exists. The library (the first segment) is never created. Its existence checks follow `retry`; its creates are never retried.
- **`params` on `getListItem`.** `$select` and `$expand` work on a single item, for example `$expand=AttachmentFiles`.
- **New actions `getAttachmentsFromListItem` and `getAttachmentStreamFromListItem`.** List an item's attachments (`FileName`, `ServerRelativeUrl`), and download one as a `Readable`, like `getDocumentStreamFromLibrary`.
- **New actions `getListInfo` and `getListFields`.** Read a list's properties (for example its `RootFolder`, whose URL survives a change of title) and its fields, with `params` and `parse` like the other typed reads.
- Each new action is a `SiteConnection` member and a standalone factory.
- New exported types: `CheckDocumentExistsInLibraryOptions`, `EnsureFolderInLibraryOptions`, `GetAttachmentsFromListItemOptions`, `GetAttachmentStreamFromListItemOptions`, `GetListFieldsOptions`, `GetListInfoOptions`.

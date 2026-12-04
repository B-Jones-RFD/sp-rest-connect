# @b-jones-rfd/sp-rest-connect

## 6.1.0

### Minor Changes

- ae38690: Library, attachment and list-schema actions

  - **`overwrite` on `addDocumentToLibrary`.** Pass `overwrite: false` to upload only when the name is free; the check and the write are one call. It defaults to `true`, so existing calls still replace a file with the same name.
  - **New `isFileExistsFailure(failure)`.** SharePoint refuses an `overwrite: false` upload over an existing file with an `HTTP` 400, like any other bad request; this tells that refusal apart, by SharePoint's error code.
  - **New action `checkDocumentExistsInLibrary`.** Resolves to `true` or `false` without downloading the file. A missing file is a successful `false`; any other error stays a `Failure`.
  - **New action `ensureFolderInLibrary`.** Creates every missing folder in a path, from the top down, and succeeds when the path already exists. The library (the first segment) is never created. Its existence checks follow `retry`; its creates are never retried.
  - **`params` on `getListItem`.** `$select` and `$expand` work on a single item, for example `$expand=AttachmentFiles`.
  - **New actions `getAttachmentsFromListItem` and `getAttachmentStreamFromListItem`.** List an item's attachments (`FileName`, `ServerRelativeUrl`), and download one as a `Readable`, like `getDocumentStreamFromLibrary`.
  - **New actions `getListInfo` and `getListFields`.** Read a list's properties (for example its `RootFolder`, whose URL survives a change of title) and its fields, with `params` and `parse` like the other typed reads.
  - Each new action is a `SiteConnection` member and a standalone factory.
  - New exported types: `CheckDocumentExistsInLibraryOptions`, `EnsureFolderInLibraryOptions`, `GetAttachmentsFromListItemOptions`, `GetAttachmentStreamFromListItemOptions`, `GetListFieldsOptions`, `GetListInfoOptions`.

## 6.0.0

### Major Changes

- 7c81d92: **ESM only, and Node.js 22.12 or later.**

  **Breaking changes**

  - **ESM only.** The package is `"type": "module"` and publishes one ES module build; the CommonJS build and the `import`/`require` conditions are gone. ESM projects need no change. On Node 22.12 and later a CommonJS project can still `require('@b-jones-rfd/sp-rest-connect')`, without a warning.
  - **Node.js 22.12 or later.** `engines.node` is `>=22.12.0`, and Node 20 is no longer supported. Upgrade Node first.

- 7c81d92: Every factory checks its options

  - **`validateSiteConnectionOptions` checks more:** that the options are an object, plus `domain`, `workstation`, `agentOptions` and `retry` (`retries`, `baseDelayMs`, `maxDelayMs`, `retryOn`). Every message names the option and the value it got, but never the password.
  - **Every factory takes an optional `ConnectionContext`**, reads included (`getListContents(options, context)`), so one context can be shared across all of them. `createSiteConnection` passes its own to every action.

  **Breaking changes**

  - **Standalone action factories and `createConnectionContext` now throw a `TypeError` for malformed options**, as `createSiteConnection` always has. Before, they returned an action that failed when called. Fix the options; the message names the one that's wrong.

- 7c81d92: **NTLM through `@b-jones-rfd/ntlm-handshake`.**

  The built-in NTLMv2 transport is replaced by `@b-jones-rfd/ntlm-handshake`, the package's first runtime dependency. New action `testConnection`. New failure codes `PROTOCOL` and `INVALID_REQUEST`. NTLM-related `error` messages are worded differently; branch on `code`, not on the text.

  **Breaking changes**

  - **`hostname` is replaced by `workstation`, which defaults to `''`.** Rename the option. To keep sending the host name, set `workstation: os.hostname()`.
  - **`getAuthToken` is removed.** Use `testConnection()` to check credentials.
  - **`username` is split on `DOMAIN\user` and `user@domain`.** An explicit `domain` still wins.
  - **An empty `password` throws a `TypeError`** when the connection or factory is created.
  - **Requests time out after 30 s without data by default** (per handshake leg); before, there was no timeout. A per-call `timeout` must be a positive integer, and `0` or less is an `INVALID_REQUEST` failure.
  - **`FailureCode` gains `PROTOCOL` and `INVALID_REQUEST`.** Add both to any exhaustive `switch`. A server that can't do NTLMv2 is now `PROTOCOL`, not `UNKNOWN`.
  - **A write whose first leg SharePoint doesn't challenge fails with `PROTOCOL`.** Before, its body was never sent and the unauthenticated answer was returned as a success.

- 7c81d92: Per-call options are checked before anything is sent

  - **Malformed options are an `INVALID_REQUEST` failure** naming the option, returned before any request: a missing or empty `listName`, `folder`, `fileName`, `viewXml` or `nextLink`; an `spId` that isn't a positive integer; a `payload` or `patch` of the wrong type; a malformed `params`, `binary`, `contentLength`, `requestDigest` or batch sub-request; a `maxPages` that isn't a positive integer; a `timeout` that isn't a positive integer; a `signal` that isn't an `AbortSignal`. `null` options count as none.
  - **Options an action doesn't take are ignored.** Before, extra keys were passed through to the transport, so an untyped caller could change the request's URL, headers or credentials.

  **Breaking changes**

  - **Calls that used to be sent with a malformed value are now refused with `INVALID_REQUEST`**, and non-object `payload`s, which were `UNKNOWN`, are `INVALID_REQUEST` too. Check the values you pass, and handle `INVALID_REQUEST` where you handled `UNKNOWN`.

- 7c81d92: Caller-supplied targets are resolved by URL rules and refused as `INVALID_REQUEST`

  - **`getNextPage` and `batch` refuse a target on another origin, or one carrying user info, with `INVALID_REQUEST`** before anything is sent (was `UNKNOWN`, and user info wasn't checked). Messages never repeat the user info.
  - **`nextLink` and batch `path` are resolved against the site URL by URL rules.** A relative `nextLink` now works.

  **Breaking changes**

  - **A batch `path` that starts with `/` now means the server root**, not the site. Drop the leading slash (`_api/web/…`) to stay under the site.
  - **A refused `nextLink` or batch `path` is `INVALID_REQUEST`, not `UNKNOWN`.**

### Minor Changes

- 7c81d92: `getNextListContentsPage` and `getNextFolderContentsPage`

  - **New actions `getNextListContentsPage` and `getNextFolderContentsPage`**, as connection methods and standalone factories. They follow a `nextLink` like `getNextPage`, which stays, and report failures under their own names. `getAllListContents`, `iterateListContents` and the folder equivalents now use them, so a failing later page reads `Error in getNextListContentsPage: …` (or `…FolderContentsPage`).

- 7c81d92: Optional `parse` to check the items a read returns

  - **New per-call `parse?: (item: unknown) => T`** on `getListContents`, `getAllListContents`, `iterateListContents`, `getFolderContents`, `getAllFolderContents`, `iterateFolderContents`, `getNextPage`, `queryListItems` and `getListItem`, and on `addListItem` for the created item. `T` is inferred from it. When `parse` throws, the call fails with `PARSE` and names the item (`item 3 rejected by parse: …`). A schema library's `parse` fits as is. Without `parse`, items are returned unchecked as before.
  - New exported type: `ParseOptions`.

### Patch Changes

- 7c81d92: Actions no longer reject or throw on bad input

  - **Every action resolves to a `Result`.** Calling an action with `null` options, a wrongly typed parameter, or a `retryOn` that throws now gives a `Failure` instead of a rejected promise. `getAllListContents` and `getAllFolderContents` no longer throw synchronously, and `iterateListContents` and `iterateFolderContents` yield a `Failure` page.

- 7c81d92: Documentation brought up to date

  - **API reference:** every option type and member now has JSDoc. Each action factory links its SharePoint REST reference and documents the `TypeError` it throws. The broken `Page.nextLink` link is fixed.
  - **README:** `parse`, the per-list next-page actions, batch path resolution, option checks, a complete Migrating to 6.0, and Contributing (bug reports welcome as GitHub issues).
  - **SECURITY.md:** 6.x is supported, and 5.x gets security fixes until 2027-06-01. The scope notes cover credential handling, refused targets and logging.

- 7c81d92: `PARSE` failures name their action

  - **Every `PARSE` failure's `error` starts with `Error in <action>:`**, like every other failure. Before, messages such as `Results not in response` had no prefix.
  - **A body that isn't JSON is no longer copied into `error`.** The message is `Response is not valid JSON`.

## 5.1.1

### Patch Changes

- 5ced9fa: Hygiene: CI now tests Node 20, 22 and 24; README notes the project is personal and not accepting contributions; removed redundant .npmignore.

## 5.1.0

### Minor Changes

- 027d0b8: Add `queryListItems` (CAML queries via `GetItems`, for lists above the 5,000-item view threshold, with `pagingInfo` support), `batch` (several REST calls in one `/_api/$batch` round trip on SharePoint 2016+, consecutive writes grouped into a changeset, one `BatchResponse` per request), and `Retry-After` handling: `Failure.retryAfterMs` carries the server's requested wait, and the retry logic honours it — or stops early when it exceeds `maxDelayMs`. `parseRetryAfter` is exported. New types: `QueryListItemsOptions`, `BatchOptions`, `BatchRequest`, `BatchResponse`, `BatchMethod`, `ItemsAction`, `ItemsActionFactory`.

## 5.0.0

### Major Changes

- 24325b0: Remove the APIs deprecated during 4.x.

  **Breaking changes**

  - `accessToken` has been removed from every write action. Use `requestDigest`, or omit it and let the connection manage the digest.
  - `addListItem.payload` and `updateListItem.patch` no longer accept a JSON string; pass a plain object. The entity type is resolved automatically.
  - `addListItem` resolves to the created item (`T & { Id: number }`, via a new type parameter) instead of a raw JSON string. Replace `JSON.parse(res.data).Id` with `res.data.Id`. Both the `nometadata` and `verbose` response shapes are accepted; a response without an `Id` is a `PARSE` failure.
  - The NTLM transport (`get`, `post`, `auth`, `request`, and the message builders) is no longer exported. `SpRestError` and `parseSharePointError` remain public.

  See "Migrating to 5.0" in the README. Everything added in 4.x — structured `Failure` codes, `signal`, `agentOptions`, `retry`, typed reads, paging, the managed digest, and streams — is unchanged.

## 4.3.0

### Minor Changes

- f4d50fe: Managed request digest, object payloads, and streaming uploads/downloads.

  - **`requestDigest` is now optional on every write.** When omitted, the connection fetches a digest, caches it until a minute before SharePoint says it expires, shares one fetch between concurrent writes, and on a 403 refreshes it and retries the write once. Pass `requestDigest` to bypass the cache. Standalone factories accept a `ConnectionContext` (from the new `createConnectionContext`) as a second argument to share the cache.
  - **`addListItem.payload` and `updateListItem.patch` accept plain objects.** The list's entity type is looked up once per list and cached; include `__metadata.type` yourself to skip the lookup. The JSON-string form still works but is deprecated and will be removed in 5.0.
  - **Streams.** `addDocumentToLibrary` accepts a `Readable` as `payload` (plus optional `contentLength`; chunked otherwise). New `getDocumentStreamFromLibrary` returns a `Readable` instead of a `Buffer`. A stream upload is not retried on a stale managed digest.
  - New exports: `createConnectionContext`, `getDocumentStreamFromLibrary`, and types `ConnectionContext`, `DigestCache`, `EntityTypeCache`, `ListItemPayload`, `GetDocumentStreamFromLibraryOptions`.
  - Quick start and examples simplified accordingly.

## 4.2.0

### Minor Changes

- fc36ffd: Typed reads, paging helpers, and opt-in retry.

  - **Type parameters on reads.** `getListContents<T>`, `getFolderContents<T>` and `getListItem<T>` return `T[]` / `T` instead of `unknown`. The default is still `unknown`, so existing code compiles unchanged.
  - **Paging.** A successful `getListContents` / `getFolderContents` result now carries `nextLink` when SharePoint has more items. New actions follow it: `getNextPage({ nextLink })` (same-origin links only), `getAllListContents` / `getAllFolderContents` (every page in one array; a failed page fails the whole call), and `iterateListContents` / `iterateFolderContents` (async iterators yielding one `PageResult` per page). All accept `maxPages`.
  - **Retry.** `SiteConnectionOptions.retry` enables exponential-backoff retry (full jitter) of read actions that fail with `NETWORK`, `TIMEOUT`, or HTTP 429/502/503/504. Writes are never retried. `isTransientFailure` is exported as the default predicate.
  - New exported types: `Page`, `PageResult`, `PagedAction`, `TypedAction`, `PagedIterator`, `RetryOptions`, `GetNextPageOptions`, `PagingOptions`, `GetAllListContentsOptions`, `GetAllFolderContentsOptions`.

## 4.1.0

### Minor Changes

- f0642b4: Structured failures, request cancellation, TLS options and startup validation.

  - **`Failure` is now structured.** Every failure carries `code` (`'HTTP' | 'AUTH' | 'TIMEOUT' | 'ABORTED' | 'NETWORK' | 'PARSE' | 'UNKNOWN'`), plus `status` and `details` (`{ code, message }` parsed from SharePoint's error body) for HTTP responses. Branch on `code` instead of matching `error` text. `code` is a required property of `Failure`; code that constructs `Failure` objects by hand must add it.
  - **Error messages** no longer include a redundant `Error:` prefix and now read `Error in <action>: HTTP <status>: <SharePoint message>` for server responses.
  - **`signal?: AbortSignal`** is accepted by every action; aborting yields a `Failure` with code `ABORTED`. `timeout` is documented as a socket _inactivity_ timeout.
  - **`agentOptions?: https.AgentOptions`** on `SiteConnectionOptions` passes `ca`, `rejectUnauthorized`, client certificates, `lookup`, etc. to the HTTP agent, so internal CAs no longer need `NODE_TLS_REJECT_UNAUTHORIZED=0`.
  - **`createSiteConnection` validates its options** and throws a `TypeError` for a protocol or path inside `site`, a `serverRelativeUrl` without a leading slash or with a trailing slash, or an unknown `protocol`.
  - `SpRestError` and `parseSharePointError` are exported.
  - Supported Node.js range widened to `>=20`.
  - Published with npm provenance.

## 4.0.1

### Patch Changes

- c0aef10: Fix ESM type resolution and tighten the low-level `auth()` helper.

  - `package.json` exports now point ESM consumers at `dist/index.d.mts`, so `import { createSiteConnection } from '@b-jones-rfd/sp-rest-connect'` under `moduleResolution: node16`/`nodenext` resolves ESM types instead of CJS ones masquerading as ESM. Adds `"type": "commonjs"` explicitly.
  - `auth()` / `getAuthToken` now share the main NTLM transport: they honour `timeout`, release their socket, and fail with `Server did not issue an NTLM challenge (HTTP <status>)` when the server answers without a 401 instead of a misleading "missing www-authenticate" error.
  - `get`, `post` and `auth` are marked `@deprecated`; they are internal transport and will leave the public API in 5.0.
  - CI now runs `publint` and `@arethetypeswrong/cli` against the packed tarball.

## 4.0.0

### Major Changes

- 199f0d1: Breaking: binary is no longer accepted by actions other than getDocumentFromLibrary (it could only produce a failure there). List titles, folder paths and file names in request URLs are now percent-encoded with OData apostrophe escaping, so names containing spaces, #, % or ' work. Added requestDigest as the preferred name for accessToken on write actions (accessToken still works, now deprecated). Exported a named, documented option type for every action, added JSDoc across the public API, added exports/sideEffects to package.json, rewrote the README, and replaced the broken Bundlephobia badge.

## 3.1.0

### Minor Changes

- 756639a: Export named option types for every action, add JSDoc across the public API, add exports map and sideEffects: false, rewrite README (request-digest flow, return values, folder semantics), replace broken Bundlephobia badge.

## 3.0.0

### Major Changes

- bef5da3: folder is now resolved relative to serverRelativeUrl in addDocumentToLibrary, checkFolderExistsInLibrary and createFolderInLibrary, matching the other folder methods and the README. Callers that passed a full server-relative path to these three methods must drop the site prefix.

## 2.0.0

### Major Changes

- 1e71a59: Replace the `httpntlm` peer dependency with an in-house NTLM implementation. The package now has zero runtime dependencies.

  **Breaking changes**

  - `httpntlm` is no longer a peer dependency and no longer needs to be installed alongside this package. Remove it from your project if nothing else uses it.
  - Only NTLMv2 is supported. Servers that do not send NTLM target information (i.e. do not negotiate extended security) now fail with `NTLM server did not send target info` instead of falling back to NTLMv1/LM. SharePoint 2013 and later negotiate NTLMv2 by default, so most consumers are unaffected.
  - Node 22 or later is required (already declared in `engines`, now relied upon).

  **Internals**

  - NTLM Type 1/2/3 messages, NTOWFv2 and the NTLMv2/LMv2 responses are implemented in `src/ntlm/messages.ts`, with MD4 hand-rolled in `src/ntlm/md4.ts` because Node's OpenSSL 3 build does not expose it.
  - The three-leg handshake runs over `node:http`/`node:https` on a single keep-alive socket per request (`src/ntlm/request.ts`).
  - `get`, `post` and `auth` keep their existing signatures and error behaviour; `getAuthToken` still returns the Type 3 `Authorization` header value.
  - Test suite now covers RFC 1320 and MS-NLMP §4.2 vectors plus an in-process fake NTLM server exercising the handshake.

## 1.0.8

### Patch Changes

- 93472e2: Fix checkFolderExistsInLibrary returning an error for non-existent folders, fix hanging requests on empty responses, correct Content-Length for non-ASCII payloads, and fix README/CHANGELOG typos

## 1.0.7

### Patch Changes

- 22017f7: remove node version locks

## 1.0.6

### Patch Changes

- 7bca87d: Fix deployments

## 1.0.5

### Patch Changes

- aeee42c: Test publishing

## 1.0.4

### Patch Changes

- 50c400e: Further publish tests

## 1.0.3

### Patch Changes

- 9259eb4: NPM publishing change

## 1.0.2

### Patch Changes

- 1e63f4b: Configure trusted publishing

## 1.0.1

### Patch Changes

- 4ddb1a3: Resolve type error

## 1.0.0

### Major Changes

- 0cd91e1: Move to stable

## 0.6.0

### Minor Changes

- 8643fc7: Added support to set timeout and binary in configuration

## 0.5.2

### Patch Changes

- a475240: Improved error messaging

## 0.5.1

### Patch Changes

- eb038e8: Remove logging

## 0.5.0

### Minor Changes

- faec6db: Add option to get bearer token update FormDigestValue naming convention

## 0.4.9

### Patch Changes

- f2244ef: Remove logging

## 0.4.8

### Patch Changes

- 80b56bf: Revert type changes

## 0.4.7

### Patch Changes

- 15d2f44: Update return type for binary files

## 0.4.6

### Patch Changes

- 7ea31ed: Stabilize peer dependency version

## 0.4.5

### Patch Changes

- f69e161: Resolve issue with addListItem return type

## 0.4.4

### Patch Changes

- 4d7c1ae: Export get and post methods

## 0.4.3

### Patch Changes

- 5b99e0d: Updated return type for addListItem to SP response

## 0.4.2

### Patch Changes

- af08e1e: Resolved type issue with SiteConnection and factory function

## 0.4.1

### Patch Changes

- aeabde7: Moved httpntlm to peerDependency removed logging

## 0.4.0

### Minor Changes

- f1a4c6a: getDocumentFromLibrary returns binary data in Buffer

## 0.3.6

### Patch Changes

- b6a98ad: Added methods for checking folder exists and creating a folder in a document library

## 0.3.5

### Patch Changes

- d3b627a: Added params option to getFolderContents

## 0.3.4

### Patch Changes

- 5d8adc1: Completed testing of actions

## 0.3.3

### Patch Changes

- 31baffb: Added action for getting item type for a list

## 0.3.2

### Patch Changes

- 2b7bde8: Updated Readme

## 0.3.1

### Patch Changes

- e6693f5: Added types to package export
  Further enumeration of types

## 0.3.0

### Minor Changes

- 8991959: Updated API to export factory methods and added unit tests for utils

## 0.2.0

### Minor Changes

- f3619ae: getList and getDocument library methods validated

## 0.1.1

### Patch Changes

- e9f0365: Updated readme and sandbox example

## 0.1.0

### Minor Changes

- 9606246: Added initial API

## 0.0.3

### Patch Changes

- 6d57af5: Update package name

## 0.0.2

### Patch Changes

- 5150cb1: Initial Commit

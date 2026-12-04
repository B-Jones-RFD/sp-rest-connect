[![CI](https://github.com/B-Jones-RFD/sp-rest-connect/actions/workflows/main.yml/badge.svg?branch=main)](https://github.com/B-Jones-RFD/sp-rest-connect/actions/workflows/main.yml)
[![npm version](https://img.shields.io/npm/v/%40b-jones-rfd%2Fsp-rest-connect?style=flat-square)](https://www.npmjs.com/package/@b-jones-rfd/sp-rest-connect)
[![npm unpacked size](https://img.shields.io/npm/unpacked-size/%40b-jones-rfd%2Fsp-rest-connect?style=flat-square)](https://www.npmjs.com/package/@b-jones-rfd/sp-rest-connect)
[![node](https://img.shields.io/node/v/%40b-jones-rfd%2Fsp-rest-connect?style=flat-square)](https://nodejs.org)
[![code style: prettier](https://img.shields.io/badge/code_style-prettier-ff69b4.svg?style=flat-square)](https://github.com/prettier/prettier)

# SharePoint REST Connect

A small Node.js client for **on-premises SharePoint** REST services, with
NTLMv2 authentication. Read and write list items,
upload and download documents, manage folders. Every call returns a typed
`Result` instead of throwing.

I got tired of rewriting these for work projects.

## Requirements

- **Node.js 22.12 or later.** The package is ESM only; from 22.12, CommonJS
  projects can `require()` it too.
- **TypeScript (optional):** any release from the last two years.
- **On-premises SharePoint** — 2013, 2016, 2019 or Subscription Edition — with
  NTLM authentication enabled. SharePoint Online is **not** supported; it does
  not accept NTLM.
- One runtime dependency,
  [`@b-jones-rfd/ntlm-handshake`](https://github.com/B-Jones-RFD/ntlm-handshake),
  from the same author: it runs the NTLMv2 handshake and sends each request.

### Authentication

Only **NTLMv2** is supported, through
[`@b-jones-rfd/ntlm-handshake`](https://github.com/B-Jones-RFD/ntlm-handshake).
SharePoint 2013 and later negotiate it by default. A server that can't do
NTLMv2 (it offers no NTLM, or only NTLMv1) fails with code `PROTOCOL` rather
than being downgraded to NTLMv1, which is insecure. Also not supported:
Kerberos and SPNEGO `Negotiate`, servers that require a message integrity
code (MIC), Extended Protection (channel binding) set to Required, and proxy
authentication.

Each call runs its own handshake. The first leg is sent without a body; the
body goes only with the authenticated leg. If SharePoint answers the first
leg without asking for NTLM, a request without a body takes that answer, and
a request with a body fails with `PROTOCOL` without its body being sent.

## Installation

```sh
npm i @b-jones-rfd/sp-rest-connect
# or
pnpm add @b-jones-rfd/sp-rest-connect
# or
yarn add @b-jones-rfd/sp-rest-connect
```

## Quick start

```ts
import { createSiteConnection } from '@b-jones-rfd/sp-rest-connect'

const connection = createSiteConnection({
  username: 'jsmith',
  password: process.env.SP_PASSWORD!,
  domain: 'CONTOSO', // NTLM (NetBIOS) domain, not a DNS name
  site: 'sharepoint.contoso.local',
  serverRelativeUrl: '/sites/finance',
})

// Read
type Invoice = { Id: number; Title: string; Amount: number }
const params = new URLSearchParams({ $select: 'Id,Title,Amount', $top: '500' })
const items = await connection.getAllListContents<Invoice>({
  listName: 'Invoices',
  params,
})
if (!items.success) throw new Error(items.error)
console.log(items.data.map((i) => i.Title))

// Write: the request digest and the list's entity type are handled for you
const created = await connection.addListItem({
  listName: 'Invoices',
  payload: { Title: 'INV-1042', Amount: 1250 },
})
if (created.success) console.log(created.data.Id)
```

More examples, including document upload, are in [`examples/basic.ts`](examples/basic.ts).

## Usage

### Site connection

`createSiteConnection(options)` binds every action to one site and returns a
`SiteConnection`. Creating a connection performs no network I/O; credentials
are captured in closures and used on each call. It does check the shape of the
options and throws a `TypeError` naming the option and the value it got (a
protocol inside `site`, a `serverRelativeUrl` without a leading slash, a
`retry` that isn't an object), so misconfiguration fails at startup rather
than as an opaque 404 later. Standalone factories and
`createConnectionContext` check their options the same way.

| Option              | Type                 | Required | Default                    | Description                                                                                                      |
| ------------------- | -------------------- | -------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `username`          | `string`             | Y        |                            | Windows account name. `DOMAIN\user` and `user@domain` are split into user and domain.                            |
| `password`          | `string`             | Y        |                            | Account password; not empty. Read it from the environment rather than hard-coding it.                            |
| `site`              | `string`             | Y        |                            | Host name only, e.g. `'sharepoint.contoso.local'`.                                                               |
| `serverRelativeUrl` | `string`             | Y        |                            | Site (web) path, e.g. `'/sites/finance'`. All `folder` arguments are resolved relative to this.                  |
| `protocol`          | `'https' \| 'http'`  | N        | `'https'`                  |                                                                                                                  |
| `domain`            | `string`             | N        | from `username`, else `''` | NTLM (NetBIOS) domain, e.g. `'CONTOSO'`. Wins over a domain in `username`. Leave out for a server-local account. |
| `workstation`       | `string`             | N        | `''`                       | Workstation name sent in the NTLM handshake. Empty sends none, so your host name is not disclosed.               |
| `agentOptions`      | `https.AgentOptions` | N        |                            | TLS / socket options for the HTTP agent. See [TLS and internal certificates](#tls-and-internal-certificates).    |
| `retry`             | `RetryOptions`       | N        |                            | Retry transient failures on read actions. See [Retrying transient failures](#retrying-transient-failures).       |

### Standalone actions

For single use, or to import only what you need, each action is also exported
as a factory. Call it with the same options object to get a reusable action:

```ts
import { getListContents } from '@b-jones-rfd/sp-rest-connect'

const fetchList = getListContents(siteConnectionOptions)
const items = await fetchList({ listName: 'Invoices' })
```

Every factory takes an optional `ConnectionContext` as its second argument
(see [the request digest](#write-operations-the-request-digest)), and throws
a `TypeError` for malformed options, as `createSiteConnection` does.

### Results

Every action resolves to a `Result<T>` and never throws:

```ts
type Result<T> = Success<T> | Failure

type Success<T> = { success: true; data: T }
type Failure = {
  success: false
  error: string // "Error in getListContents: HTTP 404: List 'Tasks' does not exist"
  code: FailureCode
  status?: number // HTTP status, for HTTP / AUTH failures (and PROTOCOL, when there was one)
  details?: { code?: string; message?: string } // SharePoint's own error, when it sent one
  retryAfterMs?: number // from a Retry-After header, when present
}
```

Check `success` to narrow, then branch on `code` rather than on the message
text:

| `code`            | Meaning                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| `HTTP`            | SharePoint answered with a non-2xx status (other than 401/403). See `status`/`details`.                            |
| `AUTH`            | 401 or 403 — bad credentials, NTLM rejected, or a missing/expired request digest.                                  |
| `PROTOCOL`        | The server can't do NTLMv2, or answered a request that has a body without asking for NTLM (the body was not sent). |
| `INVALID_REQUEST` | Refused before anything was sent: a target on another origin or with user info, or a malformed per-call option.    |
| `TIMEOUT`         | No bytes arrived for `timeout` ms (30 s by default).                                                               |
| `ABORTED`         | Cancelled through `signal`.                                                                                        |
| `NETWORK`         | DNS, connection or TLS failure before any response.                                                                |
| `PARSE`           | A 2xx response whose body was not in the expected shape.                                                           |
| `UNKNOWN`         | Anything else.                                                                                                     |

```ts
const res = await connection.addListItem({ listName, payload })
if (!res.success) {
  if (res.code === 'AUTH') await alertOps('credentials rejected')
  else if (res.code === 'TIMEOUT' || res.code === 'NETWORK') await retryLater()
  else log.error(res.error, res.details)
}
```

`error` is always a human-readable message prefixed with the action name, for
logging.

### Write operations: the request digest

SharePoint requires an `X-RequestDigest` header on every write. The connection
takes care of it: the first write fetches a digest from `/_api/contextinfo`,
caches it until a minute before SharePoint says it expires (30 minutes by
default), and if SharePoint still rejects it with 403 the digest is refreshed
and the write retried once. Concurrent writes share a single fetch.

To manage the digest yourself, pass `requestDigest` explicitly — the cache is
then bypassed, and no automatic retry happens. `getFormDigestValue()` fetches
one.

Standalone action factories each keep their own cache. To share one, create a
context and pass it as the second argument:

```ts
import {
  createConnectionContext,
  addListItem,
  deleteListItem,
} from '@b-jones-rfd/sp-rest-connect'

const ctx = createConnectionContext(options)
const add = addListItem(options, ctx)
const remove = deleteListItem(options, ctx) // shares add's digest
```

To check credentials at startup, use `testConnection({})`: one authenticated
`GET` of the site URL.

### Creating and updating items

`addListItem` and `updateListItem` take a plain object. SharePoint needs the
list's entity type (`__metadata.type`) on the body; the connection looks it up
with `getListItemType` the first time it sees a list and caches it:

```ts
await connection.addListItem({
  listName: 'Invoices',
  payload: { Title: 'INV-1042', Amount: 1250 },
})

await connection.updateListItem({
  listName: 'Invoices',
  spId: 17,
  patch: { Amount: 1300 },
})
```

Include `__metadata: { type: 'SP.Data.InvoicesListItem' }` in the object
yourself to skip the lookup. `addListItem` resolves to the created item as
SharePoint returned it, with its new `Id`; pass a type parameter for the rest
of the shape (`addListItem<Invoice>(...)`).

`updateListItem` is a partial update (OData `MERGE` with `If-Match: *`): only
the fields in `patch` change, and the last writer wins.

### Large files

`addDocumentToLibrary` accepts a `Readable` as `payload`, and
`getDocumentStreamFromLibrary` returns one, so files never have to fit in
memory:

```ts
import { createReadStream, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

const { size } = await stat('backup.zip')
await connection.addDocumentToLibrary({
  folder: 'Shared Documents/Archive',
  fileName: 'backup.zip',
  payload: createReadStream('backup.zip'),
  contentLength: size, // optional; without it the upload is chunked
})

const download = await connection.getDocumentStreamFromLibrary({
  folder: 'Shared Documents/Archive',
  fileName: 'backup.zip',
})
if (download.success)
  await pipeline(download.data, createWriteStream('restored.zip'))
```

A stream can only be sent once, so if the managed digest turns out to be stale
mid-upload the write fails with code `AUTH` instead of being retried; call
again. HTTP errors on a download are reported as a `Failure` before any
stream is returned.

### Uploading without overwriting

By default `addDocumentToLibrary` replaces a file that already has the same
name. Pass `overwrite: false` to write only when the name is free. The check
and the write are one call, so a file someone else adds in between is never
overwritten. SharePoint refuses the upload with HTTP 400, which arrives as an
`HTTP` failure like any other bad request; `isFileExistsFailure` tells this
refusal apart:

```ts
import { isFileExistsFailure } from '@b-jones-rfd/sp-rest-connect'

const res = await connection.addDocumentToLibrary({
  folder: 'Shared Documents/Reports',
  fileName: 'q1.pdf',
  payload,
  overwrite: false,
})
if (!res.success && isFileExistsFailure(res)) {
  // The name is taken; nothing was written.
}
```

To ask without writing, `checkDocumentExistsInLibrary({ folder, fileName })`
resolves to `true` or `false` without downloading the file.

### Attachments

`getListItem` takes `params`, so an item can be read together with its
attachment list. `getAttachmentsFromListItem` lists them on their own, and
`getAttachmentStreamFromListItem` downloads one as a `Readable`, like
`getDocumentStreamFromLibrary`:

```ts
const list = await connection.getAttachmentsFromListItem<{ FileName: string }>({
  listName: 'Tasks',
  spId: 7,
})
if (list.success) {
  for (const { FileName } of list.data) {
    const res = await connection.getAttachmentStreamFromListItem({
      listName: 'Tasks',
      spId: 7,
      fileName: FileName,
    })
    if (res.success) await pipeline(res.data, createWriteStream(FileName))
  }
}
```

SharePoint sends attachments, like library files, chunked as
`application/octet-stream` with no length, so take the type from the file
name. The attachment list carries `FileName` and `ServerRelativeUrl`, not
sizes.

### Folders

Every `folder` argument is relative to `serverRelativeUrl` and starts with the
library name: `'Shared Documents'`, `'Shared Documents/Reports/2026'`.

`createFolderInLibrary` needs the parent to exist.
`ensureFolderInLibrary` creates every missing folder in a path from the top
down, and succeeds when the whole path is already there:

```ts
const folder = await connection.ensureFolderInLibrary({
  folder: 'Shared Documents/Reports/2026/Q1',
})
```

The first segment is the library, which is never created: a missing library
is SharePoint's error from creating the folder below it. A path needs at least
one folder below the library, and no empty segments. Each level is checked
before it is created; if another process creates the same level in between,
the result is whatever SharePoint answers to that create.

### Typing results

The reads that return items (`getListContents`, `getFolderContents`,
`getListItem`, `queryListItems`, `getAttachmentsFromListItem`, `getListInfo`,
`getListFields`, the next-page actions, and the `getAll*` and `iterate*`
helpers) take a type parameter for the item shape. On its own it
is an assertion, not validation: SharePoint's JSON is not checked against it.

```ts
type Task = { Id: number; Title: string; Status: 'Open' | 'Done' }

const res = await connection.getListContents<Task>({
  listName: 'Tasks',
  params,
})
if (res.success) res.data.filter((t) => t.Status === 'Open')
```

To check the items, pass `parse`: it gets each item and returns it typed, or
throws to reject it. A rejected item fails the call with `PARSE`, naming the
item. `T` is inferred from `parse`, and a schema library's `parse` fits as is:

```ts
const res = await connection.getListContents({
  listName: 'Tasks',
  parse: (item) => TaskSchema.parse(item), // e.g. a zod schema
})
```

`addListItem` takes `parse` too, for the created item; `Id` is kept.

### Paging

SharePoint returns at most `$top` items per response (100 if you don't set
it) and, when more remain, a `nextLink`. You have three ways to deal with it:

```ts
// 1. Everything, in one array. Fails as a whole if any page fails.
const all = await connection.getAllListContents<Task>({
  listName: 'Tasks',
  params,
})

// 2. Page by page, as an async iterator. Ends after the last page or the first failure.
for await (const page of connection.iterateListContents<Task>({
  listName: 'Tasks',
})) {
  if (!page.success) throw new Error(page.error)
  process(page.data)
}

// 3. Manually: a single page exposes `nextLink`, which `getNextListContentsPage` follows.
const first = await connection.getListContents<Task>({ listName: 'Tasks' })
if (first.success && first.nextLink) {
  const second = await connection.getNextListContentsPage<Task>({
    nextLink: first.nextLink,
  })
}
```

`getAllFolderContents` / `iterateFolderContents` do the same for document
library folders, and `getNextFolderContentsPage` follows a folder's
`nextLink`. `getNextPage` follows either; the per-list actions only differ in
the name their failures carry. Both `getAll*` and `iterate*` accept
`maxPages` to cap the walk.

A `nextLink` is resolved against the site URL. One on another origin, or
carrying user info, is refused with `INVALID_REQUEST` before anything is
sent, so your credentials are never sent elsewhere.

### Retrying transient failures

Set `retry` on the connection to retry **read** actions that fail with
`NETWORK`, `TIMEOUT`, or HTTP 429/502/503/504. Writes are never retried
automatically — a retried `addListItem` could create duplicates.
`ensureFolderInLibrary` retries its existence checks but never its creates.

```ts
const connection = createSiteConnection({
  ...options,
  retry: { retries: 3, baseDelayMs: 300, maxDelayMs: 5000 },
})
```

Delays grow exponentially with full jitter and stop early if the request's
`signal` aborts. When SharePoint sends a `Retry-After` header (429/503), that
wait is used instead — or, if it is longer than `maxDelayMs`, retrying stops
and the failure comes back with `retryAfterMs` set so you can decide. Pass
`retryOn(failure, attempt)` to change what counts as retryable;
`isTransientFailure` (the default) is exported if you want to extend it.

### CAML queries and the 5,000-item threshold

`$filter` on an unindexed column fails once a list passes SharePoint's list
view threshold (5,000 items by default). `queryListItems` sends a CAML query
to `GetItems` instead, which SQL Server evaluates against indexed columns:

```ts
const open = await connection.queryListItems<Task>({
  listName: 'Tasks',
  viewXml: `<View>
    <Query><Where><Eq><FieldRef Name='Status'/><Value Type='Text'>Open</Value></Eq></Where></Query>
    <RowLimit>500</RowLimit>
  </View>`,
  params: new URLSearchParams({ $select: 'Id,Title,Status' }),
})
```

Page by putting `<RowLimit>` in the view and passing `pagingInfo` built from
the last item of the previous page — `Paged=TRUE&p_ID=${last.Id}` when the view
is ordered by ID (the default). `GetItems` is a POST, so the managed request
digest is used; it is still treated as a read for `retry` purposes.

### Batching requests

`batch` sends several REST calls in one round trip (SharePoint 2016 and
later; 2013 has no `$batch` endpoint). Reads go as individual parts;
consecutive writes are grouped into one changeset, which SharePoint applies
atomically. Each sub-request gets its own response — a failing one does not
fail the batch, so check `ok`:

```ts
const res = await connection.batch({
  requests: [
    { method: 'GET', path: `_api/web/lists/GetByTitle('Tasks')/items?$top=5` },
    {
      method: 'POST',
      path: `_api/web/lists/GetByTitle('Tasks')/items`,
      body: { __metadata: { type }, Title: 'A' },
    },
    {
      method: 'MERGE',
      path: `_api/web/lists/GetByTitle('Tasks')/items(7)`,
      body: { __metadata: { type }, Title: 'B' },
    },
    { method: 'DELETE', path: `_api/web/lists/GetByTitle('Tasks')/items(8)` },
  ],
})
if (res.success) {
  const [list, created, merged, deleted] = res.data
  if (created.ok) console.log((created.json as { Id: number }).Id)
}
```

`path` is resolved against the site URL: `_api/...` is under the site,
`/_api/...` is the server root, and an absolute URL is used as is. A path on
another origin, or carrying user info, refuses the whole batch with
`INVALID_REQUEST` before anything is sent. Defaults per sub-request: `Accept: application/json;odata=nometadata`,
`Content-Type: application/json;odata=verbose` when there is a body, and
`If-Match: *` on `MERGE`/`PATCH`/`DELETE`; override any of them with `headers`.
Bodies that create or merge list items still need `__metadata.type` — the
batch does not resolve entity types for you (`getListItemType` does).

### Common options

Every action accepts:

- `timeout` — socket **inactivity** timeout in milliseconds. The request fails
  with code `TIMEOUT` when no bytes arrive for this long. It is not a cap on
  total duration; a slow but steady download never times out. Must be a
  positive integer; defaults to 30 000 ms for each leg of the handshake.
- `signal` — an `AbortSignal`. Aborting yields a `Failure` with code
  `ABORTED`. For a hard deadline on the whole call, use
  `signal: AbortSignal.timeout(30_000)`.

`getDocumentFromLibrary` additionally accepts `binary` (default `true`), which
returns the file as a `Buffer`; there is no reason to turn it off.

Options are checked before anything is sent. A missing or malformed value (an
empty `listName`, an `spId` that isn't a positive integer, a `timeout` of `0`)
is an `INVALID_REQUEST` failure naming the option. `null` options count as
none, and options an action doesn't take are ignored.

### TLS and internal certificates

On-premises SharePoint is usually behind a certificate from an internal CA.
Rather than setting `NODE_TLS_REJECT_UNAUTHORIZED=0` process-wide, pass the CA
to the connection:

```ts
import { readFileSync } from 'node:fs'

const connection = createSiteConnection({
  ...options,
  agentOptions: { ca: readFileSync('/etc/ssl/corp-root-ca.pem') },
})
```

`agentOptions` accepts anything `https.Agent` does — `ca`, `cert`/`key` for
client certificates, `rejectUnauthorized`, `localAddress`, a custom `lookup`,
and so on — except `keepAlive` and `maxSockets`, which the NTLM handshake
fixes. The agent is created per request and destroyed afterwards.

### Special characters

List titles, folder paths and file names are percent-encoded and have
apostrophes doubled for OData automatically, so `"Bob's Tasks"` and
`'Shared Documents/Q1 2026'` work as written.

## API

Full generated reference:
**[b-jones-rfd.github.io/sp-rest-connect](https://b-jones-rfd.github.io/sp-rest-connect/)**.

All option types are exported (`AddListItemOptions`, `GetListContentsOptions`,
…) and every member below is documented inline, so hovering in your editor
shows the same details. Every write action also accepts the common
`requestDigest` option (managed automatically when omitted); `listName` is the
list's display title. The reads marked `<T>`, and `addListItem`, also accept
`parse` (see [Typing results](#typing-results)).

### Lists

| Action                                                           | Required options    | `data`                                                                                      |
| ---------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------- |
| `getListContents<T>({ listName, params? })`                      | —                   | `T[]` — one page; `nextLink` set when more remain. ≤ 100 items without `$top`.              |
| `getAllListContents<T>({ listName, params?, maxPages? })`        | —                   | `T[]` — every page concatenated.                                                            |
| `iterateListContents<T>({ listName, params?, maxPages? })`       | —                   | async iterator of `PageResult<T>`.                                                          |
| `getNextListContentsPage<T>({ nextLink })`                       | —                   | `T[]` — the linked page of a list; same-origin links only.                                  |
| `getNextPage<T>({ nextLink })`                                   | —                   | `T[]` — the linked page of a list or folder; same-origin links only.                        |
| `queryListItems<T>({ listName, viewXml, pagingInfo?, params? })` | —                   | `T[]` — CAML query results via `GetItems`.                                                  |
| `getListItem<T>({ listName, spId, params? })`                    | —                   | `T` — the item object; `$expand=AttachmentFiles` adds its attachments.                      |
| `getListItemType({ listName })`                                  | —                   | `string` — e.g. `'SP.Data.InvoicesListItem'`.                                               |
| `getListInfo<T>({ listName, params? })`                          | —                   | `T` — the list's properties, e.g. `RootFolder/ServerRelativeUrl` with `$expand=RootFolder`. |
| `getListFields<T>({ listName, params? })`                        | —                   | `T[]` — the list's fields (`InternalName`, `TypeAsString`, …).                              |
| `addListItem<T>({ listName, payload })`                          | `payload`: object   | `T & { Id: number }` — the created item.                                                    |
| `updateListItem({ listName, spId, patch })`                      | `patch`: object     | `string` — the serialised patch (SharePoint returns no body).                               |
| `deleteListItem({ listName, spId })`                             | —                   | `''`                                                                                        |
| `addAttachmentToListItem({ listName, spId, fileName, payload })` | `payload`: `Buffer` | `string` — server-relative URL of the attachment.                                           |
| `getAttachmentsFromListItem<T>({ listName, spId, params? })`     | —                   | `T[]` — the item's attachments (`FileName`, `ServerRelativeUrl`); `[]` when it has none.    |
| `getAttachmentStreamFromListItem({ listName, spId, fileName })`  | —                   | `Readable` — attachment contents, unbuffered.                                               |

### Document libraries

| Action                                                                            | Required options                | `data`                                                                                                          |
| --------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `getFolderContents<T>({ folder, params? })`                                       | —                               | `T[]` — one page of `SP.File` objects (`Name`, `Length`, …); `nextLink` when more remain.                       |
| `getAllFolderContents<T>({ folder, params?, maxPages? })`                         | —                               | `T[]` — every page concatenated.                                                                                |
| `iterateFolderContents<T>({ folder, params?, maxPages? })`                        | —                               | async iterator of `PageResult<T>`.                                                                              |
| `getNextFolderContentsPage<T>({ nextLink })`                                      | —                               | `T[]` — the linked page of a folder; same-origin links only.                                                    |
| `getDocumentFromLibrary({ folder, fileName })`                                    | —                               | `Buffer` — file contents.                                                                                       |
| `getDocumentStreamFromLibrary({ folder, fileName })`                              | —                               | `Readable` — file contents, unbuffered.                                                                         |
| `checkFolderExistsInLibrary({ folder })`                                          | —                               | `boolean` — a missing folder is a successful `false`.                                                           |
| `checkDocumentExistsInLibrary({ folder, fileName })`                              | —                               | `boolean` — a missing file is a successful `false`; the file is not downloaded.                                 |
| `createFolderInLibrary({ folder })`                                               | parent must exist               | `string` — server-relative URL of the new folder.                                                               |
| `ensureFolderInLibrary({ folder })`                                               | library must exist              | `string` — server-relative URL of the folder; missing folders below the library are created.                    |
| `addDocumentToLibrary({ folder, fileName, payload, contentLength?, overwrite? })` | `payload`: `Buffer \| Readable` | `string` — server-relative URL. Replaces an existing file unless `overwrite: false`; see `isFileExistsFailure`. |
| `deleteDocumentFromLibrary({ folder, fileName })`                                 | —                               | `string` — the deleted `fileName`.                                                                              |

### Batching

| Action                | Required options | `data`                                                                            |
| --------------------- | ---------------- | --------------------------------------------------------------------------------- |
| `batch({ requests })` | SharePoint 2016+ | `BatchResponse[]` — `{ status, ok, headers, body, json? }` per request, in order. |

### Authentication

| Action                   | `data`                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| `getFormDigestValue({})` | `string` — a request digest, if you want to manage `requestDigest` yourself.                        |
| `testConnection({})`     | `undefined` — the credentials work. `AUTH` if they don't, `PROTOCOL` if the server can't do NTLMv2. |

### Errors

`SpRestError` and `parseSharePointError(body)` are exported. The former is
what the internal transport throws on a non-2xx response before an action
turns it into a `Failure`; the latter extracts `{ code, message }` from either
OData error-body shape.

`isFileExistsFailure(failure)` is `true` when SharePoint refused an
`overwrite: false` upload because the file exists (an `HTTP` 400 whose
`details.code` starts `-2130575338`), and `false` for any other failure. See
[Uploading without overwriting](#uploading-without-overwriting).

The NTLM transport itself is not part of the public API; it is
[`@b-jones-rfd/ntlm-handshake`](https://github.com/B-Jones-RFD/ntlm-handshake).
For a SharePoint endpoint this package does not wrap, send the request through
`@b-jones-rfd/ntlm-handshake` directly, or open an issue asking for it.

## Migrating to 6.0

- **ESM only, Node 22.12 or later.** Upgrade Node first. CommonJS projects can
  still `require()` the package on 22.12 and later.
- **`hostname` is now `workstation`, and defaults to `''`.** Rename the
  option. Leave it out to send no workstation name (your host name was sent
  before); set `workstation: os.hostname()` to keep the old behaviour.
- **`getAuthToken` is gone.** Use `testConnection({})` to check credentials.
- **`username` may carry the domain.** `CORP\jsmith` and `jsmith@corp.local`
  are split into user and domain; an explicit `domain` still wins.
- **`password` must not be empty.** An empty one throws a `TypeError` when the
  connection is created.
- **Requests time out after 30 s of silence by default.** Pass a larger
  `timeout` per call if you need one. A `timeout` of `0` or less is now an
  `INVALID_REQUEST` failure rather than "no timeout".
- **Two new `FailureCode` values:** `PROTOCOL` (the server can't do NTLMv2)
  and `INVALID_REQUEST` (the call was refused before anything was sent). An
  exhaustive `switch` on `code` needs both cases. Problems that were `UNKNOWN`
  before, such as an NTLMv1-only server, are now `PROTOCOL`.
- **A write that SharePoint doesn't challenge now fails.** Before, its body was
  never sent and the unauthenticated answer was returned as if the write had
  succeeded; now it is a `PROTOCOL` failure.
- **Malformed options are refused before anything is sent.** A value that
  used to be passed through, such as an `spId` of `0` or an empty
  `listName`, is now an `INVALID_REQUEST` failure naming the option, and a
  non-object `payload` is `INVALID_REQUEST` rather than `UNKNOWN`. Handle
  `INVALID_REQUEST` where you handled `UNKNOWN`.
- **Refused targets are `INVALID_REQUEST`.** A `nextLink` or batch `path` on
  another origin was `UNKNOWN`; one carrying user info was sent. Both are
  now refused with `INVALID_REQUEST`.
- **A batch `path` that starts with `/` means the server root.** Drop the
  leading slash (`_api/web/…`) to stay under the site.
- **Standalone factories and `createConnectionContext` throw a `TypeError`
  for malformed options**, as `createSiteConnection` always has. Before, they
  returned an action that failed when called.

## Migrating to 5.0

- **`accessToken` is gone.** Use `requestDigest`, or omit it and let the
  connection manage the digest.
- **`addListItem` / `updateListItem` take objects only.** Replace
  `payload: JSON.stringify({ __metadata: { type }, ... })` with
  `payload: { ... }` — the entity type is resolved for you.
- **`addListItem` resolves to the created item**, not a JSON string. Replace
  `JSON.parse(res.data).Id` with `res.data.Id`.
- **The NTLM helpers (`get`, `post`, `auth`, `request`, message builders) are
  no longer exported.**

Everything added in 4.x — structured `Failure` codes, `signal`, `agentOptions`,
`retry`, typed reads, paging, the managed digest, streams — is unchanged.

## Contributing

This is a personal project, published so it can be installed; it isn't
accepting contributions. Bug reports are welcome as
[GitHub issues](https://github.com/B-Jones-RFD/sp-rest-connect/issues).
Report security problems privately; see [SECURITY.md](./SECURITY.md).

To build it locally:

```sh
pnpm install
pnpm dev            # vitest in watch mode
pnpm run ci         # lint, test, build, package checks, TypeScript floor
pnpm run docs       # generate the API reference into docs/
```

## Versioning

[SemVer](https://semver.org/). See the [CHANGELOG](CHANGELOG.md) for release notes and breaking changes.

## License

[MIT](LICENSE)

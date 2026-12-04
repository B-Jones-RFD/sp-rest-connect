import type { AgentOptions } from 'node:https'
import type { Readable } from 'node:stream'

/**
 * Public types for `@b-jones-rfd/sp-rest-connect`.
 *
 * Every action resolves to a {@link Result} and never throws: check
 * `result.success` to narrow to {@link Success} or {@link Failure}.
 */

/** Successful action result. The payload is in `data`. */
export type Success<T> = { success: true; data: T }

/**
 * Classification of a {@link Failure}. Branch on this rather than on the
 * `error` text.
 *
 * - `HTTP`    — SharePoint answered with a non-2xx status other than 401/403. See `status` and `details`.
 * - `AUTH`    — 401 or 403: bad credentials, NTLM rejected, or an expired/missing request digest.
 * - `PROTOCOL` — the server can't do NTLMv2: it offered no NTLM, sent a malformed challenge, offered only NTLMv1, or didn't ask for NTLM on a request that has a body (which is then never sent).
 * - `INVALID_REQUEST` — the call was refused before anything was sent: a target on another origin or with user info, or a malformed per-call option.
 * - `TIMEOUT` — the socket was idle longer than `timeout`.
 * - `ABORTED` — the request was cancelled through `signal`.
 * - `NETWORK` — DNS, connection or TLS failure before a response arrived.
 * - `PARSE`   — SharePoint answered 2xx but the body was not in the expected shape.
 * - `UNKNOWN` — anything else.
 */
export type FailureCode =
  | 'HTTP'
  | 'AUTH'
  | 'PROTOCOL'
  | 'INVALID_REQUEST'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK'
  | 'PARSE'
  | 'UNKNOWN'

/** The `error` object SharePoint returns in a failed response body, when present. */
export type SharePointError = {
  /** SharePoint error code, e.g. `'-2130575338, Microsoft.SharePoint.SPException'`. */
  code?: string
  /** Human-readable message from SharePoint. */
  message?: string
}

/**
 * Failed action result.
 *
 * `error` is a human-readable message prefixed with the action name, for
 * logging. `code` classifies the failure; `status` and `details` are present
 * for `HTTP`/`AUTH` failures when SharePoint supplied them.
 */
export type Failure = {
  /** Always `false`; narrow on it. */
  success: false
  /** `Error in <action>: …`, for logging. Never branch on it. */
  error: string
  /** What went wrong. Branch on this. */
  code: FailureCode
  /** HTTP status code, for `HTTP` and `AUTH` failures, and `PROTOCOL` failures that came with one. */
  status?: number
  /** Parsed SharePoint error body, when the response carried one. */
  details?: SharePointError
  /**
   * How long the server asked clients to wait before retrying, from a
   * `Retry-After` header (429/503). The retry logic honours it.
   */
  retryAfterMs?: number
}

/**
 * Discriminated union returned by every action.
 *
 * @example
 * const res = await connection.getListContents({ listName: 'Tasks' })
 * if (res.success) console.log(res.data) // unknown[]
 * else console.error(res.error)         // string
 */
export type Result<T> = Success<T> | Failure

/** An asynchronous SharePoint operation bound to a site connection. */
export type Action<TConfig, TResponse> = (
  options: TConfig
) => Promise<Result<TResponse>>

/**
 * A successful page of results. `nextLink` is present when SharePoint has
 * more items than it returned (it caps a response at `$top`, or 100 by
 * default); pass it to {@link SiteConnection.getNextPage}, or use
 * `getAllListContents` / `iterateListContents` to follow it automatically.
 */
export type Page<T> = Success<T[]> & { nextLink?: string }

/** Result of a paged read: a {@link Page} or a {@link Failure}. */
export type PageResult<T> = Page<T> | Failure

/**
 * Checks the items a read returns. Accepted by every read whose item type
 * you choose, and by `addListItem` for the created item.
 */
export type ParseOptions<T> = {
  /**
   * Checks one item and returns it typed; throw to reject it, and the call
   * fails with `PARSE` naming the item. Without it, items are returned as
   * `T` unchecked. A schema library's `parse` fits as is.
   * @example
   * connection.getListContents({ listName: 'Tasks', parse: (item) => TaskSchema.parse(item) })
   */
  parse?: (item: unknown) => T
}

/**
 * A read action whose item type the caller chooses. Pass `parse` to check
 * each item ({@link ParseOptions}); without it, `T` is an unchecked
 * assertion and SharePoint's JSON is not validated against it.
 *
 * @example
 * type Task = { Id: number; Title: string }
 * const res = await connection.getListContents<Task>({ listName: 'Tasks' })
 * if (res.success) res.data[0].Title // string
 */
export type PagedAction<TConfig> = <T = unknown>(
  options: TConfig & ParseOptions<T>
) => Promise<PageResult<T>>

/** A read action returning an array whose item type the caller chooses; `parse` checks each item. */
export type ItemsAction<TConfig> = <T = unknown>(
  options: TConfig & ParseOptions<T>
) => Promise<Result<T[]>>

/** A single-item read action whose result type the caller chooses; `parse` checks the item. */
export type TypedAction<TConfig> = <T = unknown>(
  options: TConfig & ParseOptions<T>
) => Promise<Result<T>>

/**
 * Yields one {@link PageResult} per request until SharePoint reports no more
 * pages, `maxPages` is reached, or a page fails (the failure is yielded, then
 * iteration ends). Never throws.
 */
export type PagedIterator<TConfig> = <T = unknown>(
  options: TConfig & ParseOptions<T>
) => AsyncGenerator<PageResult<T>, void, undefined>

/**
 * Opt-in retry for read actions. Writes are never retried automatically.
 * Delays use exponential backoff with full jitter:
 * `random(0, min(maxDelayMs, baseDelayMs * 2^attempt))`. When the server
 * sent `Retry-After`, that wait is used instead (no jitter); if it exceeds
 * `maxDelayMs`, retrying stops and the failure is returned with
 * `retryAfterMs` set so the caller can decide.
 */
export type RetryOptions = {
  /** Extra attempts after the first failure. @defaultValue `2` */
  retries?: number
  /** Base delay in milliseconds. @defaultValue `200` */
  baseDelayMs?: number
  /**
   * Upper bound on a single delay, including a server-requested
   * `Retry-After`. @defaultValue `5000`
   */
  maxDelayMs?: number
  /**
   * Decide whether a failed attempt should be retried. `attempt` is
   * 1-based. The default retries `NETWORK`, `TIMEOUT`, and `HTTP` with status
   * 429, 502, 503 or 504. `ABORTED` is never retried.
   */
  retryOn?: (failure: Failure, attempt: number) => boolean
}

/**
 * Connection and credential settings for an on-premises SharePoint site
 * (2013, 2016, 2019 or Subscription Edition). SharePoint Online is not
 * supported: it does not accept NTLM authentication.
 */
export type SiteConnectionOptions = {
  /**
   * Windows account name used for NTLM authentication (e.g. `'jsmith'`).
   * `DOMAIN\user` and `user@domain` are split into user and domain; an
   * explicit `domain` wins over either.
   */
  username: string
  /** Password for `username`; must not be empty. Read it from the environment rather than hard-coding it. */
  password: string
  /** SharePoint host name, without protocol or path (e.g. `'sharepoint.contoso.local'`). */
  site: string
  /**
   * Server-relative URL of the site (web), starting with `/` and without a
   * trailing slash (e.g. `'/sites/finance'`). All `folder` arguments are
   * resolved relative to this path.
   */
  serverRelativeUrl: string
  /** URL scheme. @defaultValue `'https'` */
  protocol?: 'https' | 'http'
  /**
   * NTLM (NetBIOS) domain of the account, e.g. `'CONTOSO'` — not a DNS name.
   * Leave it out for an account local to the server.
   * @defaultValue the domain in `username`, else `''`
   */
  domain?: string
  /**
   * Workstation name sent in the NTLM handshake. Empty sends none, so the
   * client's host name is not disclosed.
   * @defaultValue `''`
   */
  workstation?: string
  /**
   * Options for the per-request `http.Agent`/`https.Agent`, e.g. `ca` for an
   * internal certificate authority, `rejectUnauthorized`, `localAddress`, or
   * `lookup`. `keepAlive` and `maxSockets` are fixed by the NTLM handshake and
   * cannot be overridden.
   * @example
   * agentOptions: { ca: fs.readFileSync('corp-root-ca.pem') }
   */
  agentOptions?: AgentOptions
  /**
   * Retry transient failures on read actions (`get*`, `check*`,
   * `iterate*`). Off unless set; `{}` enables the defaults. Write actions are
   * never retried.
   * @example
   * retry: { retries: 3, baseDelayMs: 500 }
   */
  retry?: RetryOptions
}

/** Options accepted by every action in addition to its own parameters. */
export interface RequestOptions {
  /**
   * Socket inactivity timeout in milliseconds: the request fails with code
   * `TIMEOUT` if no bytes arrive for this long. It is not a cap on total
   * duration; use `signal` with `AbortSignal.timeout()` for that.
   * Must be a positive integer.
   * @defaultValue `30000`, per leg of the NTLM handshake
   */
  timeout?: number
  /**
   * Cancels the request. Abort yields a `Failure` with code `ABORTED`.
   * @example
   * connection.getListContents({ listName: 'Tasks', signal: AbortSignal.timeout(5000) })
   */
  signal?: AbortSignal
}

/**
 * Options for write actions.
 *
 * `requestDigest` is optional: when omitted, the connection fetches a digest
 * from `/_api/contextinfo`, caches it until shortly before it expires, and
 * transparently refreshes it (retrying the write once) if SharePoint rejects
 * it with 403. Pass your own value to bypass the cache.
 */
export type AuthenticatedRequestOptions = RequestOptions & {
  /**
   * SharePoint request digest (`X-RequestDigest`). Omit to let the connection
   * manage it; supply one from {@link SiteConnection.getFormDigestValue} to
   * take control yourself.
   */
  requestDigest?: string
}

/**
 * A list item to create or merge: a plain object of field values. The entity
 * type (`__metadata.type`) is looked up and cached per list when absent.
 */
export type ListItemPayload = Record<string, unknown>

/** The item SharePoint returns after a create: your fields plus the new `Id`. */
export type CreatedListItem<T = Record<string, unknown>> = T & { Id: number }

/** Options for {@link SiteConnection.addAttachmentToListItem}. */
export type AddAttachmentToListItemOptions = AuthenticatedRequestOptions & {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /** Integer `ID` of the list item. */
  spId: number
  /** Attachment file name, including extension. */
  fileName: string
  /** File contents. */
  payload: Buffer
}

/** Options for {@link SiteConnection.addDocumentToLibrary}. */
export type AddDocumentToLibraryOptions = AuthenticatedRequestOptions & {
  /**
   * Target folder path relative to `serverRelativeUrl`, starting with the
   * library name (e.g. `'Shared Documents/Reports'`).
   */
  folder: string
  /**
   * File name, including extension. An existing file with the same name is
   * overwritten unless `overwrite` is `false`.
   */
  fileName: string
  /**
   * Replace a file that already has this name. With `false`, SharePoint
   * refuses the upload with HTTP 400 when the name is taken; test the failure
   * with {@link isFileExistsFailure}. The check and the write are one call, so
   * a file added by someone else in between is never overwritten.
   * @defaultValue `true`
   */
  overwrite?: boolean
  /**
   * File contents. A `Readable` (e.g. `fs.createReadStream(path)`) is piped
   * to SharePoint without buffering it in memory. A stream can only be sent
   * once, so a 403 for a stale managed digest is not retried for streams;
   * supply `contentLength` when you know it, otherwise the upload is chunked.
   */
  payload: Buffer | Readable
  /** Byte length of a `Readable` payload, if known. Ignored for `Buffer`. */
  contentLength?: number
}

/** Options for {@link SiteConnection.addListItem}. */
export type AddListItemOptions = AuthenticatedRequestOptions & {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /**
   * The item's fields. The entity type is resolved via
   * {@link SiteConnection.getListItemType} and cached per list. Include
   * `__metadata: { type }` yourself to skip the lookup.
   */
  payload: ListItemPayload
}

/** Options for {@link SiteConnection.checkFolderExistsInLibrary}. */
export interface CheckFolderExistsInLibraryOptions extends RequestOptions {
  /** Folder path relative to `serverRelativeUrl` (e.g. `'Shared Documents/Reports'`). */
  folder: string
}

/** Options for {@link SiteConnection.checkDocumentExistsInLibrary}. */
export interface CheckDocumentExistsInLibraryOptions extends RequestOptions {
  /** Folder containing the file, relative to `serverRelativeUrl` (e.g. `'Shared Documents/Reports'`). */
  folder: string
  /** File name, including extension. */
  fileName: string
}

/** Options for {@link SiteConnection.createFolderInLibrary}. */
export type CreateFolderInLibraryOptions = AuthenticatedRequestOptions & {
  /**
   * Folder path to create, relative to `serverRelativeUrl`
   * (e.g. `'Shared Documents/Reports/2026'`). The parent folder must exist.
   */
  folder: string
}

/** Options for {@link SiteConnection.deleteDocumentFromLibrary}. */
export type DeleteDocumentFromLibraryOptions = AuthenticatedRequestOptions & {
  /** Folder containing the file, relative to `serverRelativeUrl`. */
  folder: string
  /** File name, including extension. */
  fileName: string
}

/** Options for {@link SiteConnection.deleteListItem}. */
export type DeleteListItemOptions = AuthenticatedRequestOptions & {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /** Integer `ID` of the list item. */
  spId: number
}

/** Options for {@link SiteConnection.ensureFolderInLibrary}. */
export type EnsureFolderInLibraryOptions = AuthenticatedRequestOptions & {
  /**
   * Folder path relative to `serverRelativeUrl`, starting with the library
   * name (e.g. `'Shared Documents/Reports/2026/Q1'`). The library must exist;
   * every folder below it that is missing is created. Needs at least one
   * folder below the library, and no empty segments.
   */
  folder: string
}

/** Options for {@link SiteConnection.getAttachmentsFromListItem}. */
export interface GetAttachmentsFromListItemOptions extends RequestOptions {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /** Integer `ID` of the list item. */
  spId: number
  /** OData query options, e.g. `new URLSearchParams({ $select: 'FileName,ServerRelativeUrl' })`. */
  params?: URLSearchParams
}

/** Options for {@link SiteConnection.getAttachmentStreamFromListItem}. */
export interface GetAttachmentStreamFromListItemOptions extends RequestOptions {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /** Integer `ID` of the list item. */
  spId: number
  /** Attachment file name, including extension. */
  fileName: string
}

/** Options for {@link SiteConnection.getDocumentFromLibrary}. */
export interface GetDocumentFromLibraryOptions extends RequestOptions {
  /** Folder containing the file, relative to `serverRelativeUrl`. */
  folder: string
  /** File name, including extension. */
  fileName: string
  /**
   * Return the file as a `Buffer`. Setting this to `false` decodes the body as
   * UTF-8 text, which fails the Buffer check and yields a `Failure`; there is
   * no reason to change it.
   * @defaultValue `true`
   */
  binary?: boolean
}

/** Options for {@link SiteConnection.getDocumentStreamFromLibrary}. */
export interface GetDocumentStreamFromLibraryOptions extends RequestOptions {
  /** Folder containing the file, relative to `serverRelativeUrl`. */
  folder: string
  /** File name, including extension. */
  fileName: string
}

/** Options for {@link SiteConnection.getFolderContents}. */
export interface GetFolderContentsOptions extends RequestOptions {
  /** Folder path relative to `serverRelativeUrl` (e.g. `'Shared Documents'`). */
  folder: string
  /** OData query options, e.g. `new URLSearchParams({ $select: 'Name,Length', $top: '500' })`. */
  params?: URLSearchParams
}

/** Options for {@link SiteConnection.getListFields}. */
export interface GetListFieldsOptions extends RequestOptions {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /**
   * OData query options, e.g.
   * `new URLSearchParams({ $select: 'InternalName,TypeAsString', $filter: 'Hidden eq false' })`.
   */
  params?: URLSearchParams
}

/** Options for {@link SiteConnection.getListInfo}. */
export interface GetListInfoOptions extends RequestOptions {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /**
   * OData query options, e.g.
   * `new URLSearchParams({ $select: 'Title,RootFolder/ServerRelativeUrl', $expand: 'RootFolder' })`.
   */
  params?: URLSearchParams
}

/** Options for {@link SiteConnection.getListContents}. */
export interface GetListContentsOptions extends RequestOptions {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /**
   * OData query options, e.g.
   * `new URLSearchParams({ $select: 'Id,Title', $filter: "Status eq 'Open'", $top: '200' })`.
   * Without `$top` SharePoint returns at most 100 items.
   */
  params?: URLSearchParams
}

/** Options for following a page's `nextLink` (see {@link Page}). */
export interface GetNextPageOptions extends RequestOptions {
  /** The `nextLink` from a previous page. Must point at the connection's own host. */
  nextLink: string
}

/** Extra options for the `getAll*` and `iterate*` helpers. */
export interface PagingOptions {
  /**
   * Stop after this many pages even if SharePoint reports more.
   * @defaultValue unlimited
   */
  maxPages?: number
}

/** Options for {@link SiteConnection.getAllListContents} and {@link SiteConnection.iterateListContents}. */
export type GetAllListContentsOptions = GetListContentsOptions & PagingOptions
/** Options for {@link SiteConnection.getAllFolderContents} and {@link SiteConnection.iterateFolderContents}. */
export type GetAllFolderContentsOptions = GetFolderContentsOptions &
  PagingOptions

/**
 * Options for a CAML query against a list. The request is a POST to
 * `GetItems`, so it needs a request digest (managed automatically).
 */
export type QueryListItemsOptions = AuthenticatedRequestOptions & {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /**
   * CAML `<View>` XML, e.g.
   * `<View><Query><Where><Eq><FieldRef Name='Status'/><Value Type='Text'>Open</Value></Eq></Where></Query><RowLimit>500</RowLimit></View>`.
   * Use indexed columns in `<Where>` to query lists above the 5,000-item
   * view threshold.
   */
  viewXml: string
  /**
   * Position token for the next page, e.g. `'Paged=TRUE&p_ID=500'` using the
   * `Id` of the last item returned (when the view is ordered by ID). Omit for
   * the first page.
   */
  pagingInfo?: string
  /** OData query options such as `$select` and `$expand` (`$filter`/`$top` belong in the CAML). */
  params?: URLSearchParams
}

/** HTTP method of a {@link BatchRequest}. `MERGE` and `PATCH` are equivalent. */
export type BatchMethod = 'GET' | 'POST' | 'PATCH' | 'MERGE' | 'DELETE'

/** One sub-request of a `$batch` call. */
export interface BatchRequest {
  /** HTTP method of the sub-request. */
  method: BatchMethod
  /**
   * Where the sub-request goes, resolved against the site URL by URL rules:
   * `_api/web/lists/GetByTitle('Tasks')/items?$top=5` is under the site,
   * `/_api/…` is the server root, and an absolute URL is used as is. It must
   * be on the connection's origin without user info, or the whole batch is
   * an `INVALID_REQUEST` failure.
   */
  path: string
  /**
   * Extra headers. Defaults: `Accept: application/json;odata=nometadata`,
   * `Content-Type: application/json;odata=verbose` when there is a body, and
   * `If-Match: *` for `PATCH`/`MERGE`/`DELETE`.
   */
  headers?: Record<string, string>
  /** JSON body (object) or pre-serialised string. */
  body?: string | Record<string, unknown>
}

/** Response to one {@link BatchRequest}, in request order. */
export interface BatchResponse {
  /** HTTP status of the sub-request. */
  status: number
  /** `true` for a 2xx status. */
  ok: boolean
  /** Lower-cased header names. */
  headers: Record<string, string>
  /** The sub-request's body, as text. */
  body: string
  /** Parsed body when the part is JSON and parses; otherwise `undefined`. */
  json?: unknown
}

/** Options for {@link SiteConnection.batch}. */
export type BatchOptions = AuthenticatedRequestOptions & {
  /** Sub-requests, executed in order. Consecutive writes share one changeset. */
  requests: BatchRequest[]
}

/** Options for {@link SiteConnection.getListItem}. */
export interface GetListItemOptions extends RequestOptions {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /** Integer `ID` of the list item. */
  spId: number
  /**
   * OData query options, e.g.
   * `new URLSearchParams({ $select: 'Id,Title,AttachmentFiles', $expand: 'AttachmentFiles' })`.
   */
  params?: URLSearchParams
}

/** Options for {@link SiteConnection.getListItemType}. */
export interface GetListItemTypeOptions extends RequestOptions {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
}

/** Options for {@link SiteConnection.updateListItem}. */
export type UpdateListItemOptions = AuthenticatedRequestOptions & {
  /** List display title, as shown in the SharePoint UI (not the URL segment). */
  listName: string
  /** Integer `ID` of the list item. */
  spId: number
  /**
   * The fields to change (OData MERGE: fields you omit are untouched). The
   * entity type is resolved and cached per list unless you include
   * `__metadata: { type }` yourself.
   */
  patch: ListItemPayload
}

/**
 * Caches a request digest for one site. Created by `createConnectionContext`.
 */
export interface DigestCache {
  /** A valid digest, fetching or refreshing it as needed. Concurrent callers share one fetch. */
  get(request: RequestOptions): Promise<Result<string>>
  /** Drop the cached digest so the next `get` fetches a fresh one. */
  invalidate(): void
}

/** Caches `ListItemEntityTypeFullName` per list. Created by `createConnectionContext`. */
export interface EntityTypeCache {
  get(listName: string, request: RequestOptions): Promise<Result<string>>
  /** Forget one list's type, or every list's when `listName` is omitted. */
  invalidate(listName?: string): void
}

/**
 * Per-site state shared by write actions: the managed request digest and the
 * entity-type lookup cache. `createSiteConnection` makes one and hands it to
 * every action it creates; standalone factories create their own unless you
 * pass one, so share a context to share the caches:
 *
 * @example
 * const ctx = createConnectionContext(options)
 * const add = addListItem(options, ctx)
 * const update = updateListItem(options, ctx)
 */
export interface ConnectionContext {
  /** The managed request digest, fetched once and shared by write actions. */
  digests: DigestCache
  /** Each list's entity type (`__metadata.type`), looked up once per list. */
  entityTypes: EntityTypeCache
}

/**
 * Creates an {@link Action} bound to a site. Call it once with your
 * {@link SiteConnectionOptions}, then call the returned action as many times
 * as needed. Every factory accepts an optional {@link ConnectionContext}:
 * write actions use it to share the managed digest and entity-type cache,
 * and reads accept it so shared state can be added without changing their
 * signatures.
 *
 * @throws {TypeError} When the options are malformed (checked at once, before any I/O).
 */
export type ActionFactory<TParams, TResponse> = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
) => Action<TParams, TResponse>

/**
 * All actions bound to one site. Create with `createSiteConnection`.
 *
 * Write actions need a request digest; the connection obtains, caches and
 * refreshes one automatically. Pass `requestDigest` yourself only if you want
 * to manage it (see {@link SiteConnection.getFormDigestValue}).
 */
export type SiteConnection = {
  /**
   * Attaches a file to an existing list item.
   *
   * `POST /_api/web/lists/GetByTitle('{listName}')/items('{spId}')/AttachmentFiles/add(FileName='{fileName}')`
   *
   * @returns `data` is the server-relative URL of the new attachment.
   */
  addAttachmentToListItem: Action<AddAttachmentToListItemOptions, string>
  /**
   * Uploads a file to a document library folder. `payload` may be a `Buffer`
   * or a `Readable`. An existing file with the same name is overwritten
   * unless `overwrite` is `false`; then SharePoint refuses the upload with an
   * `HTTP` 400 failure that {@link isFileExistsFailure} recognises, and the
   * existing file is left alone.
   *
   * `POST /_api/web/GetFolderByServerRelativeUrl('{serverRelativeUrl}/{folder}')/Files/add(url='{fileName}',overwrite={overwrite})`
   *
   * @returns `data` is the server-relative URL of the uploaded file.
   */
  addDocumentToLibrary: Action<AddDocumentToLibraryOptions, string>
  /**
   * Creates a list item.
   *
   * `POST /_api/web/lists/GetByTitle('{listName}')/items`
   *
   * @returns `data` is the created item as SharePoint returned it, typed as
   *   `T & { Id: number }` (unchecked beyond `Id` unless you pass `parse`).
   * @example
   * const created = await connection.addListItem<Task>({
   *   listName: 'Tasks',
   *   payload: { Title: 'Hello' },
   * })
   * if (created.success) console.log(created.data.Id)
   */
  addListItem: AddListItemAction
  /**
   * Checks whether a folder exists.
   *
   * `GET /_api/web/GetFolderByServerRelativeUrl('{serverRelativeUrl}/{folder}')/Exists`
   *
   * @returns `data` is `true` or `false`. A missing folder is a successful
   *   `false`, not a `Failure`.
   */
  checkFolderExistsInLibrary: Action<CheckFolderExistsInLibraryOptions, boolean>
  /**
   * Checks whether a file exists, without downloading it.
   *
   * `GET /_api/web/GetFileByServerRelativeUrl('{serverRelativeUrl}/{folder}/{fileName}')?$select=Name`
   *
   * @returns `data` is `true` or `false`. A missing file (HTTP 404) is a
   *   successful `false`, not a `Failure`; any other error stays a `Failure`.
   * @example
   * const res = await connection.checkDocumentExistsInLibrary({ folder: 'Shared Documents/Reports', fileName: 'q1.pdf' })
   * if (res.success && !res.data) console.log('not uploaded yet')
   */
  checkDocumentExistsInLibrary: Action<
    CheckDocumentExistsInLibraryOptions,
    boolean
  >
  /**
   * Creates a folder. The parent folder must already exist.
   *
   * `POST /_api/web/folders`
   *
   * @returns `data` is the server-relative URL of the new folder.
   */
  createFolderInLibrary: Action<CreateFolderInLibraryOptions, string>
  /**
   * Makes sure a folder path exists, creating each missing folder below the
   * library from the top down. The library itself (the first segment of
   * `folder`) is never created, and must exist.
   *
   * `GET /_api/web/GetFolderByServerRelativeUrl('{serverRelativeUrl}/{level}')/Exists`
   * for each level down to the first missing one, then
   * `POST /_api/web/folders` for that level and each below it.
   *
   * The checks are reads and follow `retry`; the creates are writes and are
   * never retried. If another process creates a level between its check and
   * its create, the result is whatever SharePoint answers to that create.
   *
   * @returns `data` is the folder's server-relative URL: as SharePoint gave
   *   it for the last folder created, or `{serverRelativeUrl}/{folder}` as
   *   passed when the whole path already existed. A failure at any level
   *   stops the walk and is returned.
   * @example
   * const folder = await connection.ensureFolderInLibrary({ folder: 'Shared Documents/Reports/2026/Q1' })
   * if (!folder.success) throw new Error(folder.error)
   */
  ensureFolderInLibrary: Action<EnsureFolderInLibraryOptions, string>
  /**
   * Deletes a file from a document library.
   *
   * `POST /_api/web/GetFileByServerRelativeUrl('{serverRelativeUrl}/{folder}/{fileName}')` with `X-HTTP-Method: DELETE`
   *
   * @returns `data` is the deleted `fileName`.
   */
  deleteDocumentFromLibrary: Action<DeleteDocumentFromLibraryOptions, string>
  /**
   * Deletes a list item.
   *
   * `POST /_api/web/lists/GetByTitle('{listName}')/items('{spId}')` with `X-HTTP-Method: DELETE`
   *
   * @returns `data` is an empty string.
   */
  deleteListItem: Action<DeleteListItemOptions, string>
  /**
   * Downloads a file.
   *
   * `GET /_api/web/GetFolderByServerRelativeUrl('{serverRelativeUrl}/{folder}')/Files('{fileName}')/$value`
   *
   * @returns `data` is the file contents as a `Buffer`.
   */
  getDocumentFromLibrary: Action<GetDocumentFromLibraryOptions, Buffer>
  /**
   * Downloads a file as a stream, without buffering it in memory.
   *
   * `GET /_api/web/GetFolderByServerRelativeUrl('{serverRelativeUrl}/{folder}')/Files('{fileName}')/$value`
   *
   * @returns `data` is a `Readable` of the file contents. HTTP and auth
   *   errors are still reported as a `Failure` before any stream is returned;
   *   a network drop mid-download surfaces as an `'error'` event on the stream.
   * @example
   * const res = await connection.getDocumentStreamFromLibrary({ folder: 'Shared Documents', fileName: 'big.iso' })
   * if (res.success) await pipeline(res.data, createWriteStream('big.iso'))
   */
  getDocumentStreamFromLibrary: Action<
    GetDocumentStreamFromLibraryOptions,
    Readable
  >
  /**
   * Lists a list item's attachments.
   *
   * `GET /_api/web/lists/GetByTitle('{listName}')/items('{spId}')/AttachmentFiles?{params}`
   *
   * @returns `data` is the OData `value` array, typed as `T[]`, checked by
   *   `parse` when you pass one. Each element has `FileName` and
   *   `ServerRelativeUrl` (no size). An item without attachments gives `[]`.
   */
  getAttachmentsFromListItem: ItemsAction<GetAttachmentsFromListItemOptions>
  /**
   * Downloads a list item attachment as a stream, without buffering it in
   * memory.
   *
   * `GET /_api/web/lists/GetByTitle('{listName}')/items('{spId}')/AttachmentFiles('{fileName}')/$value`
   *
   * @returns `data` is a `Readable` of the attachment. HTTP and auth errors
   *   are still reported as a `Failure` before any stream is returned; a
   *   network drop mid-download surfaces as an `'error'` event on the stream.
   * @example
   * const res = await connection.getAttachmentStreamFromListItem({ listName: 'Tasks', spId: 7, fileName: 'scan.pdf' })
   * if (res.success) await pipeline(res.data, createWriteStream('scan.pdf'))
   */
  getAttachmentStreamFromListItem: Action<
    GetAttachmentStreamFromListItemOptions,
    Readable
  >
  /**
   * Lists the files directly inside a folder (subfolders are not included).
   *
   * `GET /_api/web/GetFolderByServerRelativeUrl('{serverRelativeUrl}/{folder}')/Files?{params}`
   *
   * @returns `data` is the OData `value` array; each element is a SharePoint
   *   `SP.File` object (`Name`, `ServerRelativeUrl`, `Length`, `TimeLastModified`, …).
   *   `nextLink` is set when more files remain.
   */
  getFolderContents: PagedAction<GetFolderContentsOptions>
  /**
   * Like {@link SiteConnection.getFolderContents} but follows `nextLink`
   * until every file is collected (or `maxPages` is reached).
   *
   * @returns `data` is every file; if any page fails, the whole call is that
   *   `Failure` (no partial results).
   */
  getAllFolderContents: <T = unknown>(
    options: GetAllFolderContentsOptions & ParseOptions<T>
  ) => Promise<Result<T[]>>
  /**
   * Streams folder contents one page at a time. Yields each
   * {@link PageResult}; ends after the last page or the first failure.
   *
   * @example
   * for await (const page of connection.iterateFolderContents<SpFile>({ folder: 'Shared Documents' })) {
   *   if (!page.success) throw new Error(page.error)
   *   for (const file of page.data) console.log(file.Name)
   * }
   */
  iterateFolderContents: PagedIterator<GetAllFolderContentsOptions>
  /**
   * Obtains a request digest, required as `requestDigest` by every write
   * action.
   *
   * `POST /_api/contextinfo`
   *
   * @returns `data` is the `FormDigestValue` string. It expires (30 minutes
   *   by default); request a new one per batch of writes.
   */
  getFormDigestValue: Action<RequestOptions, string>
  /**
   * Queries one page of list items.
   *
   * `GET /_api/web/lists/GetByTitle('{listName}')/items?{params}`
   *
   * @returns `data` is the OData `value` array, typed as `T[]`, checked by `parse` when you pass one.
   *   `nextLink` is set when SharePoint has more items than it returned;
   *   pass it to {@link SiteConnection.getNextPage}, or use
   *   {@link SiteConnection.getAllListContents}.
   * @example
   * type Task = { Id: number; Title: string }
   * const params = new URLSearchParams({ $select: 'Id,Title', $top: '500' })
   * const res = await connection.getListContents<Task>({ listName: 'Tasks', params })
   */
  getListContents: PagedAction<GetListContentsOptions>
  /**
   * Reads a list's fields (columns).
   *
   * `GET /_api/web/lists/GetByTitle('{listName}')/fields?{params}`
   *
   * @returns `data` is the OData `value` array of `SP.Field` objects
   *   (`InternalName`, `TypeAsString`, `Hidden`, …), typed as `T[]`, checked
   *   by `parse` when you pass one.
   */
  getListFields: ItemsAction<GetListFieldsOptions>
  /**
   * Reads a list's properties.
   *
   * `GET /_api/web/lists/GetByTitle('{listName}')?{params}`
   *
   * @returns `data` is the `SP.List` object (`odata=nometadata`), typed as
   *   `T`, checked by `parse` when you pass one. Expand `RootFolder` for the
   *   list's URL, which survives a change of title.
   */
  getListInfo: TypedAction<GetListInfoOptions>
  /**
   * Like {@link SiteConnection.getListContents} but follows `nextLink` until
   * every item is collected (or `maxPages` is reached).
   *
   * @returns `data` is every item; if any page fails, the whole call is that
   *   `Failure` (no partial results).
   */
  getAllListContents: <T = unknown>(
    options: GetAllListContentsOptions & ParseOptions<T>
  ) => Promise<Result<T[]>>
  /**
   * Streams list items one page at a time. Yields each {@link PageResult};
   * ends after the last page or the first failure.
   *
   * @example
   * for await (const page of connection.iterateListContents<Task>({ listName: 'Tasks' })) {
   *   if (!page.success) throw new Error(page.error)
   *   for (const task of page.data) console.log(task.Title)
   * }
   */
  iterateListContents: PagedIterator<GetAllListContentsOptions>
  /**
   * Runs a CAML query against a list.
   *
   * `POST /_api/web/lists/GetByTitle('{listName}')/GetItems?{params}`
   *
   * Use this instead of `$filter` when a list exceeds the 5,000-item view
   * threshold: CAML `<Where>` clauses on indexed columns are evaluated by
   * SQL Server and are not subject to it. Page with `<RowLimit>` in the view
   * and `pagingInfo` built from the last item's `Id`.
   *
   * @returns `data` is the matching items, typed as `T[]`, checked by `parse` when you pass one.
   * @example
   * const open = await connection.queryListItems<Task>({
   *   listName: 'Tasks',
   *   viewXml: `<View><Query><Where><Eq><FieldRef Name='Status'/><Value Type='Text'>Open</Value></Eq></Where></Query><RowLimit>500</RowLimit></View>`,
   *   params: new URLSearchParams({ $select: 'Id,Title' }),
   * })
   */
  queryListItems: ItemsAction<QueryListItemsOptions>
  /**
   * Sends several REST requests in one round trip.
   *
   * `POST /_api/$batch`
   *
   * Requires SharePoint 2016 or later. Each sub-request gets its own
   * {@link BatchResponse}; a failing sub-request does not fail the batch, so
   * check `ok` on each. Consecutive writes are grouped into one changeset
   * (atomic on the server); reads are sent as individual parts.
   *
   * @returns `data` is one response per request, in order.
   * @example
   * const res = await connection.batch({
   *   requests: [
   *     { method: 'GET', path: `_api/web/lists/GetByTitle('Tasks')/items?$top=5` },
   *     { method: 'POST', path: `_api/web/lists/GetByTitle('Tasks')/items`, body: { __metadata: { type }, Title: 'A' } },
   *     { method: 'MERGE', path: `_api/web/lists/GetByTitle('Tasks')/items(7)`, body: { __metadata: { type }, Title: 'B' } },
   *   ],
   * })
   */
  batch: Action<BatchOptions, BatchResponse[]>
  /**
   * Fetches the page a previous result's `nextLink` points at, from a list or
   * a folder.
   *
   * `GET {nextLink}`
   *
   * The link is resolved against the site URL and must be on the
   * connection's own origin without user info; anything else is an
   * `INVALID_REQUEST` failure, so credentials are never sent elsewhere.
   */
  getNextPage: PagedAction<GetNextPageOptions>
  /**
   * Fetches the next page of list items from a
   * {@link SiteConnection.getListContents} result's `nextLink`. Same as
   * `getNextPage`, with failures reported under this name.
   *
   * `GET {nextLink}`
   */
  getNextListContentsPage: PagedAction<GetNextPageOptions>
  /**
   * Fetches the next page of folder files from a
   * {@link SiteConnection.getFolderContents} result's `nextLink`. Same as
   * `getNextPage`, with failures reported under this name.
   *
   * `GET {nextLink}`
   */
  getNextFolderContentsPage: PagedAction<GetNextPageOptions>
  /**
   * Reads a single list item by `ID`.
   *
   * `GET /_api/web/lists/GetByTitle('{listName}')/items('{spId}')?{params}`
   *
   * @returns `data` is the item object (`odata=nometadata`), typed as `T`, checked by `parse` when you pass one.
   */
  getListItem: TypedAction<GetListItemOptions>
  /**
   * Reads the list's entity type name, needed in `__metadata.type` when
   * creating or updating items.
   *
   * `GET /_api/web/lists/GetByTitle('{listName}')?$select=ListItemEntityTypeFullName`
   *
   * @returns `data` is e.g. `'SP.Data.TasksListItem'`.
   */
  getListItemType: Action<GetListItemTypeOptions, string>
  /**
   * Proves the credentials work: one authenticated `GET` of the site URL,
   * completing the NTLM handshake. Use it as a startup check.
   *
   * `GET {protocol}://{site}{serverRelativeUrl}/`
   *
   * @returns `data` is `undefined`. A wrong password is an `AUTH` failure; a
   *   server that can't do NTLMv2 is a `PROTOCOL` failure. A server that
   *   answers 2xx without asking for NTLM also succeeds, since nothing was
   *   refused.
   * @example
   * const res = await connection.testConnection({ signal: AbortSignal.timeout(5000) })
   * if (!res.success) throw new Error(res.error)
   */
  testConnection: Action<RequestOptions, void>
  /**
   * Partially updates a list item (OData MERGE with `If-Match: *`, so the
   * last write wins).
   *
   * `POST /_api/web/lists/GetByTitle('{listName}')/items('{spId}')` with `X-HTTP-Method: MERGE`
   *
   * @returns `data` echoes back the `patch` string; SharePoint returns no body
   *   for a successful MERGE.
   */
  updateListItem: Action<UpdateListItemOptions, string>
}

/** `addListItem`: the caller chooses the item shape; `Id` is always present. */
export type AddListItemAction = <T = Record<string, unknown>>(
  options: AddListItemOptions & ParseOptions<T>
) => Promise<Result<CreatedListItem<T>>>

/**
 * Factory for {@link AddListItemAction}.
 *
 * @throws {TypeError} When the options are malformed (checked at once, before any I/O).
 */
export type AddListItemActionFactory = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
) => AddListItemAction

/**
 * Factory for an {@link ItemsAction} that needs the write context (digest).
 *
 * @throws {TypeError} When the options are malformed (checked at once, before any I/O).
 */
export type ItemsActionFactory<TConfig> = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
) => ItemsAction<TConfig>

/**
 * Factory for a {@link PagedAction}.
 *
 * @throws {TypeError} When the options are malformed (checked at once, before any I/O).
 */
export type PagedActionFactory<TConfig> = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
) => PagedAction<TConfig>

/**
 * Factory for a {@link TypedAction}.
 *
 * @throws {TypeError} When the options are malformed (checked at once, before any I/O).
 */
export type TypedActionFactory<TConfig> = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
) => TypedAction<TConfig>

/** Signature of `createSiteConnection`. */
export type SiteConnectionFactory = (
  options: SiteConnectionOptions
) => SiteConnection

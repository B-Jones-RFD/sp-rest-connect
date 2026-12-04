/**
 * Type-checks the built package as a caller on the oldest supported TypeScript
 * would see it (pnpm run check:types-floor, after pnpm run build). Use every
 * export at least once, so each published declaration is checked.
 */
import {
  addAttachmentToListItem,
  addDocumentToLibrary,
  addListItem,
  batch,
  checkDocumentExistsInLibrary,
  checkFolderExistsInLibrary,
  createConnectionContext,
  createFolderInLibrary,
  createSiteConnection,
  deleteDocumentFromLibrary,
  deleteListItem,
  ensureFolderInLibrary,
  getAllFolderContents,
  getAllListContents,
  getAttachmentsFromListItem,
  getAttachmentStreamFromListItem,
  getDocumentFromLibrary,
  getDocumentStreamFromLibrary,
  getFolderContents,
  getFormDigestValue,
  getListContents,
  getListFields,
  getListInfo,
  getListItem,
  getListItemType,
  getNextPage,
  getNextFolderContentsPage,
  getNextListContentsPage,
  isFileExistsFailure,
  isTransientFailure,
  iterateFolderContents,
  iterateListContents,
  parseRetryAfter,
  parseSharePointError,
  queryListItems,
  SpRestError,
  testConnection,
  updateListItem,
  validateSiteConnectionOptions,
} from '@b-jones-rfd/sp-rest-connect'
import type {
  Action,
  ActionFactory,
  AddAttachmentToListItemOptions,
  AddDocumentToLibraryOptions,
  AddListItemAction,
  AddListItemActionFactory,
  AddListItemOptions,
  AuthenticatedRequestOptions,
  BatchMethod,
  BatchOptions,
  BatchRequest,
  BatchResponse,
  CheckDocumentExistsInLibraryOptions,
  CheckFolderExistsInLibraryOptions,
  ConnectionContext,
  CreatedListItem,
  CreateFolderInLibraryOptions,
  DeleteDocumentFromLibraryOptions,
  DeleteListItemOptions,
  DigestCache,
  EnsureFolderInLibraryOptions,
  EntityTypeCache,
  Failure,
  FailureCode,
  GetAllFolderContentsOptions,
  GetAllListContentsOptions,
  GetAttachmentsFromListItemOptions,
  GetAttachmentStreamFromListItemOptions,
  GetDocumentFromLibraryOptions,
  GetDocumentStreamFromLibraryOptions,
  GetFolderContentsOptions,
  GetListContentsOptions,
  GetListFieldsOptions,
  GetListInfoOptions,
  GetListItemOptions,
  GetListItemTypeOptions,
  GetNextPageOptions,
  ItemsAction,
  ItemsActionFactory,
  ListItemPayload,
  Page,
  PagedAction,
  PagedActionFactory,
  PagedIterator,
  PageResult,
  PagingOptions,
  ParseOptions,
  QueryListItemsOptions,
  RequestOptions,
  Result,
  RetryOptions,
  SharePointError,
  SiteConnection,
  SiteConnectionFactory,
  SiteConnectionOptions,
  Success,
  TypedAction,
  TypedActionFactory,
  UpdateListItemOptions,
} from '@b-jones-rfd/sp-rest-connect'
import type { Readable } from 'node:stream'

type Item = { Id: number; Title: string }
type Field = { InternalName: string; TypeAsString: string }
type Info = { RootFolder: { ServerRelativeUrl: string } }
type Attachment = { FileName: string; ServerRelativeUrl: string }

/** Never called: it exists so each value export is type-checked in use. */
export async function useEveryExport(
  options: SiteConnectionOptions,
  retry: RetryOptions
): Promise<void> {
  validateSiteConnectionOptions(options)
  const context: ConnectionContext = createConnectionContext(options)
  const factory: SiteConnectionFactory = createSiteConnection
  const connection: SiteConnection = factory({ ...options, retry })

  const list: PageResult<Item> = await getListContents(
    options,
    context
  )<Item>({
    listName: 'Tasks',
  })
  const all: Result<Item[]> = await getAllListContents(
    options,
    context
  )<Item>({
    listName: 'Tasks',
  })
  const folder: PageResult<unknown> = await getFolderContents(options)({
    folder: 'Shared Documents',
  })
  await getAllFolderContents(options)({ folder: 'Shared Documents' })
  for await (const page of iterateListContents(options)<Item>({
    listName: 'Tasks',
  }))
    void page
  for await (const page of iterateFolderContents(options)({
    folder: 'Shared Documents',
  }))
    void page
  if (list.success && list.nextLink)
    await getNextPage(options)<Item>({ nextLink: list.nextLink })
  if (list.success && list.nextLink)
    await getNextListContentsPage(options)<Item>({ nextLink: list.nextLink })
  await getNextFolderContentsPage(options, context)({ nextLink: '_api/web' })
  await queryListItems(options)<Item>({ listName: 'Tasks', viewXml: '<View/>' })
  await getListItem(options)<Item>({ listName: 'Tasks', spId: 1 })
  await getListItem(options)({
    listName: 'Tasks',
    spId: 1,
    params: new URLSearchParams({ $expand: 'AttachmentFiles' }),
  })
  const attachments: Result<Attachment[]> = await getAttachmentsFromListItem(
    options
  )<Attachment>({ listName: 'Tasks', spId: 1 })
  const attachment: Result<Readable> = await getAttachmentStreamFromListItem(
    options
  )({ listName: 'Tasks', spId: 1, fileName: 'a.txt' })
  const fields: Result<Field[]> = await getListFields(options)<Field>({
    listName: 'Tasks',
    params: new URLSearchParams({ $select: 'InternalName,TypeAsString' }),
  })
  const info: Result<Info> = await getListInfo(options)<Info>({
    listName: 'Tasks',
    params: new URLSearchParams({ $expand: 'RootFolder' }),
  })
  void [attachments, attachment, fields, info]
  const parsed: Result<Item> = await getListItem(options)({
    listName: 'Tasks',
    spId: 1,
    parse: (item): Item => item as Item,
  })
  void parsed
  await getListItemType(options)({ listName: 'Tasks' })
  const created: Result<CreatedListItem<Item>> = await addListItem(
    options,
    context
  )<Item>({ listName: 'Tasks', payload: { Title: 'A' } })
  await updateListItem(options)({
    listName: 'Tasks',
    spId: 1,
    patch: { Title: 'B' },
  })
  await deleteListItem(options)({ listName: 'Tasks', spId: 1 })
  await addAttachmentToListItem(options)({
    listName: 'Tasks',
    spId: 1,
    fileName: 'a.txt',
    payload: Buffer.from('a'),
  })
  await getDocumentFromLibrary(options)({
    folder: 'Shared Documents',
    fileName: 'a.txt',
  })
  await getDocumentStreamFromLibrary(options)({
    folder: 'Shared Documents',
    fileName: 'a.txt',
  })
  await checkFolderExistsInLibrary(options)({ folder: 'Shared Documents' })
  const exists: Result<boolean> = await checkDocumentExistsInLibrary(options)({
    folder: 'Shared Documents',
    fileName: 'a.txt',
  })
  const ensured: Result<string> = await ensureFolderInLibrary(
    options,
    context
  )({ folder: 'Shared Documents/2026/Q1' })
  void [exists, ensured]
  await createFolderInLibrary(options)({ folder: 'Shared Documents/New' })
  await addDocumentToLibrary(options)({
    folder: 'Shared Documents',
    fileName: 'a.txt',
    payload: Buffer.from('a'),
  })
  const upload = await addDocumentToLibrary(options)({
    folder: 'Shared Documents',
    fileName: 'a.txt',
    payload: Buffer.from('a'),
    overwrite: false,
  })
  if (!upload.success) {
    const taken: boolean = isFileExistsFailure(upload)
    void taken
  }
  await deleteDocumentFromLibrary(options)({
    folder: 'Shared Documents',
    fileName: 'a.txt',
  })
  const responses: Result<BatchResponse[]> = await batch(options)({
    requests: [{ method: 'GET', path: '_api/web' }],
  })
  await getFormDigestValue(options)({})
  await testConnection(options)({})

  const error = new SpRestError(404, '{}')
  const details: SharePointError | undefined = parseSharePointError(error.body)
  const wait: number | undefined = parseRetryAfter('5')
  if (!all.success) {
    const failure: Failure = all
    const code: FailureCode = failure.code
    isTransientFailure(failure)
    void code
  }
  void [connection, folder, created, responses, details, wait]
}

/** Every exported type, so each published declaration is checked. */
export type EveryType = [
  Action<GetListItemTypeOptions, string>,
  ActionFactory<GetListItemTypeOptions, string>,
  AddAttachmentToListItemOptions,
  AddDocumentToLibraryOptions,
  AddListItemAction,
  AddListItemActionFactory,
  AddListItemOptions,
  AuthenticatedRequestOptions,
  BatchMethod,
  BatchOptions,
  BatchRequest,
  BatchResponse,
  CheckDocumentExistsInLibraryOptions,
  CheckFolderExistsInLibraryOptions,
  ConnectionContext,
  CreatedListItem<Item>,
  CreateFolderInLibraryOptions,
  DeleteDocumentFromLibraryOptions,
  DeleteListItemOptions,
  DigestCache,
  EnsureFolderInLibraryOptions,
  EntityTypeCache,
  Failure,
  FailureCode,
  GetAllFolderContentsOptions,
  GetAllListContentsOptions,
  GetAttachmentsFromListItemOptions,
  GetAttachmentStreamFromListItemOptions,
  GetDocumentFromLibraryOptions,
  GetDocumentStreamFromLibraryOptions,
  GetFolderContentsOptions,
  GetListContentsOptions,
  GetListFieldsOptions,
  GetListInfoOptions,
  GetListItemOptions,
  GetListItemTypeOptions,
  GetNextPageOptions,
  ItemsAction<QueryListItemsOptions>,
  ItemsActionFactory<QueryListItemsOptions>,
  ListItemPayload,
  Page<Item>,
  PagedAction<GetListContentsOptions>,
  PagedActionFactory<GetListContentsOptions>,
  PagedIterator<GetListContentsOptions>,
  PageResult<Item>,
  PagingOptions,
  ParseOptions<Item>,
  QueryListItemsOptions,
  RequestOptions,
  Result<Item>,
  RetryOptions,
  SharePointError,
  SiteConnection,
  SiteConnectionFactory,
  SiteConnectionOptions,
  Success<Item>,
  TypedAction<GetListItemOptions>,
  TypedActionFactory<GetListItemOptions>,
  UpdateListItemOptions,
]

/**
 * Usage examples. Not part of the published package; type-checked by
 * `pnpm lint` so they stay in sync with the API.
 */
import {
  createSiteConnection,
  getListContents,
  isFileExistsFailure,
} from '@b-jones-rfd/sp-rest-connect'
import type { SiteConnectionOptions } from '@b-jones-rfd/sp-rest-connect'
import { createReadStream, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { env } from './env.ts'

// Settings come from the environment (SP_USERNAME, SP_PASSWORD, SP_SITE such
// as sharepoint.contoso.local, SP_SITE_PATH such as /sites/finance, and
// optionally SP_DOMAIN, the NetBIOS domain), so nothing secret is written here.
const siteConnectionOptions: SiteConnectionOptions = {
  username: env('SP_USERNAME'),
  password: env('SP_PASSWORD'),
  site: env('SP_SITE'),
  serverRelativeUrl: env('SP_SITE_PATH'),
  ...(process.env.SP_DOMAIN ? { domain: process.env.SP_DOMAIN } : {}),
}

const connection = createSiteConnection(siteConnectionOptions)

// Checking the credentials once at startup
export async function checkCredentials() {
  const res = await connection.testConnection({})
  if (!res.success) throw new Error(res.error)
}

const params = new URLSearchParams({
  $select: 'Id,Title',
  $top: '200',
})

// Reading with an instance method
export async function getMyList(listName: string) {
  const contents = await connection.getListContents({ listName, params })
  if (contents.success) return contents.data
  throw new Error(contents.error)
}

// Reading with a standalone factory action
export async function getMyListAlt(listName: string) {
  const action = getListContents(siteConnectionOptions)
  const contents = await action({ listName, params })
  if (contents.success) return contents.data
  throw new Error(contents.error)
}

// Writing: the connection fetches and caches the request digest and the
// list's entity type for you.
export async function createTask(title: string) {
  const created = await connection.addListItem<{ Title: string }>({
    listName: 'Tasks',
    payload: { Title: title },
  })
  if (!created.success) throw new Error(created.error)
  return created.data
}

// Uploading a document from memory
export async function uploadReport(fileName: string, contents: Buffer) {
  return connection.addDocumentToLibrary({
    folder: 'Shared Documents/Reports',
    fileName,
    payload: contents,
  })
}

// Uploading a large file without buffering it
export async function uploadLargeFile(path: string) {
  const { size } = await stat(path)
  return connection.addDocumentToLibrary({
    folder: 'Shared Documents/Archive',
    fileName: basename(path),
    payload: createReadStream(path),
    contentLength: size,
  })
}

// Downloading a large file to disk
export async function downloadTo(fileName: string, destination: string) {
  const res = await connection.getDocumentStreamFromLibrary({
    folder: 'Shared Documents/Archive',
    fileName,
  })
  if (!res.success) throw new Error(res.error)
  await pipeline(res.data, createWriteStream(destination))
}

// Uploading only if the name is free. The check and the write are one call,
// so a file someone else added in between is never overwritten.
export async function uploadIfNew(fileName: string, contents: Buffer) {
  const res = await connection.addDocumentToLibrary({
    folder: 'Shared Documents/Reports',
    fileName,
    payload: contents,
    overwrite: false,
  })
  if (res.success) return { uploaded: true, url: res.data }
  if (isFileExistsFailure(res)) return { uploaded: false }
  throw new Error(res.error)
}

// Asking whether a file exists without downloading it
export async function reportExists(fileName: string) {
  const res = await connection.checkDocumentExistsInLibrary({
    folder: 'Shared Documents/Reports',
    fileName,
  })
  if (!res.success) throw new Error(res.error)
  return res.data
}

// Creating a nested folder path before uploading into it. The library
// ('Shared Documents') must already exist; every folder below it is created
// when missing.
export async function uploadToMonth(
  year: number,
  month: number,
  fileName: string,
  contents: Buffer
) {
  const folder = `Shared Documents/Reports/${year}/${String(month).padStart(2, '0')}`
  const ensured = await connection.ensureFolderInLibrary({ folder })
  if (!ensured.success) throw new Error(ensured.error)
  return connection.addDocumentToLibrary({
    folder,
    fileName,
    payload: contents,
  })
}

type Attachment = { FileName: string; ServerRelativeUrl: string }

// Reading an item together with its attachment list
export async function getTaskWithAttachments(spId: number) {
  const item = await connection.getListItem<{
    Id: number
    Title: string
    AttachmentFiles: Attachment[]
  }>({
    listName: 'Tasks',
    spId,
    params: new URLSearchParams({
      $select: 'Id,Title,AttachmentFiles',
      $expand: 'AttachmentFiles',
    }),
  })
  if (!item.success) throw new Error(item.error)
  return item.data
}

// Saving every attachment of an item to a folder on disk
export async function saveAttachments(spId: number, directory: string) {
  const list = await connection.getAttachmentsFromListItem<Attachment>({
    listName: 'Tasks',
    spId,
  })
  if (!list.success) throw new Error(list.error)
  for (const { FileName } of list.data) {
    const res = await connection.getAttachmentStreamFromListItem({
      listName: 'Tasks',
      spId,
      fileName: FileName,
    })
    if (!res.success) throw new Error(res.error)
    await pipeline(res.data, createWriteStream(join(directory, FileName)))
  }
}

type Field = { InternalName: string; TypeAsString: string }

// Checking at startup that the columns this app writes to exist
export async function checkColumns(listName: string, needed: string[]) {
  const fields = await connection.getListFields<Field>({
    listName,
    params: new URLSearchParams({
      $select: 'InternalName,TypeAsString',
      $filter: 'Hidden eq false',
    }),
  })
  if (!fields.success) throw new Error(fields.error)
  const present = new Set(fields.data.map((field) => field.InternalName))
  const missing = needed.filter((name) => !present.has(name))
  if (missing.length > 0)
    throw new Error(`${listName} lacks columns: ${missing.join(', ')}`)
}

// Building an item's display-form link from the list's root folder, which
// survives a change to the list's title
export async function displayFormLink(listName: string, spId: number) {
  const info = await connection.getListInfo<{
    RootFolder: { ServerRelativeUrl: string }
  }>({
    listName,
    params: new URLSearchParams({
      $expand: 'RootFolder',
      $select: 'RootFolder/ServerRelativeUrl',
    }),
  })
  if (!info.success) throw new Error(info.error)
  const { protocol = 'https', site } = siteConnectionOptions
  return `${protocol}://${site}${info.data.RootFolder.ServerRelativeUrl}/DispForm.aspx?ID=${spId}`
}

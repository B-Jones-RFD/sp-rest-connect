/**
 * Usage examples. Not part of the published package; type-checked by
 * `pnpm lint` so they stay in sync with the API.
 */
import {
  createSiteConnection,
  getListContents,
} from '@b-jones-rfd/sp-rest-connect'
import type { SiteConnectionOptions } from '@b-jones-rfd/sp-rest-connect'
import { createReadStream, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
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

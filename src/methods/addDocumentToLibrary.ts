import type {
  ActionFactory,
  AddDocumentToLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { Readable } from 'node:stream'
import { createTransport } from '../transport.js'
import {
  checkCallOptions,
  optionalDigest,
  optionalFlag,
  optionalLength,
  refuse,
  text,
} from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  odataPath,
  safeParseServerUrl,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { createConnectionContext, withDigest } from '../context.js'

/**
 * Uploads a file (Buffer or Readable) to a document library folder. An
 * existing file with the same name is overwritten unless `overwrite` is
 * `false`. Returns the file's server-relative URL.
 *
 * Factory form of {@link SiteConnection.addDocumentToLibrary}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const addDocumentToLibrary: ActionFactory<
  AddDocumentToLibraryOptions,
  string
> = (options, context = createConnectionContext(options)) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https' } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const requestDigest = optionalDigest(given)
      const folder = text(given, 'folder')
      const fileName = text(given, 'fileName')
      const payload = given.payload
      if (!Buffer.isBuffer(payload) && !(payload instanceof Readable))
        refuse('payload', 'a Buffer or a Readable', payload)
      const contentLength = optionalLength(given, 'contentLength')
      const overwrite = optionalFlag(given, 'overwrite') ?? true
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/GetFolderByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}`)}')/Files/add(url='${odataLiteral(fileName)}',overwrite=${overwrite})`

      const isStream = payload instanceof Readable
      const length = isStream ? contentLength : payload.length

      return await withDigest(
        'addDocumentToLibrary',
        context,
        requestDigest,
        optional,
        async (digest) => {
          try {
            const res = await transport.post({
              url,
              headers: {
                Accept: 'application/json;odata=verbose',
                'Content-Type': 'application/json;odata=verbose',
                ...(length === undefined ? {} : { 'Content-Length': length }),
                'X-RequestDigest': digest,
              },
              body: payload,
              ...optional,
            })
            return inAction('addDocumentToLibrary', safeParseServerUrl(res))
          } catch (error) {
            return toFailure('addDocumentToLibrary', error)
          }
        },
        // A stream can only be sent once, so a stale-digest retry is impossible.
        !isStream
      )
    } catch (error) {
      return toFailure('addDocumentToLibrary', error)
    }
  }
}

import type {
  ActionFactory,
  GetDocumentStreamFromLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import type { Readable } from 'node:stream'
import { createTransport } from '../transport.js'
import { checkCallOptions, text } from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  odataPath,
  safeParseStream,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Downloads a file as a `Readable` without buffering it.
 *
 * Factory form of {@link SiteConnection.getDocumentStreamFromLibrary}: call
 * with your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const getDocumentStreamFromLibrary: ActionFactory<
  GetDocumentStreamFromLibraryOptions,
  Readable
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const folder = text(given, 'folder')
      const fileName = text(given, 'fileName')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/GetFolderByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}`)}')/Files('${odataLiteral(fileName)}')/$value`

      const config = {
        url,
        headers: {
          Accept: 'application/json; odata=verbose',
        },
        stream: true,
        ...optional,
      }

      return await withRetry(retry, optional.signal, async () => {
        try {
          const res = await transport.get(config)
          return inAction('getDocumentStreamFromLibrary', safeParseStream(res))
        } catch (error) {
          return toFailure('getDocumentStreamFromLibrary', error)
        }
      })
    } catch (error) {
      return toFailure('getDocumentStreamFromLibrary', error)
    }
  }
}

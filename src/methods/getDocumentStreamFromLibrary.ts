import type {
  ActionFactory,
  GetDocumentStreamFromLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import type { Readable } from 'node:stream'
import { createTransport } from '../transport.js'
import {
  encodePath,
  odataLiteral,
  odataPath,
  safeParseStream,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Downloads a file as a `Readable` without buffering it.
 *
 * Factory form of {@link SiteConnection.getDocumentStreamFromLibrary}: call
 * with your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 */
export const getDocumentStreamFromLibrary: ActionFactory<
  GetDocumentStreamFromLibraryOptions,
  Readable
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { folder, fileName, ...optional } = (input ?? {}) as typeof input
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
          return safeParseStream(res)
        } catch (error) {
          return toFailure('getDocumentStreamFromLibrary', error)
        }
      })
    } catch (error) {
      return toFailure('getDocumentStreamFromLibrary', error)
    }
  }
}

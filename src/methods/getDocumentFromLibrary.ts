import type {
  ActionFactory,
  GetDocumentFromLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions, optionalFlag, text } from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  odataPath,
  safeParseDocument,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Downloads a file as a `Buffer`.
 *
 * Factory form of {@link SiteConnection.getDocumentFromLibrary}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const getDocumentFromLibrary: ActionFactory<
  GetDocumentFromLibraryOptions,
  Buffer
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const folder = text(given, 'folder')
      const fileName = text(given, 'fileName')
      const binary = optionalFlag(given, 'binary') ?? true
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/GetFolderByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}`)}')/Files('${odataLiteral(fileName)}')/$value`

      const config = {
        url,
        headers: {
          Accept: 'application/json; odata=verbose',
        },
        binary,
        ...optional,
      }

      return await withRetry(retry, optional.signal, async () => {
        try {
          const res = await transport.get(config)
          const document = inAction(
            'getDocumentFromLibrary',
            safeParseDocument(res)
          )
          return document
        } catch (error) {
          return toFailure('getDocumentFromLibrary', error)
        }
      })
    } catch (error) {
      return toFailure('getDocumentFromLibrary', error)
    }
  }
}

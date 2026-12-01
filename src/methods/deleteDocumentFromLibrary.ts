import type {
  ActionFactory,
  DeleteDocumentFromLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions, optionalDigest, text } from './callOptions.js'
import { encodePath, odataPath, success } from '../utils.js'
import { toFailure } from '../errors.js'
import { createConnectionContext, withDigest } from '../context.js'

/**
 * Deletes a file from a document library. Returns the deleted `fileName`.
 *
 * Factory form of {@link SiteConnection.deleteDocumentFromLibrary}: call
 * with your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const deleteDocumentFromLibrary: ActionFactory<
  DeleteDocumentFromLibraryOptions,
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
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/GetFileByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}/${fileName}`)}')`

      return await withDigest(
        'deleteDocumentFromLibrary',
        context,
        requestDigest,
        optional,
        async (digest) => {
          try {
            await transport.post({
              url,
              headers: {
                'X-RequestDigest': digest,
                'If-Match': '*',
                'X-HTTP-Method': 'DELETE',
              },
              ...optional,
            })
            return success(fileName)
          } catch (error) {
            return toFailure('deleteDocumentFromLibrary', error)
          }
        }
      )
    } catch (error) {
      return toFailure('deleteDocumentFromLibrary', error)
    }
  }
}

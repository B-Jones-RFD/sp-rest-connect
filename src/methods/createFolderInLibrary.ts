import type {
  ActionFactory,
  CreateFolderInLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions, optionalDigest, text } from './callOptions.js'
import { encodePath, safeParseServerUrl, inAction } from '../utils.js'
import { toFailure } from '../errors.js'
import { createConnectionContext, withDigest } from '../context.js'

/**
 * Creates a folder (parent must exist). Returns the new folder's server-relative URL.
 *
 * Factory form of {@link SiteConnection.createFolderInLibrary}: call with
 * your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const createFolderInLibrary: ActionFactory<
  CreateFolderInLibraryOptions,
  string
> = (options, context = createConnectionContext(options)) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https' } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const requestDigest = optionalDigest(given)
      const folder = text(given, 'folder')
      const url = `${protocol}://${site + encodePath(serverRelativeUrl)}/_api/web/folders`
      const payload = JSON.stringify({
        ServerRelativeUrl: `${serverRelativeUrl}/${folder}`,
      })

      return await withDigest(
        'createFolderInLibrary',
        context,
        requestDigest,
        optional,
        async (digest) => {
          try {
            const res = await transport.post({
              url,
              headers: {
                Accept: 'application/json;odata=verbose',
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
                'X-RequestDigest': digest,
              },
              body: payload,
              ...optional,
            })
            return inAction('createFolderInLibrary', safeParseServerUrl(res))
          } catch (error) {
            return toFailure('createFolderInLibrary', error)
          }
        }
      )
    } catch (error) {
      return toFailure('createFolderInLibrary', error)
    }
  }
}

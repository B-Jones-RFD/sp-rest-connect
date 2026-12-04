import type {
  ActionFactory,
  CheckDocumentExistsInLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions, text } from './callOptions.js'
import {
  encodePath,
  odataPath,
  safeParseFileExists,
  inAction,
  success,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Checks whether a file exists in a document library, without downloading
 * it. A missing file is a successful `false`.
 *
 * Factory form of {@link SiteConnection.checkDocumentExistsInLibrary}: call
 * with your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const checkDocumentExistsInLibrary: ActionFactory<
  CheckDocumentExistsInLibraryOptions,
  boolean
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const folder = text(given, 'folder')
      const fileName = text(given, 'fileName')
      // The file's metadata, cut to its name; its contents (`$value`) are never fetched.
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/GetFileByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}/${fileName}`)}')?$select=Name`

      const config = {
        url,
        headers: {
          Accept: 'application/json; odata=nometadata',
        },
        ...optional,
      }

      return await withRetry(retry, optional.signal, async () => {
        try {
          const res = await transport.get(config)
          return inAction(
            'checkDocumentExistsInLibrary',
            safeParseFileExists(res)
          )
        } catch (error) {
          const failure = toFailure('checkDocumentExistsInLibrary', error)
          // SharePoint answers a missing file with 404. Settled here, inside
          // the attempt, so a custom `retryOn` never sees it as a failure.
          if (failure.code === 'HTTP' && failure.status === 404)
            return success(false)
          return failure
        }
      })
    } catch (error) {
      return toFailure('checkDocumentExistsInLibrary', error)
    }
  }
}

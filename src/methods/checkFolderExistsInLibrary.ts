import type {
  ActionFactory,
  CheckFolderExistsInLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions, text } from './callOptions.js'
import {
  encodePath,
  odataPath,
  safeParseFolderExists,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Checks whether a folder exists. A missing folder is a successful `false`.
 *
 * Factory form of {@link SiteConnection.checkFolderExistsInLibrary}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const checkFolderExistsInLibrary: ActionFactory<
  CheckFolderExistsInLibraryOptions,
  boolean
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const folder = text(given, 'folder')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/GetFolderByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}`)}')/Exists`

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
          const results = inAction(
            'checkFolderExistsInLibrary',
            safeParseFolderExists(res)
          )
          return results
        } catch (error) {
          return toFailure('checkFolderExistsInLibrary', error)
        }
      })
    } catch (error) {
      return toFailure('checkFolderExistsInLibrary', error)
    }
  }
}

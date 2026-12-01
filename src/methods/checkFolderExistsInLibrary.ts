import type {
  ActionFactory,
  CheckFolderExistsInLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { encodePath, odataPath, safeParseFolderExists } from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Checks whether a folder exists. A missing folder is a successful `false`.
 *
 * Factory form of {@link SiteConnection.checkFolderExistsInLibrary}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 */
export const checkFolderExistsInLibrary: ActionFactory<
  CheckFolderExistsInLibraryOptions,
  boolean
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { folder, ...optional } = (input ?? {}) as typeof input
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
          const results = safeParseFolderExists(res)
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

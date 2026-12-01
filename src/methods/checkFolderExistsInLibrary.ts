import type {
  ActionFactory,
  CheckFolderExistsInLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import os from 'os'
import { get } from '../ntlm/index.js'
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
> =
  ({
    site,
    serverRelativeUrl,
    username,
    password,
    protocol = 'https',
    domain = '',
    agentOptions,
    retry,
    hostname = os.hostname(),
  }) =>
  async ({ folder, ...optional }) => {
    const url = `${protocol}://${
      site + encodePath(serverRelativeUrl)
    }/_api/web/GetFolderByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}`)}')/Exists`

    const config = {
      url,
      username,
      password,
      workstation: hostname,
      domain,
      agentOptions,
      headers: {
        Accept: 'application/json; odata=nometadata',
      },
      ...optional,
    }

    return withRetry(retry, optional.signal, async () => {
      try {
        const res = await get(config)
        const results = safeParseFolderExists(res)
        return results
      } catch (error) {
        return toFailure('checkFolderExistsInLibrary', error)
      }
    })
  }

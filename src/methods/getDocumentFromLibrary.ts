import type {
  ActionFactory,
  GetDocumentFromLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import os from 'os'
import { get } from '../ntlm/index.js'
import {
  encodePath,
  odataLiteral,
  odataPath,
  safeParseDocument,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Downloads a file as a `Buffer`.
 *
 * Factory form of {@link SiteConnection.getDocumentFromLibrary}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 */
export const getDocumentFromLibrary: ActionFactory<
  GetDocumentFromLibraryOptions,
  Buffer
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
  async ({ folder, fileName, binary = true, ...optional }) => {
    const url = `${protocol}://${
      site + encodePath(serverRelativeUrl)
    }/_api/web/GetFolderByServerRelativeUrl('${odataPath(`${serverRelativeUrl}/${folder}`)}')/Files('${odataLiteral(fileName)}')/$value`

    const config = {
      url,
      username,
      password,
      workstation: hostname,
      domain,
      agentOptions,
      headers: {
        Accept: 'application/json; odata=verbose',
      },
      binary,
      ...optional,
    }

    return withRetry(retry, optional.signal, async () => {
      try {
        const res = await get(config)
        const document = safeParseDocument(res)
        return document
      } catch (error) {
        return toFailure('getDocumentFromLibrary', error)
      }
    })
  }

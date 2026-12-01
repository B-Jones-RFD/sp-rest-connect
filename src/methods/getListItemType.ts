import type {
  ActionFactory,
  GetListItemTypeOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions, text } from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseItemType,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Reads the list entity type name used in `__metadata.type` for creates and updates.
 *
 * Factory form of {@link SiteConnection.getListItemType}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const getListItemType: ActionFactory<GetListItemTypeOptions, string> = (
  options
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const listName = text(given, 'listName')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')?$select=ListItemEntityTypeFullName`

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
          const results = inAction('getListItemType', safeParseItemType(res))
          return results
        } catch (error) {
          return toFailure('getListItemType', error)
        }
      })
    } catch (error) {
      return toFailure('getListItemType', error)
    }
  }
}

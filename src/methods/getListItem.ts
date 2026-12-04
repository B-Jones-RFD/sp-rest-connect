import type {
  ParseOptions,
  TypedActionFactory,
  Result,
  GetListItemOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { optionalParser, parseItem } from './parse.js'
import {
  checkCallOptions,
  optionalParams,
  positiveInteger,
  text,
} from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseResult,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Reads a single list item by ID, with optional OData `params`.
 *
 * Factory form of {@link SiteConnection.getListItem}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const getListItem: TypedActionFactory<GetListItemOptions> = (
  options
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async <T = unknown>(
    input: GetListItemOptions & ParseOptions<T>
  ): Promise<Result<T>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const parse = optionalParser(given)
      const listName = text(given, 'listName')
      const spId = positiveInteger(given, 'spId')
      const params = optionalParams(given)
      const baseUrl = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/items('${spId}')`
      const query = params?.toString()
      const url = query && query.length > 0 ? baseUrl + '?' + query : baseUrl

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
          const item = inAction('getListItem', safeParseResult(res))
          return item.success
            ? parseItem<T>('getListItem', item.data, parse)
            : item
        } catch (error) {
          return toFailure('getListItem', error)
        }
      })
    } catch (error) {
      return toFailure('getListItem', error)
    }
  }
}

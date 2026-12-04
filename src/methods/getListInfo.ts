import type {
  ParseOptions,
  TypedActionFactory,
  Result,
  GetListInfoOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { optionalParser, parseItem } from './parse.js'
import { checkCallOptions, optionalParams, text } from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseResult,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Reads a list's properties, with optional OData `params` (for example its
 * `RootFolder`).
 *
 * Factory form of {@link SiteConnection.getListInfo}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const getListInfo: TypedActionFactory<GetListInfoOptions> = (
  options
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async <T = unknown>(
    input: GetListInfoOptions & ParseOptions<T>
  ): Promise<Result<T>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const parse = optionalParser(given)
      const listName = text(given, 'listName')
      const params = optionalParams(given)
      const baseUrl = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')`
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
          const info = inAction('getListInfo', safeParseResult(res))
          return info.success
            ? parseItem<T>('getListInfo', info.data, parse)
            : info
        } catch (error) {
          return toFailure('getListInfo', error)
        }
      })
    } catch (error) {
      return toFailure('getListInfo', error)
    }
  }
}

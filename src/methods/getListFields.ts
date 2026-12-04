import type {
  ParseOptions,
  ItemsActionFactory,
  Result,
  GetListFieldsOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { optionalParser, parseItems } from './parse.js'
import { checkCallOptions, optionalParams, text } from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseResults,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Lists a list's fields (columns), with optional OData `params`. Returns the
 * OData `value` array.
 *
 * Factory form of {@link SiteConnection.getListFields}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const getListFields: ItemsActionFactory<GetListFieldsOptions> = (
  options
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async <T = unknown>(
    input: GetListFieldsOptions & ParseOptions<T>
  ): Promise<Result<T[]>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const parse = optionalParser(given)
      const listName = text(given, 'listName')
      const params = optionalParams(given)
      const baseUrl = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/fields`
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
          const fields = inAction('getListFields', safeParseResults(res))
          return fields.success
            ? parseItems<T>('getListFields', fields.data, parse)
            : fields
        } catch (error) {
          return toFailure('getListFields', error)
        }
      })
    } catch (error) {
      return toFailure('getListFields', error)
    }
  }
}

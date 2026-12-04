import type {
  ParseOptions,
  ItemsActionFactory,
  Result,
  GetAttachmentsFromListItemOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { optionalParser, parseItems } from './parse.js'
import {
  checkCallOptions,
  optionalParams,
  positiveInteger,
  text,
} from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseResults,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Lists a list item's attachments (`FileName`, `ServerRelativeUrl`). An item
 * without attachments gives an empty array.
 *
 * Factory form of {@link SiteConnection.getAttachmentsFromListItem}: call
 * with your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const getAttachmentsFromListItem: ItemsActionFactory<
  GetAttachmentsFromListItemOptions
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async <T = unknown>(
    input: GetAttachmentsFromListItemOptions & ParseOptions<T>
  ): Promise<Result<T[]>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const parse = optionalParser(given)
      const listName = text(given, 'listName')
      const spId = positiveInteger(given, 'spId')
      const params = optionalParams(given)
      const baseUrl = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/items('${spId}')/AttachmentFiles`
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
          const results = inAction(
            'getAttachmentsFromListItem',
            safeParseResults(res)
          )
          return results.success
            ? parseItems<T>('getAttachmentsFromListItem', results.data, parse)
            : results
        } catch (error) {
          return toFailure('getAttachmentsFromListItem', error)
        }
      })
    } catch (error) {
      return toFailure('getAttachmentsFromListItem', error)
    }
  }
}

import type {
  ParseOptions,
  ItemsActionFactory,
  QueryListItemsOptions,
  Result,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { optionalParser, parsePage } from './parse.js'
import {
  checkCallOptions,
  optionalDigest,
  optionalParams,
  optionalText,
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
import { createConnectionContext, withDigest } from '../context.js'

/**
 * Runs a CAML query (`GetItems`) against a list. Needs a request digest
 * because `GetItems` is a POST; the managed digest is used unless one is
 * supplied. Read semantics, so `retry` applies.
 *
 * Factory form of {@link SiteConnection.queryListItems}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const queryListItems: ItemsActionFactory<QueryListItemsOptions> = (
  options,
  context = createConnectionContext(options)
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async <T = unknown>(
    input: QueryListItemsOptions & ParseOptions<T>
  ): Promise<Result<T[]>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const parse = optionalParser(given)
      const requestDigest = optionalDigest(given)
      const listName = text(given, 'listName')
      const viewXml = text(given, 'viewXml')
      const pagingInfo = optionalText(given, 'pagingInfo')
      const params = optionalParams(given)
      const baseUrl = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/GetItems`
      const query = params?.toString()
      const url = query && query.length > 0 ? baseUrl + '?' + query : baseUrl

      const body = JSON.stringify({
        query: {
          __metadata: { type: 'SP.CamlQuery' },
          ViewXml: viewXml,
          ...(pagingInfo === undefined
            ? {}
            : { ListItemCollectionPosition: { PagingInfo: pagingInfo } }),
        },
      })

      return await withRetry(retry, optional.signal, () =>
        withDigest(
          'queryListItems',
          context,
          requestDigest,
          optional,
          async (digest) => {
            try {
              const res = await transport.post({
                url,
                headers: {
                  Accept: 'application/json;odata=nometadata',
                  'Content-Type': 'application/json;odata=verbose',
                  'Content-Length': Buffer.byteLength(body),
                  'X-RequestDigest': digest,
                },
                body,
                ...optional,
              })
              const page = parsePage<T>(
                'queryListItems',
                inAction('queryListItems', safeParseResults(res)),
                parse
              )
              return page.success ? { success: true, data: page.data } : page
            } catch (error) {
              return toFailure('queryListItems', error)
            }
          }
        )
      )
    } catch (error) {
      return toFailure('queryListItems', error)
    }
  }
}

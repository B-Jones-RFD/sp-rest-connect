import type {
  GetNextPageOptions,
  PagedActionFactory,
  PageResult,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport, siteUrl } from '../transport.js'
import { resolveTarget } from './target.js'
import { checkCallOptions, text } from './callOptions.js'
import { safeParseResults, inAction } from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Fetches the page that a previous result's `nextLink` points at. The link
 * must be on the connection's own origin.
 *
 * Factory form of {@link SiteConnection.getNextPage}: call with your
 * {@link SiteConnectionOptions} to get a reusable action.
 */
export const getNextPage: PagedActionFactory<GetNextPageOptions> = (
  options
) => {
  const transport = createTransport(options)
  const { retry } = options
  return async <T = unknown>(
    input: GetNextPageOptions
  ): Promise<PageResult<T>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const nextLink = text(given, 'nextLink')
      const url = resolveTarget('nextLink', siteUrl(options), nextLink)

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
          return inAction('getNextPage', safeParseResults(res)) as PageResult<T>
        } catch (error) {
          return toFailure('getNextPage', error)
        }
      })
    } catch (error) {
      return toFailure('getNextPage', error)
    }
  }
}

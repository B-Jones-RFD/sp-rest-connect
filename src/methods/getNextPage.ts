import type {
  GetNextPageOptions,
  PagedActionFactory,
  PageResult,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions, text } from './callOptions.js'
import { failure, safeParseResults } from '../utils.js'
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
  const { site, protocol = 'https', retry } = options
  return async <T = unknown>(
    input: GetNextPageOptions
  ): Promise<PageResult<T>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const nextLink = text(given, 'nextLink')
      let origin: string
      try {
        origin = new URL(`${protocol}://${site}`).origin
        if (new URL(nextLink).origin !== origin) {
          return failure(
            `Error in getNextPage: nextLink must be on ${origin} (got ${nextLink})`,
            'UNKNOWN'
          )
        }
      } catch (error) {
        return toFailure('getNextPage', error)
      }

      const config = {
        url: nextLink,
        headers: {
          Accept: 'application/json; odata=nometadata',
        },
        ...optional,
      }

      return await withRetry(retry, optional.signal, async () => {
        try {
          const res = await transport.get(config)
          return safeParseResults(res) as PageResult<T>
        } catch (error) {
          return toFailure('getNextPage', error)
        }
      })
    } catch (error) {
      return toFailure('getNextPage', error)
    }
  }
}

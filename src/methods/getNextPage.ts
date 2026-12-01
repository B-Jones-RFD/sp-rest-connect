import type {
  ParseOptions,
  GetNextPageOptions,
  PagedActionFactory,
  PageResult,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport, siteUrl } from '../transport.js'
import { resolveTarget } from './target.js'
import { optionalParser, parsePage } from './parse.js'
import { checkCallOptions, text } from './callOptions.js'
import { safeParseResults, inAction } from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Builds a factory that follows a `nextLink`, reporting failures under
 * `action`. The three exported factories share it; only their names differ,
 * because SharePoint's `nextLink` is a complete URL whatever listed it.
 */
function nextPageFactory(
  action: string
): PagedActionFactory<GetNextPageOptions> {
  return (options) => {
    const transport = createTransport(options)
    const { retry } = options
    return async <T = unknown>(
      input: GetNextPageOptions & ParseOptions<T>
    ): Promise<PageResult<T>> => {
      try {
        const { request: optional, given } = checkCallOptions(input)
        const parse = optionalParser(given)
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
            return parsePage<T>(
              action,
              inAction(action, safeParseResults(res)),
              parse
            )
          } catch (error) {
            return toFailure(action, error)
          }
        })
      } catch (error) {
        return toFailure(action, error)
      }
    }
  }
}

/**
 * Fetches the page that a previous result's `nextLink` points at, from a list
 * or a folder. The link must be on the connection's own origin.
 *
 * Factory form of {@link SiteConnection.getNextPage}: call with your
 * {@link SiteConnectionOptions} to get a reusable action.
 *
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 *
 * @throws {TypeError} When `options` are malformed.
 */
export const getNextPage = nextPageFactory('getNextPage')

/**
 * Fetches the next page of list items from a `getListContents` result's
 * `nextLink`. The link must be on the connection's own origin.
 *
 * Factory form of {@link SiteConnection.getNextListContentsPage}: call with
 * your {@link SiteConnectionOptions} to get a reusable action.
 *
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 *
 * @throws {TypeError} When `options` are malformed.
 */
export const getNextListContentsPage = nextPageFactory(
  'getNextListContentsPage'
)

/**
 * Fetches the next page of folder files from a `getFolderContents` result's
 * `nextLink`. The link must be on the connection's own origin.
 *
 * Factory form of {@link SiteConnection.getNextFolderContentsPage}: call with
 * your {@link SiteConnectionOptions} to get a reusable action.
 *
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 *
 * @throws {TypeError} When `options` are malformed.
 */
export const getNextFolderContentsPage = nextPageFactory(
  'getNextFolderContentsPage'
)

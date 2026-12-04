import type {
  ActionFactory,
  GetAttachmentStreamFromListItemOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import type { Readable } from 'node:stream'
import { createTransport } from '../transport.js'
import { checkCallOptions, positiveInteger, text } from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseStream,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Downloads a list item attachment as a `Readable` without buffering it.
 *
 * Factory form of {@link SiteConnection.getAttachmentStreamFromListItem}:
 * call with your {@link SiteConnectionOptions} to get a reusable action. See
 * the `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const getAttachmentStreamFromListItem: ActionFactory<
  GetAttachmentStreamFromListItemOptions,
  Readable
> = (options) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const listName = text(given, 'listName')
      const spId = positiveInteger(given, 'spId')
      const fileName = text(given, 'fileName')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/items('${spId}')/AttachmentFiles('${odataLiteral(fileName)}')/$value`

      const config = {
        url,
        headers: {
          Accept: 'application/json; odata=verbose',
        },
        stream: true,
        ...optional,
      }

      return await withRetry(retry, optional.signal, async () => {
        try {
          const res = await transport.get(config)
          return inAction(
            'getAttachmentStreamFromListItem',
            safeParseStream(res)
          )
        } catch (error) {
          return toFailure('getAttachmentStreamFromListItem', error)
        }
      })
    } catch (error) {
      return toFailure('getAttachmentStreamFromListItem', error)
    }
  }
}

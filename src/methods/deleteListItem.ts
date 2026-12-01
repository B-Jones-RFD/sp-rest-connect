import type {
  ActionFactory,
  DeleteListItemOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import {
  checkCallOptions,
  optionalDigest,
  positiveInteger,
  text,
} from './callOptions.js'
import { encodePath, odataLiteral, success } from '../utils.js'
import { toFailure } from '../errors.js'
import { createConnectionContext, withDigest } from '../context.js'

/**
 * Deletes a list item. Returns an empty string on success.
 *
 * Factory form of {@link SiteConnection.deleteListItem}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const deleteListItem: ActionFactory<DeleteListItemOptions, string> = (
  options,
  context = createConnectionContext(options)
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https' } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const requestDigest = optionalDigest(given)
      const listName = text(given, 'listName')
      const spId = positiveInteger(given, 'spId')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/items('${spId}')`

      return await withDigest(
        'deleteListItem',
        context,
        requestDigest,
        optional,
        async (digest) => {
          try {
            await transport.post({
              url,
              headers: {
                Accept: 'application/json;odata=verbose',
                'Content-Type': 'application/json',
                'X-RequestDigest': digest,
                'If-Match': '*',
                'X-HTTP-Method': 'DELETE',
              },
              body: '',
              ...optional,
            })
            return success('')
          } catch (error) {
            return toFailure('deleteListItem', error)
          }
        }
      )
    } catch (error) {
      return toFailure('deleteListItem', error)
    }
  }
}

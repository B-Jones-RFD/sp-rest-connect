import type {
  ActionFactory,
  UpdateListItemOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import {
  checkCallOptions,
  fields,
  optionalDigest,
  positiveInteger,
  text,
} from './callOptions.js'
import { encodePath, odataLiteral, success } from '../utils.js'
import { toFailure } from '../errors.js'
import {
  createConnectionContext,
  withDigest,
  serialiseListItem,
} from '../context.js'

/**
 * Partially updates a list item (OData MERGE). `patch` is a plain object;
 * the entity type is resolved automatically. Echoes the
 * serialised patch back.
 *
 * Factory form of {@link SiteConnection.updateListItem}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const updateListItem: ActionFactory<UpdateListItemOptions, string> = (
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
      const patch = fields(given, 'patch')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/items('${spId}')`

      const body = await serialiseListItem(
        'updateListItem',
        context,
        listName,
        patch,
        optional
      )
      if (!body.success) return body

      return await withDigest(
        'updateListItem',
        context,
        requestDigest,
        optional,
        async (digest) => {
          try {
            await transport.post({
              url,
              headers: {
                Accept: 'application/json;odata=verbose',
                'Content-Type': 'application/json;odata=verbose',
                'Content-Length': Buffer.byteLength(body.data),
                'X-RequestDigest': digest,
                'If-Match': '*',
                'X-HTTP-Method': 'MERGE',
              },
              body: body.data,
              ...optional,
            })
            return success(body.data)
          } catch (error) {
            return toFailure('updateListItem', error)
          }
        }
      )
    } catch (error) {
      return toFailure('updateListItem', error)
    }
  }
}

import type {
  ActionFactory,
  AddAttachmentToListItemOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import {
  bytes,
  checkCallOptions,
  optionalDigest,
  positiveInteger,
  text,
} from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseServerUrl,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { createConnectionContext, withDigest } from '../context.js'

/**
 * Attaches a file to a list item. Returns the attachment's server-relative URL.
 *
 * Factory form of {@link SiteConnection.addAttachmentToListItem}: call with
 * your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const addAttachmentToListItem: ActionFactory<
  AddAttachmentToListItemOptions,
  string
> = (options, context = createConnectionContext(options)) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https' } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const requestDigest = optionalDigest(given)
      const listName = text(given, 'listName')
      const spId = positiveInteger(given, 'spId')
      const fileName = text(given, 'fileName')
      const payload = bytes(given, 'payload')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/items('${spId}')/AttachmentFiles/add(FileName='${odataLiteral(fileName)}')`

      return await withDigest(
        'addAttachmentToListItem',
        context,
        requestDigest,
        optional,
        async (digest) => {
          try {
            const res = await transport.post({
              url,
              headers: {
                Accept: 'application/json;odata=verbose',
                'Content-Type': 'application/json;odata=verbose',
                'Content-Length': payload.length,
                'X-RequestDigest': digest,
              },
              body: payload,
              ...optional,
            })
            return inAction('addAttachmentToListItem', safeParseServerUrl(res))
          } catch (error) {
            return toFailure('addAttachmentToListItem', error)
          }
        }
      )
    } catch (error) {
      return toFailure('addAttachmentToListItem', error)
    }
  }
}

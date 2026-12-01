import type {
  ParseOptions,
  AddListItemActionFactory,
  AddListItemOptions,
  CreatedListItem,
  Result,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { optionalParser, parseItem } from './parse.js'
import {
  checkCallOptions,
  fields,
  optionalDigest,
  text,
} from './callOptions.js'
import {
  encodePath,
  odataLiteral,
  safeParseCreatedItem,
  inAction,
  success,
} from '../utils.js'
import { toFailure } from '../errors.js'
import {
  createConnectionContext,
  withDigest,
  serialiseListItem,
} from '../context.js'

/**
 * Creates a list item from a plain object (entity type resolved
 * automatically). Returns the created item, including its new `Id`.
 *
 * Factory form of {@link SiteConnection.addListItem}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const addListItem: AddListItemActionFactory = (
  options,
  context = createConnectionContext(options)
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https' } = options
  return async <T = Record<string, unknown>>(
    input: AddListItemOptions & ParseOptions<T>
  ): Promise<Result<CreatedListItem<T>>> => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const parse = optionalParser(given)
      const requestDigest = optionalDigest(given)
      const listName = text(given, 'listName')
      const payload = fields(given, 'payload')
      const url = `${protocol}://${
        site + encodePath(serverRelativeUrl)
      }/_api/web/lists/GetByTitle('${odataLiteral(listName)}')/items`

      const body = await serialiseListItem(
        'addListItem',
        context,
        listName,
        payload,
        optional
      )
      if (!body.success) return body

      return await withDigest(
        'addListItem',
        context,
        requestDigest,
        optional,
        async (digest) => {
          try {
            const result = await transport.post({
              url,
              headers: {
                Accept: 'application/json;odata=nometadata',
                'Content-Type': 'application/json;odata=verbose',
                'Content-Length': Buffer.byteLength(body.data),
                'X-RequestDigest': digest,
              },
              body: body.data,
              ...optional,
            })
            const created = inAction(
              'addListItem',
              safeParseCreatedItem(result)
            )
            if (!created.success) return created
            const item = parseItem<T>('addListItem', created.data, parse)
            return item.success
              ? success({ ...item.data, Id: created.data.Id })
              : item
          } catch (error) {
            return toFailure('addListItem', error)
          }
        }
      )
    } catch (error) {
      return toFailure('addListItem', error)
    }
  }
}

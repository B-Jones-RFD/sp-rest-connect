import type { SiteConnectionFactory, SiteConnectionOptions } from './types.js'
import * as methods from './methods/index.js'
import { createConnectionContext } from './context.js'
import { validateSiteConnectionOptions } from './options.js'

export { validateSiteConnectionOptions } from './options.js'

/**
 * Binds every action to one SharePoint site.
 *
 * Credentials are captured in closures and reused for each call; nothing is
 * sent to the server until an action is invoked, so creating a connection
 * never performs network I/O. It does validate the shape of `options` and
 * throws a `TypeError` for an obvious misconfiguration (a protocol inside
 * `site`, a `serverRelativeUrl` without a leading slash, and so on).
 *
 * @param options Site location and NTLM credentials.
 * @returns A {@link SiteConnection} whose methods each resolve to a
 *   {@link Result} and never throw.
 * @throws {TypeError} When `options` are malformed.
 * @example
 * import { createSiteConnection } from '@b-jones-rfd/sp-rest-connect'
 *
 * const connection = createSiteConnection({
 *   username: 'jsmith',
 *   password: process.env.SP_PASSWORD!,
 *   domain: 'CONTOSO',
 *   site: 'sharepoint.contoso.local',
 *   serverRelativeUrl: '/sites/finance',
 * })
 *
 * const res = await connection.getListContents({ listName: 'Invoices' })
 * if (res.success) console.log(res.data)
 */
export const createSiteConnection: SiteConnectionFactory = (options) => {
  validateSiteConnectionOptions(options)
  const context = createConnectionContext(options)
  return {
    addAttachmentToListItem: methods.addAttachmentToListItem(options, context),
    addDocumentToLibrary: methods.addDocumentToLibrary(options, context),
    addListItem: methods.addListItem(options, context),
    batch: methods.batch(options, context),
    checkFolderExistsInLibrary: methods.checkFolderExistsInLibrary(
      options,
      context
    ),
    checkDocumentExistsInLibrary: methods.checkDocumentExistsInLibrary(
      options,
      context
    ),
    createFolderInLibrary: methods.createFolderInLibrary(options, context),
    deleteDocumentFromLibrary: methods.deleteDocumentFromLibrary(
      options,
      context
    ),
    deleteListItem: methods.deleteListItem(options, context),
    ensureFolderInLibrary: methods.ensureFolderInLibrary(options, context),
    getFormDigestValue: methods.getFormDigestValue(options, context),
    getDocumentFromLibrary: methods.getDocumentFromLibrary(options, context),
    getDocumentStreamFromLibrary: methods.getDocumentStreamFromLibrary(
      options,
      context
    ),
    getAttachmentsFromListItem: methods.getAttachmentsFromListItem(
      options,
      context
    ),
    getAttachmentStreamFromListItem: methods.getAttachmentStreamFromListItem(
      options,
      context
    ),
    getFolderContents: methods.getFolderContents(options, context),
    getAllFolderContents: methods.getAllFolderContents(options, context),
    iterateFolderContents: methods.iterateFolderContents(options, context),
    getNextPage: methods.getNextPage(options, context),
    getNextListContentsPage: methods.getNextListContentsPage(options, context),
    getNextFolderContentsPage: methods.getNextFolderContentsPage(
      options,
      context
    ),
    queryListItems: methods.queryListItems(options, context),
    getListContents: methods.getListContents(options, context),
    getAllListContents: methods.getAllListContents(options, context),
    iterateListContents: methods.iterateListContents(options, context),
    getListFields: methods.getListFields(options, context),
    getListInfo: methods.getListInfo(options, context),
    getListItem: methods.getListItem(options, context),
    getListItemType: methods.getListItemType(options, context),
    testConnection: methods.testConnection(options, context),
    updateListItem: methods.updateListItem(options, context),
  }
}

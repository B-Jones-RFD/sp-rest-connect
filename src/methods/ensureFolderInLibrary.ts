import type {
  ActionFactory,
  EnsureFolderInLibraryOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import {
  checkCallOptions,
  optionalDigest,
  refuse,
  text,
} from './callOptions.js'
import { asAction, success } from '../utils.js'
import { toFailure } from '../errors.js'
import { createConnectionContext } from '../context.js'
import { checkFolderExistsInLibrary } from './checkFolderExistsInLibrary.js'
import { createFolderInLibrary } from './createFolderInLibrary.js'

const ACTION = 'ensureFolderInLibrary'

/**
 * Makes sure a folder path exists in a document library, creating each
 * missing folder below the library from the top down. Returns the folder's
 * server-relative URL.
 *
 * Factory form of {@link SiteConnection.ensureFolderInLibrary}: call with
 * your {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const ensureFolderInLibrary: ActionFactory<
  EnsureFolderInLibraryOptions,
  string
> = (options, context = createConnectionContext(options)) => {
  // Built from the existing actions so the checks follow `retry` as reads and
  // the creates share the connection's managed digest as writes.
  const exists = checkFolderExistsInLibrary(options)
  const create = createFolderInLibrary(options, context)
  const { serverRelativeUrl } = options
  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const requestDigest = optionalDigest(given)
      const folder = text(given, 'folder')
      const segments = folder.split('/')
      if (segments.some((segment) => segment.length === 0))
        refuse('folder', 'a path without empty segments', folder)
      if (segments.length < 2)
        refuse('folder', 'a library and at least one folder below it', folder)
      const digest = requestDigest === undefined ? {} : { requestDigest }
      const levelAt = (index: number) => segments.slice(0, index + 1).join('/')

      const whole = await exists({ folder, ...optional })
      if (!whole.success) return asAction(ACTION, whole)
      if (whole.data) return success(`${serverRelativeUrl}/${folder}`)

      // The first segment is the library and is never created:
      // `POST /_api/web/folders` at that level would make a plain folder at
      // the site root, not a library. The deepest level is already known to
      // be missing, so the walk stops checking one level above it.
      let first = 1
      while (first < segments.length - 1) {
        const level = await exists({ folder: levelAt(first), ...optional })
        if (!level.success) return asAction(ACTION, level)
        if (!level.data) break
        first++
      }

      let created = ''
      for (let index = first; index < segments.length; index++) {
        const made = await create({
          folder: levelAt(index),
          ...optional,
          ...digest,
        })
        if (!made.success) return asAction(ACTION, made)
        created = made.data
      }
      return success(created)
    } catch (error) {
      return toFailure(ACTION, error)
    }
  }
}

import type {
  ParseOptions,
  ConnectionContext,
  GetAllFolderContentsOptions,
  GetAllListContentsOptions,
  PagedIterator,
  PageResult,
  Result,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { success } from '../utils.js'
import { toFailure } from '../errors.js'
import { checkCallOptions, maxPages } from './callOptions.js'
import { getListContents } from './getListContents.js'
import { getFolderContents } from './getFolderContents.js'
import {
  getNextFolderContentsPage,
  getNextListContentsPage,
} from './getNextPage.js'

async function* followPages<T>(
  first: Promise<PageResult<T>>,
  next: (nextLink: string) => Promise<PageResult<T>>,
  maxPages: number
): AsyncGenerator<PageResult<T>, void, undefined> {
  let page = await first
  let count = 1
  for (;;) {
    yield page
    if (!page.success || page.nextLink === undefined || count >= maxPages)
      return
    page = await next(page.nextLink)
    count++
  }
}

async function collect<T>(
  pages: AsyncGenerator<PageResult<T>, void, undefined>
): Promise<Result<T[]>> {
  const all: T[] = []
  for await (const page of pages) {
    if (!page.success) return page
    all.push(...page.data)
  }
  return success(all)
}

/**
 * Yields list items one page at a time, following `nextLink`.
 *
 * Factory form of {@link SiteConnection.iterateListContents}: call with your
 * {@link SiteConnectionOptions} to get a reusable iterator.
 *
 * @throws {TypeError} When `options` are malformed.
 *
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const iterateListContents = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
): PagedIterator<GetAllListContentsOptions> => {
  // Built once, so the options are checked when this factory is called.
  const firstPage = getListContents(options, context)
  const nextPage = getNextListContentsPage(options, context)
  // Options are read inside the generator, so a bad call yields one Failure
  // page instead of throwing.
  return async function* <T = unknown>(
    input: GetAllListContentsOptions & ParseOptions<T>
  ): AsyncGenerator<PageResult<T>, void, undefined> {
    let pages: AsyncGenerator<PageResult<T>, void, undefined>
    try {
      const { given } = checkCallOptions(input)
      const limit = maxPages(given)
      const { maxPages: _m, ...query } =
        given as unknown as GetAllListContentsOptions
      const { listName: _l, params: _p, ...request } = query
      pages = followPages<T>(
        firstPage<T>(query),
        (nextLink) => nextPage<T>({ nextLink, ...request }),
        limit
      )
    } catch (error) {
      yield toFailure('iterateListContents', error)
      return
    }
    yield* pages
  }
}

/**
 * Collects every list item across all pages.
 *
 * Factory form of {@link SiteConnection.getAllListContents}.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-lists-and-list-items-with-rest
 */
export const getAllListContents = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
) => {
  const iterate = iterateListContents(options, context)
  return async <T = unknown>(
    query: GetAllListContentsOptions & ParseOptions<T>
  ): Promise<Result<T[]>> => {
    try {
      return await collect(iterate<T>(query))
    } catch (error) {
      return toFailure('getAllListContents', error)
    }
  }
}

/**
 * Yields folder files one page at a time, following `nextLink`.
 *
 * Factory form of {@link SiteConnection.iterateFolderContents}.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const iterateFolderContents = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
): PagedIterator<GetAllFolderContentsOptions> => {
  // Built once, so the options are checked when this factory is called.
  const firstPage = getFolderContents(options, context)
  const nextPage = getNextFolderContentsPage(options, context)
  return async function* <T = unknown>(
    input: GetAllFolderContentsOptions & ParseOptions<T>
  ): AsyncGenerator<PageResult<T>, void, undefined> {
    let pages: AsyncGenerator<PageResult<T>, void, undefined>
    try {
      const { given } = checkCallOptions(input)
      const limit = maxPages(given)
      const { maxPages: _m, ...query } =
        given as unknown as GetAllFolderContentsOptions
      const { folder: _f, params: _p, ...request } = query
      pages = followPages<T>(
        firstPage<T>(query),
        (nextLink) => nextPage<T>({ nextLink, ...request }),
        limit
      )
    } catch (error) {
      yield toFailure('iterateFolderContents', error)
      return
    }
    yield* pages
  }
}

/**
 * Collects every file in a folder across all pages.
 *
 * Factory form of {@link SiteConnection.getAllFolderContents}.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/working-with-folders-and-files-with-rest
 */
export const getAllFolderContents = (
  options: SiteConnectionOptions,
  context?: ConnectionContext
) => {
  const iterate = iterateFolderContents(options, context)
  return async <T = unknown>(
    query: GetAllFolderContentsOptions & ParseOptions<T>
  ): Promise<Result<T[]>> => {
    try {
      return await collect(iterate<T>(query))
    } catch (error) {
      return toFailure('getAllFolderContents', error)
    }
  }
}

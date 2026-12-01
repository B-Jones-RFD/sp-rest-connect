import type {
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
import { getNextPage } from './getNextPage.js'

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
 */
export const iterateListContents = (
  options: SiteConnectionOptions
): PagedIterator<GetAllListContentsOptions> =>
  // Options are read inside the generator, so a bad call yields one Failure
  // page instead of throwing.
  async function* <T = unknown>(
    input: GetAllListContentsOptions
  ): AsyncGenerator<PageResult<T>, void, undefined> {
    let pages: AsyncGenerator<PageResult<T>, void, undefined>
    try {
      const { given } = checkCallOptions(input)
      const limit = maxPages(given)
      const { maxPages: _m, ...query } =
        given as unknown as GetAllListContentsOptions
      const { listName: _l, params: _p, ...request } = query
      pages = followPages<T>(
        getListContents(options)<T>(query),
        (nextLink) => getNextPage(options)<T>({ nextLink, ...request }),
        limit
      )
    } catch (error) {
      yield toFailure('iterateListContents', error)
      return
    }
    yield* pages
  }

/**
 * Collects every list item across all pages.
 *
 * Factory form of {@link SiteConnection.getAllListContents}.
 */
export const getAllListContents =
  (options: SiteConnectionOptions) =>
  async <T = unknown>(
    query: GetAllListContentsOptions
  ): Promise<Result<T[]>> => {
    try {
      return await collect(iterateListContents(options)<T>(query))
    } catch (error) {
      return toFailure('getAllListContents', error)
    }
  }

/**
 * Yields folder files one page at a time, following `nextLink`.
 *
 * Factory form of {@link SiteConnection.iterateFolderContents}.
 */
export const iterateFolderContents = (
  options: SiteConnectionOptions
): PagedIterator<GetAllFolderContentsOptions> =>
  async function* <T = unknown>(
    input: GetAllFolderContentsOptions
  ): AsyncGenerator<PageResult<T>, void, undefined> {
    let pages: AsyncGenerator<PageResult<T>, void, undefined>
    try {
      const { given } = checkCallOptions(input)
      const limit = maxPages(given)
      const { maxPages: _m, ...query } =
        given as unknown as GetAllFolderContentsOptions
      const { folder: _f, params: _p, ...request } = query
      pages = followPages<T>(
        getFolderContents(options)<T>(query),
        (nextLink) => getNextPage(options)<T>({ nextLink, ...request }),
        limit
      )
    } catch (error) {
      yield toFailure('iterateFolderContents', error)
      return
    }
    yield* pages
  }

/**
 * Collects every file in a folder across all pages.
 *
 * Factory form of {@link SiteConnection.getAllFolderContents}.
 */
export const getAllFolderContents =
  (options: SiteConnectionOptions) =>
  async <T = unknown>(
    query: GetAllFolderContentsOptions
  ): Promise<Result<T[]>> => {
    try {
      return await collect(iterateFolderContents(options)<T>(query))
    } catch (error) {
      return toFailure('getAllFolderContents', error)
    }
  }

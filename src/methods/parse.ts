import type { PageResult, Result } from '../types.js'
import { failure, success } from '../utils.js'
import { refuse } from './callOptions.js'

/** A caller's item check: returns the item typed, or throws to reject it. Internal. */
export type Parser = (item: unknown) => unknown

/** The per-call `parse`, when given. A non-function is `INVALID_REQUEST`. */
export function optionalParser(
  given: Record<string, unknown>
): Parser | undefined {
  const value = given.parse
  if (value === undefined) return undefined
  if (typeof value !== 'function') refuse('parse', 'a function', value)
  return value as Parser
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Runs `parse` over every item. The first item it rejects fails the call with
 * `PARSE`, naming the item's index; without `parse` the items pass unchanged.
 */
export function parseItems<T>(
  action: string,
  items: unknown[],
  parse: Parser | undefined
): Result<T[]> {
  if (!parse) return success(items as T[])
  const out: T[] = []
  for (let i = 0; i < items.length; i++) {
    try {
      out.push(parse(items[i]) as T)
    } catch (error) {
      return failure(
        `Error in ${action}: item ${i} rejected by parse: ${reason(error)}`
      )
    }
  }
  return success(out)
}

/** {@link parseItems} for a single item. */
export function parseItem<T>(
  action: string,
  item: unknown,
  parse: Parser | undefined
): Result<T> {
  if (!parse) return success(item as T)
  try {
    return success(parse(item) as T)
  } catch (error) {
    return failure(
      `Error in ${action}: item rejected by parse: ${reason(error)}`
    )
  }
}

/** {@link parseItems} over a page, keeping its `nextLink`. */
export function parsePage<T>(
  action: string,
  page: PageResult<unknown>,
  parse: Parser | undefined
): PageResult<T> {
  if (!page.success) return page
  const items = parseItems<T>(action, page.data, parse)
  return items.success ? { ...page, data: items.data } : items
}

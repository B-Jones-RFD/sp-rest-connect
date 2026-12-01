import type { RequestOptions } from '../types.js'

/**
 * A call refused before anything was sent. Thrown by the checks below inside
 * an action's `try`; `toFailure` turns it into an `INVALID_REQUEST` failure.
 * Internal.
 */
export class InvalidRequestError extends Error {
  readonly name = 'InvalidRequestError'
}

/** A per-call input, checked. Internal. */
export type CheckedCall = {
  /**
   * Only `timeout` and `signal`, so nothing else the caller passed reaches the
   * transport, the digest cache or retry.
   */
  request: RequestOptions
  /** The caller's options, for the action to read its own parameters from. */
  given: Record<string, unknown>
}

// Longer strings are summarised, so a message never carries a pasted secret
// or a whole document.
const SHOWN_MAX = 40

/** Describes a bad value for a message without echoing long or secret text. */
function shown(value: unknown): string {
  if (typeof value === 'string')
    return value.length > SHOWN_MAX
      ? `a ${value.length}-character string`
      : `'${value}'`
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  return typeof value
}

function refuse(name: string, wanted: string, value: unknown): never {
  throw new InvalidRequestError(
    `${name} must be ${wanted} (got ${shown(value)})`
  )
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Checks the options every action takes. `null` and `undefined` are no
 * options. `timeout` must be a positive integer, because zero would turn the
 * timeout off; `signal` must be an `AbortSignal`.
 *
 * @throws {InvalidRequestError} When a value is malformed.
 */
export function checkCallOptions(input: unknown): CheckedCall {
  if (input === null || input === undefined) return { request: {}, given: {} }
  if (!isPlainObject(input)) refuse('options', 'an object', input)
  const { timeout, signal } = input
  const request: RequestOptions = {}
  if (timeout !== undefined) {
    if (
      typeof timeout !== 'number' ||
      !Number.isInteger(timeout) ||
      timeout <= 0
    )
      refuse('timeout', 'a positive integer of milliseconds', timeout)
    request.timeout = timeout
  }
  if (signal !== undefined) {
    if (!(signal instanceof AbortSignal))
      refuse('signal', 'an AbortSignal', signal)
    request.signal = signal
  }
  return { request, given: input }
}

/** A required non-empty string. */
export function text(given: Record<string, unknown>, name: string): string {
  const value = given[name]
  if (typeof value !== 'string' || value.length === 0)
    refuse(name, 'a non-empty string', value)
  return value
}

/** An optional string (empty allowed). */
export function optionalText(
  given: Record<string, unknown>,
  name: string
): string | undefined {
  const value = given[name]
  if (value === undefined) return undefined
  if (typeof value !== 'string') refuse(name, 'a string', value)
  return value
}

/** A required positive integer, such as a list item's `ID`. */
export function positiveInteger(
  given: Record<string, unknown>,
  name: string
): number {
  const value = given[name]
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0)
    refuse(name, 'a positive integer', value)
  return value
}

/** An optional non-negative integer, such as a byte length. */
export function optionalLength(
  given: Record<string, unknown>,
  name: string
): number | undefined {
  const value = given[name]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
    refuse(name, 'a non-negative integer', value)
  return value
}

/** `maxPages`: a positive integer, or `Infinity` (the default). */
export function maxPages(given: Record<string, unknown>): number {
  const value = given.maxPages
  if (value === undefined) return Infinity
  if (
    typeof value !== 'number' ||
    !(value === Infinity || (Number.isInteger(value) && value > 0))
  )
    refuse('maxPages', 'a positive integer', value)
  return value
}

/** An optional boolean. */
export function optionalFlag(
  given: Record<string, unknown>,
  name: string
): boolean | undefined {
  const value = given[name]
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') refuse(name, 'a boolean', value)
  return value
}

/** Optional OData query options. */
export function optionalParams(
  given: Record<string, unknown>
): URLSearchParams | undefined {
  const value = given.params
  if (value === undefined) return undefined
  if (!(value instanceof URLSearchParams))
    refuse('params', 'a URLSearchParams', value)
  return value
}

/** A required plain object, such as a list item's fields. */
export function fields(
  given: Record<string, unknown>,
  name: string
): Record<string, unknown> {
  const value = given[name]
  if (!isPlainObject(value)) refuse(name, 'a plain object', value)
  return value
}

/** A required binary payload. */
export function bytes(given: Record<string, unknown>, name: string): Buffer {
  const value = given[name]
  if (!Buffer.isBuffer(value)) refuse(name, 'a Buffer', value)
  return value
}

/** `requestDigest`, when the caller manages it. Its value is never echoed. */
export function optionalDigest(
  given: Record<string, unknown>
): string | undefined {
  const value = given.requestDigest
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length === 0)
    throw new InvalidRequestError('requestDigest must be a non-empty string')
  return value
}

/** Throws the `INVALID_REQUEST` error for a value no helper above covers. */
export { refuse }

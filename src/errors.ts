import type { Failure, FailureCode, SharePointError } from './types.js'
import { TransportFailure } from './transport.js'
import { InvalidRequestError } from './methods/callOptions.js'

/**
 * A non-2xx SharePoint response: its status, body, parsed `details` and
 * `Retry-After`. Actions report such a response as a {@link Failure}; the
 * class is exported so the `details` shape can be reused, not because user
 * code should catch it.
 */
export class SpRestError extends Error {
  readonly name = 'SpRestError'
  /** HTTP status of the response. */
  readonly status: number
  /** The response body, as text. */
  readonly body: string
  /** SharePoint's `{ code, message }`, when the body carried one. */
  readonly details: SharePointError | undefined
  /** Milliseconds the server asked clients to wait (`Retry-After`), if sent. */
  readonly retryAfterMs: number | undefined

  /**
   * @param status HTTP status of the response.
   * @param body The response body, as text; SharePoint's error is parsed from it.
   * @param headers The response headers; `retry-after` is read from them.
   */
  constructor(
    status: number,
    body: string,
    headers: Record<string, string | string[] | undefined> = {}
  ) {
    const details = parseSharePointError(body)
    super(details?.message ?? body)
    this.status = status
    this.body = body
    this.details = details
    this.retryAfterMs = parseRetryAfter(headers['retry-after'])
  }
}

/**
 * Parses a `Retry-After` header: either delay-seconds or an HTTP date.
 *
 * @param value The header value; the first is used when there are several.
 * @param now The current time in milliseconds, which an HTTP date is
 *   measured from. Defaults to `Date.now()`.
 * @returns Milliseconds to wait (never negative), or `undefined` when the
 *   header is absent or invalid.
 */
export function parseRetryAfter(
  value: string | string[] | undefined,
  now: number = Date.now()
): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === undefined) return undefined
  const text = raw.trim()
  if (/^\d+$/.test(text)) return Number(text) * 1000
  const date = Date.parse(text)
  if (Number.isNaN(date)) return undefined
  return Math.max(0, date - now)
}

/**
 * Extracts SharePoint's error object from a response body. Handles both the
 * `odata=verbose` shape (`{ error: { code, message: { value } } }`) and the
 * `odata=nometadata` / `minimalmetadata` shape (`{ 'odata.error': ... }`).
 *
 * @param body The response body, as text.
 * @returns `{ code, message }` as far as SharePoint gave them, or `undefined`
 *   when the body isn't a SharePoint error.
 */
export function parseSharePointError(
  body: unknown
): SharePointError | undefined {
  if (typeof body !== 'string' || body.length === 0) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const record = parsed as Record<string, unknown>
  const err = (record['odata.error'] ?? record.error) as
    Record<string, unknown> | undefined
  if (typeof err !== 'object' || err === null) return undefined

  const details: SharePointError = {}
  if (typeof err.code === 'string') details.code = err.code
  const message = err.message
  if (typeof message === 'string') details.message = message
  else if (
    typeof message === 'object' &&
    message !== null &&
    typeof (message as Record<string, unknown>).value === 'string'
  ) {
    details.message = (message as Record<string, string>).value
  }
  return details
}

// SharePoint's SPException code for "a file with this name already exists".
const FILE_EXISTS_CODE = '-2130575338'

/**
 * Tells whether a failure is SharePoint refusing an upload because the file
 * already exists, as it does for `addDocumentToLibrary` with
 * `overwrite: false`. Such a failure is `code: 'HTTP'`, status 400, like any
 * other bad request, so only SharePoint's error code tells it apart.
 *
 * @param failure The failure an action returned.
 * @returns `true` when the failure is HTTP 400 and the number at the start
 *   of `details.code` is SharePoint's "file already exists" code.
 *
 * @example
 * ```ts
 * const result = await sp.addDocumentToLibrary({
 *   folder: 'Shared Documents/Reports',
 *   fileName: 'report.pdf',
 *   payload,
 *   overwrite: false,
 * })
 * if (!result.success && isFileExistsFailure(result)) {
 *   // The name is taken; nothing was written.
 * }
 * ```
 */
export function isFileExistsFailure(failure: Failure): boolean {
  if (failure.success !== false) return false
  if (failure.code !== 'HTTP' || failure.status !== 400) return false
  const code: unknown = failure.details?.code
  if (typeof code !== 'string') return false
  // The class name after the comma is not part of the match.
  return code.split(',', 1)[0]?.trim() === FILE_EXISTS_CODE
}

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
])

function classify(error: unknown): FailureCode {
  if (error instanceof InvalidRequestError) return 'INVALID_REQUEST'
  if (error instanceof SpRestError) {
    return error.status === 401 || error.status === 403 ? 'AUTH' : 'HTTP'
  }
  if (typeof error !== 'object' || error === null) return 'UNKNOWN'
  const { name, code } = error as { name?: unknown; code?: unknown }
  if (name === 'AbortError' || code === 'ABORT_ERR') return 'ABORTED'
  if (code === 'ETIMEDOUT' || name === 'TimeoutError') return 'TIMEOUT'
  if (typeof code === 'string') {
    if (NETWORK_CODES.has(code)) return 'NETWORK'
    // OpenSSL / TLS failures surface as string codes from node:tls.
    if (
      /^(ERR_TLS_|ERR_SSL_|UNABLE_TO_|SELF_SIGNED|CERT_|DEPTH_ZERO)/.test(code)
    )
      return 'NETWORK'
  }
  return 'UNKNOWN'
}

function describe(error: unknown): string {
  if (error instanceof TransportFailure) {
    // Drop ntlm-handshake's own "Error in request: " so the action's prefix stands alone.
    return error.failure.error.replace(/^Error in \w+: /, '')
  }
  if (error instanceof SpRestError) {
    return error.details?.message
      ? `HTTP ${error.status}: ${error.details.message}`
      : `HTTP ${error.status}: ${error.body}`
  }
  if (error instanceof Error) return error.message
  return String(error)
}

/**
 * Converts anything thrown inside an action into a {@link Failure}, prefixed
 * with the action name and classified by {@link FailureCode}.
 */
export function toFailure(action: string, error: unknown): Failure {
  if (error instanceof TransportFailure) return fromTransport(action, error)
  const failure: Failure = {
    success: false,
    error: `Error in ${action}: ${describe(error)}`,
    code: classify(error),
  }
  if (error instanceof SpRestError) {
    failure.status = error.status
    if (error.details) failure.details = error.details
    if (error.retryAfterMs !== undefined)
      failure.retryAfterMs = error.retryAfterMs
  }
  return failure
}

/**
 * Converts an ntlm-handshake failure. Codes carry over unchanged. For `HTTP`
 * and `AUTH` the body (text, in ntlm-handshake's `details`) is parsed into
 * SharePoint's `{ code, message }`, and the message reads as it always has.
 */
function fromTransport(action: string, error: TransportFailure): Failure {
  const { code, status, details, retryAfterMs } = error.failure
  if ((code === 'HTTP' || code === 'AUTH') && status !== undefined) {
    const sp = new SpRestError(
      status,
      typeof details === 'string' ? details : ''
    )
    const failure = toFailure(action, sp)
    failure.code = code
    if (retryAfterMs !== undefined) failure.retryAfterMs = retryAfterMs
    return failure
  }
  const failure: Failure = {
    success: false,
    error: `Error in ${action}: ${describe(error)}`,
    code,
  }
  if (status !== undefined) failure.status = status
  if (retryAfterMs !== undefined) failure.retryAfterMs = retryAfterMs
  return failure
}

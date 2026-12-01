import type { SiteConnectionOptions } from './types.js'

// Longer strings are summarised, so a message never carries a pasted secret
// or a whole document.
const SHOWN_MAX = 40

/** Describes a bad value for a message; a long string is summarised. */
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function bad(option: string, wanted: string, value: unknown): never {
  throw new TypeError(
    `SiteConnectionOptions.${option} must be ${wanted} (got ${shown(value)})`
  )
}

function checkRetry(retry: unknown): void {
  if (!isPlainObject(retry)) bad('retry', 'an object', retry)
  const { retries, baseDelayMs, maxDelayMs, retryOn } = retry
  if (
    retries !== undefined &&
    (typeof retries !== 'number' || !Number.isInteger(retries) || retries < 0)
  )
    bad('retry.retries', 'a non-negative integer', retries)
  for (const [name, value] of [
    ['baseDelayMs', baseDelayMs],
    ['maxDelayMs', maxDelayMs],
  ] as const)
    if (
      value !== undefined &&
      (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    )
      bad(`retry.${name}`, 'a non-negative number of milliseconds', value)
  if (retryOn !== undefined && typeof retryOn !== 'function')
    bad('retry.retryOn', 'a function', retryOn)
}

/**
 * Checks the shape of connection options and throws a `TypeError` naming the
 * first bad option and the value it got (never the password's). Catches the
 * misconfigurations that would otherwise surface later as an opaque 404 or
 * connection error on the first request. Every factory runs it.
 *
 * @param options The options to check.
 * @throws {TypeError} When an option is missing or malformed.
 */
export function validateSiteConnectionOptions(
  options: SiteConnectionOptions
): void {
  if (!isPlainObject(options))
    throw new TypeError(
      `SiteConnectionOptions must be an object (got ${shown(options)})`
    )
  const { username, password, site, serverRelativeUrl, protocol } = options
  if (typeof username !== 'string' || username.length === 0)
    bad('username', 'a non-empty string', username)
  if (typeof password !== 'string' || password.length === 0)
    throw new TypeError(
      'SiteConnectionOptions.password must be a non-empty string'
    )
  if (typeof site !== 'string' || site.length === 0)
    bad('site', 'a non-empty string', site)
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(site))
    throw new TypeError(
      `SiteConnectionOptions.site must be a host name without a protocol (got '${site}'); set 'protocol' separately`
    )
  if (site.includes('/'))
    throw new TypeError(
      `SiteConnectionOptions.site must be a host name without a path (got '${site}'); put the path in 'serverRelativeUrl'`
    )
  if (typeof serverRelativeUrl !== 'string')
    bad('serverRelativeUrl', 'a string', serverRelativeUrl)
  if (serverRelativeUrl.length > 0 && !serverRelativeUrl.startsWith('/'))
    throw new TypeError(
      `SiteConnectionOptions.serverRelativeUrl must start with '/' (got '${serverRelativeUrl}')`
    )
  if (serverRelativeUrl.length > 1 && serverRelativeUrl.endsWith('/'))
    throw new TypeError(
      `SiteConnectionOptions.serverRelativeUrl must not end with '/' (got '${serverRelativeUrl}')`
    )
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(serverRelativeUrl))
    throw new TypeError(
      `SiteConnectionOptions.serverRelativeUrl must be a server-relative path, not a full URL (got '${serverRelativeUrl}')`
    )
  if (protocol !== undefined && protocol !== 'http' && protocol !== 'https')
    bad('protocol', "'http' or 'https'", protocol)
  if (options.domain !== undefined && typeof options.domain !== 'string')
    bad('domain', 'a string', options.domain)
  if (
    options.workstation !== undefined &&
    typeof options.workstation !== 'string'
  )
    bad('workstation', 'a string', options.workstation)
  if (
    options.agentOptions !== undefined &&
    !isPlainObject(options.agentOptions)
  )
    bad('agentOptions', 'an object', options.agentOptions)
  if (options.retry !== undefined) checkRetry(options.retry)
}

import type {
  ActionFactory,
  RequestOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport } from '../transport.js'
import { checkCallOptions } from './callOptions.js'
import {
  encodePath,
  safeParseContextInfo,
  success,
  type ContextInfo,
  inAction,
} from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Fetches `/_api/contextinfo` and returns both the digest and its lifetime.
 * Used by the managed digest cache; `getFormDigestValue` is the public
 * string-only view.
 */
export const getContextInfo: ActionFactory<RequestOptions, ContextInfo> = (
  options
) => {
  const transport = createTransport(options)
  const { site, serverRelativeUrl, protocol = 'https', retry } = options
  return async (input) => {
    try {
      const { request: optional } = checkCallOptions(input)
      const url = `${protocol}://${site + encodePath(serverRelativeUrl)}/_api/contextinfo`

      const config = {
        url,
        headers: {
          Accept: 'application/json;odata=verbose',
          'Content-Type': 'application/json;odata=verbose',
        },
        ...optional,
      }

      return await withRetry(retry, optional.signal, async () => {
        try {
          const res = await transport.post(config)
          return inAction('getFormDigestValue', safeParseContextInfo(res))
        } catch (error) {
          return toFailure('getFormDigestValue', error)
        }
      })
    } catch (error) {
      return toFailure('getFormDigestValue', error)
    }
  }
}

/**
 * Obtains the request digest a write action sends as `X-RequestDigest`. You
 * rarely need this: writes fetch and cache a digest automatically when
 * `requestDigest` is omitted.
 *
 * Factory form of {@link SiteConnection.getFormDigestValue}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/complete-basic-operations-using-sharepoint-rest-endpoints
 */
export const getFormDigestValue: ActionFactory<RequestOptions, string> = (
  options
) => {
  const contextInfo = getContextInfo(options)
  return async (optional) => {
    try {
      const info = await contextInfo(optional)
      return info.success ? success(info.data.digest) : info
    } catch (error) {
      return toFailure('getFormDigestValue', error)
    }
  }
}

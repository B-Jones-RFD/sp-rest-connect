import type {
  ActionFactory,
  RequestOptions,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport, TransportFailure } from '../transport.js'
import { checkCallOptions } from './callOptions.js'
import { success } from '../utils.js'
import { toFailure } from '../errors.js'
import { withRetry } from '../retry.js'

/**
 * Proves the credentials work with one authenticated `GET` of the site URL.
 *
 * Factory form of {@link SiteConnection.testConnection}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @see https://learn.microsoft.com/openspecs/windows_protocols/ms-nlmp/ (MS-NLMP, the NTLM authentication protocol)
 *
 * @throws {TypeError} When `options` are malformed.
 */
export const testConnection: ActionFactory<RequestOptions, void> = (
  options
) => {
  const transport = createTransport(options)
  const { retry } = options
  return async (input) => {
    try {
      const { request: optional } = checkCallOptions(input)
      return await withRetry(retry, optional.signal, async () => {
        try {
          const res = await transport.testConnection({
            ...(optional.timeout === undefined
              ? {}
              : { timeout: optional.timeout }),
            ...(optional.signal === undefined
              ? {}
              : { signal: optional.signal }),
          })
          if (!res.success) throw new TransportFailure(res)
          return success(undefined)
        } catch (error) {
          return toFailure('testConnection', error)
        }
      })
    } catch (error) {
      return toFailure('testConnection', error)
    }
  }
}

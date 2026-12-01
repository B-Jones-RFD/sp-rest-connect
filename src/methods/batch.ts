import type {
  ActionFactory,
  BatchMethod,
  BatchRequest,
  BatchOptions,
  BatchResponse,
  SiteConnection,
  SiteConnectionOptions,
} from '../types.js'
import { createTransport, siteUrl } from '../transport.js'
import { resolveTarget } from './target.js'
import { checkCallOptions, optionalDigest, refuse } from './callOptions.js'
import { failure, success } from '../utils.js'
import { toFailure } from '../errors.js'
import { createConnectionContext, withDigest } from '../context.js'
import {
  buildBatchBody,
  newBoundary,
  parseBatchResponse,
  type ResolvedBatchRequest,
} from '../batch.js'

const BATCH_METHODS: ReadonlySet<string> = new Set<BatchMethod>([
  'GET',
  'POST',
  'PATCH',
  'MERGE',
  'DELETE',
])

/** Checks `requests` before anything is sent; a bad entry refuses the batch. */
function batchRequests(given: Record<string, unknown>): BatchRequest[] {
  const { requests } = given
  if (!Array.isArray(requests)) refuse('requests', 'an array', requests)
  requests.forEach((req: unknown, i) => {
    const at = `requests[${i}]`
    if (typeof req !== 'object' || req === null || Array.isArray(req))
      refuse(at, 'an object', req)
    const { method, path, headers, body } = req as Record<string, unknown>
    if (typeof method !== 'string' || !BATCH_METHODS.has(method))
      refuse(`${at}.method`, 'GET, POST, PATCH, MERGE or DELETE', method)
    if (typeof path !== 'string' || path.length === 0)
      refuse(`${at}.path`, 'a non-empty string', path)
    if (
      headers !== undefined &&
      (typeof headers !== 'object' ||
        headers === null ||
        Array.isArray(headers) ||
        Object.values(headers).some((v) => typeof v !== 'string'))
    )
      refuse(`${at}.headers`, 'an object of strings', headers)
    if (
      body !== undefined &&
      typeof body !== 'string' &&
      (typeof body !== 'object' || body === null || Array.isArray(body))
    )
      refuse(`${at}.body`, 'a string or a plain object', body)
  })
  return requests as BatchRequest[]
}

/**
 * Sends several REST requests as one `/_api/$batch` call (SharePoint 2016+).
 *
 * Factory form of {@link SiteConnection.batch}: call with your
 * {@link SiteConnectionOptions} to get a reusable action. See the
 * `SiteConnection` member for full parameter and return documentation.
 *
 * @throws {TypeError} When `options` are malformed.
 * @see https://learn.microsoft.com/sharepoint/dev/sp-add-ins/make-batch-requests-with-the-rest-apis
 */
export const batch: ActionFactory<BatchOptions, BatchResponse[]> = (
  options,
  context = createConnectionContext(options)
) => {
  const transport = createTransport(options)
  // Paths resolve by URL rules: `_api/…` is under the site, `/_api/…` is
  // the server root.
  const base = siteUrl(options)

  return async (input) => {
    try {
      const { request: optional, given } = checkCallOptions(input)
      const requestDigest = optionalDigest(given)
      const requests = batchRequests(given)
      if (requests.length === 0) return success([])

      const resolved: ResolvedBatchRequest[] = requests.map((req, i) => ({
        ...req,
        url: resolveTarget(`requests[${i}].path`, base, req.path),
      }))

      return await withDigest(
        'batch',
        context,
        requestDigest,
        optional,
        async (digest) => {
          const boundary = newBoundary('batch')
          const body = buildBatchBody(resolved, boundary)
          try {
            const res = await transport.request('POST', {
              url: `${base}_api/$batch`,
              headers: {
                Accept: 'application/json;odata=nometadata',
                'Content-Type': `multipart/mixed; boundary=${boundary}`,
                'Content-Length': Buffer.byteLength(body),
                'X-RequestDigest': digest,
              },
              body,
              ...optional,
            })
            const responses = parseBatchResponse(
              String(res.body),
              res.headers['content-type']
            )
            if (responses.length !== requests.length)
              return failure(
                `Error in batch: expected ${requests.length} responses, received ${responses.length}`,
                'PARSE'
              )
            return success(responses)
          } catch (error) {
            return toFailure('batch', error)
          }
        }
      )
    } catch (error) {
      return toFailure('batch', error)
    }
  }
}

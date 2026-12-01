import type { IncomingHttpHeaders } from 'node:http'
import type { Readable } from 'node:stream'
import {
  request as ntlmRequest,
  testConnection as ntlmTestConnection,
  type Failure as NtlmFailure,
  type NtlmConnectionOptions,
  type RequestAction,
  type TestConnectionAction,
} from '@b-jones-rfd/ntlm-handshake'
import type { SiteConnectionOptions } from './types.js'
import { encodePath } from './utils.js'
import { validateSiteConnectionOptions } from './options.js'

/** One request through the transport. Internal. */
export type TransportCall = {
  /** Absolute URL on the connection's origin; ntlm-handshake refuses any other. */
  url: string
  headers?: Record<string, string | number>
  body?: string | Buffer | Readable
  /** Return a 2xx body as a `Buffer` instead of text. */
  binary?: boolean
  /** Return a 2xx body as a `Readable`. */
  stream?: boolean
  timeout?: number
  signal?: AbortSignal
}

/** A 2xx answer. Internal. */
export type TransportResponse = {
  status: number
  headers: IncomingHttpHeaders
  body: string | Buffer | Readable
}

/** The NTLM transport bound to one site. Internal. */
export type Transport = {
  /** Sends a request; resolves on 2xx and throws {@link TransportFailure} otherwise. */
  request(method: string, call: TransportCall): Promise<TransportResponse>
  /** `request('GET', …)`, resolving to the body. */
  get(call: TransportCall): Promise<TransportResponse['body']>
  /** `request('POST', …)`, resolving to the body. */
  post(call: TransportCall): Promise<TransportResponse['body']>
  /** Completes one authenticated handshake against the site URL. */
  testConnection: TestConnectionAction
}

/**
 * Carries an ntlm-handshake {@link NtlmFailure} out of the transport so the
 * action can turn it into its own `Failure` with `toFailure`. Internal.
 */
export class TransportFailure extends Error {
  readonly name = 'TransportFailure'
  readonly failure: NtlmFailure

  constructor(failure: NtlmFailure) {
    super(failure.error)
    this.failure = failure
  }
}

/** The site URL with a trailing slash, so relative paths resolve beneath it. */
export function siteUrl(options: SiteConnectionOptions): string {
  const { protocol = 'https', site, serverRelativeUrl } = options
  return `${protocol}://${site}${encodePath(serverRelativeUrl)}/`
}

/**
 * Builds the ntlm-handshake connection options for a site. `retry` is left
 * out on purpose: actions retry through `withRetry`, which also covers
 * `queryListItems` (a POST with read semantics) that ntlm-handshake would not
 * retry, and passing it would retry twice.
 */
function ntlmOptions(options: SiteConnectionOptions): NtlmConnectionOptions {
  const { username, password, domain, workstation, agentOptions } = options
  return {
    url: siteUrl(options),
    username,
    password,
    ...(domain === undefined ? {} : { domain }),
    ...(workstation === undefined ? {} : { workstation }),
    ...(agentOptions === undefined ? {} : { agentOptions }),
  }
}

function responseType(call: TransportCall): 'text' | 'buffer' | 'stream' {
  if (call.stream) return 'stream'
  return call.binary ? 'buffer' : 'text'
}

/**
 * Creates the transport for a site. Performs no I/O.
 *
 * @throws {TypeError} When `options` are malformed.
 */
export function createTransport(options: SiteConnectionOptions): Transport {
  // Every action factory creates its transport first, so this is where each
  // factory checks its options and throws a TypeError that names the option.
  validateSiteConnectionOptions(options)
  const resolved = ntlmOptions(options)
  const send: RequestAction = ntlmRequest(resolved)
  const testConnection = ntlmTestConnection(resolved)

  async function request(
    method: string,
    call: TransportCall
  ): Promise<TransportResponse> {
    const res = await send({
      path: call.url,
      method,
      ...(call.headers === undefined ? {} : { headers: call.headers }),
      ...(call.body === undefined ? {} : { body: call.body }),
      responseType: responseType(call),
      ...(call.timeout === undefined ? {} : { timeout: call.timeout }),
      ...(call.signal === undefined ? {} : { signal: call.signal }),
    })
    if (!res.success) throw new TransportFailure(res)
    const { status, headers, body } = res.data
    return {
      status,
      headers,
      // ntlm-handshake types the 'buffer' body as Uint8Array; it is a Buffer.
      body:
        body instanceof Uint8Array
          ? Buffer.from(body.buffer, body.byteOffset, body.byteLength)
          : body,
    }
  }

  return {
    request,
    get: async (call) => (await request('GET', call)).body,
    post: async (call) => (await request('POST', call)).body,
    testConnection,
  }
}

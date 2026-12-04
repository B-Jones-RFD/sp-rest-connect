import { describe, it, expect } from 'vitest'
import {
  SpRestError,
  isFileExistsFailure,
  parseSharePointError,
  parseRetryAfter,
  toFailure,
} from '../src/errors.js'
import { TransportFailure } from '../src/transport.js'
import type { Failure } from '../src/types.js'

describe('parseSharePointError', () => {
  it('reads the odata=verbose shape', () => {
    const body = JSON.stringify({
      error: {
        code: '-2130575338, Microsoft.SharePoint.SPException',
        message: { lang: 'en-US', value: 'The file is locked.' },
      },
    })
    expect(parseSharePointError(body)).toStrictEqual({
      code: '-2130575338, Microsoft.SharePoint.SPException',
      message: 'The file is locked.',
    })
  })

  it('reads the odata=nometadata shape', () => {
    const body = JSON.stringify({
      'odata.error': {
        code: '-1, X',
        message: { lang: 'en-US', value: 'Nope' },
      },
    })
    expect(parseSharePointError(body)).toStrictEqual({
      code: '-1, X',
      message: 'Nope',
    })
  })

  it('accepts a plain string message', () => {
    expect(parseSharePointError('{"error":{"message":"flat"}}')).toStrictEqual({
      message: 'flat',
    })
  })

  it('returns undefined for non-error bodies', () => {
    expect(parseSharePointError('')).toBeUndefined()
    expect(parseSharePointError('<html>IIS</html>')).toBeUndefined()
    expect(parseSharePointError('{"value":[]}')).toBeUndefined()
    expect(parseSharePointError('{"error":"string"}')).toBeUndefined()
    expect(parseSharePointError(Buffer.from('x'))).toBeUndefined()
  })
})

describe('SpRestError', () => {
  it('uses the SharePoint message when present, else the raw body', () => {
    const rich = new SpRestError(
      400,
      '{"error":{"message":{"value":"Bad field"}}}'
    )
    expect(rich.message).toBe('Bad field')
    expect(rich.status).toBe(400)
    expect(rich.details).toStrictEqual({ message: 'Bad field' })

    const raw = new SpRestError(502, 'Bad Gateway')
    expect(raw.message).toBe('Bad Gateway')
    expect(raw.details).toBeUndefined()
    expect(raw).toBeInstanceOf(Error)
    expect(raw.name).toBe('SpRestError')
  })
})

describe('toFailure', () => {
  const withCode = (code: string, message = 'boom') =>
    Object.assign(new Error(message), { code })

  it('classifies SpRestError by status', () => {
    expect(toFailure('a', new SpRestError(401, ''))).toMatchObject({
      code: 'AUTH',
      status: 401,
    })
    expect(toFailure('a', new SpRestError(403, ''))).toMatchObject({
      code: 'AUTH',
    })
    expect(toFailure('a', new SpRestError(500, 'x'))).toStrictEqual({
      success: false,
      code: 'HTTP',
      status: 500,
      error: 'Error in a: HTTP 500: x',
    })
  })

  it('classifies timeouts, aborts and network errors', () => {
    expect(
      toFailure('a', Object.assign(new Error('slow'), { name: 'TimeoutError' }))
        .code
    ).toBe('TIMEOUT')
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    expect(toFailure('a', abort).code).toBe('ABORTED')
    expect(toFailure('a', withCode('ABORT_ERR')).code).toBe('ABORTED')
    expect(toFailure('a', withCode('ECONNRESET')).code).toBe('NETWORK')
    expect(toFailure('a', withCode('ENOTFOUND')).code).toBe('NETWORK')
    expect(toFailure('a', withCode('SELF_SIGNED_CERT_IN_CHAIN')).code).toBe(
      'NETWORK'
    )
    expect(toFailure('a', withCode('DEPTH_ZERO_SELF_SIGNED_CERT')).code).toBe(
      'NETWORK'
    )
  })

  it('falls back to UNKNOWN and stringifies non-Error throwables', () => {
    expect(toFailure('a', new Error('eh'))).toStrictEqual({
      success: false,
      code: 'UNKNOWN',
      error: 'Error in a: eh',
    })
    expect(toFailure('a', 'oops')).toStrictEqual({
      success: false,
      code: 'UNKNOWN',
      error: 'Error in a: oops',
    })
  })
})

describe('parseRetryAfter', () => {
  it('handles seconds, HTTP dates and garbage', () => {
    expect(parseRetryAfter('5')).toBe(5000)
    expect(parseRetryAfter(['12', '99'])).toBe(12_000)
    const now = Date.parse('Sat, 10 Oct 2026 20:00:00 GMT')
    expect(parseRetryAfter('Sat, 10 Oct 2026 20:00:30 GMT', now)).toBe(30_000)
    expect(parseRetryAfter('Sat, 10 Oct 2026 19:00:00 GMT', now)).toBe(0)
    expect(parseRetryAfter('soon')).toBeUndefined()
    expect(parseRetryAfter(undefined)).toBeUndefined()
  })

  it('is carried from SpRestError into the Failure', () => {
    const err = new SpRestError(429, 'slow', { 'retry-after': '3' })
    expect(err.retryAfterMs).toBe(3000)
    expect(toFailure('a', err)).toMatchObject({
      status: 429,
      retryAfterMs: 3000,
    })
    expect(toFailure('a', new SpRestError(500, 'x'))).not.toHaveProperty(
      'retryAfterMs'
    )
  })
})

describe('toFailure with a transport failure', () => {
  const transport = (
    failure: ConstructorParameters<typeof TransportFailure>[0]
  ) => new TransportFailure(failure)

  it("keeps the code and replaces ntlm-handshake's action prefix", () => {
    for (const code of [
      'PROTOCOL',
      'INVALID_REQUEST',
      'TIMEOUT',
      'ABORTED',
      'NETWORK',
      'PARSE',
      'UNKNOWN',
    ] as const) {
      expect(
        toFailure(
          'getListItem',
          transport({
            success: false,
            code,
            error: 'Error in request: went wrong',
          })
        )
      ).toStrictEqual({
        success: false,
        code,
        error: 'Error in getListItem: went wrong',
      })
    }
  })

  it("parses SharePoint's error body for HTTP and AUTH and keeps Retry-After", () => {
    const body = JSON.stringify({
      'odata.error': { code: '-1, X', message: { value: 'Busy' } },
    })
    expect(
      toFailure(
        'getListItem',
        transport({
          success: false,
          code: 'HTTP',
          status: 503,
          details: body,
          retryAfterMs: 2000,
          error: 'Error in request: HTTP 503',
        })
      )
    ).toStrictEqual({
      success: false,
      code: 'HTTP',
      status: 503,
      details: { code: '-1, X', message: 'Busy' },
      retryAfterMs: 2000,
      error: 'Error in getListItem: HTTP 503: Busy',
    })
    expect(
      toFailure(
        'getListItem',
        transport({
          success: false,
          code: 'AUTH',
          status: 401,
          details: '',
          error: 'Error in request: HTTP 401',
        })
      ).code
    ).toBe('AUTH')
  })

  it('keeps the status of a PROTOCOL failure that came with one', () => {
    expect(
      toFailure(
        'addListItem',
        transport({
          success: false,
          code: 'PROTOCOL',
          status: 200,
          error: 'Error in request: not asked',
        })
      )
    ).toStrictEqual({
      success: false,
      code: 'PROTOCOL',
      status: 200,
      error: 'Error in addListItem: not asked',
    })
  })
})

describe('isFileExistsFailure', () => {
  const refusal = (details?: Failure['details']): Failure => ({
    success: false,
    error: 'Error in addDocumentToLibrary: HTTP 400: already exists',
    code: 'HTTP',
    status: 400,
    ...(details ? { details } : {}),
  })

  it("is true for SharePoint's file-exists refusal", () => {
    expect(
      isFileExistsFailure(
        refusal({
          code: '-2130575338, Microsoft.SharePoint.SPException',
          message: 'A file with this name already exists.',
        })
      )
    ).toBe(true)
  })

  it('matches only the number, whatever follows the comma', () => {
    expect(
      isFileExistsFailure(refusal({ code: '-2130575338, Other.Exception' }))
    ).toBe(true)
    expect(isFileExistsFailure(refusal({ code: '-2130575338' }))).toBe(true)
  })

  it('is false for a 400 with another code or without details', () => {
    expect(
      isFileExistsFailure(
        refusal({ code: '-2147024809, System.ArgumentException' })
      )
    ).toBe(false)
    expect(isFileExistsFailure(refusal())).toBe(false)
  })

  it('is false for another status or failure code with the same SharePoint code', () => {
    const details = { code: '-2130575338, Microsoft.SharePoint.SPException' }
    expect(isFileExistsFailure({ ...refusal(details), status: 404 })).toBe(
      false
    )
    expect(
      isFileExistsFailure({ ...refusal(details), code: 'AUTH', status: 401 })
    ).toBe(false)
  })

  it('is false for a success-shaped object', () => {
    expect(
      isFileExistsFailure({ success: true, data: null } as unknown as Failure)
    ).toBe(false)
  })
})

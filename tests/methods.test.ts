import { describe, it, expect, afterEach, vi } from 'vitest'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import {
  createSiteConnection,
  createConnectionContext,
  addListItem,
  deleteListItem,
  getAllListContents,
} from '../src/index.js'
import type {
  PageResult,
  SiteConnection,
  SiteConnectionOptions,
} from '../src/index.js'
import { failure, success } from '../src/utils.js'
import {
  buildType2,
  startNtlmServer,
  V2_FLAGS,
  type NtlmTestServer,
  type SeenRequest,
} from './ntlm-server.js'

const CREDS = {
  username: 'User',
  password: 'Password',
  domain: 'Domain',
  workstation: 'COMPUTER',
}
const SITE_PATH = '/sites/test'
const DIGEST = 'digest-123'

let server: NtlmTestServer | undefined
afterEach(async () => {
  await server?.close()
  server = undefined
})

/** Start the NTLM test server and build a connection pointed at it. */
async function connect(
  handler: Parameters<typeof startNtlmServer>[0],
  overrides: Partial<SiteConnectionOptions> = {},
  serverOptions: Parameters<typeof startNtlmServer>[1] = {}
): Promise<{ sp: SiteConnection; server: NtlmTestServer }> {
  server = await startNtlmServer(handler, serverOptions)
  const sp = createSiteConnection({
    ...CREDS,
    protocol: 'http',
    site: server.url.replace(/^http:\/\//, ''),
    serverRelativeUrl: SITE_PATH,
    ...overrides,
  })
  return { sp, server }
}

const json =
  (body: unknown, status = 200) =>
  (_req: SeenRequest, res: http.ServerResponse) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }

/** Paged list responses: page `n` is served for `?page=n`, with a nextLink while more remain. */
const paged =
  (pages: unknown[][], failAt?: number) =>
  (req: SeenRequest, res: http.ServerResponse) => {
    const url = new URL(req.url, 'http://x')
    const n = Number(url.searchParams.get('page') ?? '0')
    if (failAt === n) {
      res.statusCode = 503
      res.end('busy')
      return
    }
    const body: Record<string, unknown> = { value: pages[n] }
    if (n + 1 < pages.length) {
      body['odata.nextLink'] =
        `http://${req.headers.host}${SITE_PATH}/_api/web/lists/GetByTitle('Tasks')/items?page=${n + 1}`
    }
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(body))
  }

/** The authenticated (Type 3) leg is the request SharePoint actually serves. */
function authenticatedLeg(s: NtlmTestServer): SeenRequest {
  const leg = s.requests.find((r) => r.ntlmType === 3)
  if (!leg) throw new Error('No Type 3 request reached the server')
  return leg
}

function path(req: SeenRequest): string {
  return decodeURIComponent(req.url)
}

/** Read a UTF-16 security buffer field out of a Type 3 Authorization header. */
function type3Field(req: SeenRequest, pos: number): string {
  const header = req.headers.authorization ?? ''
  const buf = Buffer.from(header.slice('NTLM '.length), 'base64')
  const len = buf.readUInt16LE(pos)
  const off = buf.readUInt32LE(pos + 4)
  return buf.subarray(off, off + len).toString('utf16le')
}
const T3_DOMAIN = 28
const T3_USER = 36
const T3_WORKSTATION = 44

describe('createSiteConnection', () => {
  it('exposes every method as a function', () => {
    const sp = createSiteConnection({
      ...CREDS,
      site: 'sp.example.com',
      serverRelativeUrl: SITE_PATH,
    })
    expect(Object.keys(sp).sort()).toEqual([
      'addAttachmentToListItem',
      'addDocumentToLibrary',
      'addListItem',
      'batch',
      'checkFolderExistsInLibrary',
      'createFolderInLibrary',
      'deleteDocumentFromLibrary',
      'deleteListItem',
      'getAllFolderContents',
      'getAllListContents',
      'getDocumentFromLibrary',
      'getDocumentStreamFromLibrary',
      'getFolderContents',
      'getFormDigestValue',
      'getListContents',
      'getListItem',
      'getListItemType',
      'getNextFolderContentsPage',
      'getNextListContentsPage',
      'getNextPage',
      'iterateFolderContents',
      'iterateListContents',
      'queryListItems',
      'testConnection',
      'updateListItem',
    ])
    for (const fn of Object.values(sp)) expect(typeof fn).toBe('function')
  })

  it('sends the configured credentials in the Type 3 message', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    await sp.getListItem({ listName: 'Tasks', spId: 1 })
    const leg = authenticatedLeg(server)
    expect(type3Field(leg, T3_USER)).toBe('User')
    expect(type3Field(leg, T3_DOMAIN)).toBe('Domain')
    expect(type3Field(leg, T3_WORKSTATION)).toBe('COMPUTER')
  })

  it('defaults domain and workstation to empty', async () => {
    const { sp, server } = await connect(json({ Id: 1 }), {
      domain: undefined,
      workstation: undefined,
    })
    await sp.getListItem({ listName: 'Tasks', spId: 1 })
    const leg = authenticatedLeg(server)
    expect(type3Field(leg, T3_DOMAIN)).toBe('')
    expect(type3Field(leg, T3_WORKSTATION)).toBe('')
  })

  it('defaults protocol to https', async () => {
    // A plain HTTP server rejects a TLS handshake, so an https default
    // surfaces as a transport error rather than a successful round trip.
    const plain = http.createServer((_req, res) => res.end('plain'))
    await new Promise<void>((r) => plain.listen(0, '127.0.0.1', r))
    const { port } = plain.address() as AddressInfo
    try {
      const sp = createSiteConnection({
        ...CREDS,
        site: `127.0.0.1:${port}`,
        serverRelativeUrl: SITE_PATH,
      })
      const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
      expect(result.success).toBe(false)
      expect((result as { error: string }).error).toMatch(
        /^Error in getListItem: /
      )
    } finally {
      plain.closeAllConnections()
      await new Promise<void>((r) => plain.close(() => r()))
    }
  })
})

describe('shared behaviour', () => {
  it('passes timeout through to the transport', async () => {
    const { sp } = await connect(() => {
      /* stall */
    })
    const result = await sp.getListItem({
      listName: 'Tasks',
      spId: 1,
      timeout: 100,
    })
    expect(result).toStrictEqual({
      success: false,
      code: 'TIMEOUT',
      error: expect.stringMatching(
        /^Error in getListItem: No response within 100 ms/
      ),
    })
  })

  it('wraps non-2xx responses as an HTTP failure carrying status and body', async () => {
    const { sp } = await connect(json('{"not":"an odata error"}', 500))
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toStrictEqual({
      success: false,
      code: 'HTTP',
      status: 500,
      error: 'Error in getListItem: HTTP 500: {"not":"an odata error"}',
    })
  })

  it('parses the SharePoint error body into details', async () => {
    const { sp } = await connect(
      json(
        {
          'odata.error': {
            code: '-2147024809, System.ArgumentException',
            message: { lang: 'en-US', value: "List 'Tasks' does not exist" },
          },
        },
        404
      )
    )
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toStrictEqual({
      success: false,
      code: 'HTTP',
      status: 404,
      error: "Error in getListItem: HTTP 404: List 'Tasks' does not exist",
      details: {
        code: '-2147024809, System.ArgumentException',
        message: "List 'Tasks' does not exist",
      },
    })
  })

  it('classifies 401 and 403 as AUTH', async () => {
    const { sp } = await connect(json('', 403))
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({ success: false, code: 'AUTH', status: 403 })
  })

  it('classifies a refused connection as NETWORK', async () => {
    const probe = http.createServer()
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r))
    const { port } = probe.address() as AddressInfo
    await new Promise<void>((r) => probe.close(() => r()))
    const sp = createSiteConnection({
      ...CREDS,
      protocol: 'http',
      site: `127.0.0.1:${port}`,
      serverRelativeUrl: SITE_PATH,
    })
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({ success: false, code: 'NETWORK' })
    expect((result as { error: string }).error).toMatch(/ECONNREFUSED/)
  })

  it('honours an AbortSignal and classifies it as ABORTED', async () => {
    const { sp } = await connect(() => {
      /* stall */
    })
    const controller = new AbortController()
    const pending = sp.getListItem({
      listName: 'Tasks',
      spId: 1,
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 20)
    const result = await pending
    expect(result).toMatchObject({ success: false, code: 'ABORTED' })
  })

  it('fails immediately when given an already-aborted signal', async () => {
    const { sp } = await connect(json({ Id: 1 }))
    const result = await sp.getListItem({
      listName: 'Tasks',
      spId: 1,
      signal: AbortSignal.abort(),
    })
    expect(result).toMatchObject({ success: false, code: 'ABORTED' })
  })

  it('passes agentOptions through to the socket layer', async () => {
    const seen: string[] = []
    const lookup: import('node:net').LookupFunction = (hostname, _o, cb) => {
      seen.push(hostname)
      cb(null, [{ address: '127.0.0.1', family: 4 }])
    }
    // A host *name* (not an IP) forces the agent through `lookup`.
    const { server } = await connect(json({ Id: 1 }))
    const named = createSiteConnection({
      ...CREDS,
      protocol: 'http',
      site: `sharepoint.test:${new URL(server.url).port}`,
      serverRelativeUrl: SITE_PATH,
      agentOptions: { lookup },
    })
    const result = await named.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result.success).toBe(true)
    expect(seen).toContain('sharepoint.test')
  })

  it('never throws on malformed response bodies', async () => {
    const { sp } = await connect(json('not json'))
    await expect(
      sp.getListContents({ listName: 'Tasks' })
    ).resolves.toStrictEqual(
      failure('Error in getListContents: Response is not valid JSON', 'PARSE')
    )
  })
})

describe('option validation', () => {
  const base = { ...CREDS, site: 'sp.test', serverRelativeUrl: '/sites/x' }
  const bad: Array<[string, Partial<SiteConnectionOptions>]> = [
    ['empty username', { username: '' }],
    ['protocol inside site', { site: 'https://sp.test' }],
    ['path inside site', { site: 'sp.test/sites/x' }],
    [
      'serverRelativeUrl without leading slash',
      { serverRelativeUrl: 'sites/x' },
    ],
    [
      'serverRelativeUrl with trailing slash',
      { serverRelativeUrl: '/sites/x/' },
    ],
    [
      'full URL as serverRelativeUrl',
      { serverRelativeUrl: 'https://sp.test/sites/x' },
    ],
    ['unknown protocol', { protocol: 'ftp' as unknown as 'http' }],
  ]
  for (const [label, override] of bad) {
    it(`rejects ${label}`, () => {
      expect(() => createSiteConnection({ ...base, ...override })).toThrow(
        TypeError
      )
    })
  }

  it('accepts a root web ("" or "/") and a host with a port', () => {
    expect(() =>
      createSiteConnection({ ...base, serverRelativeUrl: '' })
    ).not.toThrow()
    expect(() =>
      createSiteConnection({ ...base, serverRelativeUrl: '/' })
    ).not.toThrow()
    expect(() =>
      createSiteConnection({ ...base, site: 'sp.test:8443' })
    ).not.toThrow()
  })
})

describe('testConnection', () => {
  it('completes one authenticated GET of the site URL', async () => {
    const { sp, server } = await connect(json('ok'))
    const result = await sp.testConnection({})
    expect(result).toStrictEqual(success(undefined))
    expect(authenticatedLeg(server).method).toBe('GET')
    expect(authenticatedLeg(server).url).toBe(`${SITE_PATH}/`)
  })

  it('reports rejected credentials as AUTH', async () => {
    const { sp } = await connect(json('denied', 401))
    const result = await sp.testConnection({})
    expect(result.success).toBe(false)
    expect((result as { code: string }).code).toBe('AUTH')
    expect((result as { error: string }).error).toMatch(
      /^Error in testConnection: /
    )
  })

  it('reports a server that offers only NTLMv1 as PROTOCOL', async () => {
    const { sp } = await connect(
      json('ok'),
      {},
      { type2: buildType2({ flags: V2_FLAGS }) }
    )
    const result = await sp.testConnection({})
    expect(result).toMatchObject({ success: false, code: 'PROTOCOL' })
    expect((result as { error: string }).error).toMatch(
      /^Error in testConnection: /
    )
  })

  it('refuses a timeout of 0 as INVALID_REQUEST before sending anything', async () => {
    const { sp, server } = await connect(json('ok'))
    const result = await sp.testConnection({ timeout: 0 })
    expect(result).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect((result as { error: string }).error).toMatch(
      /^Error in testConnection: timeout must be /
    )
    expect(server.requests).toHaveLength(0)
  })

  it('reports an aborted signal as ABORTED', async () => {
    const { sp } = await connect(json('ok'))
    const result = await sp.testConnection({ signal: AbortSignal.abort() })
    expect(result).toMatchObject({ success: false, code: 'ABORTED' })
    expect((result as { error: string }).error).toMatch(
      /^Error in testConnection: /
    )
  })

  it('is retried like a read', async () => {
    let calls = 0
    const { sp, server } = await connect(
      (_req, res) => {
        calls++
        res.statusCode = calls === 1 ? 503 : 200
        res.end(calls === 1 ? 'busy' : 'ok')
      },
      { retry: { retries: 1, baseDelayMs: 0 } }
    )
    expect(await sp.testConnection({})).toStrictEqual(success(undefined))
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(2)
  })
})

describe('NTLM handshake', () => {
  it('splits a DOMAIN\\user username when no domain is given', async () => {
    const { sp, server } = await connect(json({ Id: 1 }), {
      username: 'CORP\\Jane',
      domain: undefined,
    })
    await sp.getListItem({ listName: 'Tasks', spId: 1 })
    const leg = authenticatedLeg(server)
    expect(type3Field(leg, T3_USER)).toBe('Jane')
    expect(type3Field(leg, T3_DOMAIN)).toBe('CORP')
  })

  it('takes an unchallenged answer to a request without a body', async () => {
    const { sp } = await connect(json({ Id: 1 }), {}, { anonymous: true })
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toStrictEqual(success({ Id: 1 }))
  })

  it('fails a write with PROTOCOL, and never sends its body, when the first leg is not challenged', async () => {
    const { sp, server } = await connect(
      json({ Id: 1 }),
      {},
      { anonymous: true }
    )
    const result = await sp.addListItem({
      listName: 'Tasks',
      requestDigest: DIGEST,
      payload: { __metadata: { type: 'SP.Data.TasksListItem' }, Title: 'A' },
    })
    expect(result.success).toBe(false)
    expect((result as { code: string }).code).toBe('PROTOCOL')
    expect((result as { error: string }).error).toMatch(
      /^Error in addListItem: /
    )
    for (const req of server.requests) expect(req.body.length).toBe(0)
  })

  it('reports a server that offers only NTLMv1 as PROTOCOL', async () => {
    const { sp } = await connect(
      json({ Id: 1 }),
      {},
      { type2: buildType2({ flags: V2_FLAGS }) }
    )
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result.success).toBe(false)
    expect((result as { code: string }).code).toBe('PROTOCOL')
  })

  it('refuses a per-call timeout of 0 as INVALID_REQUEST before sending anything', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    const result = await sp.getListItem({
      listName: 'Tasks',
      spId: 1,
      timeout: 0,
    })
    expect(result.success).toBe(false)
    expect((result as { code: string }).code).toBe('INVALID_REQUEST')
    expect(server.requests).toHaveLength(0)
  })

  it('rejects an empty password at creation', () => {
    expect(() =>
      createSiteConnection({
        ...CREDS,
        password: '',
        site: 'sp.example.com',
        serverRelativeUrl: SITE_PATH,
      })
    ).toThrow(TypeError)
  })
})

describe('getFormDigestValue', () => {
  it('POSTs to contextinfo and extracts the digest', async () => {
    const { sp, server } = await connect(
      json({ d: { GetContextWebInformation: { FormDigestValue: 'fd' } } })
    )
    await expect(sp.getFormDigestValue({})).resolves.toStrictEqual(
      success('fd')
    )
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(`${SITE_PATH}/_api/contextinfo`)
    expect(leg.headers.accept).toBe('application/json;odata=verbose')
    expect(leg.headers['content-type']).toBe('application/json;odata=verbose')
    expect(leg.headers['content-length']).toBe('0')
  })
})

describe('getListContents', () => {
  it('GETs list items with nometadata and no query by default', async () => {
    const { sp, server } = await connect(json({ value: [{ Id: 1 }] }))
    await expect(
      sp.getListContents({ listName: 'My Tasks' })
    ).resolves.toStrictEqual(success([{ Id: 1 }]))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('GET')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('My Tasks')/items`
    )
    expect(leg.headers.accept).toBe('application/json; odata=nometadata')
    expect(leg.headers['x-requestdigest']).toBeUndefined()
  })

  it('appends OData params as a query string', async () => {
    const { sp, server } = await connect(json({ value: [] }))
    const params = new URLSearchParams({ $select: 'Id,Title', $top: '5' })
    await sp.getListContents({ listName: 'Tasks', params })
    const [, query] = authenticatedLeg(server).url.split('?')
    expect(new URLSearchParams(query).get('$select')).toBe('Id,Title')
    expect(new URLSearchParams(query).get('$top')).toBe('5')
  })

  it('omits the "?" when params are empty', async () => {
    const { sp, server } = await connect(json({ value: [] }))
    await sp.getListContents({
      listName: 'Tasks',
      params: new URLSearchParams(),
    })
    expect(authenticatedLeg(server).url).not.toContain('?')
  })
})

describe('getListItem', () => {
  it('GETs a single item by id', async () => {
    const { sp, server } = await connect(json({ Id: 7, Title: 'x' }))
    await expect(
      sp.getListItem({ listName: 'Tasks', spId: 7 })
    ).resolves.toStrictEqual(success({ Id: 7, Title: 'x' }))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('GET')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Tasks')/items('7')`
    )
    expect(leg.headers.accept).toBe('application/json; odata=nometadata')
  })
})

describe('getListItemType', () => {
  it('GETs the list with a $select for the entity type', async () => {
    const { sp, server } = await connect(
      json({ ListItemEntityTypeFullName: 'SP.Data.TasksListItem' })
    )
    await expect(
      sp.getListItemType({ listName: 'Tasks' })
    ).resolves.toStrictEqual(success('SP.Data.TasksListItem'))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('GET')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Tasks')?$select=ListItemEntityTypeFullName`
    )
  })
})

describe('addListItem', () => {
  const typed = { __metadata: { type: 'SP.Data.TasksListItem' } }

  it('POSTs the payload with digest and verbose content type', async () => {
    const { sp, server } = await connect(json({ Id: 42, Title: 'café' }))
    const payload = JSON.stringify({ ...typed, Title: 'café' }) // multi-byte
    const result = await sp.addListItem<{ Title: string }>({
      requestDigest: DIGEST,
      listName: 'Tasks',
      payload: { ...typed, Title: 'café' },
    })
    expect(result).toStrictEqual(success({ Id: 42, Title: 'café' }))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Tasks')/items`
    )
    expect(leg.headers.accept).toBe('application/json;odata=nometadata')
    expect(leg.headers['content-type']).toBe('application/json;odata=verbose')
    expect(leg.headers['x-requestdigest']).toBe(DIGEST)
    expect(leg.headers['content-length']).toBe(
      String(Buffer.byteLength(payload))
    )
    expect(leg.body.toString('utf8')).toBe(payload)
  })

  it('returns the failure when the server rejects', async () => {
    const { sp } = await connect(json('bad digest', 403))
    await expect(
      sp.addListItem({
        requestDigest: 'stale',
        listName: 'Tasks',
        payload: typed,
      })
    ).resolves.toStrictEqual({
      ...failure('Error in addListItem: HTTP 403: bad digest', 'AUTH'),
      status: 403,
    })
  })

  it('accepts the verbose response shape and normalises ID to Id', async () => {
    const { sp } = await connect(json({ d: { ID: 9, Title: 'x' } }))
    const result = await sp.addListItem({
      listName: 'Tasks',
      payload: typed,
      requestDigest: DIGEST,
    })
    expect(result).toStrictEqual(success({ ID: 9, Id: 9, Title: 'x' }))
  })

  it('fails with PARSE when the response has no Id', async () => {
    const { sp } = await connect(json({ Title: 'no id' }))
    const result = await sp.addListItem({
      listName: 'Tasks',
      payload: typed,
      requestDigest: DIGEST,
    })
    expect(result).toStrictEqual(
      failure('Error in addListItem: Id not in response', 'PARSE')
    )
  })
})

describe('updateListItem', () => {
  it('POSTs a MERGE with If-Match: *', async () => {
    const { sp, server } = await connect((_req, res) => {
      res.statusCode = 204
      res.end()
    })
    const patch = JSON.stringify({ __metadata: { type: 'T' }, Title: 'new' })
    const result = await sp.updateListItem({
      requestDigest: DIGEST,
      listName: 'Tasks',
      spId: 3,
      patch: { __metadata: { type: 'T' }, Title: 'new' },
    })
    expect(result.success).toBe(true)
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Tasks')/items('3')`
    )
    expect(leg.headers['x-http-method']).toBe('MERGE')
    expect(leg.headers['if-match']).toBe('*')
    expect(leg.headers['x-requestdigest']).toBe(DIGEST)
    expect(leg.headers['content-type']).toBe('application/json;odata=verbose')
    expect(leg.headers['content-length']).toBe(String(Buffer.byteLength(patch)))
    expect(leg.body.toString('utf8')).toBe(patch)
  })
})

describe('deleteListItem', () => {
  it('POSTs a DELETE with If-Match: * and an empty body', async () => {
    const { sp, server } = await connect((_req, res) => {
      res.statusCode = 200
      res.end()
    })
    const result = await sp.deleteListItem({
      requestDigest: DIGEST,
      listName: 'Tasks',
      spId: 9,
    })
    expect(result.success).toBe(true)
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Tasks')/items('9')`
    )
    expect(leg.headers['x-http-method']).toBe('DELETE')
    expect(leg.headers['if-match']).toBe('*')
    expect(leg.headers['x-requestdigest']).toBe(DIGEST)
    expect(leg.body.length).toBe(0)
  })
})

describe('addAttachmentToListItem', () => {
  it('POSTs the raw file bytes to AttachmentFiles/add', async () => {
    const { sp, server } = await connect(
      json({
        d: { ServerRelativeUrl: '/sites/test/Lists/Tasks/Attachments/1/a.txt' },
      })
    )
    const payload = Buffer.from([0x00, 0xff, 0x10, 0x80])
    const result = await sp.addAttachmentToListItem({
      requestDigest: DIGEST,
      listName: 'Tasks',
      spId: 1,
      fileName: 'a.txt',
      payload,
    })
    expect(result).toStrictEqual(
      success('/sites/test/Lists/Tasks/Attachments/1/a.txt')
    )
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Tasks')/items('1')/AttachmentFiles/add(FileName='a.txt')`
    )
    expect(leg.headers['x-requestdigest']).toBe(DIGEST)
    expect(leg.headers['content-length']).toBe('4')
    expect(leg.body.equals(payload)).toBe(true)
  })

  it('fails when ServerRelativeUrl is missing from the response', async () => {
    const { sp } = await connect(json({ d: {} }))
    await expect(
      sp.addAttachmentToListItem({
        requestDigest: DIGEST,
        listName: 'Tasks',
        spId: 1,
        fileName: 'a.txt',
        payload: Buffer.alloc(1),
      })
    ).resolves.toStrictEqual(
      failure(
        'Error in addAttachmentToListItem: ServerRelativeUrl not in response'
      )
    )
  })
})

describe('addDocumentToLibrary', () => {
  it('POSTs the file to Files/add with overwrite=true', async () => {
    const { sp, server } = await connect(
      json({ d: { ServerRelativeUrl: '/sites/test/Docs/r.pdf' } })
    )
    const payload = Buffer.from('%PDF-1.4')
    const result = await sp.addDocumentToLibrary({
      requestDigest: DIGEST,
      folder: 'Docs',
      fileName: 'r.pdf',
      payload,
    })
    expect(result).toStrictEqual(success('/sites/test/Docs/r.pdf'))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/GetFolderByServerRelativeUrl('${SITE_PATH}/Docs')/Files/add(url='r.pdf',overwrite=true)`
    )
    expect(leg.headers['x-requestdigest']).toBe(DIGEST)
    expect(leg.headers['content-length']).toBe(String(payload.length))
    expect(leg.body.equals(payload)).toBe(true)
  })
})

describe('getDocumentFromLibrary', () => {
  const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff])

  it('GETs $value and returns a Buffer by default', async () => {
    const { sp, server } = await connect((_req, res) => {
      res.setHeader('Content-Type', 'application/octet-stream')
      res.end(bytes)
    })
    const result = await sp.getDocumentFromLibrary({
      folder: 'Docs',
      fileName: 'r.pdf',
    })
    expect(result.success).toBe(true)
    const data = (result as { data: Buffer }).data
    expect(Buffer.isBuffer(data)).toBe(true)
    expect(data.equals(bytes)).toBe(true)
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('GET')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/GetFolderByServerRelativeUrl('${SITE_PATH}/Docs')/Files('r.pdf')/$value`
    )
  })

  it('fails the document check when binary is disabled', async () => {
    const { sp } = await connect((_req, res) => res.end(bytes))
    await expect(
      sp.getDocumentFromLibrary({
        folder: 'Docs',
        fileName: 'r.pdf',
        binary: false,
      })
    ).resolves.toStrictEqual(
      failure('Error in getDocumentFromLibrary: Incorrect response format')
    )
  })
})

describe('deleteDocumentFromLibrary', () => {
  it('POSTs a DELETE to GetFileByServerRelativeUrl and echoes the name', async () => {
    const { sp, server } = await connect((_req, res) => {
      res.statusCode = 200
      res.end()
    })
    await expect(
      sp.deleteDocumentFromLibrary({
        requestDigest: DIGEST,
        folder: 'Docs',
        fileName: 'r.pdf',
      })
    ).resolves.toStrictEqual(success('r.pdf'))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/GetFileByServerRelativeUrl('${SITE_PATH}/Docs/r.pdf')`
    )
    expect(leg.headers['x-http-method']).toBe('DELETE')
    expect(leg.headers['if-match']).toBe('*')
    expect(leg.headers['x-requestdigest']).toBe(DIGEST)
    expect(leg.body.length).toBe(0)
  })

  it('reports failure when the server rejects the delete', async () => {
    const { sp } = await connect(json('locked', 423))
    await expect(
      sp.deleteDocumentFromLibrary({
        requestDigest: DIGEST,
        folder: 'Docs',
        fileName: 'r.pdf',
      })
    ).resolves.toStrictEqual({
      ...failure(
        'Error in deleteDocumentFromLibrary: HTTP 423: locked',
        'HTTP'
      ),
      status: 423,
    })
  })
})

describe('getFolderContents', () => {
  it('GETs the folder Files collection', async () => {
    const { sp, server } = await connect(
      json({ value: [{ Name: 'a.txt' }, { Name: 'b.txt' }] })
    )
    await expect(
      sp.getFolderContents({ folder: 'Docs' })
    ).resolves.toStrictEqual(success([{ Name: 'a.txt' }, { Name: 'b.txt' }]))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('GET')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/GetFolderByServerRelativeUrl('${SITE_PATH}/Docs')/Files`
    )
    expect(leg.headers.accept).toBe('application/json; odata=nometadata')
  })

  it('appends OData params as a query string', async () => {
    const { sp, server } = await connect(json({ value: [] }))
    await sp.getFolderContents({
      folder: 'Docs',
      params: new URLSearchParams({ $select: 'Name' }),
    })
    const [, query] = authenticatedLeg(server).url.split('?')
    expect(new URLSearchParams(query).get('$select')).toBe('Name')
  })
})

describe('checkFolderExistsInLibrary', () => {
  it('GETs /Exists and returns the boolean', async () => {
    const { sp, server } = await connect(json({ value: true }))
    await expect(
      sp.checkFolderExistsInLibrary({ folder: 'Docs/Sub' })
    ).resolves.toStrictEqual(success(true))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('GET')
    expect(path(leg)).toBe(
      `${SITE_PATH}/_api/web/GetFolderByServerRelativeUrl('${SITE_PATH}/Docs/Sub')/Exists`
    )
  })

  it('returns success(false) when the folder is absent', async () => {
    const { sp } = await connect(json({ value: false }))
    await expect(
      sp.checkFolderExistsInLibrary({ folder: 'Nope' })
    ).resolves.toStrictEqual(success(false))
  })
})

describe('createFolderInLibrary', () => {
  it('POSTs a ServerRelativeUrl payload to /_api/web/folders', async () => {
    const { sp, server } = await connect(
      json({ d: { ServerRelativeUrl: '/sites/test/Docs/New' } })
    )
    await expect(
      sp.createFolderInLibrary({
        requestDigest: DIGEST,
        folder: 'Docs/New',
      })
    ).resolves.toStrictEqual(success('/sites/test/Docs/New'))
    const leg = authenticatedLeg(server)
    expect(leg.method).toBe('POST')
    expect(path(leg)).toBe(`${SITE_PATH}/_api/web/folders`)
    expect(leg.headers['content-type']).toBe('application/json')
    expect(leg.headers['x-requestdigest']).toBe(DIGEST)
    expect(JSON.parse(leg.body.toString('utf8'))).toEqual({
      ServerRelativeUrl: `${SITE_PATH}/Docs/New`,
    })
  })
})

describe('URL escaping', () => {
  it('percent-encodes and doubles apostrophes in list titles', async () => {
    const { sp, server } = await connect(json({ value: [] }))
    await sp.getListContents({ listName: "Bob's Tasks #2" })
    const leg = authenticatedLeg(server)
    // Raw URL: apostrophe doubled per OData, space and # percent-encoded
    expect(leg.url).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Bob''s%20Tasks%20%232')/items`
    )
  })

  it('encodes folder and file names but preserves path separators', async () => {
    const { sp, server } = await connect(json({ value: true }))
    await sp.checkFolderExistsInLibrary({ folder: 'Shared Documents/Q1 2026' })
    expect(authenticatedLeg(server).url).toBe(
      `${SITE_PATH}/_api/web/GetFolderByServerRelativeUrl('${SITE_PATH}/Shared%20Documents/Q1%202026')/Exists`
    )
  })

  it('encodes the file name in document URLs', async () => {
    const { sp, server } = await connect(json({ value: [] }))
    await sp.getDocumentFromLibrary({
      folder: 'Docs',
      fileName: "Mike's report 100%.pdf",
    })
    expect(authenticatedLeg(server).url).toBe(
      `${SITE_PATH}/_api/web/GetFolderByServerRelativeUrl('${SITE_PATH}/Docs')/Files('Mike''s%20report%20100%25.pdf')/$value`
    )
  })

  it('encodes spaces in serverRelativeUrl', async () => {
    const { sp, server } = await connect(json({ value: [] }), {
      serverRelativeUrl: '/sites/My Site',
    })
    await sp.getListContents({ listName: 'Tasks' })
    expect(authenticatedLeg(server).url).toBe(
      `/sites/My%20Site/_api/web/lists/GetByTitle('Tasks')/items`
    )
  })
})

describe('explicit requestDigest', () => {
  it('is sent as X-RequestDigest', async () => {
    const { sp, server } = await connect(json({ d: { ID: 1 } }))
    await sp.addListItem({
      requestDigest: 'digest-new',
      listName: 'Tasks',
      payload: { __metadata: { type: 'T' } },
    })
    expect(authenticatedLeg(server).headers['x-requestdigest']).toBe(
      'digest-new'
    )
  })
})

describe('paging', () => {
  /** Serves `pages` in order; each response links to the next via odata.nextLink. */
  it('getListContents exposes nextLink and omits it on the last page', async () => {
    const { sp } = await connect(paged([[1, 2], [3]]))
    const first = await sp.getListContents<number>({ listName: 'Tasks' })
    expect(first.success).toBe(true)
    if (!first.success) return
    expect(first.data).toEqual([1, 2])
    expect(first.nextLink).toMatch(/page=1$/)

    const second = await sp.getNextPage<number>({ nextLink: first.nextLink! })
    expect(second).toStrictEqual(success([3]))
  })

  it('getNextPage refuses a link on another origin', async () => {
    const { sp } = await connect(paged([[1]]))
    const result = await sp.getNextPage({
      nextLink: 'https://evil.example/_api/web/lists',
    })
    expect(result).toMatchObject({
      success: false,
      code: 'INVALID_REQUEST',
      error: expect.stringContaining('nextLink must be on'),
    })
  })

  it('getNextPage refuses an unparsable link', async () => {
    const { sp, server } = await connect(paged([[1]]))
    const result = await sp.getNextPage({ nextLink: 'http://[' })
    expect(result).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect(server.requests).toHaveLength(0)
  })

  it('getNextPage refuses a link carrying user info, without echoing it', async () => {
    const { sp, server } = await connect(paged([[1]]))
    const nextLink = `${server.url.replace('://', '://jsmith:hunter2@')}${SITE_PATH}/_api/web/lists`
    const result = await sp.getNextPage({ nextLink })
    expect(result).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect((result as { error: string }).error).not.toContain('hunter2')
    expect(server.requests).toHaveLength(0)
  })

  it('getNextPage resolves a relative link against the site', async () => {
    const { sp, server } = await connect(paged([[1], [2]]))
    const result = await sp.getNextPage<number>({ nextLink: '_api/web/lists' })
    expect(result.success).toBe(true)
    expect(authenticatedLeg(server).url).toBe(`${SITE_PATH}/_api/web/lists`)
  })

  it('getAllListContents concatenates every page', async () => {
    const { sp, server } = await connect(paged([[1, 2], [3, 4], [5]]))
    const all = await sp.getAllListContents<number>({ listName: 'Tasks' })
    expect(all).toStrictEqual(success([1, 2, 3, 4, 5]))
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(3)
  })

  it('getAllListContents returns the failure of a later page, not partial data', async () => {
    const { sp } = await connect(paged([[1], [2], [3]], 1))
    const all = await sp.getAllListContents<number>({ listName: 'Tasks' })
    expect(all).toMatchObject({ success: false, code: 'HTTP', status: 503 })
  })

  it('getAllListContents honours maxPages', async () => {
    const { sp } = await connect(paged([[1], [2], [3]]))
    const all = await sp.getAllListContents<number>({
      listName: 'Tasks',
      maxPages: 2,
    })
    expect(all).toStrictEqual(success([1, 2]))
  })

  it('iterateListContents yields each page and stops after a failure', async () => {
    const { sp } = await connect(paged([[1], [2], [3]], 1))
    const seen: Array<PageResult<number>> = []
    for await (const page of sp.iterateListContents<number>({
      listName: 'Tasks',
    })) {
      seen.push(page)
    }
    expect(seen).toHaveLength(2)
    expect(seen[0]).toMatchObject({ success: true, data: [1] })
    expect(seen[1]).toMatchObject({ success: false, status: 503 })
  })

  it('iterateFolderContents / getAllFolderContents follow nextLink too', async () => {
    const { sp } = await connect(paged([[{ Name: 'a' }], [{ Name: 'b' }]]))
    const all = await sp.getAllFolderContents<{ Name: string }>({
      folder: 'Docs',
    })
    expect(all).toStrictEqual(success([{ Name: 'a' }, { Name: 'b' }]))
  })
})

describe('retry', () => {
  const flaky = (failures: number, status = 503) =>
    (() => {
      let calls = 0
      return (_req: SeenRequest, res: http.ServerResponse) => {
        calls++
        if (calls <= failures) {
          res.statusCode = status
          res.end('busy')
          return
        }
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ Id: calls }))
      }
    })()

  it('stops at once when the signal aborts during the wait', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(1)
    try {
      const { sp, server } = await connect(flaky(10), {
        retry: { retries: 3, baseDelayMs: 5000, maxDelayMs: 5000 },
      })
      const controller = new AbortController()
      const started = Date.now()
      const pending = sp.getListItem({
        listName: 'Tasks',
        spId: 1,
        signal: controller.signal,
      })
      // Abort once the first attempt has been answered, so the abort lands in
      // the 5 s wait rather than in the request.
      await vi.waitFor(() =>
        expect(server.requests.some((r) => r.ntlmType === 3)).toBe(true)
      )
      await new Promise((r) => setTimeout(r, 20))
      controller.abort()
      const result = await pending
      expect(Date.now() - started).toBeLessThan(2000)
      expect(result).toMatchObject({ success: false, status: 503 })
      expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(1)
    } finally {
      random.mockRestore()
    }
  })

  it('is off by default', async () => {
    const { sp } = await connect(flaky(1))
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({ success: false, status: 503 })
  })

  it('retries transient HTTP failures on reads', async () => {
    const { sp, server } = await connect(flaky(2), {
      retry: { baseDelayMs: 1 },
    })
    const result = await sp.getListItem<{ Id: number }>({
      listName: 'Tasks',
      spId: 1,
    })
    expect(result).toStrictEqual(success({ Id: 3 }))
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(3)
  })

  it('gives up after `retries` and returns the last failure', async () => {
    const { sp, server } = await connect(flaky(5), {
      retry: { retries: 1, baseDelayMs: 1 },
    })
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({ success: false, status: 503 })
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(2)
  })

  it('does not retry non-transient failures', async () => {
    const { sp, server } = await connect(flaky(1, 404), {
      retry: { baseDelayMs: 1 },
    })
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({ success: false, status: 404 })
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(1)
  })

  it('never retries write actions', async () => {
    const { sp, server } = await connect(flaky(1), {
      retry: { baseDelayMs: 1 },
    })
    const result = await sp.deleteListItem({
      requestDigest: DIGEST,
      listName: 'Tasks',
      spId: 1,
    })
    expect(result).toMatchObject({ success: false, status: 503 })
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(1)
  })

  it('honours a custom retryOn predicate', async () => {
    const { sp, server } = await connect(flaky(1, 404), {
      retry: { baseDelayMs: 1, retryOn: (f) => f.status === 404 },
    })
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result.success).toBe(true)
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(2)
  })

  it('retries each page independently when collecting', async () => {
    let calls = 0
    const { sp } = await connect(
      (req, res) => {
        calls++
        const n = Number(
          new URL(req.url, 'http://x').searchParams.get('page') ?? 0
        )
        if (n === 1 && calls === 2) {
          res.statusCode = 503
          res.end('busy')
          return
        }
        const body: Record<string, unknown> = { value: [n] }
        if (n === 0)
          body['odata.nextLink'] =
            `http://${req.headers.host}${SITE_PATH}/_api/x?page=1`
        res.end(JSON.stringify(body))
      },
      { retry: { baseDelayMs: 1 } }
    )
    const all = await sp.getAllListContents<number>({ listName: 'Tasks' })
    expect(all).toStrictEqual(success([0, 1]))
  })
})

/** Routes requests by URL fragment; unmatched requests get 404. */
type Route = [
  match: string | RegExp,
  handler: Parameters<typeof startNtlmServer>[0],
]
const router =
  (...routes: Route[]) =>
  (req: SeenRequest, res: http.ServerResponse) => {
    for (const [match, handler] of routes) {
      const hit =
        typeof match === 'string'
          ? req.url.includes(match)
          : match.test(req.url)
      if (hit) return handler(req, res)
    }
    res.statusCode = 404
    res.end('no route')
  }

const contextInfo = (digest: string, timeoutSeconds = 1800) =>
  json({
    d: {
      GetContextWebInformation: {
        FormDigestValue: digest,
        FormDigestTimeoutSeconds: timeoutSeconds,
      },
    },
  })

const entityType = (type: string) => json({ ListItemEntityTypeFullName: type })

const writes = (s: NtlmTestServer) =>
  s.requests.filter((r) => r.ntlmType === 3 && !r.url.includes('contextinfo'))
const digestFetches = (s: NtlmTestServer) =>
  s.requests.filter((r) => r.ntlmType === 3 && r.url.includes('contextinfo'))

describe('managed request digest', () => {
  it('fetches a digest when none is supplied and reuses it', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('managed-1')],
        ['/items', json({ d: { ID: 1 } })]
      )
    )
    const a = await sp.addListItem({
      listName: 'Tasks',
      payload: { __metadata: { type: 'T' } },
    })
    const b = await sp.deleteListItem({ listName: 'Tasks', spId: 1 })
    expect(a.success && b.success).toBe(true)
    expect(digestFetches(server)).toHaveLength(1)
    const [w1, w2] = writes(server)
    expect(w1.headers['x-requestdigest']).toBe('managed-1')
    expect(w2.headers['x-requestdigest']).toBe('managed-1')
  })

  it('shares one in-flight fetch between concurrent writes', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('managed-1')],
        ['/items', json({ d: { ID: 1 } })]
      )
    )
    await Promise.all([
      sp.deleteListItem({ listName: 'Tasks', spId: 1 }),
      sp.deleteListItem({ listName: 'Tasks', spId: 2 }),
      sp.deleteListItem({ listName: 'Tasks', spId: 3 }),
    ])
    expect(digestFetches(server)).toHaveLength(1)
    expect(writes(server)).toHaveLength(3)
  })

  it('refreshes once on 403 and retries the write', async () => {
    let digests = 0
    let attempts = 0
    const { sp, server } = await connect(
      router(
        ['contextinfo', (req, res) => contextInfo(`d${++digests}`)(req, res)],
        [
          '/items',
          (req, res) => {
            attempts++
            if (req.headers['x-requestdigest'] === 'd1') {
              res.statusCode = 403
              res.end('The security validation for this page is invalid')
              return
            }
            json({ d: { ID: 7 } })(req, res)
          },
        ]
      )
    )
    const result = await sp.addListItem({
      listName: 'Tasks',
      payload: { __metadata: { type: 'T' } },
    })
    expect(result).toStrictEqual(success({ ID: 7, Id: 7 }))
    expect(attempts).toBe(2)
    expect(digestFetches(server)).toHaveLength(2)
    expect(writes(server).map((w) => w.headers['x-requestdigest'])).toEqual([
      'd1',
      'd2',
    ])
  })

  it('retries at most once', async () => {
    const { sp, server } = await connect(
      router(['contextinfo', contextInfo('d')], ['/items', json('nope', 403)])
    )
    const result = await sp.deleteListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({ success: false, code: 'AUTH', status: 403 })
    expect(writes(server)).toHaveLength(2)
  })

  it('does not touch the cache when an explicit digest is given', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('managed')],
        ['/items', json('nope', 403)]
      )
    )
    const result = await sp.deleteListItem({
      requestDigest: 'mine',
      listName: 'Tasks',
      spId: 1,
    })
    expect(result).toMatchObject({ success: false, status: 403 })
    expect(digestFetches(server)).toHaveLength(0)
    expect(writes(server)).toHaveLength(1) // no retry for explicit digests
  })

  it('reports a failed digest fetch under the calling action', async () => {
    const { sp } = await connect(router(['contextinfo', json('down', 503)]))
    const result = await sp.deleteListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({
      success: false,
      code: 'HTTP',
      status: 503,
      error: expect.stringMatching(
        /^Error in deleteListItem: could not obtain a request digest: Error in getFormDigestValue: HTTP 503/
      ),
    })
  })

  it('refreshes before FormDigestTimeoutSeconds elapses', async () => {
    let digests = 0
    const { sp, server } = await connect(
      router(
        [
          'contextinfo',
          (req, res) => contextInfo(`d${++digests}`, 1000)(req, res), // 1000s, margin 60s
        ],
        ['/items', json({ d: { ID: 1 } })]
      )
    )
    const now = vi.spyOn(Date, 'now')
    try {
      now.mockReturnValue(1_000_000)
      await sp.deleteListItem({ listName: 'Tasks', spId: 1 })
      now.mockReturnValue(1_000_000 + 939_000) // 1s before the refresh point
      await sp.deleteListItem({ listName: 'Tasks', spId: 1 })
      expect(digestFetches(server)).toHaveLength(1)
      now.mockReturnValue(1_000_000 + 941_000) // 1s past it
      await sp.deleteListItem({ listName: 'Tasks', spId: 1 })
      expect(digestFetches(server)).toHaveLength(2)
      expect(writes(server).at(-1)?.headers['x-requestdigest']).toBe('d2')
    } finally {
      now.mockRestore()
    }
  })

  it('standalone factories share a digest through an explicit context', async () => {
    const { server } = await connect(
      router(
        ['contextinfo', contextInfo('shared')],
        ['/items', json({ d: { ID: 1 } })]
      )
    )
    const options: SiteConnectionOptions = {
      ...CREDS,
      protocol: 'http',
      site: server.url.replace(/^http:\/\//, ''),
      serverRelativeUrl: SITE_PATH,
    }
    const ctx = createConnectionContext(options)
    await addListItem(
      options,
      ctx
    )({ listName: 'Tasks', payload: { __metadata: { type: 'T' } } })
    await deleteListItem(options, ctx)({ listName: 'Tasks', spId: 1 })
    expect(digestFetches(server)).toHaveLength(1)

    // Without a shared context each factory fetches its own.
    await deleteListItem(options)({ listName: 'Tasks', spId: 1 })
    expect(digestFetches(server)).toHaveLength(2)
  })
})

describe('object payloads', () => {
  const typeLookups = (s: NtlmTestServer) =>
    s.requests.filter(
      (r) => r.ntlmType === 3 && r.url.includes('ListItemEntityTypeFullName')
    )

  it('resolves and caches the entity type for object payloads', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        ['ListItemEntityTypeFullName', entityType('SP.Data.TasksListItem')],
        ['/items', json({ d: { ID: 1 } })]
      )
    )
    await sp.addListItem({ listName: 'Tasks', payload: { Title: 'A' } })
    await sp.updateListItem({
      listName: 'Tasks',
      spId: 1,
      patch: { Title: 'B' },
    })
    expect(typeLookups(server)).toHaveLength(1)
    const [add, merge] = writes(server).filter(
      (w) => !w.url.includes('ListItemEntityTypeFullName')
    )
    expect(JSON.parse(add.body.toString('utf8'))).toEqual({
      __metadata: { type: 'SP.Data.TasksListItem' },
      Title: 'A',
    })
    expect(JSON.parse(merge.body.toString('utf8'))).toEqual({
      __metadata: { type: 'SP.Data.TasksListItem' },
      Title: 'B',
    })
    expect(add.headers['content-length']).toBe(
      String(Buffer.byteLength(add.body))
    )
  })

  it('caches per list and skips the lookup when __metadata is supplied', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        [
          'ListItemEntityTypeFullName',
          (req, res) =>
            entityType(
              req.url.includes('Other')
                ? 'SP.Data.OtherListItem'
                : 'SP.Data.TasksListItem'
            )(req, res),
        ],
        ['/items', json({ d: { ID: 1 } })]
      )
    )
    await sp.addListItem({ listName: 'Tasks', payload: { Title: 'A' } })
    await sp.addListItem({ listName: 'Other', payload: { Title: 'B' } })
    await sp.addListItem({ listName: 'Tasks', payload: { Title: 'C' } })
    await sp.addListItem({
      listName: 'Brand New',
      payload: { __metadata: { type: 'SP.Data.X' }, Title: 'D' },
    })
    expect(typeLookups(server).map((r) => decodeURIComponent(r.url))).toEqual([
      expect.stringContaining("GetByTitle('Tasks')"),
      expect.stringContaining("GetByTitle('Other')"),
    ])
  })

  it('fails under the calling action when the type lookup fails', async () => {
    const { sp } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        ['ListItemEntityTypeFullName', json('gone', 404)]
      )
    )
    const result = await sp.addListItem({
      listName: 'Tasks',
      payload: { Title: 'A' },
    })
    expect(result).toMatchObject({
      success: false,
      status: 404,
      error: expect.stringMatching(
        /^Error in addListItem: could not resolve the entity type of 'Tasks': /
      ),
    })
  })

  it('rejects payloads that are not plain objects', async () => {
    const { sp, server } = await connect(json({ d: { ID: 1 } }))
    for (const bad of [[1, 2], '{"Title":"legacy string"}', null, 42]) {
      const result = await sp.addListItem({
        listName: 'Tasks',
        payload: bad as unknown as Record<string, unknown>,
      })
      expect(result).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    }
    expect(server.requests).toHaveLength(0)
  })
})

describe('streams', () => {
  it('uploads a Readable payload chunked, or with Content-Length when given', async () => {
    const { sp, server } = await connect(
      json({ d: { ServerRelativeUrl: `${SITE_PATH}/Docs/big.bin` } })
    )
    const bytes = Buffer.from('streamed body')
    const r1 = await sp.addDocumentToLibrary({
      requestDigest: DIGEST,
      folder: 'Docs',
      fileName: 'big.bin',
      payload: Readable.from([bytes]),
    })
    expect(r1).toStrictEqual(success(`${SITE_PATH}/Docs/big.bin`))
    const leg1 = authenticatedLeg(server)
    expect(leg1.body.toString()).toBe('streamed body')
    expect(leg1.headers['content-length']).toBeUndefined()
    expect(leg1.headers['transfer-encoding']).toBe('chunked')

    const r2 = await sp.addDocumentToLibrary({
      requestDigest: DIGEST,
      folder: 'Docs',
      fileName: 'big.bin',
      payload: Readable.from([bytes]),
      contentLength: bytes.length,
    })
    expect(r2.success).toBe(true)
    const leg2 = server.requests.filter((r) => r.ntlmType === 3).at(-1)!
    expect(leg2.headers['content-length']).toBe(String(bytes.length))
    expect(leg2.body.toString()).toBe('streamed body')
  })

  it('does not retry a stream upload after a stale managed digest', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        ['/Files/add', json('stale', 403)]
      )
    )
    const result = await sp.addDocumentToLibrary({
      folder: 'Docs',
      fileName: 'x.bin',
      payload: Readable.from([Buffer.from('x')]),
    })
    expect(result).toMatchObject({ success: false, code: 'AUTH', status: 403 })
    expect(writes(server)).toHaveLength(1)
  })

  it('surfaces a failing source stream as a Failure', async () => {
    const { sp } = await connect(json({ d: { ServerRelativeUrl: '/x' } }))
    const broken = new Readable({
      read() {
        this.destroy(new Error('disk gone'))
      },
    })
    const result = await sp.addDocumentToLibrary({
      requestDigest: DIGEST,
      folder: 'Docs',
      fileName: 'x.bin',
      payload: broken,
    })
    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining('disk gone'),
    })
  })

  it('downloads a file as a Readable', async () => {
    const { sp } = await connect((_req, res) => {
      res.setHeader('Content-Type', 'application/octet-stream')
      res.write('part one, ')
      setTimeout(() => res.end('part two'), 10)
    })
    const result = await sp.getDocumentStreamFromLibrary({
      folder: 'Docs',
      fileName: 'r.pdf',
    })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data).toBeInstanceOf(Readable)
    const chunks: Buffer[] = []
    for await (const c of result.data) chunks.push(c as Buffer)
    expect(Buffer.concat(chunks).toString()).toBe('part one, part two')
  })

  it('reports HTTP errors for stream downloads as a Failure, not a stream', async () => {
    const { sp } = await connect(json('missing', 404))
    const result = await sp.getDocumentStreamFromLibrary({
      folder: 'Docs',
      fileName: 'r.pdf',
    })
    expect(result).toMatchObject({
      success: false,
      code: 'HTTP',
      status: 404,
      error: 'Error in getDocumentStreamFromLibrary: HTTP 404: missing',
    })
  })
})

describe('Retry-After', () => {
  it('is surfaced on the failure in milliseconds', async () => {
    const { sp } = await connect((_req, res) => {
      res.statusCode = 429
      res.setHeader('Retry-After', '7')
      res.end('slow down')
    })
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({
      success: false,
      code: 'HTTP',
      status: 429,
      retryAfterMs: 7000,
    })
  })

  it('is honoured as the retry delay when within maxDelayMs', async () => {
    let calls = 0
    const { sp, server } = await connect(
      (_req, res) => {
        calls++
        if (calls === 1) {
          res.statusCode = 503
          res.setHeader('Retry-After', '0')
          res.end('busy')
          return
        }
        res.end(JSON.stringify({ Id: 1 }))
      },
      { retry: { baseDelayMs: 1 } }
    )
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toStrictEqual(success({ Id: 1 }))
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(2)
  })

  it('stops retrying when Retry-After exceeds maxDelayMs', async () => {
    const { sp, server } = await connect(
      (_req, res) => {
        res.statusCode = 503
        res.setHeader('Retry-After', '120')
        res.end('busy')
      },
      { retry: { baseDelayMs: 1, maxDelayMs: 5000 } }
    )
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result).toMatchObject({
      success: false,
      status: 503,
      retryAfterMs: 120_000,
    })
    expect(server.requests.filter((r) => r.ntlmType === 3)).toHaveLength(1)
  })
})

describe('queryListItems', () => {
  it('POSTs a CamlQuery to GetItems with the managed digest', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        ['GetItems', json({ value: [{ Id: 1 }, { Id: 2 }] })]
      )
    )
    const viewXml = `<View><Query/><RowLimit>2</RowLimit></View>`
    const result = await sp.queryListItems<{ Id: number }>({
      listName: "Bob's Tasks",
      viewXml,
      params: new URLSearchParams({ $select: 'Id' }),
    })
    expect(result).toStrictEqual(success([{ Id: 1 }, { Id: 2 }]))
    const leg = writes(server)[0]
    expect(leg.method).toBe('POST')
    expect(decodeURIComponent(leg.url)).toBe(
      `${SITE_PATH}/_api/web/lists/GetByTitle('Bob''s Tasks')/GetItems?$select=Id`
    )
    expect(leg.headers['x-requestdigest']).toBe('d')
    expect(leg.headers.accept).toBe('application/json;odata=nometadata')
    expect(JSON.parse(leg.body.toString())).toEqual({
      query: { __metadata: { type: 'SP.CamlQuery' }, ViewXml: viewXml },
    })
  })

  it('sends pagingInfo as ListItemCollectionPosition', async () => {
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        ['GetItems', json({ value: [] })]
      )
    )
    await sp.queryListItems({
      listName: 'Tasks',
      viewXml: '<View/>',
      pagingInfo: 'Paged=TRUE&p_ID=100',
    })
    expect(JSON.parse(writes(server)[0].body.toString()).query).toMatchObject({
      ListItemCollectionPosition: { PagingInfo: 'Paged=TRUE&p_ID=100' },
    })
  })

  it('is retried like a read', async () => {
    let n = 0
    const { sp } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        [
          'GetItems',
          (req, res) =>
            ++n === 1
              ? json('busy', 503)(req, res)
              : json({ value: [1] })(req, res),
        ]
      ),
      { retry: { baseDelayMs: 1 } }
    )
    expect(
      await sp.queryListItems({ listName: 'T', viewXml: '<View/>' })
    ).toStrictEqual(success([1]))
  })
})

describe('batch', () => {
  /** Minimal $batch server: answers each sub-request by URL, as SharePoint would. */
  const batchServer =
    (answer: (method: string, url: string, body: string) => [number, string]) =>
    (req: SeenRequest, res: http.ServerResponse) => {
      const boundary = /boundary=([^;]+)/.exec(
        String(req.headers['content-type'])
      )?.[1]
      if (!boundary) {
        res.statusCode = 400
        res.end('no boundary')
        return
      }
      const text = req.body.toString('utf8')
      const out: string[] = []
      const rb = 'batchresponse_test'
      const subRequests = [
        ...text.matchAll(
          /\r\n(GET|POST|PATCH|MERGE|DELETE) (\S+) HTTP\/1\.1\r\n([\s\S]*?)(?=\r\n--)/g
        ),
      ]
      // Writes in a changeset come back nested, like SharePoint does it.
      let changeset: string[] | undefined
      for (const m of subRequests) {
        const [, method, url, rest] = m
        const bodyStart = rest.indexOf('\r\n\r\n')
        const body = bodyStart === -1 ? '' : rest.slice(bodyStart + 4).trim()
        const [status, payload] = answer(method, url, body)
        const part =
          `Content-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\n` +
          `HTTP/1.1 ${status} X\r\nCONTENT-TYPE: application/json;odata=nometadata\r\n\r\n${payload}\r\n`
        if (method === 'GET') {
          if (changeset) {
            out.push(
              `--${rb}\r\nContent-Type: multipart/mixed; boundary=cs\r\n\r\n${changeset.join('')}--cs--\r\n`
            )
            changeset = undefined
          }
          out.push(`--${rb}\r\n${part}`)
        } else {
          changeset ??= []
          changeset.push(`--cs\r\n${part}`)
        }
      }
      if (changeset)
        out.push(
          `--${rb}\r\nContent-Type: multipart/mixed; boundary=cs\r\n\r\n${changeset.join('')}--cs--\r\n`
        )
      res.setHeader('Content-Type', `multipart/mixed; boundary=${rb}`)
      res.end(out.join('') + `--${rb}--\r\n`)
    }

  it('sends mixed reads and writes and maps responses back in order', async () => {
    const seen: string[] = []
    const { sp, server } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        [
          '$batch',
          batchServer((method, url, body) => {
            seen.push(`${method} ${url} ${body}`)
            if (method === 'GET') return [200, '{"value":[1]}']
            if (method === 'POST') return [201, '{"Id":9}']
            return [204, '']
          }),
        ]
      )
    )
    const result = await sp.batch({
      requests: [
        { method: 'GET', path: `_api/web/lists/GetByTitle('T')/items?$top=1` },
        {
          method: 'POST',
          path: `_api/web/lists/GetByTitle('T')/items`,
          body: { Title: 'A' },
        },
        {
          method: 'MERGE',
          path: `/_api/web/lists/GetByTitle('T')/items(9)`,
          body: '{"Title":"B"}',
        },
        { method: 'GET', path: `${server.url}${SITE_PATH}/_api/web/lists` },
      ],
    })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data.map((r) => [r.status, r.ok])).toEqual([
      [200, true],
      [201, true],
      [204, true],
      [200, true],
    ])
    expect(result.data[1].json).toEqual({ Id: 9 })
    expect(seen).toEqual([
      `GET ${server.url}${SITE_PATH}/_api/web/lists/GetByTitle('T')/items?$top=1 `,
      `POST ${server.url}${SITE_PATH}/_api/web/lists/GetByTitle('T')/items {"Title":"A"}`,
      // A leading slash is the server root, by URL rules.
      `MERGE ${server.url}/_api/web/lists/GetByTitle('T')/items(9) {"Title":"B"}`,
      `GET ${server.url}${SITE_PATH}/_api/web/lists `,
    ])
    const outer = writes(server).find((w) => w.url.includes('$batch'))!
    expect(outer.headers['x-requestdigest']).toBe('d')
    expect(String(outer.headers['content-type'])).toMatch(
      /^multipart\/mixed; boundary=batch_/
    )
  })

  it('reports per-request failures via ok/status without failing the batch', async () => {
    const { sp } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        [
          '$batch',
          batchServer((m, url) =>
            url.includes('missing')
              ? [404, '{"odata.error":{"message":{"value":"gone"}}}']
              : [200, '{}']
          ),
        ]
      )
    )
    const result = await sp.batch({
      requests: [
        { method: 'GET', path: '_api/web/lists/missing' },
        { method: 'GET', path: '_api/web' },
      ],
    })
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data[0]).toMatchObject({ status: 404, ok: false })
    expect(result.data[1]).toMatchObject({ status: 200, ok: true })
  })

  it('rejects sub-requests on another origin and returns [] for no requests', async () => {
    const { sp, server } = await connect(
      router(['contextinfo', contextInfo('d')])
    )
    expect(await sp.batch({ requests: [] })).toStrictEqual(success([]))
    const result = await sp.batch({
      requests: [{ method: 'GET', path: 'https://evil.example/_api/web' }],
    })
    expect(result).toMatchObject({
      success: false,
      code: 'INVALID_REQUEST',
      error: expect.stringContaining('requests[0].path must be on'),
    })
    const withUser = await sp.batch({
      requests: [
        { method: 'GET', path: '_api/web' },
        {
          method: 'GET',
          path: server.url.replace('://', '://jsmith:hunter2@') + '/_api/web',
        },
      ],
    })
    expect(withUser).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect((withUser as { error: string }).error).not.toContain('hunter2')
    expect(server.requests).toHaveLength(0)
  })

  it('fails with HTTP when the batch endpoint itself rejects', async () => {
    const { sp } = await connect(
      router(['contextinfo', contextInfo('d')], ['$batch', json('nope', 400)])
    )
    const result = await sp.batch({
      requests: [{ method: 'GET', path: '_api/web' }],
    })
    expect(result).toMatchObject({ success: false, code: 'HTTP', status: 400 })
  })

  it('fails with PARSE when the response count does not match', async () => {
    const { sp } = await connect(
      router(
        ['contextinfo', contextInfo('d')],
        [
          '$batch',
          (_req, res) => {
            res.setHeader('Content-Type', 'multipart/mixed; boundary=b')
            res.end(
              '--b\r\nContent-Type: application/http\r\n\r\nHTTP/1.1 200 OK\r\n\r\n{}\r\n--b--\r\n'
            )
          },
        ]
      )
    )
    const result = await sp.batch({
      requests: [
        { method: 'GET', path: '_api/web' },
        { method: 'GET', path: '_api/web/lists' },
      ],
    })
    expect(result).toMatchObject({
      success: false,
      code: 'PARSE',
      error: 'Error in batch: expected 2 responses, received 1',
    })
  })
})

describe('actions never throw or reject', () => {
  // Actions that have no required parameters, so null options can succeed.
  const OPTIONAL_ONLY = new Set(['getFormDigestValue', 'testConnection'])

  it('resolves to a Failure for null options on every action', async () => {
    const { sp } = await connect(json({}))
    for (const [name, action] of Object.entries(sp)) {
      if (name.startsWith('iterate')) {
        const iterator = (
          action as (o: unknown) => AsyncGenerator<PageResult<unknown>>
        )(null)
        const first = await iterator.next()
        expect(first.value?.success, name).toBe(false)
        continue
      }
      const call = (action as (o: unknown) => Promise<{ success: boolean }>)(
        null
      )
      await expect(call, name).resolves.toHaveProperty('success')
      if (!OPTIONAL_ONLY.has(name))
        expect((await call).success, name).toBe(false)
    }
  })

  it('resolves to a Failure for a wrongly typed parameter', async () => {
    const { sp } = await connect(json({}))
    const result = await sp.getListItem({
      listName: 42 as unknown as string,
      spId: 1,
    })
    expect(result.success).toBe(false)
    expect((result as { error: string }).error).toMatch(
      /^Error in getListItem: /
    )
  })

  it('resolves to a Failure when retryOn throws', async () => {
    const { sp } = await connect(json('busy', 503), {
      retry: {
        retries: 2,
        baseDelayMs: 1,
        retryOn: () => {
          throw new Error('retryOn broke')
        },
      },
    })
    const result = await sp.getListItem({ listName: 'Tasks', spId: 1 })
    expect(result.success).toBe(false)
    expect((result as { error: string }).error).toBe(
      'Error in getListItem: retryOn broke'
    )
  })

  it('getAll… neither throws nor rejects for null options', async () => {
    const { sp } = await connect(json({}))
    let call: Promise<{ success: boolean }> | undefined
    expect(() => {
      call = sp.getAllListContents(null as never)
    }).not.toThrow()
    await expect(call).resolves.toMatchObject({ success: false })
    await expect(sp.getAllFolderContents(null as never)).resolves.toMatchObject(
      { success: false }
    )
  })
})

describe('per-call options', () => {
  const refused = (result: unknown, option: string) => {
    expect(result).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect((result as { error: string }).error).toMatch(
      new RegExp(`^Error in \\w+: ${option.replace(/[[\]]/g, '\\$&')} must be `)
    )
  }

  it('refuses a malformed timeout before sending anything', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    for (const timeout of [0, -5, 1.5, '100'])
      refused(
        await sp.getListItem({
          listName: 'Tasks',
          spId: 1,
          timeout: timeout as number,
        }),
        'timeout'
      )
    expect(server.requests).toHaveLength(0)
  })

  it('refuses a signal that is not an AbortSignal', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    refused(
      await sp.getListItem({
        listName: 'Tasks',
        spId: 1,
        signal: { aborted: false } as AbortSignal,
      }),
      'signal'
    )
    expect(server.requests).toHaveLength(0)
  })

  it('refuses missing or malformed parameters', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    refused(await sp.getListItem({ spId: 1 } as never), 'listName')
    refused(await sp.getListItem({ listName: 'Tasks', spId: 0 }), 'spId')
    refused(
      await sp.addListItem({ listName: 'Tasks', payload: 'x' as never }),
      'payload'
    )
    refused(
      await sp.addDocumentToLibrary({
        folder: 'Docs',
        fileName: 'a.txt',
        payload: 'x' as never,
      }),
      'payload'
    )
    refused(
      await sp.getDocumentFromLibrary({
        folder: 'Docs',
        fileName: 'a.txt',
        binary: 'yes' as never,
      }),
      'binary'
    )
    refused(
      await sp.getListContents({
        listName: 'Tasks',
        params: '$top=5' as never,
      }),
      'params'
    )
    refused(
      await sp.batch({
        requests: [{ method: 'PUT', path: '_api/web' }] as never,
      }),
      'requests[0].method'
    )
    expect(server.requests).toHaveLength(0)
  })

  it('refuses a maxPages that is not a positive integer', async () => {
    const { sp, server } = await connect(json({ value: [] }))
    refused(
      await sp.getAllListContents({ listName: 'Tasks', maxPages: 0 }),
      'maxPages'
    )
    expect(server.requests).toHaveLength(0)
  })

  it('refuses options that are not an object', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    refused(await sp.getListItem('Tasks' as never), 'options')
    expect(server.requests).toHaveLength(0)
  })

  it('refuses a malformed requestDigest without echoing it', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    for (const requestDigest of ['', 42]) {
      const result = await sp.deleteListItem({
        listName: 'Tasks',
        spId: 1,
        requestDigest: requestDigest as string,
      })
      refused(result, 'requestDigest')
      expect((result as { error: string }).error).not.toContain('42')
    }
    expect(server.requests).toHaveLength(0)
  })

  it('refuses empty names and malformed values on every kind of action', async () => {
    const { sp, server } = await connect(json({ Id: 1 }))
    const file = { folder: 'Docs', fileName: 'a.txt' }
    refused(
      await sp.addDocumentToLibrary({
        ...file,
        payload: Buffer.alloc(1),
        contentLength: -1,
      }),
      'contentLength'
    )
    refused(
      await sp.addDocumentToLibrary({
        ...file,
        payload: Buffer.alloc(1),
        contentLength: 1.5,
      }),
      'contentLength'
    )
    refused(
      await sp.deleteDocumentFromLibrary({ ...file, fileName: '' }),
      'fileName'
    )
    refused(await sp.checkFolderExistsInLibrary({ folder: '' }), 'folder')
    refused(
      await sp.queryListItems({ listName: 'Tasks', viewXml: '' }),
      'viewXml'
    )
    refused(
      await sp.queryListItems({
        listName: 'Tasks',
        viewXml: '<View/>',
        pagingInfo: 5 as never,
      }),
      'pagingInfo'
    )
    refused(await sp.getNextPage({ nextLink: '' }), 'nextLink')
    refused(
      await sp.addAttachmentToListItem({
        listName: 'Tasks',
        spId: 1,
        fileName: 'a.txt',
        payload: 'text' as never,
      }),
      'payload'
    )
    refused(
      await sp.updateListItem({
        listName: 'Tasks',
        spId: 1,
        patch: [] as never,
      }),
      'patch'
    )
    expect(server.requests).toHaveLength(0)
  })

  it('refuses malformed batch requests', async () => {
    const { sp, server } = await connect(json({}))
    refused(await sp.batch({ requests: 'GET _api/web' as never }), 'requests')
    refused(await sp.batch({ requests: [null] as never }), 'requests[0]')
    refused(
      await sp.batch({ requests: [{ method: 'GET', path: '' }] }),
      'requests[0].path'
    )
    refused(
      await sp.batch({
        requests: [
          { method: 'GET', path: '_api/web' },
          { method: 'GET', path: '_api/web', headers: { 'X-N': 1 as never } },
        ],
      }),
      'requests[1].headers'
    )
    refused(
      await sp.batch({
        requests: [{ method: 'POST', path: '_api/web', body: [] as never }],
      }),
      'requests[0].body'
    )
    expect(server.requests).toHaveLength(0)
  })

  it('treats null options as none', async () => {
    const { sp } = await connect(
      json({ d: { GetContextWebInformation: { FormDigestValue: 'fd' } } })
    )
    await expect(sp.getFormDigestValue(null as never)).resolves.toStrictEqual(
      success('fd')
    )
  })

  it('ignores options it does not know, so a call cannot be sent elsewhere', async () => {
    const elsewhere = await startNtlmServer(json({ Id: 2 }))
    try {
      const { sp, server } = await connect(json({ Id: 1 }))
      const result = await sp.getListItem({
        listName: 'Tasks',
        spId: 1,
        url: `${elsewhere.url}/steal`,
        username: 'Other',
        headers: { Accept: 'text/plain' },
      } as never)
      expect(result).toStrictEqual(success({ Id: 1 }))
      expect(elsewhere.requests).toHaveLength(0)
      expect(authenticatedLeg(server).headers.accept).toBe(
        'application/json; odata=nometadata'
      )
      expect(type3Field(authenticatedLeg(server), T3_USER)).toBe('User')
    } finally {
      await elsewhere.close()
    }
  })
})

describe('PARSE failures', () => {
  it('carry the action name and never the response body', async () => {
    const { sp } = await connect(json('secret-looking body that is not json'))
    const calls: [string, Promise<unknown>][] = [
      ['getListContents', sp.getListContents({ listName: 'Tasks' })],
      ['getListItem', sp.getListItem({ listName: 'Tasks', spId: 1 })],
      ['getListItemType', sp.getListItemType({ listName: 'Tasks' })],
      ['getFolderContents', sp.getFolderContents({ folder: 'Docs' })],
      [
        'checkFolderExistsInLibrary',
        sp.checkFolderExistsInLibrary({ folder: 'Docs' }),
      ],
      ['getFormDigestValue', sp.getFormDigestValue({})],
    ]
    for (const [name, call] of calls) {
      const result = (await call) as {
        success: boolean
        error: string
        code: string
      }
      expect(result.success, name).toBe(false)
      expect(result.code, name).toBe('PARSE')
      expect(result.error, name).toMatch(new RegExp(`^Error in ${name}: `))
      expect(result.error, name).not.toContain('secret-looking')
    }
  })
})

describe('connection option validation', () => {
  const base: SiteConnectionOptions = {
    ...CREDS,
    site: 'sp.test',
    serverRelativeUrl: SITE_PATH,
  }

  it('names the option and the value it got', () => {
    const cases: [
      Partial<Record<keyof SiteConnectionOptions, unknown>>,
      RegExp,
    ][] = [
      [
        { username: '' },
        /^SiteConnectionOptions\.username must be a non-empty string \(got ''\)$/,
      ],
      [
        { site: 42 },
        /^SiteConnectionOptions\.site must be a non-empty string \(got 42\)$/,
      ],
      [
        { serverRelativeUrl: null },
        /^SiteConnectionOptions\.serverRelativeUrl must be a string \(got null\)$/,
      ],
      [
        { protocol: 'ftp' },
        /^SiteConnectionOptions\.protocol must be 'http' or 'https' \(got 'ftp'\)$/,
      ],
      [
        { domain: 7 },
        /^SiteConnectionOptions\.domain must be a string \(got 7\)$/,
      ],
      [
        { workstation: false },
        /^SiteConnectionOptions\.workstation must be a string \(got false\)$/,
      ],
      [
        { agentOptions: 'ca' },
        /^SiteConnectionOptions\.agentOptions must be an object \(got 'ca'\)$/,
      ],
      [
        { retry: [] },
        /^SiteConnectionOptions\.retry must be an object \(got an array\)$/,
      ],
      [
        { retry: { retries: -1 } },
        /^SiteConnectionOptions\.retry\.retries must be a non-negative integer \(got -1\)$/,
      ],
      [
        { retry: { maxDelayMs: 'x' } },
        /^SiteConnectionOptions\.retry\.maxDelayMs must be a non-negative number of milliseconds \(got 'x'\)$/,
      ],
      [
        { retry: { retryOn: true } },
        /^SiteConnectionOptions\.retry\.retryOn must be a function \(got true\)$/,
      ],
    ]
    for (const [override, message] of cases)
      expect(() =>
        createSiteConnection({ ...base, ...override } as SiteConnectionOptions)
      ).toThrow(message)
  })

  it('never repeats the password', () => {
    expect(() =>
      createSiteConnection({ ...base, password: 12345 as never })
    ).toThrow(/^SiteConnectionOptions\.password must be a non-empty string$/)
  })

  it('throws from standalone factories and createConnectionContext', () => {
    expect(() => addListItem(null as never)).toThrow(
      /^SiteConnectionOptions must be an object \(got null\)$/
    )
    expect(() => deleteListItem({ ...base, site: '' })).toThrow(TypeError)
    expect(() => createConnectionContext({ ...base, username: '' })).toThrow(
      TypeError
    )
    expect(() => getAllListContents({ ...base, retry: 5 as never })).toThrow(
      TypeError
    )
  })
})

describe('ConnectionContext on every factory', () => {
  it('lets read factories share a context with write factories', async () => {
    const { server } = await connect(json({ value: [{ Id: 1 }] }))
    const options: SiteConnectionOptions = {
      ...CREDS,
      protocol: 'http',
      site: server.url.replace(/^http:\/\//, ''),
      serverRelativeUrl: SITE_PATH,
    }
    const context = createConnectionContext(options)
    const all = await getAllListContents(
      options,
      context
    )({ listName: 'Tasks' })
    expect(all).toStrictEqual(success([{ Id: 1 }]))
  })
})

describe('parse', () => {
  type Task = { Id: number; Title: string }
  const parseTask = (item: unknown): Task => {
    const t = item as Partial<Task>
    if (typeof t?.Id !== 'number' || typeof t.Title !== 'string')
      throw new Error('not a Task')
    return { Id: t.Id, Title: t.Title }
  }

  it('returns what parse returns, keeping nextLink', async () => {
    const { sp } = await connect(
      paged([[{ Id: 1, Title: 'A', Extra: true }], []])
    )
    const page = await sp.getListContents({
      listName: 'Tasks',
      parse: parseTask,
    })
    expect(page).toMatchObject({
      success: true,
      data: [{ Id: 1, Title: 'A' }],
      nextLink: expect.stringContaining('page=1'),
    })
  })

  it('fails with PARSE naming the item parse rejects', async () => {
    const { sp } = await connect(
      json({ value: [{ Id: 1, Title: 'A' }, { Id: 'x' }] })
    )
    const result = await sp.getListContents({
      listName: 'Tasks',
      parse: parseTask,
    })
    expect(result).toStrictEqual(
      failure(
        'Error in getListContents: item 1 rejected by parse: not a Task',
        'PARSE'
      )
    )
  })

  it('applies to every page of getAllListContents', async () => {
    const { sp } = await connect(
      paged([[{ Id: 1, Title: 'A', Extra: true }], [{ Id: 2 }]])
    )
    const all = await sp.getAllListContents({
      listName: 'Tasks',
      parse: parseTask,
    })
    expect(all).toStrictEqual(
      failure(
        'Error in getNextListContentsPage: item 0 rejected by parse: not a Task',
        'PARSE'
      )
    )
  })

  it('checks a single item and the created item', async () => {
    const one = await connect(json({ Id: 3, Title: 'C', Extra: 1 }))
    expect(
      await one.sp.getListItem({ listName: 'Tasks', spId: 3, parse: parseTask })
    ).toStrictEqual(success({ Id: 3, Title: 'C' }))
    await one.server.close()
    server = undefined

    const created = await connect(json({ Id: 4, Title: 'D', Extra: 1 }))
    const result = await created.sp.addListItem({
      listName: 'Tasks',
      requestDigest: DIGEST,
      payload: { __metadata: { type: 'SP.Data.TasksListItem' }, Title: 'D' },
      parse: (item) => ({ Title: (item as Task).Title }),
    })
    expect(result).toStrictEqual(success({ Title: 'D', Id: 4 }))
  })

  it('refuses a parse that is not a function', async () => {
    const { sp, server } = await connect(json({ value: [] }))
    const result = await sp.getListContents({
      listName: 'Tasks',
      parse: 'Task' as never,
    })
    expect(result).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect(server.requests).toHaveLength(0)
  })
})

describe('getNextListContentsPage and getNextFolderContentsPage', () => {
  const page = paged([['item']])

  it('follow a link like getNextPage', async () => {
    const { sp, server } = await connect(page)
    const base = `${server.url}${SITE_PATH}/_api/web`
    expect(
      await sp.getNextListContentsPage({
        nextLink: `${base}/lists/GetByTitle('Tasks')/items?$skiptoken=1`,
      })
    ).toStrictEqual(success(['item']))
    expect(
      await sp.getNextFolderContentsPage({
        nextLink: `${base}/GetFolderByServerRelativeUrl('Docs')/Files?$skiptoken=1`,
      })
    ).toStrictEqual(success(['item']))
  })

  it('refuse a foreign link under their own names', async () => {
    const { sp, server } = await connect(page)
    for (const [name, action] of [
      ['getNextListContentsPage', sp.getNextListContentsPage],
      ['getNextFolderContentsPage', sp.getNextFolderContentsPage],
    ] as const) {
      const result = await action({ nextLink: 'https://evil.example/x' })
      expect(result).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
      expect((result as { error: string }).error).toMatch(
        new RegExp(`^Error in ${name}: nextLink must be on`)
      )
    }
    expect(server.requests).toHaveLength(0)
  })
})

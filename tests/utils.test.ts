import { describe, it, expect } from 'vitest'
import { formatError } from './test-utils.js'
import {
  success,
  failure,
  asAction,
  inAction,
  safeParseFormDigestValue,
  safeParseContextInfo,
  safeParseResults,
  safeParseResult,
  safeParseDocument,
  safeParseId,
  safeParseServerUrl,
  safeParseItemType,
  safeParseFolderExists,
  safeParseFileExists,
} from '../src/utils.js'

describe('safeParseFormDigestValue', () => {
  const fixture = {
    d: {
      GetContextWebInformation: {
        FormDigestValue: 'testtokenvalue',
      },
    },
  }

  it('should pass with correct data', () => {
    const res = JSON.stringify(fixture)
    const expected = success('testtokenvalue')
    const parsed = safeParseFormDigestValue(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = fixture
    const expected = formatError
    const parsed = safeParseFormDigestValue(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when GetContextWebInformation missing', () => {
    const res = JSON.stringify({ d: { someprop: 'value' } })
    const expected = failure('GetContextWebInformation not in response')
    const parsed = safeParseFormDigestValue(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when FormDigestValue missing', () => {
    const res = JSON.stringify({
      d: {
        GetContextWebInformation: {
          value: 'value',
        },
      },
    })
    const expected = failure('FormDigestValue not in response')
    const parsed = safeParseFormDigestValue(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when token is incorrect type', () => {
    const res = JSON.stringify({
      d: {
        GetContextWebInformation: {
          FormDigestValue: 1,
        },
      },
    })
    const expected = failure('Access token not in response')
    const parsed = safeParseFormDigestValue(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid JSON', () => {
    const res = '{d: 1'
    const expected = failure('Response is not valid JSON')
    const parsed = safeParseFormDigestValue(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('safeParseResults', () => {
  const fixture = {
    value: ['result 1', 'result 2'],
  }

  it('should pass with correct data', () => {
    const res = JSON.stringify(fixture)
    const expected = success(['result 1', 'result 2'])
    const parsed = safeParseResults(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = fixture
    const expected = formatError
    const parsed = safeParseResults(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail value not in response', () => {
    const res = JSON.stringify({ prop: 'value' })
    const expected = failure('Results not in response')
    const parsed = safeParseResults(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail value is not an array', () => {
    const res = JSON.stringify({ value: 'value' })
    const expected = failure('No results returned')
    const parsed = safeParseResults(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid JSON', () => {
    const res = '{d: 1'
    const expected = failure('Response is not valid JSON')
    const parsed = safeParseResults(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('safeParseContextInfo', () => {
  const body = (info: Record<string, unknown>) =>
    JSON.stringify({ d: { GetContextWebInformation: info } })

  it('returns digest and timeout', () => {
    expect(
      safeParseContextInfo(
        body({ FormDigestValue: 'abc', FormDigestTimeoutSeconds: 900 })
      )
    ).toStrictEqual(success({ digest: 'abc', timeoutSeconds: 900 }))
  })

  it('defaults the timeout to 1800 when missing or invalid', () => {
    expect(
      safeParseContextInfo(body({ FormDigestValue: 'abc' }))
    ).toStrictEqual(success({ digest: 'abc', timeoutSeconds: 1800 }))
    expect(
      safeParseContextInfo(
        body({ FormDigestValue: 'abc', FormDigestTimeoutSeconds: '900' })
      )
    ).toStrictEqual(success({ digest: 'abc', timeoutSeconds: 1800 }))
  })
})

describe('safeParseResults paging', () => {
  it('surfaces odata.nextLink when present and omits it otherwise', () => {
    const link = "https://sp/_api/web/lists/GetByTitle('T')/items?$skiptoken=x"
    expect(
      safeParseResults(JSON.stringify({ value: [1], 'odata.nextLink': link }))
    ).toStrictEqual({ success: true, data: [1], nextLink: link })
    expect(
      safeParseResults(JSON.stringify({ value: [1], '@odata.nextLink': link }))
    ).toStrictEqual({ success: true, data: [1], nextLink: link })
    expect(safeParseResults(JSON.stringify({ value: [1] }))).toStrictEqual(
      success([1])
    )
    expect(
      safeParseResults(JSON.stringify({ value: [1], 'odata.nextLink': '' }))
    ).toStrictEqual(success([1]))
  })
})

describe('safeParseResult', () => {
  const fixture = {
    result: 'pass',
  }

  it('should pass with correct data', () => {
    const res = JSON.stringify(fixture)
    const expected = success({
      result: 'pass',
    })
    const parsed = safeParseResult(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = fixture
    const expected = formatError
    const parsed = safeParseResult(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid JSON', () => {
    const res = '{d: 1'
    const expected = failure('Response is not valid JSON')
    const parsed = safeParseResult(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('safeParseDocument', () => {
  const fixture = Buffer.from('file content')

  it('should pass with correct data', () => {
    const res = fixture
    const expected = success(fixture)
    const parsed = safeParseDocument(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = { fixture }
    const expected = formatError
    const parsed = safeParseDocument(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('safeParseId', () => {
  const fixture = {
    d: {
      ID: 1,
    },
  }

  it('should pass with correct data', () => {
    const res = JSON.stringify(fixture)
    const expected = success(1)
    const parsed = safeParseId(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = fixture
    const expected = formatError
    const parsed = safeParseId(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when ID is not in response', () => {
    const res = JSON.stringify({
      d: {
        prop: 1,
      },
    })
    const expected = failure('ID not in response')
    const parsed = safeParseId(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when ID is not a number', () => {
    const res = JSON.stringify({
      d: {
        ID: '1',
      },
    })
    const expected = failure('Invalid ID type returned')
    const parsed = safeParseId(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid JSON', () => {
    const res = '{d: 1'
    const expected = failure('Response is not valid JSON')
    const parsed = safeParseId(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('safeParseServerUrl', () => {
  const fixture = {
    d: {
      ServerRelativeUrl: '/path/to/site',
    },
  }

  it('should pass with correct data', () => {
    const res = JSON.stringify(fixture)
    const expected = success('/path/to/site')
    const parsed = safeParseServerUrl(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = fixture
    const expected = formatError
    const parsed = safeParseServerUrl(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when ServerRelativeUrl is missing', () => {
    const res = JSON.stringify({
      d: {
        prop: 'value',
      },
    })
    const expected = failure('ServerRelativeUrl not in response')
    const parsed = safeParseServerUrl(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when ServerRelativeUrl is not string', () => {
    const res = JSON.stringify({
      d: {
        ServerRelativeUrl: 1,
      },
    })
    const expected = failure('Invalid ServerRelativeUrl type returned')
    const parsed = safeParseServerUrl(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid JSON', () => {
    const res = '{d: 1'
    const expected = failure('Response is not valid JSON')
    const parsed = safeParseServerUrl(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('safeParseItemType', () => {
  const fixture = {
    ListItemEntityTypeFullName: 'SP.Data.MyListItem',
  }

  it('should pass with correct data', () => {
    const res = JSON.stringify(fixture)
    const expected = success('SP.Data.MyListItem')
    const parsed = safeParseItemType(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = fixture
    const expected = formatError
    const parsed = safeParseItemType(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when ListItemEntityTypeFullName missing', () => {
    const res = JSON.stringify({ someprop: 'value' })
    const expected = failure('ListItemEntityTypeFullName not in response')
    const parsed = safeParseItemType(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid JSON', () => {
    const res = '{ListItemEntityTypeFullName: SP.Data.MyListItem'
    const expected = failure('Response is not valid JSON')
    const parsed = safeParseItemType(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('safeParseFolderExists', () => {
  const fixture = {
    value: true,
  }

  it('should pass with correct data', () => {
    const res = JSON.stringify(fixture)
    const expected = success(true)
    const parsed = safeParseFolderExists(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid response type', () => {
    const res = fixture
    const expected = formatError
    const parsed = safeParseFolderExists(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should pass when folder does not exist', () => {
    const res = JSON.stringify({ value: false })
    const expected = success(false)
    const parsed = safeParseFolderExists(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail value not in response', () => {
    const res = JSON.stringify({ prop: 'value' })
    const expected = failure('Exists value not in response')
    const parsed = safeParseFolderExists(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail value is not boolean', () => {
    const res = JSON.stringify({ value: 'value' })
    const expected = failure('Invalid Exists type returned')
    const parsed = safeParseFolderExists(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail with invalid JSON', () => {
    const res = '{d: 1'
    const expected = failure('Response is not valid JSON')
    const parsed = safeParseFolderExists(res)
    expect(parsed).toStrictEqual(expected)
  })
})

describe('inAction', () => {
  it('prefixes a failure with the action name', () => {
    expect(
      inAction('getListItem', failure('Id not in response'))
    ).toStrictEqual(failure('Error in getListItem: Id not in response'))
  })

  it('leaves a success, and an already prefixed failure, alone', () => {
    expect(inAction('getListItem', success(1))).toStrictEqual(success(1))
    const done = failure('Error in getFormDigestValue: x')
    expect(inAction('addListItem', done)).toStrictEqual(done)
  })
})

describe('asAction', () => {
  it("replaces another action's prefix", () => {
    expect(
      asAction(
        'ensureFolderInLibrary',
        failure('Error in createFolderInLibrary: HTTP 500: Boom', 'HTTP')
      )
    ).toStrictEqual(
      failure('Error in ensureFolderInLibrary: HTTP 500: Boom', 'HTTP')
    )
  })

  it('adds the prefix when there is none', () => {
    expect(
      asAction('ensureFolderInLibrary', failure('Exists value not in response'))
    ).toStrictEqual(
      failure('Error in ensureFolderInLibrary: Exists value not in response')
    )
  })

  it('keeps the other fields of a failure', () => {
    const inner = {
      ...failure('Error in createFolderInLibrary: HTTP 400: x', 'HTTP'),
      status: 400,
      details: { code: '-1, X' },
    }
    expect(asAction('ensureFolderInLibrary', inner)).toStrictEqual({
      ...inner,
      error: 'Error in ensureFolderInLibrary: HTTP 400: x',
    })
  })

  it('passes a success through unchanged', () => {
    const done = success('/sites/test/Docs/a')
    expect(asAction('ensureFolderInLibrary', done)).toBe(done)
  })
})

describe('safeParseFileExists', () => {
  it('is true for an object with a string Name', () => {
    expect(safeParseFileExists('{"Name":"a.pdf"}')).toStrictEqual(success(true))
  })

  it('fails for a body without a string Name', () => {
    for (const body of ['{}', 'null', '[]', '"a.pdf"', '{"Name":1}'])
      expect(safeParseFileExists(body), body).toStrictEqual(
        failure('Name not in response')
      )
  })

  it('fails for a body that is not JSON or not text', () => {
    expect(safeParseFileExists('<html>')).toStrictEqual(
      failure('Response is not valid JSON')
    )
    expect(safeParseFileExists(Buffer.from('{}'))).toStrictEqual(
      failure('Incorrect response format')
    )
  })
})

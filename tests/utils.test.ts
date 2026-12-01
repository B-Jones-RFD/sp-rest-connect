import { describe, it, expect } from 'vitest'
import { formatError } from './test-utils.js'
import {
  success,
  failure,
  safeParseAuthToken,
  safeParseFormDigestValue,
  safeParseContextInfo,
  safeParseResults,
  safeParseResult,
  safeParseDocument,
  safeParseId,
  safeParseServerUrl,
  safeParseItemType,
  safeParseFolderExists,
} from '../src/utils.js'

describe('safeParseAuthToken', () => {
  const fixture = 'NTLM testtokenvalue'

  it('should pass with correct data', () => {
    const res = fixture
    const expected = success('NTLM testtokenvalue')
    const parsed = safeParseAuthToken(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when token is incorrect type', () => {
    const res = 1
    const expected = failure('Incorrect token format')
    const parsed = safeParseAuthToken(res)
    expect(parsed).toStrictEqual(expected)
  })
})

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
    const expected = failure('Unable to parse {d: 1')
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
    const expected = failure('Unable to parse {d: 1')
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
    const expected = failure('Unable to parse {d: 1')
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
    const expected = failure('Unable to parse {d: 1')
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
    const expected = failure('Unable to parse {d: 1')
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
    const expected = failure(
      'Unable to parse {ListItemEntityTypeFullName: SP.Data.MyListItem'
    )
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
    const expected = failure('Unable to parse {d: 1')
    const parsed = safeParseFolderExists(res)
    expect(parsed).toStrictEqual(expected)
  })
})

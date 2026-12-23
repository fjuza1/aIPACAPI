import { expect } from 'chai'
import { cleanReqBody, parseBody } from '../../api/shared/helpers.mjs'

// Shared API-gateway layer used by every microservice: api/helpers.mjs request-body parsing
describe('request gateway', () => {
  it('@smoke helpers module loads and cleans a request body', () => {
    expect(cleanReqBody('{"a":1}')).to.equal('{"a":1}')
  })

  it('@happy parses a well-formed JSON request body', () => {
    expect(parseBody('{"a":1,"b":2}')).to.deep.equal({ a: 1, b: 2 })
  })

  it('@regression strips carriage returns, newlines and tabs before parsing', () => {
    expect(cleanReqBody('{\r\n\t"a":1}')).to.equal('{   "a":1}')
  })

  it('@regression throws for malformed JSON bodies instead of silently returning partial data', () => {
    expect(() => parseBody('{invalid')).to.throw(SyntaxError)
  })
})

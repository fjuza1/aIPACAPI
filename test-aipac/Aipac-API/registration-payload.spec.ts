import { strict as assert } from 'node:assert'
import { registerUser } from '../../api/services/identity/session.mjs'
import { handler } from '../../api/app.mjs'

describe('registration signup payload', () => {
  it('@regression sends email and password as strings to GoTrue', async () => {
    const originalFetch = globalThis.fetch
    const credentials = { email: 'registration-test@netlify.com', password: 'Example123!' }
    const identityUser = {
      id: 'identity-user-id',
      email: credentials.email,
      confirmation_sent_at: '2026-01-01T00:00:00Z',
    }
    let requestCount = 0

    globalThis.fetch = async (input, init) => {
      requestCount++
      assert.match(String(input), /\/signup$/)
      assert.equal(init?.method, 'POST')
      assert.equal(typeof init?.body, 'string')
      assert.deepEqual(JSON.parse(init.body as string), credentials)
      return new Response(JSON.stringify(identityUser), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    try {
      assert.deepEqual(await registerUser(credentials), {
        id: identityUser.id,
        email: identityUser.email,
        sent_at: identityUser.confirmation_sent_at,
      })
      assert.equal(requestCount, 1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('@regression returns GoTrue errors as HTTP errors instead of created responses', async () => {
    const originalFetch = globalThis.fetch
    const originalNonDbQuery = process.env.NON_DB_RAWQUERY
    const credentials = { email: 'registration-test@netlify.com', password: 'Example123!' }
    const message = 'Could not read Signup params'
    delete process.env.NON_DB_RAWQUERY
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 400, msg: message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })

    try {
      const response = await handler({
        httpMethod: 'POST',
        queryStringParameters: { type: 'user', action: 'register' },
        body: JSON.stringify(credentials),
        headers: {},
      }, {})
      assert.equal(response.statusCode, 400)
      const body = JSON.parse(response.body)
      assert.equal(body.sts, 400)
      assert.equal(body.error, message)
    } finally {
      globalThis.fetch = originalFetch
      if (originalNonDbQuery === undefined) delete process.env.NON_DB_RAWQUERY
      else process.env.NON_DB_RAWQUERY = originalNonDbQuery
    }
  })

  it('@regression does not return 201 for a malformed Identity success response', async () => {
    const originalFetch = globalThis.fetch
    const originalNonDbQuery = process.env.NON_DB_RAWQUERY
    process.env.NON_DB_RAWQUERY = ''
    globalThis.fetch = async () => new Response(JSON.stringify({ code: 400, msg: 'Signup failed' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })

    try {
      const response = await handler({
        httpMethod: 'POST',
        queryStringParameters: { type: 'user', action: 'register' },
        body: JSON.stringify({ email: 'registration-test@netlify.com', password: 'Example123!' }),
        headers: {},
      }, {})
      assert.equal(response.statusCode, 500)
      const body = JSON.parse(response.body)
      assert.equal(body.sts, 500)
      assert.match(body.error, /without a valid user ID/)
    } finally {
      globalThis.fetch = originalFetch
      if (originalNonDbQuery === undefined) delete process.env.NON_DB_RAWQUERY
      else process.env.NON_DB_RAWQUERY = originalNonDbQuery
    }
  })
})

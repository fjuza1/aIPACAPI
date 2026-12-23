import { strict as assert } from 'node:assert'
import { login } from './support/auth.js'

const credentials = { TEST_USER_EMAIL: 'test@example.com', TEST_USER_PASSWORD: 'test-password' }

function loginResponse(cookie = 'nf_jwt=test-session; Path=/; HttpOnly; SameSite=Strict'): Response {
  return Response.json({ session: { authenticated: true } }, { headers: { 'Set-Cookie': cookie } })
}

describe('API backend login helper', () => {
  it('@happy sends credentials to the backend and carries the session cookie on later requests', async () => {
    let calls = 0
    const send: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      assert.equal(url.origin, 'http://localhost:4000')
      if (calls++ === 0) {
        assert.equal(url.searchParams.get('action'), 'login')
        assert.equal(init?.method, 'POST')
        assert.deepEqual(JSON.parse(String(init?.body)), { email: credentials.TEST_USER_EMAIL, password: credentials.TEST_USER_PASSWORD })
        assert.equal(new Headers(init?.headers).get('Content-Type'), 'application/json')
        return loginResponse()
      }
      assert.equal(new Headers(init?.headers).get('Cookie'), 'nf_jwt=test-session')
      return Response.json({ session: { valid: true } })
    }
    const session = await login({ environment: credentials, fetch: send })
    assert.deepEqual(await (await session.request('/.netlify/functions/app?type=user&action=sessionValidity')).json(), { session: { valid: true } })
    assert.equal(calls, 2)
    await assert.rejects(session.request('https://different.example.com/'), /configured test origin/)
    assert.equal(calls, 2)
  })

  for (const hostname of ['test--autoportfolioadmincenter.netlify.app', 'stage--aipac.netlify.app']) {
    it(`@happy exchanges deployment access before login on ${hostname}`, async () => {
      let calls = 0
      const send: typeof fetch = async (input, init) => {
        const url = new URL(String(input))
        const headers = new Headers(init?.headers)
        assert.equal(url.hostname, hostname)
        if (calls++ === 0) {
          assert.equal(url.pathname, '/_ci/access')
          assert.equal(init?.method, 'POST')
          assert.equal(headers.get('Authorization'), 'Bearer test-access-token')
          return new Response('OK', { headers: { 'Set-Cookie': '__Host-test_access=gate-session; Path=/; Secure; HttpOnly' } })
        }
        assert.equal(headers.get('Authorization'), null)
        if (calls === 2) {
          assert.equal(headers.get('Cookie'), '__Host-test_access=gate-session')
          return loginResponse()
        }
        assert.equal(headers.get('Cookie'), '__Host-test_access=gate-session; nf_jwt=test-session')
        return Response.json({ session: { valid: true } })
      }
      const session = await login({
        environment: { ...credentials, BASE_URL: `https://${hostname}`, TEST_ACCESS_TOKEN: 'test-access-token' },
        fetch: send,
      })
      await session.request('/.netlify/functions/app?type=user&action=sessionValidity')
      assert.equal(calls, 3)
    })
  }

  it('@security rejects missing credentials and missing deployment access tokens before sending a request', async () => {
    const send: typeof fetch = async () => { throw new Error('Unexpected request') }
    await assert.rejects(login({ environment: {}, fetch: send }), /TEST_USER_EMAIL and TEST_USER_PASSWORD/)
    await assert.rejects(login({
      environment: { ...credentials, BASE_URL: 'https://test--autoportfolioadmincenter.netlify.app' },
      fetch: send,
    }), /CYPRESS_TEST_ACCESS_TOKEN/)
  })

  it('@security rejects failed login responses without exposing response bodies', async () => {
    const send: typeof fetch = async () => new Response('sensitive backend error', { status: 401 })
    await assert.rejects(login({ environment: credentials, fetch: send }), /failed with HTTP 401/)
  })

  it('@security rejects non-HTTP targets before sending credentials', async () => {
    const send: typeof fetch = async () => { throw new Error('Unexpected request') }
    for (const baseUrl of ['', 123, 'file:///local']) {
      await assert.rejects(login({ environment: { ...credentials, BASE_URL: baseUrl }, fetch: send }))
    }
  })

  it('@regression uses the baseUrl alias and skips the access gate for public HTTPS targets', async () => {
    const send: typeof fetch = async (input) => {
      const url = new URL(String(input))
      assert.equal(url.origin, 'https://autoportfolioadmincenter.netlify.app')
      assert.equal(url.searchParams.get('action'), 'login')
      return loginResponse()
    }
    await login({
      environment: { ...credentials, baseUrl: 'https://autoportfolioadmincenter.netlify.app' },
      fetch: send,
    })
  })

  it('@security rejects successful responses without an authenticated session or an HttpOnly cookie', async () => {
    for (const response of [
      Response.json({ session: { authenticated: false } }),
      Response.json({ session: { authenticated: true } }),
      loginResponse('nf_jwt=test-session; Path=/'),
      loginResponse('nf_jwt=; Path=/; HttpOnly'),
    ]) {
      const send: typeof fetch = async () => response
      await assert.rejects(login({ environment: credentials, fetch: send }), assert.AssertionError)
    }
  })

  it('@security rejects a deployment access response without its cookie', async () => {
    const send: typeof fetch = async () => new Response('OK')
    await assert.rejects(login({
      environment: { ...credentials, BASE_URL: 'https://stage--aipac.netlify.app', TEST_ACCESS_TOKEN: 'test-access-token' },
      fetch: send,
    }), /Access gate did not issue a session cookie/)
  })
})

import { strict as assert } from 'node:assert'
import { login } from './support/auth.js'
import { recreateFixtureAccount, registerTestAccount } from './support/account-lifecycle.js'
import { createTestToken } from './support/jwt.js'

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

  describe('Dedicated fixture account lifecycle', () => {
    const environment = {
      BASE_URL: 'https://stage--aipac.netlify.app',
      TEST_EMAIL: 'regular@example.test',
      TEST_FIXTURE_EMAIL: 'fixture@example.test',
      TEST_FIXTURE_PASSWORD: 'fixture-password',
      TEST_FIXTURE_USER_ID: 'fixture-id',
      TEST_ALLOW_FIXTURE_DELETION: 'true',
      TEST_ACCESS_TOKEN: 'test-access-token',
    }

    it('deletes only the authenticated fixture before registering and logging in again', async () => {
      const actions: string[] = []
      const send: typeof fetch = async (input, init) => {
        const url = new URL(String(input))
        const action = url.pathname === '/_ci/access' ? 'access' : url.searchParams.get('action')
        assert.ok(action)
        actions.push(action)
        const cookie = new Headers(init?.headers).get('Cookie') ?? ''
        if (action === 'access') {
          return new Response('OK', { headers: { 'Set-Cookie': '__Host-test_access=gate; Path=/; Secure; HttpOnly' } })
        }
        assert.match(cookie, /__Host-test_access=gate/)
        if (action === 'login') {
          assert.deepEqual(JSON.parse(String(init?.body)), { email: environment.TEST_FIXTURE_EMAIL, password: environment.TEST_FIXTURE_PASSWORD })
          return loginResponse()
        }
        if (action === 'user_details') {
          assert.match(cookie, /nf_jwt=test-session/)
          return Response.json({ user: { email: environment.TEST_FIXTURE_EMAIL } })
        }
        if (action === 'deleteAccount') {
          assert.equal(init?.method, 'DELETE')
          assert.equal(url.searchParams.get('id'), environment.TEST_FIXTURE_USER_ID)
          assert.match(cookie, /nf_jwt=test-session/)
          return Response.json({ deletedCount: 1 })
        }
        assert.equal(action, 'register')
        assert.equal(init?.method, 'POST')
        assert.doesNotMatch(cookie, /nf_jwt=/)
        assert.deepEqual(JSON.parse(String(init?.body)), { email: environment.TEST_FIXTURE_EMAIL, password: environment.TEST_FIXTURE_PASSWORD })
        return Response.json({ user: { id: 'new-id', email: environment.TEST_FIXTURE_EMAIL } }, { status: 201 })
      }
      await recreateFixtureAccount({ environment, fetch: send })
      assert.deepEqual(actions, ['access', 'login', 'user_details', 'deleteAccount', 'register', 'access', 'login'])
    })

    it('fails closed without explicit opt-in, dedicated credentials, or matching account details', async () => {
      const noRequest: typeof fetch = async () => { throw new Error('Unexpected request') }
      await assert.rejects(recreateFixtureAccount({ environment: { ...environment, TEST_ALLOW_FIXTURE_DELETION: '' }, fetch: noRequest }), /TEST_ALLOW_FIXTURE_DELETION/)
      await assert.rejects(recreateFixtureAccount({ environment: { ...environment, TEST_FIXTURE_USER_ID: '' }, fetch: noRequest }), /TEST_FIXTURE_USER_ID/)
      await assert.rejects(recreateFixtureAccount({ environment: { ...environment, TEST_EMAIL: environment.TEST_FIXTURE_EMAIL }, fetch: noRequest }), /must differ/)
      let calls = 0
      const wrongAccount: typeof fetch = async () => {
        calls++
        if (calls === 1) return new Response('OK', { headers: { 'Set-Cookie': '__Host-test_access=gate; Path=/; Secure; HttpOnly' } })
        if (calls === 2) return loginResponse()
        return Response.json({ user: { email: 'another@example.test' } })
      }
      await assert.rejects(recreateFixtureAccount({ environment, fetch: wrongAccount }), /does not match/)
      assert.equal(calls, 3)
    })

    it('does not register when deletion fails', async () => {
      let calls = 0
      const send: typeof fetch = async () => {
        calls++
        if (calls === 1) return new Response('OK', { headers: { 'Set-Cookie': '__Host-test_access=gate; Path=/; Secure; HttpOnly' } })
        if (calls === 2) return loginResponse()
        if (calls === 3) return Response.json({ user: { email: environment.TEST_FIXTURE_EMAIL } })
        return new Response('denied', { status: 403 })
      }
      await assert.rejects(recreateFixtureAccount({ environment, fetch: send }), /HTTP 403/)
      assert.equal(calls, 4)
    })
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

  it('registers after deleting the authenticated test account', async () => {
    const actions: string[] = []
    const token = createTestToken({ sub: 'test-user-id' })
    const send: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      const action = url.searchParams.get('action')
      assert.ok(action)
      actions.push(action)
      if (action === 'login') return loginResponse(`nf_jwt=${token}; Path=/; HttpOnly`)
      if (action === 'user_details') return Response.json({ user: { email: 'test@example.com' } })
      if (action === 'deleteAccount') {
        assert.equal(url.searchParams.get('id'), 'test-user-id')
        assert.equal(init?.method, 'DELETE')
        return Response.json({ deletedCount: 1 })
      }
      assert.equal(action, 'register')
      assert.equal(new Headers(init?.headers).get('Cookie'), null)
      return Response.json({ user: { id: 'new-id', email: 'test@example.com' } }, { status: 201 })
    }
    await registerTestAccount({ environment: { TEST_EMAIL: 'test@example.com', TEST_PASSWORD: 'test-password' }, fetch: send })
    assert.deepEqual(actions, ['login', 'user_details', 'deleteAccount', 'register'])
  })

  it('attempts registration without deletion after a rejected login', async () => {
    for (const status of [400, 401]) {
      const actions: string[] = []
      const send: typeof fetch = async (input) => {
        const action = new URL(String(input)).searchParams.get('action')
        assert.ok(action)
        actions.push(action)
        if (action === 'login') return new Response('rejected', { status })
        return Response.json({ user: { id: 'new-id', email: 'test@example.com' } }, { status: 201 })
      }
      await registerTestAccount({ environment: { TEST_EMAIL: 'test@example.com', TEST_PASSWORD: 'test-password' }, fetch: send })
      assert.deepEqual(actions, ['login', 'register'])
    }
  })

  it('uses the login cookie for deletion and stops if deletion fails', async () => {
    const actions: string[] = []
    const token = createTestToken({ sub: 'test-user-id' })
    const send: typeof fetch = async (input, init) => {
      const action = new URL(String(input)).searchParams.get('action')
      assert.ok(action)
      actions.push(action)
      if (action === 'login') return loginResponse(`nf_jwt=${token}; Path=/; HttpOnly`)
      if (action === 'user_details') return Response.json({ user: { email: 'test@example.com' } })
      assert.equal(action, 'deleteAccount')
      assert.equal(new Headers(init?.headers).get('Cookie'), `nf_jwt=${token}`)
      return new Response('denied', { status: 403 })
    }
    await assert.rejects(registerTestAccount({
      environment: { TEST_EMAIL: 'test@example.com', TEST_PASSWORD: 'test-password' }, fetch: send,
    }), /HTTP 403/)
    assert.deepEqual(actions, ['login', 'user_details', 'deleteAccount'])
  })

  it('fails on registration conflict or unexpected login errors without deleting', async () => {
    const actions: string[] = []
    const conflict: typeof fetch = async (input) => {
      const action = new URL(String(input)).searchParams.get('action')
      assert.ok(action)
      actions.push(action)
      return new Response('sensitive response', { status: action === 'login' ? 400 : 409 })
    }
    await assert.rejects(registerTestAccount({
      environment: { TEST_EMAIL: 'test@example.com', TEST_PASSWORD: 'test-password' }, fetch: conflict,
    }), /HTTP 409/)
    assert.deepEqual(actions, ['login', 'register'])
    let calls = 0
    await assert.rejects(registerTestAccount({
      environment: { TEST_EMAIL: 'test@example.com', TEST_PASSWORD: 'test-password' },
      fetch: async () => { calls++; return new Response('sensitive response', { status: 403 }) },
    }), /HTTP 403/)
    assert.equal(calls, 1)
  })

  it('@security rejects a deployment access response without its cookie', async () => {
    const send: typeof fetch = async () => new Response('OK')
    await assert.rejects(login({
      environment: { ...credentials, BASE_URL: 'https://stage--aipac.netlify.app', TEST_ACCESS_TOKEN: 'test-access-token' },
      fetch: send,
    }), /Access gate did not issue a session cookie/)
  })
})

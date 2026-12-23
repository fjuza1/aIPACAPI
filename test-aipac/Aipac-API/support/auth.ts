import { strict as assert } from 'node:assert'
import { readTestEnvironment, testBaseUrl } from '../../support/environment.js'
import { requiresTestAccess } from '../../support/target.js'

function environment(): Record<string, unknown> {
  const local = readTestEnvironment(new URL('../../cypress.env.json', import.meta.url))
  for (const key of ['BASE_URL', 'baseUrl', 'TEST_USER_EMAIL', 'TEST_USER_PASSWORD', 'TEST_ACCESS_TOKEN']) {
    const value = process.env[`CYPRESS_${key}`] ?? process.env[key]
    if (value !== undefined) local[key] = value
  }
  return local
}

interface LoginOptions {
  environment?: Record<string, unknown>
  fetch?: typeof fetch
}

export async function login(options: LoginOptions = {}) {
  const env = options.environment ?? environment()
  const baseUrl = new URL(testBaseUrl(env, 'http://localhost:4000'))
  const email = env.TEST_USER_EMAIL
  const password = env.TEST_USER_PASSWORD
  if (typeof email !== 'string' || !email || typeof password !== 'string' || !password) {
    throw new Error('Set TEST_USER_EMAIL and TEST_USER_PASSWORD to a real Netlify Identity test account before running authenticated specs.')
  }

  const send = options.fetch ?? fetch
  const cookies = new Map<string, string>()
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(path, baseUrl)
    if (url.origin !== baseUrl.origin) throw new Error('Authenticated API requests must use the configured test origin.')
    const headers = new Headers(init.headers)
    if (cookies.size) headers.set('Cookie', Array.from(cookies.values()).join('; '))
    const response = await send(url, {
      ...init,
      headers,
      redirect: 'error',
      signal: init.signal ?? AbortSignal.timeout(10_000),
    })
    assert.equal(response.ok, true, `API request ${url.pathname} failed with HTTP ${response.status}`)
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]
      const separator = pair.indexOf('=')
      assert.ok(separator > 0, 'Backend returned an invalid session cookie')
      cookies.set(pair.slice(0, separator), pair)
    }
    return response
  }

  if (requiresTestAccess(baseUrl)) {
    const token = env.TEST_ACCESS_TOKEN
    if (typeof token !== 'string' || !token) {
      throw new Error('Set CYPRESS_TEST_ACCESS_TOKEN to access the protected Test or Stage site')
    }
    const response = await request('/_ci/access', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(response.status, 200)
    assert.ok(cookies.has('__Host-test_access'), 'Access gate did not issue a session cookie')
  }

  const response = await request('/.netlify/functions/app?type=user&action=login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body = await response.json()
  assert.ok(typeof body === 'object' && body !== null && 'session' in body, 'Login response must include a session')
  assert.deepEqual(body.session, { authenticated: true })
  assert.ok(cookies.get('nf_jwt')?.slice('nf_jwt='.length), 'Login did not issue an nf_jwt session cookie')
  assert.ok(response.headers.getSetCookie().some(cookie => /^nf_jwt=/.test(cookie) && /;\s*HttpOnly(?:;|$)/i.test(cookie)),
    'Login session cookie must be HttpOnly')

  return { request }
}

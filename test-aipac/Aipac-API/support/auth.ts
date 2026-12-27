import { strict as assert } from 'node:assert'
import { testBaseUrl } from '../../support/environment.js'
import { loadTestEnvironment } from '../../support/test-environment.mjs'
import { requiresTestAccess } from '../../support/target.js'

interface LoginOptions {
  environment?: Record<string, unknown>
  fetch?: typeof fetch
  allowRejectedCredentials?: boolean
}

export async function login(options: LoginOptions = {}) {
  const env: Record<string, unknown> = options.environment ?? loadTestEnvironment()
  const baseUrl = new URL(testBaseUrl(env, 'http://localhost:4000'))
  const email = env.TEST_EMAIL ?? env.TEST_USER_EMAIL
  const password = env.TEST_PASSWORD ?? env.TEST_USER_PASSWORD
  if (typeof email !== 'string' || !email || typeof password !== 'string' || !password) {
    throw new Error('Set TEST_EMAIL and TEST_PASSWORD (or TEST_USER_EMAIL and TEST_USER_PASSWORD) to a real Netlify Identity test account before running authenticated specs.')
  }

  const send = options.fetch ?? fetch
  const cookies = new Map<string, string>()
  async function request(path: string, init: RequestInit = {}, options: { authenticated?: boolean; allowRejectedCredentials?: boolean } = {}): Promise<Response> {
    const url = new URL(path, baseUrl)
    if (url.origin !== baseUrl.origin) throw new Error('Authenticated API requests must use the configured test origin.')
    const headers = new Headers(init.headers)
    const requestCookies = Array.from(cookies.entries())
      .filter(([name]) => options.authenticated !== false || name !== 'nf_jwt')
      .map(([, value]) => value)
    if (requestCookies.length) headers.set('Cookie', requestCookies.join('; '))
    const response = await send(url, {
      ...init,
      headers,
      redirect: 'error',
      signal: init.signal ?? AbortSignal.timeout(10_000),
    })
    if (options.allowRejectedCredentials && (response.status === 400 || response.status === 401)) return response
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
  }, { allowRejectedCredentials: options.allowRejectedCredentials })
  function userId(): string {
    const token = cookies.get('nf_jwt')?.slice('nf_jwt='.length)
    const payload = token?.split('.')
    if (!payload || payload.length !== 3 || !payload[1]) throw new Error('Login did not issue a valid session token.')
    let claims: unknown
    try {
      claims = JSON.parse(Buffer.from(payload[1], 'base64url').toString('utf8'))
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      throw new Error('Login did not issue a valid session token.')
    }
    if (typeof claims !== 'object' || claims === null || !('sub' in claims) ||
        typeof claims.sub !== 'string' || !claims.sub.trim()) {
      throw new Error('Login session token has no user ID.')
    }
    return claims.sub
  }
  if (!response.ok) return { request, authenticated: false, userId }
  const body = await response.json()
  assert.ok(typeof body === 'object' && body !== null && 'session' in body, 'Login response must include a session')
  assert.ok(typeof body.session === 'object' && body.session !== null &&
    'authenticated' in body.session && body.session.authenticated === true &&
    Object.keys(body.session).length === 1, 'Login response must confirm authentication.')
  assert.ok(cookies.get('nf_jwt')?.slice('nf_jwt='.length), 'Login did not issue an nf_jwt session cookie')
  assert.ok(response.headers.getSetCookie().some(cookie => /^nf_jwt=/.test(cookie) && /;\s*HttpOnly(?:;|$)/i.test(cookie)),
    'Login session cookie must be HttpOnly')

  return { request, authenticated: true, userId }
}

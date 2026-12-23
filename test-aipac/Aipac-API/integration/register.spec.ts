import { strict as assert } from 'node:assert'
import { readTestEnvironment, testBaseUrl } from '../../support/environment.js'
import { requiresTestAccess } from '../../support/target.js'

interface RegistrationResponse {
  writeErrors: Array<{ name: string; message: string }>
}

const environment = readTestEnvironment(new URL('../../cypress.env.json', import.meta.url))
for (const key of ['BASE_URL', 'baseUrl', 'TEST_ACCESS_TOKEN']) {
  const value = process.env[`CYPRESS_${key}`] ?? process.env[key]
  if (value !== undefined) environment[key] = value
}
const baseUrl = testBaseUrl(environment, 'http://localhost:4000')
const registrationUrl = new URL(
  '/.netlify/functions/app?type=user&action=register',
  baseUrl
)
let accessCookie = ''

async function register(credentials: { email: string; password: string }): Promise<Response> {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (accessCookie) headers.set('Cookie', accessCookie)
  return fetch(registrationUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(credentials),
  })
}

describe('Backend registration integration', function () {
  this.timeout(30_000)

  before(async () => {
    if (!requiresTestAccess(baseUrl)) return

    const token = environment.TEST_ACCESS_TOKEN
    if (typeof token !== 'string' || !token) {
      throw new Error('Set CYPRESS_TEST_ACCESS_TOKEN to access the protected Test or Stage site')
    }

    const response = await fetch(new URL('/_ci/access', baseUrl), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    assert.equal(response.status, 200)
    const cookie = response.headers.getSetCookie().find(value => /^__Host-test_access=/.test(value))
    assert.ok(cookie, 'Access gate did not issue a session cookie')
    accessCookie = cookie.split(';')[0]
  })

  it('@functional rejects missing credentials without contacting Identity', async () => {
    const response = await register({ email: '', password: '' })

    assert.equal(response.status, 403)
    const body = (await response.json()) as RegistrationResponse
    assert.deepEqual(body.writeErrors, [
      { name: 'email', message: 'Email is required.' },
      { name: 'password', message: 'Password is required.' },
    ])
  })

  it('@functional rejects malformed registration credentials', async () => {
    const response = await register({ email: 'not-an-email', password: 'password' })

    assert.equal(response.status, 403)
    const body = (await response.json()) as RegistrationResponse
    assert.deepEqual(body.writeErrors.map(({ name }) => name), ['email', 'password'])
  })

  it('@regression rejects an invalid email independently of password validation', async () => {
    const response = await register({ email: 'not-an-email', password: 'Example123!' })

    assert.equal(response.status, 403)
    const body = (await response.json()) as RegistrationResponse
    assert.deepEqual(body.writeErrors, [{ name: 'email', message: 'Email is not valid.' }])
    assert.equal(response.headers.get('set-cookie'), null)
  })

  it('@regression rejects a weak password independently of email validation', async () => {
    const response = await register({ email: 'registration-test@netlify.com', password: 'password' })

    assert.equal(response.status, 403)
    const body = (await response.json()) as RegistrationResponse
    assert.deepEqual(body.writeErrors, [
      { name: 'password', message: 'Password must be 8+ characters, starting with a capital letter, with a number and symbol.' },
    ])
    assert.equal(response.headers.get('set-cookie'), null)
  })
})

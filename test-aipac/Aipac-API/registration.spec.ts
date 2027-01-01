import { strict as assert } from 'node:assert'
import esmock from 'esmock'
import { AUTH } from '../../api/shared/config.mjs'
import { validateRegistrationInputs } from '../../api/validators/identity_validator.mjs'

const credentials = { email: 'registration-test@netlify.com', password: 'Example123!' }
const user = { id: 'identity-user-id', email: credentials.email }

describe('identity registration', () => {
  it('@happy accepts valid credentials and reports malformed credentials', () => {
    assert.deepEqual(validateRegistrationInputs(credentials), { errors: [] })
    assert.deepEqual(
      validateRegistrationInputs({ email: 'not-an-email', password: 'password' }).errors.map(
        error => error.name
      ),
      ['email', 'password']
    )
  })

  it('@happy sends valid credentials to GoTrue and returns the confirmation details', async () => {
    const calls: unknown[][] = []
    let authOptions: unknown
    const service = await esmock('../../api/services/identity/session.mjs', {
      'gotrue-js': {
        default: class {
          constructor(options: unknown) {
            authOptions = options
          }

          async signup(email: string, password: string) {
            calls.push([email, password])
            return { ...user, confirmation_sent_at: '2026-12-27T00:00:00Z' }
          }
        },
      },
    })

    assert.deepEqual(await service.registerUser(credentials), {
      id: user.id,
      email: user.email,
      sent_at: '2026-12-27T00:00:00Z',
    })
    assert.deepEqual(authOptions, { ...AUTH, setCookie: true })
    assert.deepEqual(calls, [[credentials.email, credentials.password]])
  })

  it('@security does not call GoTrue for invalid credentials', async () => {
    let signupCalled = false
    const service = await esmock('../../api/services/identity/session.mjs', {
      'gotrue-js': {
        default: class {
          async signup() {
            signupCalled = true
          }
        },
      },
    })

    assert.deepEqual(await service.registerUser({ email: '', password: '' }), {
      writeErrors: [
        { name: 'email', message: 'Email is required.' },
        { name: 'password', message: 'Password is required.' },
      ],
    })
    assert.equal(signupCalled, false)
  })

  it('@regression propagates GoTrue signup errors', async () => {
    const signupError = new Error('Signup failed')
    const service = await esmock('../../api/services/identity/session.mjs', {
      'gotrue-js': {
        default: class {
          async signup() {
            throw signupError
          }
        },
      },
    })

    await assert.rejects(service.registerUser(credentials), signupError)
  })
})

describe('identity registration API routing', () => {
  let handler: (event: object) => Promise<{
    statusCode: number
    body: string
    headers?: Record<string, string>
  }>

  before(async () => {
    const app = await esmock('../../api/app.mjs', {
      '../../api/services/identity/session.mjs': {
        login: async () => ({ token: { access_token: 'test-access-token' } }),
        registerUser: async ({ email, password }: { email?: string; password?: string }) =>
          email && password
            ? { id: user.id, email: user.email }
            : { writeErrors: [{ name: 'email', message: 'Email is required.' }] },
      },
    })
    handler = app.handler
  })

  it('@happy returns a created user for the registration route', async () => {
    const response = await handler({
      httpMethod: 'POST',
      queryStringParameters: { type: 'user', action: 'register' },
      body: JSON.stringify(credentials),
      headers: {},
    })

    assert.equal(response.statusCode, 201)
    assert.deepEqual(JSON.parse(response.body).user, user)
  })

  it('@happy accepts login requests without an existing session', async () => {
    const response = await handler({
      httpMethod: 'POST',
      queryStringParameters: { type: 'user', action: 'login' },
      body: JSON.stringify(credentials),
      headers: {},
    })

    assert.equal(response.statusCode, 201)
    assert.match(response.headers?.['Set-Cookie'] ?? '', /^nf_jwt=test-access-token;/)
  })

  it('@regression returns validation errors for invalid registration requests', async () => {
    const response = await handler({
      httpMethod: 'POST',
      queryStringParameters: { type: 'user', action: 'register' },
      body: JSON.stringify({}),
      headers: {},
    })

    assert.equal(response.statusCode, 403)
    assert.deepEqual(JSON.parse(response.body).writeErrors, [
      { name: 'email', message: 'Email is required.' },
    ])
  })

  it('@security still requires authentication for identity lookup', async () => {
    const response = await handler({
      httpMethod: 'GET',
      queryStringParameters: { type: 'user', action: 'get_user' },
      headers: {},
    })

    assert.equal(response.statusCode, 401)
  })
})

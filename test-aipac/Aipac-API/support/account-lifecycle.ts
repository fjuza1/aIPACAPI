import { strict as assert } from 'node:assert'
import { loadTestEnvironment } from '../../support/test-environment.mjs'
import { login } from './auth.js'

interface LifecycleOptions {
  environment?: Record<string, unknown>
  fetch?: typeof fetch
}

type Session = Awaited<ReturnType<typeof login>>

export async function deleteAuthenticatedAccount(session: Session, email: string, id: string) {
  const details = await (await session.request('/.netlify/functions/app?type=user&action=user_details')).json()
  assert.ok(typeof details === 'object' && details !== null && 'user' in details &&
    typeof details.user === 'object' && details.user !== null && 'email' in details.user &&
    typeof details.user.email === 'string' && details.user.email.toLowerCase() === email.toLowerCase(),
  'Authenticated account does not match the test email.')

  const deletion = await (await session.request(
    `/.netlify/functions/app?type=user&action=deleteAccount&id=${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  )).json()
  assert.ok(typeof deletion === 'object' && deletion !== null && 'deletedCount' in deletion &&
    deletion.deletedCount === 1, 'Test account deletion was not confirmed.')
}

export async function registerAccount(session: Session, email: string, password: string) {
  const response = await session.request('/.netlify/functions/app?type=user&action=register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }, { authenticated: false })
  assert.equal(response.status, 201, 'Test account registration did not return HTTP 201.')
  const registration = await response.json()
  assert.ok(typeof registration === 'object' && registration !== null && 'user' in registration &&
    typeof registration.user === 'object' && registration.user !== null &&
    'id' in registration.user && typeof registration.user.id === 'string' && registration.user.id.length > 0 &&
    'email' in registration.user && typeof registration.user.email === 'string' &&
    registration.user.email.toLowerCase() === email.toLowerCase(),
  'Test account registration was not confirmed.')
}

export async function registerTestAccount(options: LifecycleOptions = {}) {
  const env: Record<string, unknown> = options.environment ?? loadTestEnvironment()
  const { TEST_EMAIL: email, TEST_PASSWORD: password } = env
  if (typeof email !== 'string' || !email || typeof password !== 'string' || !password) {
    throw new Error('Set TEST_EMAIL and TEST_PASSWORD to a dedicated test account.')
  }
  const session = await login({ environment: env, fetch: options.fetch, allowRejectedCredentials: true })
  if (session.authenticated) await deleteAuthenticatedAccount(session, email, session.userId())
  await registerAccount(session, email, password)
}

export async function recreateFixtureAccount(options: LifecycleOptions = {}) {
  const env: Record<string, unknown> = options.environment ?? loadTestEnvironment()
  const { TEST_FIXTURE_EMAIL: email, TEST_FIXTURE_PASSWORD: password, TEST_FIXTURE_USER_ID: id } = env
  if (env.TEST_ALLOW_FIXTURE_DELETION !== 'true') {
    throw new Error('Set TEST_ALLOW_FIXTURE_DELETION=true to enable the destructive fixture account test.')
  }
  if (typeof email !== 'string' || !email || typeof password !== 'string' || !password ||
      typeof id !== 'string' || !id.trim()) {
    throw new Error('Set TEST_FIXTURE_EMAIL, TEST_FIXTURE_PASSWORD, and TEST_FIXTURE_USER_ID for a dedicated fixture account.')
  }
  if (typeof env.TEST_EMAIL === 'string' && email.toLowerCase() === env.TEST_EMAIL.toLowerCase()) {
    throw new Error('The fixture account must differ from TEST_EMAIL.')
  }

  const environment = { ...env, TEST_EMAIL: email, TEST_PASSWORD: password }
  const session = await login({ environment, fetch: options.fetch })
  await deleteAuthenticatedAccount(session, email, id)
  await registerAccount(session, email, password)
  await login({ environment, fetch: options.fetch })
}

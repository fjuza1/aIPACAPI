import { strict as assert } from 'node:assert'
import { login } from '../support/auth.js'

describe('Backend login integration', function () {
  this.timeout(30_000)

  it('@functional authenticates through the backend and reuses the HttpOnly session cookie', async () => {
    const session = await login()
    const response = await session.request('/.netlify/functions/app?type=user&action=sessionValidity')
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.ok(typeof body === 'object' && body !== null && 'session' in body)
    assert.deepEqual(body.session, { valid: true })
  })

  it('@functional returns the authenticated user ID from the session claims', async () => {
    const session = await login()
    const response = await session.request('/.netlify/functions/app?type=user&action=get_user')
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.ok(typeof body === 'object' && body !== null && 'user' in body)
    assert.ok(typeof body.user === 'object' && body.user !== null && 'sub' in body.user)
    assert.equal(body.user.sub, session.userId())
  })
})

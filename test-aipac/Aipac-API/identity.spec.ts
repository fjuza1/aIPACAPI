import { strict as assert } from 'node:assert'
import { expect } from 'chai'
import esmock from 'esmock'
import {
  getSignatureFromSession,
  getUserFromSession,
  resolveUser,
  validateAccess,
  validateSession,
} from '../../api/services/identity/session.mjs'
import { activeUser, expiredUser } from './support/mock-data.js'
import { createTestToken } from './support/jwt.js'

const signedInUser = () => resolveUser(activeUser, '')

interface SessionPayload {
  email: string
  user_metadata: { full_name: string }
  token: { valid: boolean; expires_at: Date }
}

// Identity/auth microservice: api/services/identity/session.mjs
describe('identity service', () => {
  it('@smoke session module loads and rejects an empty session', () => {
    expect(validateSession(undefined)).to.deep.equal({ valid: false })
  })

  describe('getDefaultUserIdentity', () => {
    it('@happy maps the current Identity user to the API field names', async () => {
      const identity = {
        id: 'identity-user-id',
        name: 'Example User',
        role: 'authenticated',
        roles: ['Reader'],
        userMetadata: { full_name: 'Example User' },
        appMetadata: { roles: ['Reader'] },
        lastSignInAt: '2026-12-30T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
      }
      let calls = 0
      const service = await esmock('../../api/services/identity/session.mjs', {
        '@netlify/identity': {
          getUser: async () => {
            calls++
            return identity
          },
        },
      })

      assert.deepEqual(await service.getDefaultUserIdentity(), {
        id: identity.id,
        name: identity.name,
        role: identity.role,
        roles: identity.roles,
        user_metadata: identity.userMetadata,
        app_metadata: identity.appMetadata,
        last_sign_in_at: identity.lastSignInAt,
        created_at: identity.createdAt,
      })
      assert.equal(calls, 1)
    })

    it('@regression propagates Identity lookup errors', async () => {
      const error = new Error('Identity lookup failed')
      const service = await esmock('../../api/services/identity/session.mjs', {
        '@netlify/identity': { getUser: async () => { throw error } },
      })

      await assert.rejects(service.getDefaultUserIdentity(), error)
    })
  })

  it('@smoke extracts the JWT signature from a session token', () => {
    const token = createTestToken(activeUser, 'signed-payload')
    expect(getSignatureFromSession(token)).to.equal('signed-payload')
  })

  it('@happy validates an active session', () => {
    expect(validateSession(signedInUser())).to.deep.equal({ valid: true })
  })

  it('@happy maps a signed-in user into the session payload', () => {
    const sessionUser = getUserFromSession(signedInUser()) as unknown as SessionPayload

    expect(sessionUser).to.include({ email: activeUser.email, valid: true })
    expect(sessionUser.user_metadata).to.deep.equal(activeUser.user_metadata)
    expect(sessionUser.token.valid).to.equal(true)
    expect(sessionUser.token.expires_at).to.be.instanceOf(Date)
  })

  it('@happy allows a signed-in admin to perform a write request', () => {
    expect(validateAccess(signedInUser(), 'POST')).to.deep.equal({ authenticated: true, authorized: true })
  })

  it('@security enforces reader-only write restrictions', () => {
    expect(
      validateAccess({ ...activeUser, app_metadata: { roles: ['Reader'] } }, 'DELETE')
    ).to.deep.equal({ authenticated: true, authorized: false })
    expect(
      validateAccess({ ...activeUser, app_metadata: { roles: ['reader'] } }, 'DELETE')
    ).to.deep.equal({ authenticated: true, authorized: false })
  })

  it('@security denies access once the session has expired', () => {
    expect(validateAccess(expiredUser, 'GET')).to.deep.equal({ authenticated: false })
  })

  it('@security only trusts the dev cookie fallback when NETLIFY_DEV is enabled', () => {
    const original = process.env.NETLIFY_DEV
    const token = createTestToken(activeUser)

    try {
      process.env.NETLIFY_DEV = 'true'
      expect(resolveUser(undefined, token)).to.deep.include({ email: activeUser.email })

      process.env.NETLIFY_DEV = 'false'
      expect(resolveUser(undefined, token)).to.equal(undefined)
    } finally {
      if (original === undefined) delete process.env.NETLIFY_DEV
      else process.env.NETLIFY_DEV = original
    }
  })

  it('@security never resolves a user from an empty token', () => {
    expect(resolveUser(undefined, '')).to.equal(undefined)
  })

  it('@regression returns undefined instead of throwing for an empty session token', () => {
    expect(getSignatureFromSession('')).to.equal(undefined)
  })

  it('@functional resolves, validates and shapes an authenticated request end-to-end', () => {
    const user = signedInUser()
    expect(validateSession(user)).to.deep.equal({ valid: true })
    expect(validateAccess(user, 'PUT')).to.deep.equal({ authenticated: true, authorized: true })
    expect(getUserFromSession(user)).to.include({ email: activeUser.email, valid: true })
  })

  it('@functional rejects an expired request across the full pipeline', () => {
    const user = resolveUser(expiredUser, '')
    expect(validateSession(user)).to.deep.equal({ valid: false })
    expect(validateAccess(user, 'GET')).to.deep.equal({ authenticated: false })
    expect(getUserFromSession(user)).to.deep.equal({ valid: false })
  })
})

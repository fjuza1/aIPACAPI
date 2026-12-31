import { strict as assert } from 'node:assert'
import esmock from 'esmock'
import { validateUpdateRoleInputs } from '../../api/validators/identity_validator.mjs'
import { DEFAULT_SIGNUP_FIELDS } from '../../api/shared/config.mjs'

const credentials = { email: 'registration-test@netlify.com', password: 'Example123!' }
const user = { id: 'identity-user-id', email: credentials.email }

async function mockIdentity(options: {
  roleError?: Error
  deleteError?: Error
  getUserError?: Error
  existingAccount?: boolean
} = {}) {
  const calls: Array<{ operation: string; args: unknown[] }> = []
  let accountExists = options.existingAccount ?? false
  const service = await esmock('../../api/services/identity/session.mjs', {
    '@netlify/identity': {
      admin: {
        async getUser(id: string) {
          calls.push({ operation: 'getUser', args: [id] })
          if (options.getUserError) throw options.getUserError
          assert.equal(id, user.id)
          if (!accountExists) throw new Error('User not found')
          return { ...user, email: credentials.email }
        },
        async deleteUser(id: string) {
          calls.push({ operation: 'deleteUser', args: [id] })
          if (options.deleteError) throw options.deleteError
          assert.equal(id, user.id)
          accountExists = false
        },
        async updateUser(...args: unknown[]) {
          calls.push({ operation: 'updateUser', args })
          if (options.roleError) throw options.roleError
          return { ...user, ...(args[1] as object) }
        },
      },
    },
  })
  return { service, calls }
}

describe('identity account role updates', () => {
  it('@happy accepts the default account role as a string', () => {
    assert.deepEqual(validateUpdateRoleInputs(user, DEFAULT_SIGNUP_FIELDS.role), { errors: [] })
  })

  it('@happy updates the default role using the Identity user ID', async () => {
    const { service, calls } = await mockIdentity()
    assert.deepEqual(await service.updateRole(user), {
      ...user,
      app_metadata: { roles: ['Reader'] },
    })
    assert.deepEqual(calls, [{
      operation: 'updateUser',
      args: [user.id, { app_metadata: { roles: ['Reader'] } }],
    }])
  })

  it('@regression capitalizes an explicitly lowercase reader role', async () => {
    const { service, calls } = await mockIdentity()
    await service.updateRole(user, 'reader')
    assert.deepEqual(calls, [{
      operation: 'updateUser',
      args: [user.id, { app_metadata: { roles: ['Reader'] } }],
    }])
  })

  it('@functional sends an explicit role as an application role', async () => {
    const { service, calls } = await mockIdentity()
    await service.updateRole(user, 'Editor')
    assert.deepEqual(calls, [{
      operation: 'updateUser',
      args: [user.id, { app_metadata: { roles: ['Editor'] } }],
    }])
  })

  for (const invalidUser of [undefined, null, {}, { id: '' }, { id: ' ' }, { id: 123 }]) {
    it(`@security rejects a user without a valid ID: ${JSON.stringify(invalidUser)}`, async () => {
      const { service, calls } = await mockIdentity()
      assert.deepEqual(await service.updateRole(invalidUser), [
        { name: 'user', message: 'User with a valid ID is required.' },
      ])
      assert.deepEqual(calls, [])
    })
  }

  for (const role of [null, '', ' ', [], ['Reader'], 123]) {
    it(`@security rejects an invalid account role: ${JSON.stringify(role)}`, async () => {
      const { service, calls } = await mockIdentity()
      assert.deepEqual(await service.updateRole(user, role), [
        { name: 'role', message: 'Role is required and must be a non-empty string.' },
      ])
      assert.deepEqual(calls, [])
    })
  }

  it('@regression reports Identity update failures as registration errors', async () => {
    const { service } = await mockIdentity({ roleError: new Error('Role update failed') })
    await assert.rejects(service.updateRole(user), /Role update failed/)
  })
})

describe('identity account deletion', () => {
  it('@happy deletes the specified account by ID', async () => {
    const { service, calls } = await mockIdentity({ existingAccount: true })
    assert.equal(await service.deleteAccount(user.id), undefined)
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
    await assert.rejects(service.getUserAdmin(user.id), /User not found/)
  })

  it('@regression propagates Identity errors when deletion fails', async () => {
    const { service, calls } = await mockIdentity({
      existingAccount: true,
      deleteError: new Error('Deletion denied'),
    })
    await assert.rejects(service.deleteAccount(user.id), /Deletion denied/)
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
    assert.deepEqual(await service.getUserAdmin(user.id), { ...user, email: credentials.email })
  })

  it('@happy looks up the dedicated fixture account before cleanup', async () => {
    const { service, calls } = await mockIdentity({ existingAccount: true })
    assert.deepEqual(await service.getUserAdmin(user.id), { ...user, email: credentials.email })
    assert.deepEqual(calls, [{ operation: 'getUser', args: [user.id] }])
  })

  it('@regression propagates Identity errors when lookup fails', async () => {
    const { service, calls } = await mockIdentity({ getUserError: new Error('Lookup denied') })
    await assert.rejects(service.getUserAdmin(user.id), /Lookup denied/)
    assert.deepEqual(calls, [{ operation: 'getUser', args: [user.id] }])
  })
})

describe('identity user management', () => {
  it('@happy deletes the specified account by ID', async () => {
    const { service, calls } = await mockIdentity()
    assert.equal(await service.deleteAccount(user.id), undefined)
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
  })

  it('@regression propagates delete errors when deleting an account fails', async () => {
    const { service, calls } = await mockIdentity({ deleteError: new Error('Deletion denied') })
    await assert.rejects(service.deleteAccount(user.id), /Deletion denied/)
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
  })

  it('@happy updates a user role and full name', async () => {
    const { service, calls } = await mockIdentity()
    assert.deepEqual(await service.updateUserDetails(user, { full_name: 'Example User', role: 'Editor' }), {
      ...user,
      app_metadata: { roles: ['Editor'] },
      user_metadata: { full_name: 'Example User' },
    })
    assert.deepEqual(calls, [
      { operation: 'updateUser', args: [user.id, {
        user_metadata: { full_name: 'Example User' },
        app_metadata: { roles: ['Editor'] },
      }] },
    ])
  })

  it('@security does not update user details when the role is missing', async () => {
    const { service, calls } = await mockIdentity()
    assert.deepEqual(await service.updateUserDetails(user, { full_name: 'Example User', role: '' }), [
      { name: 'updateUserDetails', message: 'Role is required' },
    ])
    assert.deepEqual(calls, [])
  })

  it('@regression propagates errors when updating user details fails', async () => {
    const { service, calls } = await mockIdentity({ roleError: new Error('Update denied') })
    await assert.rejects(
      service.updateUserDetails(user, { full_name: 'Example User', role: 'Editor' }),
      /Update denied/
    )
    assert.deepEqual(calls, [
      { operation: 'updateUser', args: [user.id, {
        user_metadata: { full_name: 'Example User' },
        app_metadata: { roles: ['Editor'] },
      }] },
    ])
  })
})

describe('Identity API routing', () => {
  const apiCalls: Array<{ operation: string; args: unknown[] }> = []
  let handler: (event: object, context?: object) => Promise<{ statusCode: number; body: string }>

  before(async () => {
    const app = await esmock('../../api/app.mjs', {
      '../../api/services/identity/session.mjs': {
        getDefaultUserIdentity: async (token: string, id: string) => {
          apiCalls.push({ operation: 'getDefaultUserIdentity', args: [token, id] })
          return { id }
        },
        deleteAccount: async (id: string) => {
          apiCalls.push({ operation: 'deleteAccount', args: [id] })
          if (id === 'delete-error-id') {
            return { writeErrors: [{ name: 'delete', message: 'Deletion denied' }] }
          }
        },
      },
      '../../api/shared/helpers.mjs': {
        BDN: async (collection: string) => {
          apiCalls.push({ operation: 'BDN', args: [collection] })
          return { deletedCount: 1 }
        },
        delRsrc: async (collection: string, id: string) => {
          apiCalls.push({ operation: 'delRsrc', args: [collection, id] })
          return { deletedCount: 1 }
        },
      },
    })
    handler = app.handler
  })

  beforeEach(() => {
    apiCalls.length = 0
  })

  it('@functional looks up the signed-in user using the session token and verified ID', async () => {
    const request = {
      httpMethod: 'GET',
      queryStringParameters: { type: 'user', action: 'get_user' },
      headers: { cookie: 'nf_jwt=session-token' },
    }
    const context = {
      clientContext: { user: { sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 } },
    }
    const response = await handler(request, context)
    assert.equal(response.statusCode, 200)
    assert.deepEqual(JSON.parse(response.body).user, { id: user.id })
    assert.deepEqual(apiCalls, [{ operation: 'getDefaultUserIdentity', args: ['session-token', user.id] }])
  })

  it('@security denies user lookup without an authenticated user, session token, or user ID', async () => {
    const request = {
      httpMethod: 'GET',
      queryStringParameters: { type: 'user', action: 'get_user' },
      headers: { cookie: 'nf_jwt=session-token' },
    }
    const validUser = { sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }
    assert.equal((await handler(request)).statusCode, 401)
    assert.equal((await handler({ ...request, headers: {} }, { clientContext: { user: validUser } })).statusCode, 401)
    assert.equal((await handler(request, { clientContext: { user: { exp: validUser.exp } } })).statusCode, 401)
    assert.deepEqual(apiCalls, [])
  })

  it('@security denies unauthenticated or non-owner account deletion', async () => {
    const request = {
      httpMethod: 'DELETE',
      queryStringParameters: { type: 'user', action: 'deleteAccount', id: user.id },
      headers: {},
    }
    assert.equal((await handler(request)).statusCode, 401)
    assert.equal((await handler(request, {
      clientContext: { user: { sub: 'another-user', exp: Math.floor(Date.now() / 1000) + 3600 } },
    })).statusCode, 403)
    assert.deepEqual(apiCalls, [])
  })

  it('@happy returns standardized account deletion responses for the owner', async () => {
    const response = await handler({
      httpMethod: 'DELETE',
      queryStringParameters: { type: 'user', action: 'deleteAccount', id: user.id },
      headers: {},
    }, {
      clientContext: { user: { sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 } },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(JSON.parse(response.body), {
      sts: 200,
      msg: 'Data deleted successfully.',
      deletedCount: 1,
      location_name: 'user',
    })
    assert.deepEqual(apiCalls, [{ operation: 'deleteAccount', args: [user.id] }])
  })

  it('@regression formats account deletion errors as an HTTP response', async () => {
    const response = await handler({
      httpMethod: 'DELETE',
      queryStringParameters: { type: 'user', action: 'deleteAccount', id: 'delete-error-id' },
      headers: {},
    }, {
      clientContext: { user: { sub: 'delete-error-id', exp: Math.floor(Date.now() / 1000) + 3600 } },
    })
    assert.equal(response.statusCode, 403)
    assert.deepEqual(JSON.parse(response.body).writeErrors, [
      { name: 'delete', message: 'Deletion denied' },
    ])
  })

  it('@regression routes singular deletes to a record and plural actions to bulk deletion', async () => {
    const context = {
      clientContext: { user: { sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 } },
    }
    await handler({
      httpMethod: 'DELETE',
      queryStringParameters: { type: 'skills', action: 'skill', id: 'resource-id' },
      headers: {},
    }, context)
    await handler({
      httpMethod: 'DELETE',
      queryStringParameters: { type: 'skills', action: 'skills' },
      headers: {},
    }, context)
    assert.deepEqual(apiCalls, [
      { operation: 'delRsrc', args: ['skills', 'resource-id'] },
      { operation: 'BDN', args: ['skills'] },
    ])
  })
})

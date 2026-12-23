import { strict as assert } from 'node:assert'
import esmock from 'esmock'
import {
  validateRegistrationInputs,
  validateUpdateRoleInputs,
} from '../../api/validators/identity_validator.mjs'
import { DEFAULT_SIGNUP_FIELDS } from '../../api/shared/config.mjs'

const credentials = { email: 'registration-test@netlify.com', password: 'Example123!' }
const user = { id: 'identity-user-id', email: credentials.email }

async function mockIdentity(options: {
  signupError?: Error
  roleError?: Error
  signupUser?: object
  deleteError?: Error
  getUserError?: Error
  existingAccount?: boolean
  validateCredentials?: boolean
} = {}) {
  const calls: Array<{ operation: string; args: unknown[] }> = []
  let accountExists = options.existingAccount ?? false
  const service = await esmock('../../api/services/identity/session.mjs', {
    '../../api/validators/identity_validator.mjs': {
      validateRegistrationInputs: options.validateCredentials
        ? validateRegistrationInputs
        : () => ({ errors: [] }),
    },
    'gotrue-js': {
      default: class {
        async signup(...args: unknown[]) {
          calls.push({ operation: 'signup', args })
          if (options.signupError) throw options.signupError
          if (accountExists) throw new Error('User already exists')
          accountExists = true
          return options.signupUser ?? user
        }
      },
    },
    '@netlify/identity': {
      admin: {
        async listUsers() {
          calls.push({ operation: 'listUsers', args: [] })
          return accountExists ? [{ ...user, email: credentials.email }] : []
        },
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

describe('registration input validation', () => {
  it('@happy accepts valid registration credentials', () => {
    assert.deepEqual(
      validateRegistrationInputs({ email: 'registration-test@netlify.com', password: 'Example123!' }),
      { errors: [] }
    )
  })

  it('@regression returns named errors for missing and malformed credentials', () => {
    assert.deepEqual(validateRegistrationInputs({ email: '', password: '' }), {
      errors: [
        { name: 'email', message: 'Email is required.' },
        { name: 'password', message: 'Password is required.' },
      ],
    })
    assert.deepEqual(
      validateRegistrationInputs({ email: 'not-an-email', password: 'password' }).errors.map(error => error.name),
      ['email', 'password']
    )
    assert.deepEqual(
      validateRegistrationInputs({ email: 123, password: {} }).errors.map(error => error.name),
      ['email', 'password']
    )
  })
})

describe('identity account role updates', () => {
  it('@happy accepts the default account role as a string', () => {
    assert.deepEqual(validateUpdateRoleInputs(user, DEFAULT_SIGNUP_FIELDS.role), { errors: [] })
  })

  it('@happy updates the default role using the Identity user ID', async () => {
    const { service, calls } = await mockIdentity()
    assert.deepEqual(await service.updateRole(user), {
      ...user,
      role: DEFAULT_SIGNUP_FIELDS.role,
      app_metadata: { roles: ['Reader'] },
    })
    assert.deepEqual(calls, [{
      operation: 'updateUser',
      args: [user.id, { role: DEFAULT_SIGNUP_FIELDS.role, app_metadata: { roles: ['Reader'] } }],
    }])
  })

  it('@regression capitalizes an explicitly lowercase reader role', async () => {
    const { service, calls } = await mockIdentity()
    await service.updateRole(user, 'reader')
    assert.deepEqual(calls, [{
      operation: 'updateUser',
      args: [user.id, { role: 'Reader', app_metadata: { roles: ['Reader'] } }],
    }])
  })

  it('@functional sends an explicit account role without modifying application roles', async () => {
    const { service, calls } = await mockIdentity()
    await service.updateRole(user, 'Editor')
    assert.deepEqual(calls, [{ operation: 'updateUser', args: [user.id, { role: 'Editor' }] }])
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
    assert.deepEqual(await service.updateRole(user), [
      { name: 'registration', message: 'Role update failed' },
    ])
  })
})

describe('identity account deletion', () => {
  it('@happy deletes the specified account by ID', async () => {
    const { service, calls } = await mockIdentity({ existingAccount: true })
    assert.equal(await service.deleteAccount(user.id), undefined)
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
    assert.deepEqual(await service.getUser(user.id), {
      writeErrors: [{ name: 'user', message: 'User not found' }],
    })
  })

  it('@regression returns writeErrors when Identity rejects deletion', async () => {
    const { service, calls } = await mockIdentity({
      existingAccount: true,
      deleteError: new Error('Deletion denied'),
    })
    assert.deepEqual(await service.deleteAccount(user.id), {
      writeErrors: [{ name: 'delete', message: 'Deletion denied' }],
    })
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
    assert.deepEqual(await service.getUser(user.id), { ...user, email: credentials.email })
  })

  it('@happy looks up the dedicated fixture account before cleanup', async () => {
    const { service, calls } = await mockIdentity({ existingAccount: true })
    assert.deepEqual(await service.getUser(user.id), { ...user, email: credentials.email })
    assert.deepEqual(calls, [{ operation: 'getUser', args: [user.id] }])
  })

  it('@regression returns writeErrors when Identity lookup fails', async () => {
    const { service, calls } = await mockIdentity({ getUserError: new Error('Lookup denied') })
    assert.deepEqual(await service.getUser(user.id), {
      writeErrors: [{ name: 'user', message: 'Lookup denied' }],
    })
    assert.deepEqual(calls, [{ operation: 'getUser', args: [user.id] }])
  })
})

describe('identity user management', () => {
  it('@happy deletes the specified account by ID', async () => {
    const { service, calls } = await mockIdentity()
    assert.equal(await service.deleteAccount(user.id), undefined)
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
  })

  it('@regression returns delete errors when deleting an account fails', async () => {
    const { service, calls } = await mockIdentity({ deleteError: new Error('Deletion denied') })
    assert.deepEqual(await service.deleteAccount(user.id), {
      writeErrors: [{ name: 'delete', message: 'Deletion denied' }],
    })
    assert.deepEqual(calls, [{ operation: 'deleteUser', args: [user.id] }])
  })

  it('@happy updates a user role and full name', async () => {
    const { service, calls } = await mockIdentity()
    assert.deepEqual(await service.updateUserDetails(user, { full_name: 'Example User', role: 'Editor' }), {
      ...user,
      role: 'Editor',
      user_metadata: { full_name: 'Example User' },
    })
    assert.deepEqual(calls, [
      { operation: 'updateUser', args: [user.id, { role: 'Editor', user_metadata: { full_name: 'Example User' } }] },
    ])
  })

  it('@security does not update user details when the role is missing', async () => {
    const { service, calls } = await mockIdentity()
    assert.deepEqual(await service.updateUserDetails(user, { full_name: 'Example User', role: '' }), [
      { name: 'updateUserDetails', message: 'Role is required' },
    ])
    assert.deepEqual(calls, [])
  })

  it('@regression returns writeErrors when updating user details fails', async () => {
    const { service, calls } = await mockIdentity({ roleError: new Error('Update denied') })
    assert.deepEqual(await service.updateUserDetails(user, { full_name: 'Example User', role: 'Editor' }), {
      writeErrors: [{ name: 'user', message: 'Update denied' }],
    })
    assert.deepEqual(calls, [
      { operation: 'updateUser', args: [user.id, { role: 'Editor', user_metadata: { full_name: 'Example User' } }] },
    ])
  })
})

describe('registration with an existing dedicated fixture account', () => {
  async function prepareAccount(service: Awaited<ReturnType<typeof mockIdentity>>['service']) {
    const existing = await service.getUser(user.id)
    assert.equal(existing.writeErrors, undefined, 'Account lookup must succeed before cleanup')
    assert.equal(existing.id, user.id)
    assert.equal(existing.email, credentials.email, 'Only the dedicated fixture account may be deleted')
    const deletion = await service.deleteAccount(existing.id)
    assert.equal(deletion, undefined, 'Account deletion must succeed before registration')
  }

  it('@functional deletes the existing fixture before signing up and assigning its role', async () => {
    const { service, calls } = await mockIdentity({ existingAccount: true })
    await prepareAccount(service)
    assert.deepEqual(await service.registerUser(credentials), {
      id: user.id,
      email: credentials.email,
      role: DEFAULT_SIGNUP_FIELDS.role,
    })
    assert.deepEqual(calls, [
      { operation: 'getUser', args: [user.id] },
      { operation: 'deleteUser', args: [user.id] },
      { operation: 'listUsers', args: [] },
      { operation: 'signup', args: [credentials.email, credentials.password] },
      { operation: 'updateUser', args: [user.id, { role: DEFAULT_SIGNUP_FIELDS.role, app_metadata: { roles: ['Reader'] } }] },
    ])
  })

  it('@regression stops test setup when deletion fails instead of registering again', async () => {
    const { service, calls } = await mockIdentity({
      existingAccount: true,
      deleteError: new Error('Deletion denied'),
    })
    await assert.rejects(async () => {
      await prepareAccount(service)
      await service.registerUser(credentials)
    }, /Account deletion must succeed/)
    assert.deepEqual(calls, [
      { operation: 'getUser', args: [user.id] },
      { operation: 'deleteUser', args: [user.id] },
    ])
  })

  it('@regression stops test setup when lookup fails without deleting or registering', async () => {
    const { service, calls } = await mockIdentity({ getUserError: new Error('Lookup denied') })
    await assert.rejects(async () => {
      await prepareAccount(service)
      await service.registerUser(credentials)
    }, /Account lookup must succeed/)
    assert.deepEqual(calls, [{ operation: 'getUser', args: [user.id] }])
  })

  it('@regression does not delete existing accounts in the public registration flow', async () => {
    const { service, calls } = await mockIdentity({ existingAccount: true })
    assert.deepEqual(await service.registerUser(credentials), {
      writeErrors: [{ name: 'registration', message: 'User with this email already exists.' }],
    })
    assert.deepEqual(calls, [{ operation: 'listUsers', args: [] }])
  })
})

describe('identity registration', () => {
  it('@happy signs up and assigns the default role before returning success', async () => {
    const { service, calls } = await mockIdentity()
    assert.deepEqual(await service.registerUser(credentials), {
      id: user.id,
      email: credentials.email,
      role: DEFAULT_SIGNUP_FIELDS.role,
    })
    assert.deepEqual(calls, [
      { operation: 'listUsers', args: [] },
      { operation: 'signup', args: [credentials.email, credentials.password] },
      { operation: 'updateUser', args: [user.id, { role: DEFAULT_SIGNUP_FIELDS.role, app_metadata: { roles: ['Reader'] } }] },
    ])
  })

  it('@security never contacts Identity for invalid credentials', async () => {
    const { service, calls } = await mockIdentity({ validateCredentials: true })
    assert.deepEqual(await service.registerUser({ email: '', password: '' }), {
      writeErrors: [
        { name: 'email', message: 'Email is required.' },
        { name: 'password', message: 'Password is required.' },
      ],
    })
    const invalid = await service.registerUser({ email: 'not-an-email', password: 'password' })
    assert.deepEqual(invalid.writeErrors.map((error: { name: string }) => error.name), ['email', 'password'])
    assert.deepEqual(calls, [])
  })

  it('@regression does not report registration success when role assignment fails', async () => {
    const { service, calls } = await mockIdentity({ roleError: new Error('Role update failed') })
    assert.deepEqual(await service.registerUser(credentials), {
      writeErrors: [{ name: 'registration', message: 'Role update failed' }],
    })
    assert.deepEqual(calls, [
      { operation: 'listUsers', args: [] },
      { operation: 'signup', args: [credentials.email, credentials.password] },
      { operation: 'updateUser', args: [user.id, { role: DEFAULT_SIGNUP_FIELDS.role, app_metadata: { roles: ['Reader'] } }] },
      { operation: 'deleteUser', args: [user.id] },
    ])
  })

  it('@regression rejects a signup result without an ID before updating a role', async () => {
    const { service, calls } = await mockIdentity({ signupUser: {} })
    assert.deepEqual(await service.registerUser(credentials), {
      writeErrors: [{ name: 'registration', message: 'User registration failed: missing user ID' }],
    })
    assert.deepEqual(calls, [
      { operation: 'listUsers', args: [] },
      { operation: 'signup', args: [credentials.email, credentials.password] },
    ])
  })

  it('@regression returns signup failures without attempting role assignment', async () => {
    const error = new Error('Signup failed')
    const { service, calls } = await mockIdentity({ signupError: error })
    assert.deepEqual(await service.registerUser(credentials), {
      writeErrors: [{ name: 'registration', message: 'Signup failed' }],
    })
    assert.deepEqual(calls, [
      { operation: 'listUsers', args: [] },
      { operation: 'signup', args: [credentials.email, credentials.password] },
    ])
  })

  it('@regression reports account cleanup failures after role assignment fails', async () => {
    const { service } = await mockIdentity({
      roleError: new Error('Role update failed'),
      deleteError: new Error('Cleanup failed'),
    })
    assert.deepEqual(await service.registerUser(credentials), {
      writeErrors: [
        { name: 'registration', message: 'Role update failed' },
        { name: 'delete', message: 'Cleanup failed' },
      ],
    })
  })

  describe('Identity API routing', () => {
    const apiCalls: Array<{ operation: string; args: unknown[] }> = []
    let handler: (event: object, context?: object) => Promise<{ statusCode: number; body: string }>

    before(async () => {
      const app = await esmock('../../api/app.mjs', {
        '../../api/services/identity/session.mjs': {
          registerUser: async ({ email, password }: { email?: string; password?: string }) =>
            email && password
              ? { id: user.id, email, role: DEFAULT_SIGNUP_FIELDS.role }
              : {
                  writeErrors: [
                    { name: 'email', message: 'Email is required.' },
                    { name: 'password', message: 'Password is required.' },
                  ],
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

    it('@regression validates empty and null request bodies as missing credentials', async () => {
      for (const body of [undefined, 'null']) {
        const response = await handler({
          httpMethod: 'POST',
          queryStringParameters: { type: 'user', action: 'register' },
          body,
          headers: {},
        })
        assert.equal(response.statusCode, 403)
        assert.deepEqual(JSON.parse(response.body).writeErrors, [
          { name: 'email', message: 'Email is required.' },
          { name: 'password', message: 'Password is required.' },
        ])
      }
    })

    it('@happy returns a 201 response containing the created user record', async () => {
      const response = await handler({
        httpMethod: 'POST',
        queryStringParameters: { type: 'user', action: 'register' },
        body: JSON.stringify(credentials),
        headers: {},
      })
      assert.equal(response.statusCode, 201)
      assert.deepEqual(JSON.parse(response.body).user, {
        id: user.id,
        email: credentials.email,
        role: DEFAULT_SIGNUP_FIELDS.role,
      })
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
})

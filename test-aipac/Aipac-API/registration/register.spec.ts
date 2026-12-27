import { registerTestAccount } from '../support/account-lifecycle.js'

describe('Test account registration', function () {
  this.timeout(60_000)

  it('replaces an existing test account or registers a new one', async () => {
    await registerTestAccount()
  })
})

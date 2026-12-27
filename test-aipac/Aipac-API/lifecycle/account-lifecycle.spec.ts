import { recreateFixtureAccount } from '../support/account-lifecycle.js'

describe('Dedicated fixture account lifecycle', function () {
  this.timeout(60_000)

  it('deletes the existing fixture, registers it again, and logs in', async () => {
    await recreateFixtureAccount()
  })
})

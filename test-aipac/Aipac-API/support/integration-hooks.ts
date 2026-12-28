import { login } from './auth.js'

export const mochaHooks = {
  async beforeEach() {
    await login()
  },
}

export interface UserClaims {
  email: string
  app_metadata: { roles: string[] }
  user_metadata: { full_name: string }
  exp: number
}

const now = Math.round(Date.now() / 1000)

export const activeUser: UserClaims = {
  email: 'active.user@example.com',
  app_metadata: { roles: ['Admin'] },
  user_metadata: { full_name: 'Active User' },
  exp: now + 3600,
}

export const expiredUser: UserClaims = {
  ...activeUser,
  email: 'expired.user@example.com',
  exp: now - 3600,
}

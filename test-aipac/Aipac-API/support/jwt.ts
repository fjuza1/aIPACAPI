const base64url = (obj: unknown): string => Buffer.from(JSON.stringify(obj)).toString('base64url')

// Builds an unsigned JWT string; only header/payload are decoded by the app under test.
export const createTestToken = (payload: unknown, signature = 'test-signature'): string =>
  `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url(payload)}.${signature}`

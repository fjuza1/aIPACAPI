import { existsSync, readFileSync } from 'node:fs'

export function readTestEnvironment(path: string | URL): Record<string, unknown> {
  if (!existsSync(path)) return {}
  const environment: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof environment !== 'object' || environment === null || Array.isArray(environment)) {
    throw new Error(`Expected a JSON object in ${path}`)
  }
  return Object.fromEntries(Object.entries(environment))
}

export function testBaseUrl(environment: Record<string, unknown>, fallback: string): string {
  const baseUrl = environment.BASE_URL ?? environment.baseUrl ?? fallback
  if (typeof baseUrl !== 'string' || !baseUrl) {
    throw new Error('BASE_URL/baseUrl in the test environment must be a non-empty URL string.')
  }
  if (!URL.canParse(baseUrl)) throw new Error('BASE_URL/baseUrl in the test environment must be a valid URL.')
  const { protocol, username, password } = new URL(baseUrl)
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('BASE_URL/baseUrl in the test environment must use HTTP or HTTPS.')
  }
  if (username || password) throw new Error('BASE_URL/baseUrl must not contain credentials.')
  return baseUrl
}

export function requiresTestAccess(baseUrl: string | URL): boolean {
  const { protocol, hostname } = new URL(baseUrl)
  return protocol === 'https:' && (hostname.startsWith('test-') || hostname.startsWith('stage--'))
}

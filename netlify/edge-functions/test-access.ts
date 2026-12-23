type EdgeContext = { next(): Promise<Response>; site: { name: string } }

declare const Netlify: { env: { get(name: string): string | undefined } }

const cookieName = '__Host-test_access'
const sessionDuration = 60 * 60 * 1000
const encoder = new TextEncoder()

function unauthorized(): Response {
  return new Response('Unauthorized', { status: 401, headers: { 'cache-control': 'no-store' } })
}

function matchesToken(provided: string, expected: string): boolean {
  const actual = encoder.encode(provided)
  const secret = encoder.encode(expected)
  let difference = actual.length ^ secret.length
  for (let i = 0; i < secret.length; i++) {
    difference |= secret[i] ^ (actual[i] ?? 0)
  }
  return difference === 0
}

async function signingKey(token: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}

function signatureBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2))
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

async function hasSession(request: Request, key: CryptoKey, host: string): Promise<boolean> {
  const cookie = request.headers
    .get('cookie')
    ?.split(';')
    .map(value => value.trim())
    .find(value => value.startsWith(`${cookieName}=`))
    ?.slice(cookieName.length + 1)
  const match = cookie?.match(/^(\d{13})\.([0-9a-f]{64})$/)
  if (!match) return false

  const expires = Number(match[1])
  if (expires <= Date.now() || expires > Date.now() + sessionDuration) return false
  return crypto.subtle.verify('HMAC', key, signatureBytes(match[2]), encoder.encode(`${host}:${expires}`))
}

export default async function testAccess(request: Request, context: EdgeContext): Promise<Response> {
  const url = new URL(request.url)
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return context.next()
  // The production domain shares this Netlify project with Test but must remain accessible.
  if (context.site.name === 'autoportfolioadmincenter' && url.hostname === 'autoportfolioadmincenter.netlify.app') {
    return context.next()
  }
  if (/^deploy-preview-\d+--autoportfolioadmincenter\.netlify\.app$/.test(url.hostname)) {
    return context.next()
  }
  if (context.site.name !== 'autoportfolioadmincenter' && !context.site.name.startsWith('test-')) {
    return context.next()
  }

  const token = Netlify.env.get('TEST_ACCESS_TOKEN')
  if (!token) return new Response('Test access is not configured', { status: 503, headers: { 'cache-control': 'no-store' } })

  if (url.pathname === '/_ci/access') {
    const authorization = request.headers.get('authorization')
    const provided = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : ''
    if (request.method !== 'POST' || !provided || !matchesToken(provided, token)) {
      return unauthorized()
    }

    // Exchange the bearer token for a host-bound, signed browser session.
    const expires = Date.now() + sessionDuration
    const signature = await crypto.subtle.sign('HMAC', await signingKey(token), encoder.encode(`${url.hostname}:${expires}`))
    const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
    return new Response('OK', {
      status: 200,
      headers: {
        'set-cookie': `${cookieName}=${expires}.${hex}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Strict`,
        'cache-control': 'no-store',
      },
    })
  }

  // Every page, asset, and function request must carry the session cookie.
  if (!(await hasSession(request, await signingKey(token), url.hostname))) return unauthorized()
  return context.next()
}

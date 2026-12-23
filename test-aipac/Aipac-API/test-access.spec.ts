import { strict as assert } from 'node:assert'
import testAccess from '../../netlify/edge-functions/test-access.js'

const secret = 'a-ci-only-access-token'
const next = async () => new Response('site content')
const testSite = { name: 'autoportfolioadmincenter' }

function request(path = '/login.html', headers: Record<string, string> = {}, method = 'GET'): Request {
  return new Request(`https://test--autoportfolioadmincenter.netlify.app${path}`, { headers, method })
}

describe('Test deployment access gate', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'Netlify', {
      value: { env: { get: () => secret } },
      configurable: true,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'Netlify')
  })

  it('@security rejects visitors without a session and invalid bearer tokens', async () => {
    assert.equal((await testAccess(request(), { next, site: testSite })).status, 401)
    assert.equal(
      (await testAccess(request('/_ci/access', { Authorization: 'Bearer invalid' }, 'POST'), { next, site: testSite })).status,
      401
    )
    assert.equal((await testAccess(request('/_ci/access', {}, 'POST'), { next, site: testSite })).status, 401)
    assert.equal(
      (await testAccess(request('/_ci/access', { Authorization: secret }, 'POST'), { next, site: testSite })).status,
      401
    )
    assert.equal(
      (await testAccess(request('/_ci/access', { Authorization: `Bearer ${secret}` }), { next, site: testSite })).status,
      401
    )
  })

  it('@happy grants a short-lived HttpOnly cookie for Test pages and assets', async () => {
    const login = await testAccess(request('/_ci/access', { Authorization: `Bearer ${secret}` }, 'POST'), { next, site: testSite })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie')
    assert.ok(cookie)
    assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/)
    const session = cookie.split(';')[0]
    assert.equal((await testAccess(request('/login.html', { Cookie: session }), { next, site: testSite })).status, 200)
    assert.equal((await testAccess(request('/assets/app.js', { Cookie: session }), { next, site: testSite })).status, 200)
    assert.equal((await testAccess(request('/login.html', { Cookie: `${session}tampered` }), { next, site: testSite })).status, 401)
  })

  it('@security fails closed when the secret is missing on Test', async () => {
    Object.defineProperty(globalThis, 'Netlify', { value: { env: { get: () => undefined } }, configurable: true })
    assert.equal((await testAccess(request(), { next, site: testSite })).status, 503)
  })

  it('@regression leaves non-Test deploys to their own Netlify access settings', async () => {
    const response = await testAccess(new Request('https://stage-aipac.netlify.app/login.html'), {
      next,
      site: { name: 'aipac' },
    })
    assert.equal(response.status, 200)
  })

  it('@regression allows the public production site without a Test session', async () => {
    const response = await testAccess(new Request('https://autoportfolioadmincenter.netlify.app/'), {
      next,
      site: testSite,
    })
    assert.equal(response.status, 200)
  })

  it('@regression allows Netlify deploy previews without a Test session', async () => {
    Object.defineProperty(globalThis, 'Netlify', {
      value: { env: { get: () => undefined } },
      configurable: true,
    })
    const response = await testAccess(new Request('https://deploy-preview-50--autoportfolioadmincenter.netlify.app/'), {
      next,
      site: testSite,
    })
    assert.equal(response.status, 200)
  })

  it('@regression does not require the Test token for local Netlify Dev', async () => {
    const response = await testAccess(new Request('http://localhost:4000/login.html'), { next, site: testSite })
    assert.equal(response.status, 200)
  })

  it('@security protects deploy-ID domains belonging to the Test project', async () => {
    const response = await testAccess(new Request('https://abcdef--autoportfolioadmincenter.netlify.app/login.html'), {
      next,
      site: testSite,
    })
    assert.equal(response.status, 401)
  })

  it('@security rejects expired sessions and cookies issued for another host', async () => {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    )
    const expired = Date.now() - 1000
    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`test--autoportfolioadmincenter.netlify.app:${expired}`))
    const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
    assert.equal(
      (await testAccess(request('/login.html', { Cookie: `__Host-test_access=${expired}.${hex}` }), {
        next,
        site: testSite,
      })).status,
      401
    )

    const login = await testAccess(request('/_ci/access', { Authorization: `Bearer ${secret}` }, 'POST'), {
      next,
      site: testSite,
    })
    const cookie = login.headers.get('set-cookie')
    assert.ok(cookie)
    const otherHost = new Request('https://another-test-domain.netlify.app/login.html', {
      headers: { Cookie: cookie.split(';')[0] },
    })
    assert.equal((await testAccess(otherHost, { next, site: testSite })).status, 401)
  })
})

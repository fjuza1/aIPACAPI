import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { loadTestEnvironment, testMode } from '../test-aipac/support/test-environment.mjs'
import { targetTestPlan } from './run-target-tests.mjs'

function fixture(t) {
    const dir = mkdtempSync(join(tmpdir(), 'aipac-test-env-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const files = { localEnvFile: join(dir, '.env'), legacyEnvFile: join(dir, 'cypress.env.json') }
    return files
}

test('local settings override process settings and legacy JSON, with localhost as final fallback', t => {
    const files = fixture(t)
    writeFileSync(files.legacyEnvFile, JSON.stringify({ TEST_USER_EMAIL: 'legacy@example.test', baseUrl: 'http://legacy.test' }))
    writeFileSync(files.localEnvFile, 'TEST_EMAIL=local@example.test\nTEST_PASSWORD="local-password"\nBASE_URL=http://localhost:4321\n')
    const env = loadTestEnvironment({ TEST_EMAIL: 'process@example.test', BASE_URL: 'https://remote.test' }, files)
    assert.equal(env.TEST_EMAIL, 'local@example.test')
    assert.equal(env.TEST_PASSWORD, 'local-password')
    assert.equal(env.BASE_URL, 'http://localhost:4321')
    assert.equal(loadTestEnvironment({}, fixture(t)).BASE_URL, 'http://localhost:4000')
})

test('CI and explicit remote modes ignore local files, honor canonical variables and retain aliases', t => {
    const files = fixture(t)
    writeFileSync(files.localEnvFile, 'TEST_EMAIL=local@example.test\nBASE_URL=http://localhost:1234\n')
    writeFileSync(files.legacyEnvFile, 'invalid JSON')
    for (const mode of [{ CI: 'true' }, { CIRCLECI: 'true' }, { TEST_ENV: 'ci' }, { CI: 'true', TEST_ENV: 'local' }]) {
        const env = loadTestEnvironment({
            ...mode,
            BASE_URL: 'https://remote.example.test',
            CYPRESS_BASE_URL: 'https://legacy.example.test',
            TEST_EMAIL: 'ci@example.test',
            TEST_PASSWORD: 'ci-password',
        }, files)
        assert.equal(env.BASE_URL, 'https://remote.example.test')
        assert.equal(env.TEST_EMAIL, 'ci@example.test')
        assert.equal(env.TEST_PASSWORD, 'ci-password')
    }
    const legacy = loadTestEnvironment({ TEST_ENV: 'ci', TEST_USER_EMAIL: 'old@example.test', CYPRESS_TEST_USER_PASSWORD: 'old-password' }, files)
    assert.equal(legacy.TEST_EMAIL, 'old@example.test')
    assert.equal(legacy.TEST_PASSWORD, 'old-password')
    assert.throws(() => testMode({ TEST_ENV: 'invalid' }), /TEST_ENV/)
})

test('runner starts a server only for local loopback targets and forwards the chosen environment', t => {
    const files = fixture(t)
    const local = targetTestPlan('integration', [], {}, files)
    assert.equal(local.localServer, true)
    assert.equal(local.childEnv.BASE_URL, 'http://localhost:4000')
    const remote = targetTestPlan('cypress', [], {
        TEST_ENV: 'ci', BASE_URL: 'https://remote.example.test', TEST_EMAIL: 'ci@example.test', TEST_PASSWORD: 'ci-password',
    }, files)
    assert.equal(remote.localServer, false)
    assert.equal(remote.childEnv.CYPRESS_BASE_URL, 'https://remote.example.test')
    assert.equal(remote.childEnv.CYPRESS_TEST_USER_EMAIL, 'ci@example.test')
    assert.equal(remote.childEnv.CYPRESS_TEST_USER_PASSWORD, 'ci-password')
    assert.equal(targetTestPlan('integration', [], { TEST_ENV: 'ci', BASE_URL: 'http://localhost:4000' }, files).localServer, false)
    assert.throws(() => targetTestPlan('integration', [], { TEST_ENV: 'ci', BASE_URL: 'file:///tmp' }, files), /HTTP or HTTPS/)
    assert.throws(() => targetTestPlan('integration', [], { TEST_ENV: 'ci', BASE_URL: 'http://user:password@example.test' }, files), /must not contain credentials/)
    assert.throws(() => targetTestPlan('integration', [], { TEST_ENV: 'ci', BASE_URL: 'not a URL' }, files), /valid URL/)
})

test('remote integration runner sends credentials and test requests to its configured target', async t => {
    const server = createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost')
        if (url.searchParams.get('action') === 'login') {
            let body = ''
            request.on('data', chunk => { body += chunk })
            request.on('end', () => {
                if (body !== JSON.stringify({ email: 'ci@example.test', password: 'ci-password' })) {
                    response.writeHead(401).end()
                    return
                }
                response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'nf_jwt=fake; Path=/; HttpOnly' })
                response.end(JSON.stringify({ session: { authenticated: true } }))
            })
        } else if (url.searchParams.get('action') === 'sessionValidity') {
            response.writeHead(request.headers.cookie === 'nf_jwt=fake' ? 200 : 401, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ session: { valid: true } }))
        } else {
            response.writeHead(404).end()
        }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    const address = server.address()
    const child = spawn(process.execPath, [
        'scripts/run-target-tests.mjs', 'integration', 'test-aipac/Aipac-API/integration/login.spec.ts',
    ], {
        env: {
            ...process.env,
            TEST_ENV: 'ci',
            BASE_URL: `http://127.0.0.1:${address.port}`,
            TEST_EMAIL: 'ci@example.test',
            TEST_PASSWORD: 'ci-password',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    const code = await new Promise((resolve, reject) => {
        child.on('error', reject)
        child.on('exit', resolve)
    })
    assert.equal(code, 0, output)
    assert.match(output, /1 passing/)
    assert.doesNotMatch(output, /ci-password/)
})

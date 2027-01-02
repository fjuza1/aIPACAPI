import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { loadTestEnvironment, testMode } from '../test-aipac/support/test-environment.mjs'
import { targetTestPlan } from './run-target-tests.mjs'

function fixture(t) {
    const dir = mkdtempSync(join(tmpdir(), 'aipac-test-env-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const files = { localEnvFile: join(dir, '.env'), legacyEnvFile: join(dir, 'cypress.env.json') }
    return files
}

function reportDirectories(t) {
    const dir = mkdtempSync(join(tmpdir(), 'aipac-reports-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    return { MOCHA_JUNIT_DIR: join(dir, 'junit'), MOCHA_HTML_DIR: join(dir, 'html') }
}

test('Mocha writes JUnit and HTML reports for passing and failing tests', async t => {
    const dirs = reportDirectories(t)
    const dir = mkdtempSync(join(tmpdir(), 'aipac-mocha-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const file = join(dir, 'report.spec.cjs')
    writeFileSync(file, "describe('report suite', () => { it('passes', () => {}); it('fails <script>alert(1)</script>', () => { throw new Error('expected failure') }) })\n")
    const child = spawn(process.execPath, [
        './node_modules/mocha/bin/mocha.js', '--no-config', '--reporter', './scripts/mocha-reporter.cjs', file,
    ], { env: { ...process.env, ...dirs, MOCHA_REPORT_NAME: 'report-test' }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    const code = await new Promise((resolve, reject) => {
        child.on('error', reject)
        child.on('exit', resolve)
    })
    assert.equal(code, 1, output)
    assert.match(output, /1 passing/)
    assert.match(output, /1 failing/)
    const xml = readFileSync(join(dirs.MOCHA_JUNIT_DIR, 'report-test.xml'), 'utf8')
    assert.match(xml, /<testsuites>/)
    assert.match(xml, /tests="2" failures="1" errors="0"/)
    assert.match(xml, /<failure message="expected failure">expected failure/)
    const html = readFileSync(join(dirs.MOCHA_HTML_DIR, 'report-test', 'node-test-report.html'), 'utf8')
    assert.match(html, /Content-Security-Policy/)
    assert.match(html, /expected failure/)
    assert.match(html, /Failed: 1/)
    assert.match(html, /&#x3c;script&#x3e;alert\(1\)&#x3c;\/script&#x3e;/i)
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/)
})

test('Mocha reports a failed setup hook as a failed test case', async t => {
    const dirs = reportDirectories(t)
    const dir = mkdtempSync(join(tmpdir(), 'aipac-hook-report-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const file = join(dir, 'hook.spec.cjs')
    writeFileSync(file, "describe('report suite', () => { beforeEach(() => { throw new Error('setup failed') }); it('never runs', () => {}) })\n")
    const child = spawn(process.execPath, [
        './node_modules/mocha/bin/mocha.js', '--no-config', '--reporter', './scripts/mocha-reporter.cjs', file,
    ], { env: { ...process.env, ...dirs, MOCHA_REPORT_NAME: 'hook' }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    const code = await new Promise((resolve, reject) => {
        child.on('error', reject)
        child.on('exit', resolve)
    })
    assert.equal(code, 1, output)
    const xml = readFileSync(join(dirs.MOCHA_JUNIT_DIR, 'hook.xml'), 'utf8')
    assert.match(xml, /tests="1" failures="1" errors="0" skipped="0"/)
    assert.match(xml, /<failure message="setup failed">/)
    const html = readFileSync(join(dirs.MOCHA_HTML_DIR, 'hook', 'node-test-report.html'), 'utf8')
    assert.match(html, /Failed: 1/)
    assert.match(html, /setup failed/)
})

for (const hookType of ['beforeEach', 'beforeAll']) test(`Mocha writes complete JUnit XML when a root ${hookType} hook fails`, async t => {
    const dirs = reportDirectories(t)
    const dir = mkdtempSync(join(tmpdir(), 'aipac-root-hook-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const hook = join(dir, 'root-hook.cjs')
    const file = join(dir, 'root-hook.spec.cjs')
    writeFileSync(hook, `exports.mochaHooks = { ${hookType}() { throw new Error('root setup failed') } }\n`)
    writeFileSync(file, "describe('report suite', () => { it('never runs', () => {}) })\n")
    const child = spawn(process.execPath, [
        './node_modules/mocha/bin/mocha.js', '--no-config', '--require', hook,
        '--reporter', './scripts/mocha-reporter.cjs', file,
    ], { env: { ...process.env, ...dirs, MOCHA_REPORT_NAME: 'root-hook' }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    const code = await new Promise((resolve, reject) => {
        child.on('error', reject)
        child.on('exit', resolve)
    })
    assert.equal(code, 1, output)
    const xml = readFileSync(join(dirs.MOCHA_JUNIT_DIR, 'root-hook.xml'), 'utf8')
    assert.match(xml, /tests="1" failures="1" errors="0" skipped="0"/)
    assert.match(xml, /<failure message="root setup failed">/)
    assert.match(xml, /<\/testsuite>\s*<\/testsuites>\s*$/)
})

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

test('local .env supports USER_EMAIL and USER_PASSWORD without overriding canonical names', t => {
    const files = fixture(t)
    writeFileSync(files.localEnvFile, 'USER_EMAIL=local@example.test\nUSER_PASSWORD=local-password\n')
    const env = loadTestEnvironment({ TEST_EMAIL: 'process@example.test' }, files)
    assert.equal(env.TEST_EMAIL, 'local@example.test')
    assert.equal(env.TEST_PASSWORD, 'local-password')

    writeFileSync(files.localEnvFile, 'TEST_EMAIL=canonical@example.test\nTEST_PASSWORD=canonical-password\nUSER_EMAIL=other@example.test\nUSER_PASSWORD=other-password\n')
    const canonical = loadTestEnvironment({}, files)
    assert.equal(canonical.TEST_EMAIL, 'canonical@example.test')
    assert.equal(canonical.TEST_PASSWORD, 'canonical-password')
    const processOnly = loadTestEnvironment({ USER_EMAIL: 'process@example.test', USER_PASSWORD: 'process-password' }, fixture(t))
    assert.equal(processOnly.TEST_EMAIL, undefined)
    assert.equal(processOnly.TEST_PASSWORD, undefined)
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

test('runner starts a server only for the localhost:4000 base URL and forwards the chosen environment', t => {
    const files = fixture(t)
    const local = targetTestPlan('integration', [], {}, files)
    assert.equal(local.localServer, true)
    assert.equal(local.childEnv.BASE_URL, 'http://localhost:4000')
    const remote = targetTestPlan('integration', [], {
        TEST_ENV: 'ci', BASE_URL: 'https://remote.example.test', TEST_EMAIL: 'ci@example.test', TEST_PASSWORD: 'ci-password',
    }, files)
    assert.equal(remote.localServer, false)
    assert.equal(remote.childEnv.BASE_URL, 'https://remote.example.test')
    assert.equal(remote.childEnv.TEST_EMAIL, 'ci@example.test')
    assert.equal(remote.childEnv.TEST_PASSWORD, 'ci-password')
    assert.match(remote.testArgs[0], /mocha/)
    assert.throws(() => targetTestPlan('cypress', [], {}, files), /Expected integration/)
    for (const mode of [{}, { TEST_ENV: 'ci' }, { CIRCLECI: 'true' }]) {
        for (const baseUrl of ['http://localhost:4000', 'http://localhost:4000/']) {
            assert.equal(targetTestPlan('integration', [], { ...mode, BASE_URL: baseUrl }, files).localServer, true)
        }
        for (const baseUrl of ['http://localhost:4001', 'https://localhost:4000', 'http://127.0.0.1:4000', 'http://[::1]:4000', 'http://localhost:4000/path', 'http://localhost:4000/?x=1']) {
            assert.equal(targetTestPlan('integration', [], { ...mode, BASE_URL: baseUrl }, files).localServer, false)
        }
    }
    assert.throws(() => targetTestPlan('integration', [], { TEST_ENV: 'ci', BASE_URL: 'file:///tmp' }, files), /HTTP or HTTPS/)
    assert.throws(() => targetTestPlan('integration', [], { TEST_ENV: 'ci', BASE_URL: 'http://user:password@example.test' }, files), /must not contain credentials/)
    assert.throws(() => targetTestPlan('integration', [], { TEST_ENV: 'ci', BASE_URL: 'not a URL' }, files), /valid URL/)
})

test('integration runner logs in before the test and uses the configured target', async t => {
    const actions = []
    const userId = 'integration-user-id'
    const token = `header.${Buffer.from(JSON.stringify({ sub: userId })).toString('base64url')}.signature`
    const server = createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost')
        if (url.searchParams.get('action') === 'login') {
            actions.push('login')
            let body = ''
            request.on('data', chunk => { body += chunk })
            request.on('end', () => {
                if (body !== JSON.stringify({ email: 'ci@example.test', password: 'ci-password' })) {
                    response.writeHead(401).end()
                    return
                }
                response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `nf_jwt=${token}; Path=/; HttpOnly` })
                response.end(JSON.stringify({ session: { authenticated: true } }))
            })
        } else if (['sessionValidity', 'get_user'].includes(url.searchParams.get('action'))) {
            const action = url.searchParams.get('action')
            actions.push(action)
            response.writeHead(request.headers.cookie === `nf_jwt=${token}` ? 200 : 401, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify(action === 'sessionValidity' ? { session: { valid: true } } : { user: { sub: userId } }))
        } else {
            response.writeHead(404).end()
        }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    const address = server.address()
    const child = spawn('npm test', [], {
        shell: true,
        env: {
            ...process.env,
            ...reportDirectories(t),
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
    assert.match(output, /2 passing/)
    assert.doesNotMatch(output, /ci-password/)
    assert.equal(actions.filter(action => action === 'sessionValidity').length, 1)
    assert.equal(actions.filter(action => action === 'get_user').length, 1)
    assert.equal(actions.filter(action => action === 'login').length, 4)
    for (let index = 0; index < actions.length; index++) {
        if (actions[index] !== 'login') assert.equal(actions[index - 1], 'login')
    }
})

test('integration hook uses local .env credentials before each test', async t => {
    let logins = 0
    const userId = 'integration-user-id'
    const token = `header.${Buffer.from(JSON.stringify({ sub: userId })).toString('base64url')}.signature`
    const server = createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost')
        if (url.searchParams.get('action') === 'login') {
            let body = ''
            request.on('data', chunk => { body += chunk })
            request.on('end', () => {
                if (body !== JSON.stringify({ email: 'local@example.test', password: 'local-password' })) {
                    response.writeHead(401).end()
                    return
                }
                logins++
                response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `nf_jwt=${token}; Path=/; HttpOnly` })
                response.end(JSON.stringify({ session: { authenticated: true } }))
            })
        } else if (['sessionValidity', 'get_user'].includes(url.searchParams.get('action'))) {
            const action = url.searchParams.get('action')
            response.writeHead(request.headers.cookie === `nf_jwt=${token}` ? 200 : 401, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify(action === 'sessionValidity' ? { session: { valid: true } } : { user: { sub: userId } }))
        } else {
            response.writeHead(404).end()
        }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    const dir = mkdtempSync(join(tmpdir(), 'aipac-local-auth-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    for (const file of [
        'Aipac-API/integration/login.spec.ts',
        'Aipac-API/support/auth.ts',
        'Aipac-API/support/integration-hooks.ts',
        'support/environment.ts',
        'support/test-environment.mjs',
    ]) {
        const destination = join(dir, file)
        mkdirSync(dirname(destination), { recursive: true })
        copyFileSync(join('test-aipac', file), destination)
    }
    writeFileSync(join(dir, '.env'), `BASE_URL=http://127.0.0.1:${server.address().port}\nTEST_EMAIL=local@example.test\nTEST_PASSWORD=local-password\n`)
    const env = { ...process.env, TEST_ENV: 'local', TEST_EMAIL: 'wrong@example.test', TEST_PASSWORD: 'wrong-password' }
    delete env.CI
    delete env.CIRCLECI
    const child = spawn(process.execPath, [
        './node_modules/mocha/bin/mocha.js', '--no-config', '--node-option', 'import=tsx',
        '--require', join(dir, 'Aipac-API/support/integration-hooks.ts'),
        join(dir, 'Aipac-API/integration/login.spec.ts'),
    ], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    const code = await new Promise((resolve, reject) => {
        child.on('error', reject)
        child.on('exit', resolve)
    })
    assert.equal(code, 0, output)
    assert.match(output, /2 passing/)
    assert.equal(logins, 4)
    assert.doesNotMatch(output, /local-password/)
})

test('explicit account lifecycle runner deletes, registers, and logs in against its target', async t => {
    const actions = []
    const server = createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost')
        const action = url.searchParams.get('action')
        actions.push(action)
        if (action === 'login') {
            let body = ''
            request.on('data', chunk => { body += chunk })
            request.on('end', () => {
                if (body !== JSON.stringify({ email: 'fixture@example.test', password: 'fixture-password' })) {
                    response.writeHead(401).end()
                    return
                }
                response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'nf_jwt=fake; Path=/; HttpOnly' })
                response.end(JSON.stringify({ session: { authenticated: true } }))
            })
        } else if (action === 'user_details') {
            response.writeHead(200, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ user: { email: 'fixture@example.test' } }))
        } else if (action === 'deleteAccount' && url.searchParams.get('id') === 'fixture-id' && request.method === 'DELETE') {
            response.writeHead(200, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ deletedCount: 1 }))
        } else if (action === 'register' && !request.headers.cookie) {
            response.writeHead(201, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ user: { id: 'new-id', email: 'fixture@example.test' } }))
        } else {
            response.writeHead(400).end()
        }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    const child = spawn(process.execPath, ['scripts/run-target-tests.mjs', 'account-lifecycle'], {
        env: {
            ...process.env,
            ...reportDirectories(t),
            TEST_ENV: 'ci',
            BASE_URL: `http://127.0.0.1:${server.address().port}`,
            TEST_EMAIL: 'regular@example.test',
            TEST_FIXTURE_EMAIL: 'fixture@example.test',
            TEST_FIXTURE_PASSWORD: 'fixture-password',
            TEST_FIXTURE_USER_ID: 'fixture-id',
            TEST_ALLOW_FIXTURE_DELETION: 'true',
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
    assert.doesNotMatch(output, /fixture-password/)
    assert.deepEqual(actions, ['login', 'user_details', 'deleteAccount', 'register', 'login'])
})

test('registration runner succeeds on consecutive runs against a mock API', async t => {
    let exists = false
    const actions = []
    const token = `header.${Buffer.from(JSON.stringify({ sub: 'test-id' })).toString('base64url')}.signature`
    const server = createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost')
        const action = url.searchParams.get('action')
        actions.push(action)
        if (action === 'login') {
            if (!exists) return response.writeHead(400).end()
            response.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `nf_jwt=${token}; Path=/; HttpOnly` })
            response.end(JSON.stringify({ session: { authenticated: true } }))
        } else if (action === 'user_details') {
            response.writeHead(200, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ user: { email: 'ci@example.test' } }))
        } else if (action === 'deleteAccount' && url.searchParams.get('id') === 'test-id' && request.headers.cookie === `nf_jwt=${token}`) {
            exists = false
            response.writeHead(200, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ deletedCount: 1 }))
        } else if (action === 'register' && !exists && !request.headers.cookie) {
            let body = ''
            request.on('data', chunk => { body += chunk })
            request.on('end', () => {
                if (body !== JSON.stringify({ email: 'ci@example.test', password: 'ci-password' })) {
                    response.writeHead(400).end()
                    return
                }
                exists = true
                response.writeHead(201, { 'Content-Type': 'application/json' })
                response.end(JSON.stringify({ user: { id: 'test-id', email: 'ci@example.test' } }))
            })
        } else {
            response.writeHead(409).end()
        }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    for (let run = 0; run < 2; run++) {
        const child = spawn(process.execPath, ['scripts/run-target-tests.mjs', 'registration'], {
            env: {
                ...process.env,
                ...reportDirectories(t),
                TEST_ENV: 'ci',
                BASE_URL: `http://127.0.0.1:${server.address().port}`,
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
    }
    assert.deepEqual(actions, ['login', 'register', 'login', 'user_details', 'deleteAccount', 'register'])
})

import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import concurrently from 'concurrently'
import { loadTestEnvironment, testMode } from '../test-aipac/support/test-environment.mjs'

export function targetTestPlan(kind, args, env = process.env, files) {
    const settings = loadTestEnvironment(env, files)
    if (!URL.canParse(settings.BASE_URL)) throw new Error('BASE_URL must be a valid URL.')
    const url = new URL(settings.BASE_URL)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('BASE_URL must use HTTP or HTTPS.')
    if (url.username || url.password) throw new Error('BASE_URL must not contain credentials.')
    const localServer = testMode(env) === 'local' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    const testArgs = kind === 'integration'
        ? ['./node_modules/mocha/bin/mocha.js', '--no-config', '--node-option', 'import=tsx', '--timeout', '30000',
            ...(args.length ? args : ['test-aipac/Aipac-API/integration/**/*.spec.ts'])]
        : kind === 'cypress'
            ? ['./node_modules/cypress/dist/bin/cypress', 'run', '--project', 'test-aipac/e2e', ...args]
            : null
    if (!testArgs) throw new Error('Expected integration or cypress test runner.')
    const childEnv = { ...env, ...settings, CYPRESS_BASE_URL: settings.BASE_URL }
    if (settings.TEST_EMAIL) childEnv.CYPRESS_TEST_USER_EMAIL = settings.TEST_EMAIL
    if (settings.TEST_PASSWORD) childEnv.CYPRESS_TEST_USER_PASSWORD = settings.TEST_PASSWORD
    return { localServer, settings, testArgs, childEnv }
}

async function main() {
    const [kind, ...args] = process.argv.slice(2)
    const { localServer, settings, testArgs, childEnv } = targetTestPlan(kind, args)
    if (!localServer) {
        const child = spawn(process.execPath, testArgs, { stdio: 'inherit', env: childEnv })
        child.on('error', error => { console.error(error.message); process.exitCode = 1 })
        child.on('exit', (code, signal) => { process.exitCode = signal ? 1 : (code ?? 1) })
        return
    }
    const readinessUrl = kind === 'integration'
        ? new URL('/.netlify/functions/app', settings.BASE_URL).href
        : settings.BASE_URL
    const quote = value => process.platform === 'win32'
        ? `"${value.replace(/"/g, '\\"')}"`
        : `'${value.replace(/'/g, "'\\''")}'`
    const command = ['node', 'scripts/with-server-ready.mjs', readinessUrl, 'node', ...testArgs]
        .map(quote).join(' ')
    const { result } = concurrently([
        { command: 'npm run serve', name: 'server' },
        { command, name: 'tests' },
    ], { killOthersOn: ['failure', 'success'], successCondition: 'first', env: childEnv })
    await result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(error => {
        console.error(error.message ?? 'Test runner failed.')
        process.exitCode = 1
    })
}

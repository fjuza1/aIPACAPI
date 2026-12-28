import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import concurrently from 'concurrently'
import { loadTestEnvironment } from '../test-aipac/support/test-environment.mjs'

export function targetTestPlan(kind, args, env = process.env, files) {
    const settings = loadTestEnvironment(env, files)
    if (!URL.canParse(settings.BASE_URL)) throw new Error('BASE_URL must be a valid URL.')
    const url = new URL(settings.BASE_URL)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('BASE_URL must use HTTP or HTTPS.')
    if (url.username || url.password) throw new Error('BASE_URL must not contain credentials.')
    const localServer = url.href === 'http://localhost:4000/'
    if (kind !== 'integration' && kind !== 'account-lifecycle' && kind !== 'registration') {
        throw new Error('Expected integration, account-lifecycle, or registration test runner.')
    }
    const valueOptions = new Set([
        '--grep', '-g', '--fgrep', '-f', '--require', '-r', '--extension', '--exclude',
        '--file', '--reporter', '--reporter-option', '--reporter-options', '--timeout', '-t',
        '--slow', '-s', '--jobs', '-j', '--retries', '--ui', '-u', '--config', '--package',
        '--compilers', '--watch-files', '--watch-ignore', '--ignore', '--spec'
    ])
    let explicitSpecArgs = false
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index]
        if (arg === '--') {
            explicitSpecArgs = explicitSpecArgs || args.length > index + 1
            break
        }
        if (arg === '--spec' || arg.startsWith('--spec=')) explicitSpecArgs = true
        if (valueOptions.has(arg) && !arg.includes('=')) {
            index += 1
            continue
        }
        if (!arg.startsWith('-')) explicitSpecArgs = true
    }
    const defaultSpecArgs = [kind === 'integration' ? 'test-aipac/Aipac-API/integration/**/*.spec.ts' :
        kind === 'registration' ? 'test-aipac/Aipac-API/registration/**/*.spec.ts' : 'test-aipac/Aipac-API/lifecycle/**/*.spec.ts']
    const testArgs = ['./node_modules/mocha/bin/mocha.js', '--no-config', '--node-option', 'import=tsx',
        '--reporter', './scripts/mocha-reporter.cjs',
        ...(kind === 'integration' ? ['--require', './test-aipac/Aipac-API/support/integration-hooks.ts'] : []),
        '--timeout', '30000',
        ...(explicitSpecArgs ? args : [...args, ...defaultSpecArgs])]
    const childEnv = { ...env, ...settings, MOCHA_REPORT_NAME: kind }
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
    const readinessUrl = new URL('/.netlify/functions/app', settings.BASE_URL).href
    const quote = value => process.platform === 'win32'
        ? `"${value.replace(/"/g, '\\"')}"`
        : `'${value.replace(/'/g, "'\\''")}'`
    const command = ['node', 'scripts/with-server-ready.mjs', readinessUrl, 'node', ...testArgs]
        .map(quote).join(' ')
    const { result } = concurrently([
        { command: 'npm run serve', name: 'server' },
        { command, name: 'tests', env: childEnv },
    ], { killOthersOn: ['failure', 'success'], successCondition: 'first' })
    await result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(error => {
        console.error(error.message ?? 'Test runner failed.')
        process.exitCode = 1
    })
}

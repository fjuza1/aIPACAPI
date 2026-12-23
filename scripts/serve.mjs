import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { delimiter, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

// Netlify's edge runtime starts Deno with --no-config, so deno.json is ignored.
// On POSIX, put a shim first on PATH to add --unstable-no-legacy-abort to `deno run`.
const shimDir = fileURLToPath(new URL('./deno-shim', import.meta.url))

export function resolveNetlifyBin() {
    const packagePath = require.resolve('netlify-cli/package.json')
    const { bin } = require(packagePath)
    return resolve(dirname(packagePath), bin.netlify)
}

export function buildNetlifyArgs(env = process.env) {
    const offline = ['1', 'true'].includes(env.NETLIFY_OFFLINE?.toLowerCase() ?? '')
    return [
        'dev',
        ...(offline ? ['--offline'] : []),
        '--internal-disable-edge-functions',
        '--geo=mock',
        '--command',
        'vite',
        '--target-port',
        '5173',
    ]
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const env = { ...process.env }
    if (process.platform !== 'win32') env.PATH = `${resolve(shimDir)}${delimiter}${env.PATH ?? ''}`

    const child = spawn(process.execPath, [resolveNetlifyBin(), ...buildNetlifyArgs(env)], {
        stdio: 'inherit',
        env,
    })
    child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s))
}

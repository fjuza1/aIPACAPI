import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const localEnvFile = new URL('../.env', import.meta.url)
const legacyEnvFile = new URL('../cypress.env.json', import.meta.url)
const keys = ['BASE_URL', 'TEST_EMAIL', 'TEST_PASSWORD',
    'TEST_FIXTURE_EMAIL', 'TEST_FIXTURE_PASSWORD', 'TEST_FIXTURE_USER_ID', 'TEST_ALLOW_FIXTURE_DELETION']

export function testMode(env = process.env) {
    if (env.TEST_ENV && env.TEST_ENV !== 'local' && env.TEST_ENV !== 'ci') {
        throw new Error('TEST_ENV must be local or ci.')
    }
    if (/^(true|1)$/i.test(env.CI ?? '') || /^(true|1)$/i.test(env.CIRCLECI ?? '')) return 'ci'
    return env.TEST_ENV || 'local'
}

function aliases(env, localFile = false) {
    const first = (...values) => values.find(value => value !== undefined && value !== null && value !== '')
    return {
        BASE_URL: first(env.BASE_URL, env.CYPRESS_BASE_URL, env.baseUrl, env.CYPRESS_baseUrl),
        TEST_EMAIL: first(env.TEST_EMAIL, env.CYPRESS_TEST_EMAIL, env.TEST_USER_EMAIL, env.CYPRESS_TEST_USER_EMAIL, localFile ? env.USER_EMAIL : undefined),
        TEST_PASSWORD: first(env.TEST_PASSWORD, env.CYPRESS_TEST_PASSWORD, env.TEST_USER_PASSWORD, env.CYPRESS_TEST_USER_PASSWORD, localFile ? env.USER_PASSWORD : undefined),
        TEST_FIXTURE_EMAIL: env.TEST_FIXTURE_EMAIL,
        TEST_FIXTURE_PASSWORD: env.TEST_FIXTURE_PASSWORD,
        TEST_FIXTURE_USER_ID: env.TEST_FIXTURE_USER_ID,
        TEST_ALLOW_FIXTURE_DELETION: env.TEST_ALLOW_FIXTURE_DELETION,
    }
}

function defined(env) {
    return Object.fromEntries(keys.filter(key => env[key] !== undefined && env[key] !== '').map(key => [key, env[key]]))
}

/** @returns {{ BASE_URL: string, TEST_EMAIL?: string, TEST_PASSWORD?: string, TEST_FIXTURE_EMAIL?: string, TEST_FIXTURE_PASSWORD?: string, TEST_FIXTURE_USER_ID?: string, TEST_ALLOW_FIXTURE_DELETION?: string }} */
export function loadTestEnvironment(env = process.env, files = { localEnvFile, legacyEnvFile }) {
    const mode = testMode(env)
    let local = {}
    let dotenv = {}
    if (mode === 'local') {
        if (existsSync(files.legacyEnvFile)) {
            const value = JSON.parse(readFileSync(files.legacyEnvFile, 'utf8'))
            if (typeof value !== 'object' || value === null || Array.isArray(value)) {
                throw new Error('Expected a JSON object in the legacy test environment file.')
            }
            local = defined(aliases(value))
        }
        if (existsSync(files.localEnvFile)) {
            dotenv = defined(aliases(parseEnv(readFileSync(files.localEnvFile, 'utf8')), true))
        }
    }
    const resolved = mode === 'local'
        ? { ...local, ...defined(aliases(env)), ...dotenv }
        : defined(aliases(env))
    return { ...resolved, BASE_URL: resolved.BASE_URL || 'http://localhost:4000' }
}

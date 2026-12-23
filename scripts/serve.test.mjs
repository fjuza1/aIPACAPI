import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { accessSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { buildNetlifyArgs, resolveNetlifyBin } from './serve.mjs'

test('resolves the executable declared by the installed Netlify CLI', () => {
    const require = createRequire(import.meta.url)
    const packagePath = require.resolve('netlify-cli/package.json')
    const { bin } = require(packagePath)
    const executable = resolveNetlifyBin()
    assert.equal(executable, resolve(dirname(packagePath), bin.netlify))
    accessSync(executable)
})

test('starts Netlify Dev for serverless functions by default', () => {
    assert.deepEqual(buildNetlifyArgs({}), [
        'dev',
        '--internal-disable-edge-functions',
        '--geo=mock',
    ])
})

test('runs offline only when explicitly requested', () => {
    assert.deepEqual(buildNetlifyArgs({ NETLIFY_OFFLINE: '1' }), [
        'dev',
        '--offline',
        '--internal-disable-edge-functions',
        '--geo=mock',
    ])
    assert.deepEqual(buildNetlifyArgs({ NETLIFY_OFFLINE: 'TRUE' }), [
        'dev',
        '--offline',
        '--internal-disable-edge-functions',
        '--geo=mock',
    ])
})

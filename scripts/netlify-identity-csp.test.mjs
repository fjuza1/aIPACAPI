import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { netlifyIdentityCsp } from './netlify-identity-csp.mjs'

const require = createRequire(import.meta.url)
const widgetPath = require.resolve('netlify-identity-widget')
const widgetCode = readFileSync(widgetPath, 'utf8')

test('replaces the installed widget global lookup without enabling string evaluation', () => {
    const plugin = netlifyIdentityCsp()
    const result = plugin.transform(widgetCode, widgetPath)
    assert.ok(result)
    assert.ok(!result.code.includes('new Function("return this")()'))
    assert.equal(
        result.code,
        widgetCode.replace('new Function("return this")()', 'globalThis')
    )

    const lookup = plugin.transform(
        'globalThis.result = new Function("return this")()',
        widgetPath
    )
    const context = {}
    runInNewContext(lookup.code, context, {
        contextCodeGeneration: { strings: false, wasm: false },
    })
    assert.equal(context.result.result, context.result)
})

test('supports Windows and POSIX dependency paths and both widget bundles', () => {
    const plugin = netlifyIdentityCsp()
    for (const path of [
        'C:\\app\\node_modules\\netlify-identity-widget\\build\\netlify-identity.js',
        '/app/node_modules/netlify-identity-widget/build/netlify-identity-widget.js',
    ]) {
        assert.equal(
            plugin.transform('new Function("return this")()', path).code,
            'globalThis'
        )
    }
    assert.equal(plugin.transform(widgetCode, '/app/src/example.js'), null)
})

test('fails explicitly when a dependency update changes the expected helper', () => {
    const plugin = netlifyIdentityCsp()
    for (const code of ['', 'new Function("return this")();new Function("return this")()']) {
        assert.throws(
            () => plugin.transform(code, widgetPath),
            /global lookup changed/
        )
    }
})

test('deployment CSP covers same-origin APIs and the required Netlify frame origins', () => {
    const config = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8')
    const match = config.match(/^\s*Content-Security-Policy = "([^"]+)"/m)
    assert.ok(match, 'Netlify must send a CSP header')
    const directives = new Map(
        match[1].split(';').map(directive => {
            const [name, ...sources] = directive.trim().split(/\s+/)
            return [name, sources]
        })
    )
    const connections = directives.get('connect-src')
    assert.ok(connections.includes("'self'"))
    assert.ok(!connections.some(source => source.startsWith('/')))
    assert.deepEqual(directives.get('frame-src'), [
        'https://identity.netlify.com',
        'https://app.netlify.com',
    ])
    assert.deepEqual(directives.get('script-src'), ["'self'"])
    assert.deepEqual(directives.get('frame-ancestors'), ["'none'"])
})

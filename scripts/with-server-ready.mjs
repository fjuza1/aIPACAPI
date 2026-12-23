import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const [, , url, ...command] = process.argv

const timeoutMs = 120000
const pollIntervalMs = 1000

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const isReady = async targetUrl => {
    try {
        const response = await fetch(targetUrl, { method: 'GET' })
        return response.ok || response.status < 500
    } catch {
        return false
    }
}

const waitForServer = async targetUrl => {
    const startedAt = Date.now()

    while (Date.now() - startedAt < timeoutMs) {
        if (await isReady(targetUrl)) return
        await sleep(pollIntervalMs)
    }

    throw new Error(`Timed out waiting for ${targetUrl} to become ready.`)
}

const run = async () => {
    await waitForServer(url)

    const child = spawn(command[0], command.slice(1), {
        stdio: 'inherit',
    })

    child.on('exit', code => {
        process.exit(code ?? 0)
    })

    child.on('error', err => {
        console.error(err)
        process.exit(1)
    })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (!url || command.length === 0) {
        console.error('Usage: node scripts/with-server-ready.mjs <url> <command> [args...]')
        process.exit(1)
    }
    run().catch(err => {
        console.error(err)
        process.exit(1)
    })
}

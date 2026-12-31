import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { nextBody, readKeywords, updateOpenPullRequests, updatePullRequest } from './update-pr-bump.mjs'

const instructions = await readFile('.github/copilot-instructions.md', 'utf8')
const keywords = readKeywords(instructions)
const api = [{ filename: 'api/app.mjs' }]
const base = { body: 'Fix a regression.', title: 'Update API', base: 'main', files: api, keywords }

test('routes same-repository PRs independently of the default-branch workflow', async () => {
  const workflow = await readFile('.github/workflows/pr-bump.yml', 'utf8')
  assert.match(workflow, /push:\s+branches: \[main\]/)
  assert.match(workflow, /pull_request:\s+types: \[opened, reopened, edited, synchronize\]\s+branches: \[main\]/)
  assert.match(workflow, /pull_request_target:\s+types: \[opened, reopened, edited, synchronize\]\s+branches: \[main\]/)
  assert.match(workflow, /ref: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.sha \}\}/)
  const condition = workflow.match(/    if: >-\s+([\s\S]*?)\s+    runs-on:/)?.[1]
  assert.ok(condition)
  const shouldRun = new Function('github', `return Boolean(${condition})`)
  const context = (event, head, author = 'developer') => ({
    event_name: event,
    repository: 'owner/repo',
    event: { pull_request: { head: { repo: { full_name: head } }, user: { login: author } } },
  })
  assert.equal(shouldRun({ event_name: 'push', event: {} }), true)
  assert.equal(shouldRun(context('pull_request', 'owner/repo')), true)
  assert.equal(shouldRun(context('pull_request_target', 'owner/repo')), false)
  assert.equal(shouldRun(context('pull_request', 'fork/repo')), false)
  assert.equal(shouldRun(context('pull_request_target', 'fork/repo')), true)
  assert.equal(shouldRun(context('pull_request', 'owner/repo', 'dependabot[bot]')), false)
  assert.equal(shouldRun(context('pull_request_target', 'owner/repo', 'dependabot[bot]')), true)
})

test('uses the highest matching keyword for API changes', () => {
  assert.match(nextBody({ ...base, body: 'Added a feature and renamed a public API.' }), /bump:major$/)
  assert.match(nextBody({ ...base, body: 'Added a feature and fixed a regression.' }), /bump:minor$/)
  assert.match(nextBody(base), /bump:patch$/)
  assert.match(nextBody({ ...base, body: 'Renaming a public API.' }), /bump:major$/)
})

test('uses none only when neither old nor new paths are under api', () => {
  assert.match(nextBody({ ...base, files: [{ filename: 'docs/readme.md' }] }), /bump:none$/)
  assert.match(nextBody({ ...base, files: [{ filename: 'api/services/session.test.mjs' }] }), /bump:none$/)
  assert.match(nextBody({ ...base, files: [{ filename: 'api/tests/identity.mjs' }] }), /bump:none$/)
  assert.match(nextBody({ ...base, files: [{ filename: 'api/test_identity.mjs' }] }), /bump:none$/)
  assert.match(nextBody({ ...base, files: [{ filename: 'api/identity.cy.ts' }] }), /bump:none$/)
  assert.match(nextBody({ ...base, files: [{ filename: 'api/new.mjs', previous_filename: 'api/app.mjs' }] }), /bump:patch$/)
  assert.match(nextBody({ ...base, files: [{ filename: 'api/tests/app.mjs', previous_filename: 'api/app.mjs' }] }), /bump:patch$/)
})

test('does not classify test-only sections or clauses as API changes', () => {
  const body = [
    '**API Integration:**',
    '- Fix a regression in the API.',
    '**Testing Improvements:**',
    '- Added tests and removed obsolete test fixtures.',
    '### Test fixtures',
    '- Add a feature to the test harness.',
    '**Documentation:**',
    '- Update the guide.',
  ].join('\n')
  assert.match(nextBody({ ...base, title: 'Update API', body }), /bump:patch$/)
  assert.match(nextBody({ ...base, title: 'Update API', body: 'Fix API regression and add tests.' }), /bump:patch$/)
  assert.match(nextBody({ ...base, title: 'Update API', body: 'Add an API endpoint and tests.' }), /bump:minor$/)
})

test('generates a bump for API changes together with tests and for cross-boundary renames', () => {
  const mixed = {
    ...base,
    title: 'Add user identity',
    body: 'Added a new identity endpoint and tests.',
    files: [...api, { filename: 'test-aipac/identity.spec.ts' }],
  }
  assert.match(nextBody(mixed), /bump:minor$/)
  assert.match(nextBody({ ...mixed, body: `${mixed.body}\n\n<!-- aipac-auto-bump -->\nbump:patch` }), /bump:minor$/)
  assert.equal(nextBody({ ...mixed, body: `${mixed.body}\n\nbump:patch` }), `${mixed.body}\n\nbump:patch`)
  for (const file of [
    { filename: 'old/app.mjs', previous_filename: 'api/app.mjs' },
    { filename: 'api/app.mjs', previous_filename: 'old/app.mjs' },
  ]) {
    assert.match(nextBody({ ...base, files: [file] }), /bump:patch$/)
  }
})

test('preserves manual tags, updates generated tags, and removes generated tags outside main', () => {
  const generated = nextBody(base)
  assert.equal(nextBody({ ...base, body: generated }), generated)
  assert.match(nextBody({ ...base, body: generated.replace('Fix a regression.', 'Add a feature.') }), /bump:minor$/)
  assert.equal(nextBody({ ...base, body: 'Summary\n\nbump:major' }), 'Summary\n\nbump:major')
  assert.equal(nextBody({ ...base, body: `${generated}\n\nbump:major` }), 'Fix a regression.\n\nbump:major')
  assert.equal(nextBody({ ...base, base: 'prod', body: generated }), 'Fix a regression.')
})

test('warns and defaults to patch when no API keyword matches', t => {
  const warning = t.mock.method(console, 'warn', () => {})
  assert.match(nextBody({ ...base, title: 'Update API', body: 'Adjust behavior.' }), /bump:patch$/)
  assert.match(nextBody({ ...base, title: 'Update API', body: '' }), /bump:patch$/)
  assert.match(warning.mock.calls[0].arguments[0], /No bump keyword matched/)
  assert.equal(warning.mock.callCount(), 2)
})

test('rejects conflicting manual tags and missing keyword definitions', () => {
  assert.throws(() => nextBody({ ...base, body: 'bump:major\nbump:patch' }), /Multiple manual bump tags/)
  assert.throws(() => readKeywords(''), /Missing example keywords/)
})

test('updates the live PR description using the paginated file list', async () => {
  const pr = {
    state: 'open', title: 'Add feature', body: 'New endpoint.', changed_files: 101,
    base: { ref: 'main' }, head: { sha: 'abc' },
  }
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    const data = options.method === 'PATCH' ? {} : url.endsWith('&page=1')
      ? Array.from({ length: 100 }, (_, index) => ({ filename: `test-aipac/${index}.spec.ts` }))
      : url.includes('/files?') ? api : pr
    return { ok: true, json: async () => data }
  }
  await updatePullRequest({
    apiUrl: 'https://api.github.example', repository: 'owner/repo', number: 12,
    token: 'test-token', instructions, fetchImpl,
  })
  const patch = calls.find(call => call.options.method === 'PATCH')
  assert.match(JSON.parse(patch.options.body).body, /bump:minor$/)
  assert.equal(calls.filter(call => call.url.includes('/files?')).length, 2)
})

test('updates existing open PRs across pages after a push to main', async () => {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    let data
    if (url.includes('?state=open')) {
      data = url.endsWith('page=1')
        ? Array.from({ length: 100 }, (_, index) => ({ number: index + 1 }))
        : [{ number: 101 }]
    } else if (options.method === 'PATCH') {
      data = {}
    } else if (url.includes('/files?')) {
      data = api
    } else {
      data = {
        state: 'open', title: 'Add feature', body: url.endsWith('/101') ? 'New endpoint.' : 'bump:patch',
        changed_files: 1, base: { ref: 'main' }, head: { sha: 'abc' },
      }
    }
    return { ok: true, json: async () => data }
  }
  await updateOpenPullRequests({
    apiUrl: 'https://api.github.example', repository: 'owner/repo', token: 'test-token', instructions, fetchImpl,
  })
  assert.equal(calls.filter(call => call.url.includes('?state=open')).length, 2)
  const patch = calls.find(call => call.options.method === 'PATCH')
  assert.match(patch.url, /\/pulls\/101$/)
  assert.match(JSON.parse(patch.options.body).body, /bump:minor$/)
})

test('continues the open-PR sweep and reports individual failures', async t => {
  const logged = t.mock.method(console, 'error', () => {})
  const seen = []
  const fetchImpl = async url => {
    seen.push(url)
    if (url.includes('?state=open')) return { ok: true, json: async () => [{ number: 1 }, { number: 2 }] }
    if (url.endsWith('/1')) return { ok: false, status: 403 }
    return { ok: true, json: async () => ({
      state: 'open', title: 'Fix bug', body: 'bump:patch', base: { ref: 'main' }, head: { sha: 'abc' },
    }) }
  }
  await assert.rejects(updateOpenPullRequests({
    apiUrl: 'https://api.github.example', repository: 'owner/repo', token: 'test-token', instructions, fetchImpl,
  }), /Failed to update 1 open PR/)
  assert.ok(seen.some(url => url.endsWith('/2')))
  assert.match(logged.mock.calls[0].arguments[0], /PR #1: GitHub API request failed: 403/)
})

test('does not add a bump tag to PRs targeting prod', async () => {
  const methods = []
  await updatePullRequest({
    apiUrl: 'https://api.github.example', repository: 'owner/repo', number: 12,
    token: 'test-token', instructions,
    fetchImpl: async (url, options) => {
      methods.push(options.method)
      return { ok: true, json: async () => ({
        state: 'open', title: 'Add feature', body: 'New endpoint.',
        base: { ref: 'prod' }, head: { sha: 'abc' },
      }) }
    },
  })
  assert.deepEqual(methods, [undefined])
})

test('surfaces GitHub API failures without updating the PR', async () => {
  await assert.rejects(updatePullRequest({
    apiUrl: 'https://api.github.example', repository: 'owner/repo', number: 12,
    token: 'test-token', instructions,
    fetchImpl: async () => ({ ok: false, status: 403 }),
  }), /GitHub API request failed: 403/)
})

test('refuses to overwrite a PR that keeps changing', async () => {
  let version = 0
  const fetchImpl = async url => ({
    ok: true,
    json: async () => url.includes('/files?') ? api : {
      state: 'open', title: 'Fix bug', body: `Fix bug ${version++}`, changed_files: 1,
      base: { ref: 'main' }, head: { sha: 'abc' },
    },
  })
  await assert.rejects(updatePullRequest({
    apiUrl: 'https://api.github.example', repository: 'owner/repo', number: 12,
    token: 'test-token', instructions, fetchImpl,
  }), /PR changed during bump classification/)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { nextBody, readKeywords, updatePullRequest } from './update-pr-bump.mjs'

const instructions = await readFile('.github/copilot-instructions.md', 'utf8')
const keywords = readKeywords(instructions)
const api = [{ filename: 'api/app.mjs' }]
const base = { body: 'Fix a regression.', title: 'Update API', base: 'main', files: api, keywords }

test('uses the highest matching keyword for API changes', () => {
  assert.match(nextBody({ ...base, body: 'Added a feature and renamed a public API.' }), /bump:major$/)
  assert.match(nextBody({ ...base, body: 'Added a feature and fixed a regression.' }), /bump:minor$/)
  assert.match(nextBody(base), /bump:patch$/)
  assert.match(nextBody({ ...base, body: 'Renaming a public API.' }), /bump:major$/)
})

test('uses none only when neither old nor new paths are under api', () => {
  assert.match(nextBody({ ...base, files: [{ filename: 'docs/readme.md' }] }), /bump:none$/)
  assert.match(nextBody({ ...base, files: [{ filename: 'api/new.mjs', previous_filename: 'api/app.mjs' }] }), /bump:patch$/)
})

test('requires a manual tag for mixed API and non-API changes', () => {
  const mixed = { ...base, body: 'Fix an API bug and remove obsolete documentation.', files: [...api, { filename: 'docs/readme.md' }] }
  assert.throws(() => nextBody(mixed), /Mixed API and non-API changes require a manual bump tag/)
  assert.equal(nextBody({ ...mixed, body: `${mixed.body}\n\n<!-- aipac-auto-bump -->\nbump:major` }), mixed.body)
  assert.equal(nextBody({ ...mixed, body: `${mixed.body}\n\nbump:patch` }), `${mixed.body}\n\nbump:patch`)
  for (const file of [
    { filename: 'old/app.mjs', previous_filename: 'api/app.mjs' },
    { filename: 'api/app.mjs', previous_filename: 'old/app.mjs' },
  ]) {
    assert.throws(() => nextBody({ ...base, files: [file] }), /Mixed API and non-API changes require a manual bump tag/)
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

test('fails rather than inventing a classification when there is no matching keyword', () => {
  assert.throws(() => nextBody({ ...base, title: 'Update API', body: 'Adjust behavior.' }), /No bump keyword/)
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
      ? Array.from({ length: 100 }, (_, index) => ({ filename: `api/${index}.mjs` }))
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

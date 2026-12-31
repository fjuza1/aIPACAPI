import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const marker = '<!-- aipac-auto-bump -->'
const managedTag = /(?:\r?\n){0,2}<!-- aipac-auto-bump -->\r?\nbump:(?:major|minor|patch|none)[ \t]*(?=\r?\n|$)/gi
const tag = /^[ \t]*bump:(major|minor|patch|none)[ \t]*$/gim
const levels = ['major', 'minor', 'patch']

export function stripFencedCode(markdown) {
  const lines = markdown.split(/\r?\n/)
  const visible = []
  let fence = null

  for (const line of lines) {
    if (fence) {
      if (new RegExp(`^ {0,3}${fence.char === '`' ? '`' : '~'}{${fence.length},}[\\t ]*$`).test(line)) fence = null
      continue
    }

    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (opening) {
      fence = { char: opening[1][0], length: opening[1].length }
      continue
    }
    visible.push(line)
  }

  return visible.join('\n')
}

export function readKeywords(instructions) {
  const keywords = {}
  for (const level of levels) {
    const line = instructions.split(/\r?\n/).find(value => value.includes(`\`bump:${level}\``))
    const match = line?.match(/Example keywords:\s*(.+)\.\s*$/)
    if (!match) throw new Error(`Missing example keywords for bump:${level}`)
    keywords[level] = match[1].split(',').map(value => value.trim()).filter(Boolean)
    if (!keywords[level].length) throw new Error(`Empty keyword list for bump:${level}`)
  }
  return keywords
}

function matchesKeyword(text, keyword) {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const stem = keyword.endsWith('e') ? keyword.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : escaped
  return new RegExp(`\\b(?:${escaped}(?:s|es|d|ed|ing)?|${stem}ing)\\b`, 'i').test(text)
}

function apiCodePath(path) {
  return typeof path === 'string' && path.startsWith('api/') &&
    !/(?:^|\/)(?:__tests__|tests?)(?:\/|$)/i.test(path) &&
    !/\.(?:test|spec|cy)\.[^/]+$/i.test(path) &&
    !/(?:^|\/)(?:test_[^/]+|[^/]+_test)\.[^/]+$/i.test(path)
}

function withoutTestChanges(markdown) {
  const testWords = /\b(?:tests?|testing|specs?)\b/i
  let testSectionDepth = 0
  const lines = []
  for (const line of stripFencedCode(markdown).split('\n')) {
    const heading = /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line) ??
      /^\s{0,3}\*\*(.+?)\*\*:?\s*$/.exec(line)
    if (heading) {
      const depth = heading[2] ? heading[1].length : 2
      const text = heading[2] ?? heading[1]
      if (testSectionDepth && depth <= testSectionDepth) testSectionDepth = 0
      if (testWords.test(text) && !testSectionDepth) testSectionDepth = depth
    }
    if (!testSectionDepth) {
      lines.push(line.split(/\s+(?:and|&)\s+/i)
        .filter(part => !testWords.test(part)).join(' '))
    }
  }
  return lines.join('\n')
}

export function nextBody({ body, title, base, files, keywords }) {
  const original = body ?? ''
  const withoutManaged = original.replace(managedTag, '').trimEnd()
  const manualTags = [...stripFencedCode(withoutManaged).matchAll(tag)]
  if (base !== 'main') return withoutManaged === original.trimEnd() ? original : withoutManaged
  if (manualTags.length > 1) throw new Error('Multiple manual bump tags found in the PR description')
  if (manualTags.length === 1) return withoutManaged === original.trimEnd() ? original : withoutManaged

  const apiChanged = files.some(file =>
    apiCodePath(file.filename) || apiCodePath(file.previous_filename)
  )
  let bump = 'none'
  if (apiChanged) {
    const text = withoutTestChanges(`${title}\n${withoutManaged}`)
    bump = levels.find(level => keywords[level].some(keyword => matchesKeyword(text, keyword)))
    if (!bump) {
      console.warn('::warning::No bump keyword matched an API change; defaulting to patch. Review the tag before merging.')
      bump = 'patch'
    }
  }
  return `${withoutManaged ? `${withoutManaged}\n\n` : ''}${marker}\nbump:${bump}`
}

function pullsUrl(apiUrl, repository) {
  const [owner, repo, extra] = repository.split('/')
  if (!owner || !repo || extra) throw new Error('Invalid repository')
  return `${apiUrl.replace(/\/$/, '')}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`
}

async function requestGitHub(url, token, fetchImpl, options = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
  const response = await fetchImpl(url, { ...options, headers: { ...headers, ...options.headers } })
  if (!response.ok) throw new Error(`GitHub API request failed: ${response.status}`)
  return response.json()
}

export async function updatePullRequest({ apiUrl, repository, number, token, instructions, fetchImpl = fetch }) {
  if (!Number.isInteger(number) || number < 1) throw new Error('Invalid pull request number')
  const baseUrl = `${pullsUrl(apiUrl, repository)}/${number}`
  const request = (url, options) => requestGitHub(url, token, fetchImpl, options)
  const keywords = readKeywords(instructions)
  for (let attempt = 0; attempt < 3; attempt++) {
    const pr = await request(baseUrl)
    if (pr.state !== 'open') return
    let files = []
    if (pr.base.ref === 'main' && !stripFencedCode((pr.body ?? '').replace(managedTag, '')).match(tag)) {
      if (pr.changed_files >= 3000) throw new Error('PR file list may be truncated; add the bump tag manually')
      for (let page = 1; page <= 30; page++) {
        const batch = await request(`${baseUrl}/files?per_page=100&page=${page}`)
        if (!Array.isArray(batch)) throw new Error('Invalid GitHub PR file list')
        files = files.concat(batch)
        if (batch.length < 100) break
        if (page === 30) throw new Error('PR file list may be truncated; add the bump tag manually')
      }
    }
    const body = nextBody({ body: pr.body, title: pr.title, base: pr.base.ref, files, keywords })
    if (body === (pr.body ?? '')) return
    const latest = await request(baseUrl)
    if (latest.body !== pr.body || latest.title !== pr.title || latest.head.sha !== pr.head.sha ||
      latest.base.ref !== pr.base.ref || latest.state !== pr.state) continue
    await request(baseUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    })
    console.log('Updated PR bump tag. Review the keyword-based classification before merging.')
    return
  }
  throw new Error('PR changed during bump classification; rerun the workflow')
}

export async function updateOpenPullRequests({ apiUrl, repository, token, instructions, fetchImpl = fetch }) {
  const baseUrl = pullsUrl(apiUrl, repository)
  let failures = 0
  for (let page = 1; ; page++) {
    const prs = await requestGitHub(`${baseUrl}?state=open&base=main&per_page=100&page=${page}`, token, fetchImpl)
    if (!Array.isArray(prs)) throw new Error('Invalid GitHub PR list')
    for (const pr of prs) {
      try {
        await updatePullRequest({ apiUrl, repository, number: pr.number, token, instructions, fetchImpl })
      } catch (error) {
        failures++
        console.error(`Failed to update PR #${pr.number}: ${error.message}`)
      }
    }
    if (prs.length < 100) break
  }
  if (failures) throw new Error(`Failed to update ${failures} open PR(s)`)
}

async function main() {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_PATH, GITHUB_API_URL, GITHUB_EVENT_NAME } = process.env
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !GITHUB_EVENT_PATH || !GITHUB_API_URL || !GITHUB_EVENT_NAME) {
    throw new Error('Missing GitHub Actions environment variables')
  }
  const event = JSON.parse(await readFile(GITHUB_EVENT_PATH, 'utf8'))
  const instructions = await readFile('.github/copilot-instructions.md', 'utf8')
  const options = {
    apiUrl: GITHUB_API_URL,
    repository: GITHUB_REPOSITORY,
    token: GITHUB_TOKEN,
    instructions,
  }
  if (GITHUB_EVENT_NAME === 'push') {
    await updateOpenPullRequests(options)
  } else {
    await updatePullRequest({ ...options, number: event.pull_request?.number })
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    console.error(`Failed to update PR bump: ${error.message}`)
    process.exitCode = 1
  })
}

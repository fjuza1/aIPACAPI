import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const repository = 'fjuza1/aIPACAPI'
const githubApi = 'https://api.github.com'
const circleApi = 'https://circleci.com/api/v2'
const severityRank = { critical: 0, high: 1, medium: 2, low: 3 }

function decodeXml(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function attribute(attributes, name) {
  const match = attributes.match(new RegExp(`\\b${name}="([^"]*)"`))
  return match ? decodeXml(match[1]) : ''
}

export function summarizeJunitReports(reports) {
  const groups = new Map()
  const failures = []
  let total = 0

  for (const xml of reports) {
    const testCases = [
      ...xml.matchAll(/<testcase\b([^>]*)>([\s\S]*?)<\/testcase\s*>|<testcase\b([^>]*)\/>/g),
    ]
    for (const match of testCases) {
      const attributes = match[1] ?? match[3] ?? ''
      const content = match[2] ?? ''
      const name = attribute(attributes, 'name') || 'Unnamed test'
      const tags = [...new Set(`${name} ${attribute(attributes, 'classname')}`.match(/@[\w-]+/g) ?? [])]
      const groupNames = tags.length ? tags : ['untagged']
      const failed = /<(?:failure|error)\b/.test(content)
      const skipped = /<skipped\b/.test(content)
      total += 1

      for (const groupName of groupNames) {
        const group = groups.get(groupName) ?? { passed: 0, total: 0 }
        group.total += 1
        if (!failed && !skipped) group.passed += 1
        groups.set(groupName, group)
      }
      if (failed) failures.push({ name, tags })
    }
  }

  if (total === 0) throw new Error('No test cases were found in the JUnit report artifacts.')
  return { groups, failures }
}

export function sortAlerts(alerts) {
  return [...alerts].sort((left, right) => {
    const a = severityRank[left.security_vulnerability?.severity] ?? 4
    const b = severityRank[right.security_vulnerability?.severity] ?? 4
    return a - b || (left.security_advisory?.summary ?? '').localeCompare(right.security_advisory?.summary ?? '')
  })
}

export function buildReleaseBody({ testSummary, codeChanges, alerts }) {
  const testGroups = [...testSummary.groups]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([tag, group]) => `${tag}: ${group.passed}/${group.total} passed`)
  const failingTests = testSummary.failures.length
    ? testSummary.failures.map(({ name, tags }) => `- ${name}${tags.length ? ` (${tags.join(', ')})` : ' (untagged)'}`)
    : ['- None']
  const code = codeChanges.trim() || 'No non-test code changes.'
  const security = sortAlerts(alerts).map(alert => {
    const title = alert.security_advisory?.summary ?? 'Untitled vulnerability'
    const description = alert.security_advisory?.description ?? 'No description provided.'
    const severity = alert.security_vulnerability?.severity ?? 'unknown'
    return `- **${title}** (${severity}): ${description}`
  })

  return [
    '## TESTS',
    ...testGroups,
    '',
    'Failing tests',
    ...failingTests,
    '',
    '## Code',
    code,
    '',
    '## Security',
    ...(security.length ? security : ['No Dependabot alerts.']),
  ].join('\n')
}

async function githubRequest(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'aIPACAPI-release-automation',
      ...options.headers,
    },
  })
  return response
}

async function getDependabotAlerts(token) {
  const alerts = []
  let url = `${githubApi}/repos/${repository}/dependabot/alerts?state=open&per_page=100`
  while (url) {
    const response = await githubRequest(url, token)
    if (!response.ok) {
      const error = new Error(`GitHub Dependabot API returned ${response.status}.`)
      error.status = response.status
      throw error
    }
    alerts.push(...await response.json())
    const next = response.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)
    url = next?.[1] ?? ''
  }
  return alerts
}

export async function getCircleArtifacts(circleToken, workflowId) {
  if (!circleToken || !workflowId) throw new Error('CIRCLE_TOKEN and CIRCLE_WORKFLOW_ID are required to download test reports.')
  const headers = { 'Circle-Token': circleToken }
  const testJobNames = new Set(['smoke', 'regression', 'security', 'happy', 'functional'])
  const testJobs = []
  let jobsPageToken = ''
  do {
    const query = new URLSearchParams({ limit: '100' })
    if (jobsPageToken) query.set('page-token', jobsPageToken)
    const response = await fetch(`${circleApi}/workflow/${workflowId}/job?${query}`, { headers })
    if (!response.ok) throw new Error(`CircleCI workflow API returned ${response.status}.`)
    const page = await response.json()
    testJobs.push(...(page.items ?? []).filter(job => testJobNames.has(job.name) && job.job_number))
    jobsPageToken = page.next_page_token ?? ''
  } while (jobsPageToken)
  if (!testJobs.length) throw new Error('Could not find the test jobs in this CircleCI workflow.')

  const artifacts = []
  for (const testJob of testJobs) {
    let pageToken = ''
    do {
      const query = new URLSearchParams({ limit: '100' })
      if (pageToken) query.set('page-token', pageToken)
      const response = await fetch(
        `${circleApi}/project/gh/${repository}/${testJob.job_number}/artifacts?${query}`,
        { headers },
      )
      if (!response.ok) throw new Error(`CircleCI artifact API returned ${response.status}.`)
      const page = await response.json()
      artifacts.push(...(page.items ?? []).filter(item => /^test-results\/.*\.xml$/i.test(item.path ?? '')))
      pageToken = page.next_page_token ?? ''
    } while (pageToken)
  }

  if (artifacts.length === 0) throw new Error('No JUnit test report artifacts were found.')
  const reports = await Promise.all(artifacts.map(async artifact => {
    const url = new URL(artifact.url)
    if (url.protocol !== 'https:' ||
      (url.hostname !== 'circleci.com' && !url.hostname.endsWith('.circle-artifacts.com'))) {
      throw new Error(`Unexpected CircleCI artifact URL for ${artifact.path}.`)
    }
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not download CircleCI test report ${artifact.path}: ${response.status}.`)
    return response.text()
  }))
  return reports
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

function releaseTags(head) {
  const tags = git('tag', '--merged', head, '--list', 'v*', '--sort=-version:refname').split('\n').filter(Boolean)
  return tags.map(tag => ({ tag, commit: git('rev-parse', `${tag}^{commit}`) }))
}

async function createRelease() {
  const githubToken = process.env.GITHUB_TOKEN
  if (!githubToken) throw new Error('GITHUB_TOKEN is required to create a draft GitHub Release.')

  const head = git('rev-parse', 'HEAD')
  const tags = releaseTags(head)
  const currentTag = tags.find(({ commit }) => commit === head)?.tag
  const previousTag = tags.find(({ commit }) => commit !== head)?.tag
  if (!previousTag) throw new Error('Could not find a previous v* release tag.')
  const releaseTag = currentTag || `v${JSON.parse(await readFile('package.json', 'utf8')).version}`
  const codeChanges = git(
    'log', `${previousTag}..HEAD`, '--pretty=format:%h %s', '--',
    '.', ':!tests', ':!**/*test*',
  )

  const reports = await getCircleArtifacts(process.env.CIRCLE_TOKEN, process.env.CIRCLE_WORKFLOW_ID)
  const testSummary = summarizeJunitReports(reports)
  let alerts
  try {
    alerts = await getDependabotAlerts(githubToken)
  } catch (error) {
    if (error.status !== 403 || !process.env.DEPENDABOT_TOKEN) throw error
    alerts = await getDependabotAlerts(process.env.DEPENDABOT_TOKEN)
  }
  const body = buildReleaseBody({ testSummary, codeChanges, alerts })
  const releaseUrl = `${githubApi}/repos/${repository}/releases/tags/${encodeURIComponent(releaseTag)}`
  const existingResponse = await githubRequest(releaseUrl, githubToken)
  let response
  if (existingResponse.ok) {
    const existing = await existingResponse.json()
    if (!existing.draft) throw new Error(`Release ${releaseTag} already exists and is not a draft.`)
    response = await githubRequest(`${githubApi}/repos/${repository}/releases/${existing.id}`, githubToken, {
      method: 'PATCH',
      body: JSON.stringify({ name: releaseTag, body, draft: true }),
      headers: { 'Content-Type': 'application/json' },
    })
  } else if (existingResponse.status === 404) {
    response = await githubRequest(`${githubApi}/repos/${repository}/releases`, githubToken, {
      method: 'POST',
      body: JSON.stringify({ tag_name: releaseTag, name: releaseTag, target_commitish: head, body, draft: true }),
      headers: { 'Content-Type': 'application/json' },
    })
  } else {
    throw new Error(`GitHub release lookup returned ${existingResponse.status}.`)
  }
  if (!response.ok) throw new Error(`GitHub release creation returned ${response.status}: ${await response.text()}`)
  console.log(`Created draft release ${releaseTag}: ${(await response.json()).html_url}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  createRelease().catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}

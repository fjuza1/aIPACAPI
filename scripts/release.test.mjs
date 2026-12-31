import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'

const script = resolve('scripts/release.sh')
const sha = '0123456789abcdef'

test('starts the release script only for PRs merged into main', () => {
  const workflow = readFileSync('.github/workflows/version-bump.yml', 'utf8')
  assert.match(workflow, /pull_request:\s+types: \[closed\]\s+branches: \[main\]/)
  assert.doesNotMatch(workflow, /^\s+push:/m)
  assert.match(workflow, /if: github\.event\.pull_request\.merged == true/)
  assert.match(workflow, /ref: \$\{\{ github\.event\.pull_request\.merge_commit_sha \}\}/)
  assert.match(workflow, /CIRCLE_SHA1: \$\{\{ github\.event\.pull_request\.merge_commit_sha \}\}/)
  assert.match(workflow, /run: bash scripts\/release\.sh/)
})

function runRelease(t, { body = 'bump:minor', pulls, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'aipac-release-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const log = join(dir, 'commands')
  const response = join(dir, 'response.json')
  writeFileSync(log, '')
  writeFileSync(response, JSON.stringify(pulls ?? [{
    merged_at: '2026-01-01T00:00:00Z',
    merge_commit_sha: sha,
    base: { ref: 'main' },
    body,
  }]))
  const commands = {
    git: `#!/usr/bin/env bash
printf 'git %s\\n' "$*" >> "$MOCK_LOG"
case "$1" in
  rev-parse)
    if [[ "$2" == HEAD ]]; then echo "\${HEAD_SHA:-$CIRCLE_SHA1}"
    elif [[ "$2" == origin/main ]]; then echo "\${REMOTE_SHA:-$CIRCLE_SHA1}"
    else echo false; fi ;;
  show) if [[ -f "$MOCK_LOG.waited" ]]; then echo "Release-for: 1111111111111111111111111111111111111111"; fi ;;
  tag) if [[ "$2" == --points-at && -f "$MOCK_LOG.waited" && "\${NO_RELEASE_TAG:-}" != true ]]; then echo v0.2.0; fi ;;
  merge-base) exit "\${ANCESTOR_STATUS:-0}" ;;
  status) printf '%s' "\${DIRTY:-}" ;;
  push)
    if [[ "\${FAIL_FIRST_PUSH:-}" == true && ! -f "$MOCK_LOG.push-failed" ]]; then
      touch "$MOCK_LOG.push-failed"
      exit 1
    fi
    exit "\${PUSH_STATUS:-0}" ;;
esac
`,
    curl: `#!/usr/bin/env bash
printf 'curl\\n' >> "$MOCK_LOG"
if [[ "\${CURL_STATUS:-0}" != 0 ]]; then exit "$CURL_STATUS"; fi
cat "$MOCK_RESPONSE"
`,
    sleep: `#!/usr/bin/env bash
touch "$MOCK_LOG.waited"
`,
    npm: `#!/usr/bin/env bash
printf 'npm %s\\n' "$*" >> "$MOCK_LOG"
if [[ "$1" == version ]]; then echo v0.2.0; fi
`,
  }
  for (const [name, content] of Object.entries(commands)) {
    writeFileSync(join(dir, name), content, { mode: 0o755 })
  }
  const bash = process.env.TEST_BASH || 'bash'
  const args = process.platform === 'win32'
    ? ['-c', 'export PATH="$(cygpath -u "$MOCK_BIN"):$PATH"; exec bash "$RELEASE_SCRIPT"']
    : [script]
  const result = spawnSync(bash, args, {
    encoding: 'utf8',
    cwd: dir,
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      CIRCLE_BRANCH: 'main',
      CIRCLE_SHA1: sha,
      GITHUB_TOKEN: 'test-token',
      MOCK_LOG: log,
      MOCK_RESPONSE: response,
      MOCK_BIN: dir,
      RELEASE_SCRIPT: script,
      ...env,
    },
  })
  if (result.error) throw result.error
  return { ...result, commands: readFileSync(log, 'utf8') }
}

test('bumps the highest requested version and pushes its tag without publishing', t => {
  const result = runRelease(t, { body: 'bump:minor\nbump:major' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.commands, /npm version major/)
  assert.match(result.commands, /git push --atomic origin HEAD:refs\/heads\/main refs\/tags\/v0\.2\.0/)
  assert.doesNotMatch(result.commands, /npm publish/)
})

test('defaults to patch without publishing from the release job', t => {
  const result = runRelease(t, { body: '' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.commands, /npm version patch/)
  assert.doesNotMatch(result.commands, /npm publish/)
})

test('skips commits without a matching merged pull request', t => {
  const result = runRelease(t, { pulls: [] })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.commands, new RegExp(`git push origin ${sha}:refs/tags/tested-no-release-${sha}`))
  assert.doesNotMatch(result.commands, /npm version|npm publish/)
})

test('skips version bumps when the merged PR requests none', t => {
  const result = runRelease(t, { body: 'bump:none' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.commands, new RegExp(`git push origin ${sha}:refs/tags/tested-no-release-${sha}`))
  assert.doesNotMatch(result.commands, /npm version|npm publish/)
})

test('fails if a skipped commit cannot be recorded', t => {
  const result = runRelease(t, { pulls: [], env: { PUSH_STATUS: '1' } })
  assert.notEqual(result.status, 0)
  assert.doesNotMatch(result.commands, /npm version|npm publish/)
})

test('rejects invalid checkouts and unrelated commits before changing the version', t => {
  for (const env of [{ HEAD_SHA: 'other' }, { ANCESTOR_STATUS: '1' }]) {
    const result = runRelease(t, { env })
    assert.notEqual(result.status, 0)
    assert.doesNotMatch(result.commands, /npm version|git push|npm publish/)
  }
})

test('does not publish when the git push fails', t => {
  const result = runRelease(t, { env: { PUSH_STATUS: '1' } })
  assert.notEqual(result.status, 0)
  assert.doesNotMatch(result.commands, /npm publish/)
})

test('retries a rejected push without publishing', t => {
  const result = runRelease(t, { env: { FAIL_FIRST_PUSH: 'true' } })
  assert.equal(result.status, 0, result.stderr)
  assert.equal((result.commands.match(/git push --atomic/g) ?? []).length, 2)
  assert.doesNotMatch(result.commands, /npm publish/)
  assert.match(result.commands, /git tag -d v0\.2\.0/)
})

test('waits for a newer main commit to be released before bumping', t => {
  const result = runRelease(t, { env: { REMOTE_SHA: 'newer' } })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Waiting for a tested release/)
  assert.match(result.commands, /npm version minor/)
})

test('does not release an untagged newer commit', t => {
  const result = runRelease(t, { env: { REMOTE_SHA: 'newer', NO_RELEASE_TAG: 'true' } })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Timed out waiting/)
  assert.doesNotMatch(result.commands, /npm version|git push|npm publish/)
})

test('creates and pushes the version commit and tag to a local remote', t => {
  const dir = mkdtempSync(join(tmpdir(), 'aipac-release-git-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const repo = join(dir, 'repo')
  const remote = join(dir, 'remote.git')
  const bin = join(dir, 'bin')
  mkdirSync(repo)
  mkdirSync(bin)
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init', '-b', 'main')
  git('init', '--bare', remote)
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'release-test', version: '1.0.0' }))
  writeFileSync(join(repo, 'package-lock.json'), JSON.stringify({
    name: 'release-test', version: '1.0.0', lockfileVersion: 3,
    packages: { '': { name: 'release-test', version: '1.0.0' } },
  }))
  git('add', 'package.json', 'package-lock.json')
  git('commit', '-m', 'Initial commit')
  git('remote', 'add', 'origin', remote)
  git('push', '-u', 'origin', 'main')
  const commit = git('rev-parse', 'HEAD')
  const response = join(dir, 'response.json')
  writeFileSync(response, JSON.stringify([{
    merged_at: '2026-01-01T00:00:00Z',
    merge_commit_sha: commit,
    base: { ref: 'main' },
    body: 'bump:minor',
  }]))
  writeFileSync(join(bin, 'curl'), '#!/usr/bin/env bash\ncat "$MOCK_RESPONSE"\n', { mode: 0o755 })
  const args = process.platform === 'win32'
    ? ['-c', 'export PATH="$(cygpath -u "$MOCK_BIN"):$PATH"; exec bash "$RELEASE_SCRIPT"']
    : [script]
  const result = spawnSync(process.env.TEST_BASH || 'bash', args, {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      MOCK_BIN: bin,
      MOCK_RESPONSE: response,
      RELEASE_SCRIPT: script,
      CIRCLE_BRANCH: 'main',
      CIRCLE_SHA1: commit,
      GITHUB_TOKEN: 'test-token',
    },
  })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  assert.equal(JSON.parse(git('show', 'origin/main:package.json')).version, '1.1.0')
  assert.equal(JSON.parse(git('show', 'origin/main:package-lock.json')).version, '1.1.0')
  assert.equal(git('rev-parse', 'origin/main'), git('rev-parse', 'v1.1.0^{}'))
  assert.doesNotMatch(git('show', '-s', '--format=%B', 'v1.1.0'), /\[skip ci\]|\[ci skip\]/i)
})

{
  test('reconciles an older release after a tested direct commit', t => {
    const dir = mkdtempSync(join(tmpdir(), 'aipac-release-direct-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const repo = join(dir, 'repo')
    const remote = join(dir, 'remote.git')
    const bin = join(dir, 'bin')
    mkdirSync(repo)
    mkdirSync(bin)
    const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    git('init', '-b', 'main')
    git('init', '--bare', remote)
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.invalid')
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'release-test', version: '1.0.0' }))
    writeFileSync(join(repo, 'package-lock.json'), JSON.stringify({
      name: 'release-test', version: '1.0.0', lockfileVersion: 3,
      packages: { '': { name: 'release-test', version: '1.0.0' } },
    }))
    git('add', 'package.json', 'package-lock.json')
    git('commit', '-m', 'Older merge')
    const older = git('rev-parse', 'HEAD')
    git('commit', '--allow-empty', '-m', 'Direct commit')
    const direct = git('rev-parse', 'HEAD')
    git('remote', 'add', 'origin', remote)
    git('push', '-u', 'origin', 'main')
    writeFileSync(join(bin, 'curl'), `#!/usr/bin/env bash
if [[ "$CIRCLE_SHA1" == "$DIRECT_SHA" ]]; then
  echo '[]'
else
  printf '[{"merged_at":"2026-01-01","merge_commit_sha":"%s","base":{"ref":"main"},"body":"bump:patch"}]' "$CIRCLE_SHA1"
fi
`, { mode: 0o755 })
    const run = commit => {
      git('reset', '--hard', commit)
      const args = process.platform === 'win32'
        ? ['-c', 'export PATH="$(cygpath -u "$MOCK_BIN"):$PATH"; exec bash "$RELEASE_SCRIPT"']
        : [script]
      const result = spawnSync(process.env.TEST_BASH || 'bash', args, {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`,
          MOCK_BIN: bin, RELEASE_SCRIPT: script, CIRCLE_BRANCH: 'main',
          CIRCLE_SHA1: commit, DIRECT_SHA: direct, GITHUB_TOKEN: 'test-token',
        },
      })
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    }
    run(direct)
    assert.equal(git('ls-remote', 'origin', `refs/tags/tested-no-release-${direct}`).split(/\s+/)[0], direct)
    run(older)
    assert.equal(JSON.parse(git('show', 'origin/main:package.json')).version, '1.0.1')
    assert.equal(git('rev-parse', 'origin/main^'), direct)
    assert.match(git('log', '-1', '--format=%B', 'origin/main'), new RegExp(`Release-for: ${older}`))
  })

  test('reconciles an older pipeline after a newer release and skips a repeat', t => {
    const dir = mkdtempSync(join(tmpdir(), 'aipac-release-overlap-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const repo = join(dir, 'repo')
    const remote = join(dir, 'remote.git')
    const bin = join(dir, 'bin')
    mkdirSync(repo)
    mkdirSync(bin)
    const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    git('init', '-b', 'main')
    git('init', '--bare', remote)
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.invalid')
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'release-test', version: '1.0.0' }))
    writeFileSync(join(repo, 'package-lock.json'), JSON.stringify({
      name: 'release-test', version: '1.0.0', lockfileVersion: 3,
      packages: { '': { name: 'release-test', version: '1.0.0' } },
    }))
    git('add', 'package.json', 'package-lock.json')
    git('commit', '-m', 'Older merge')
    const older = git('rev-parse', 'HEAD')
    git('commit', '--allow-empty', '-m', 'Newer merge')
    const newer = git('rev-parse', 'HEAD')
    git('remote', 'add', 'origin', remote)
    git('push', '-u', 'origin', 'main')
    writeFileSync(join(bin, 'curl'), `#!/usr/bin/env bash
printf '[{"merged_at":"2026-01-01","merge_commit_sha":"%s","base":{"ref":"main"},"body":"bump:patch"}]' "$CIRCLE_SHA1"
`, { mode: 0o755 })
    const run = commit => {
      git('reset', '--hard', commit)
      const args = process.platform === 'win32'
        ? ['-c', 'export PATH="$(cygpath -u "$MOCK_BIN"):$PATH"; exec bash "$RELEASE_SCRIPT"']
        : [script]
      const result = spawnSync(process.env.TEST_BASH || 'bash', args, {
        cwd: repo,
        encoding: 'utf8',
        env: {
          ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`,
          MOCK_BIN: bin, RELEASE_SCRIPT: script, CIRCLE_BRANCH: 'main',
          CIRCLE_SHA1: commit, GITHUB_TOKEN: 'test-token',
        },
      })
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    }
    const commits = [newer, older]
    for (const commit of [...commits, commits[0]]) run(commit)
    assert.equal(JSON.parse(git('show', 'origin/main:package.json')).version, '1.0.2')
    const log = git('log', '--first-parent', '--format=%B', 'origin/main')
    assert.equal(log.split(`Release-for: ${older}`).length - 1, 1)
    assert.equal(log.split(`Release-for: ${newer}`).length - 1, 1)
  })
}

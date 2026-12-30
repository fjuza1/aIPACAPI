import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildReleaseBody, sortAlerts, summarizeJunitReports } from './create-release.mjs'

test('groups JUnit cases by tags and records failed tests', () => {
  const summary = summarizeJunitReports([`<testsuites><testsuite>
    <testcase name="@smoke loads the app" classname="suite"><failure message="failed"/></testcase>
    <testcase name="@smoke @unit validates input" classname="suite"></testcase>
    <testcase name="@unit skips unavailable service" classname="suite"><skipped/></testcase>
    <testcase name="plain test" classname="suite"></testcase>
  </testsuite></testsuites>`])

  assert.deepEqual([...summary.groups], [
    ['@smoke', { passed: 1, total: 2 }],
    ['@unit', { passed: 1, total: 2 }],
    ['untagged', { passed: 1, total: 1 }],
  ])
  assert.deepEqual(summary.failures, [{ name: '@smoke loads the app', tags: ['@smoke'] }])
})

test('rejects empty JUnit reports rather than reporting zero passing tests', () => {
  assert.throws(() => summarizeJunitReports(['<testsuites/>']), /No test cases/)
})

test('sorts Dependabot alerts from critical to low severity', () => {
  const alerts = ['low', 'medium', 'critical', 'high'].map(severity => ({
    security_vulnerability: { severity },
    security_advisory: { summary: severity },
  }))
  assert.deepEqual(sortAlerts(alerts).map(alert => alert.security_vulnerability.severity), [
    'critical', 'high', 'medium', 'low',
  ])
})

test('assembles the requested draft release sections', () => {
  const body = buildReleaseBody({
    testSummary: {
      groups: new Map([['@smoke', { passed: 3, total: 4 }]]),
      failures: [{ name: 'fails safely', tags: ['@smoke', '@unit'] }],
    },
    codeChanges: 'abc123 change code',
    alerts: [{
      security_vulnerability: { severity: 'high' },
      security_advisory: { summary: 'Example vulnerability', description: 'A detailed description.' },
    }],
  })

  assert.equal(body, [
    '## TESTS',
    '@smoke: 3/4 passed',
    '',
    'Failing tests',
    '- fails safely (@smoke, @unit)',
    '',
    '## Code',
    'abc123 change code',
    '',
    '## Security',
    '- **Example vulnerability** (high): A detailed description.',
  ].join('\n'))
})

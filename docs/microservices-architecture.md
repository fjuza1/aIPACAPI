# Proposed One-Month Architecture Plan

This is a planning document, not a description of the current implementation.
Its delivery scope and milestones are proposals; verify actual runtime behavior
in `api/app.mjs`, the domain services, and their tests before treating a planned
capability as available.

## Goal

Improve the existing application without splitting it into networked microservices yet. For one person working weekends with occasional weekday time, target 25-40 hours in one month. Keep one Netlify Function, one MongoDB database, and the current frontend. The code becomes easier to split later because each domain has a clear owner.

## Keep

- `api/app.mjs` remains the single Netlify Function entry point.
- MongoDB remains one database.
- Netlify Identity manages login, users, roles, passwords, and sessions.
- `src/js/Views/SettingsView.js` keeps device-only settings in `localStorage`.
- Dropbox remains the file store; MongoDB stores file metadata or paths only.

Do not build a custom users service, API gateway, new containers, message queues, or separate databases this month.

### Authentication tests

`npm run test:unit` and `npx mocha` run the offline Mocha service tests. The tagged commands
such as `npm run test:unit:smoke` select Mocha tests by tag.
The VS Code Mocha Test Explorer uses the workspace Node arguments to load
TypeScript during test discovery and includes the API integration tests. To run
those tests from Test Explorer, configure the test account and start the backend
separately, or set `BASE_URL` to an existing test deployment.
`npm test` and `npm run test:api:integration` run the Mocha API integration
tests. The `ci:smoke`, `ci:happy`, `ci:functional`, `ci:regression`, and
`ci:security` scripts run the corresponding tagged offline unit tests; they do
not run integration tests. The integration commands start the backend only when
`BASE_URL` is `http://localhost:4000` (with or without a trailing slash),
regardless of test mode. Other targets do not start a local server. These API
tests are not browser E2E tests.
Each API integration test logs in before it runs using the configured test
account.

The `get_user` action uses the session cookie to fetch the current profile from
the configured Identity service and checks its ID against the authenticated
session. Netlify-verified claims are used in production; local development can
resolve claims from the cookie.

Mocha commands write JUnit XML to `test-results/` and an HTML report to
`test-reports/`. CircleCI collects the XML as test results and saves the HTML
as an artifact, including when tests fail. The HTML report blocks external
scripts; its interactive charts are unavailable.

`npm run test:api:registration` uses `TEST_EMAIL` and `TEST_PASSWORD` to
register a dedicated disposable test account. If login succeeds, it deletes
that account using the login's HttpOnly session cookie before registering it
again. A rejected login is inconclusive, so
the test attempts registration without deleting; an existing account with an
incorrect password causes registration to fail. This destructive command is
not part of the default or CircleCI suites. **Account deletion is irreversible**,
and local development can use a shared Identity service; confirm the target
service and account before running it. If registration requires email
confirmation, repeat runs can fail until the account is confirmed and can log in.

For a dedicated disposable account only, `npm run test:api:account-lifecycle`
logs in, checks its email, deletes it by ID, registers it again, and attempts to
log in. It is not part of the default or CircleCI suites. Configure
`TEST_FIXTURE_EMAIL`, `TEST_FIXTURE_PASSWORD`, `TEST_FIXTURE_USER_ID`, and
`TEST_ALLOW_FIXTURE_DELETION=true` in the same local or CI environment used by
the other tests. The fixture email must differ from `TEST_EMAIL`. Deletion is
irreversible: local Netlify Dev may use a shared Identity service, so confirm
the target service and account first. Registration can require email
confirmation; in that case the final login fails until confirmed. The new
account has a new ID, which must be configured before another run.

`npm run serve` uses the installed Netlify CLI directly, in offline mode with
mock geolocation, to avoid CLI network lookups during local startup. Netlify starts
Vite directly on port 5173 instead of invoking `npm run start`, avoiding nested
npm and shell processes. Vite hot reloading remains enabled. Netlify's esbuild and Deno workers are still
required for functions and edge functions.
Provide required backend environment variables locally: offline mode does not
fetch them from Netlify, and backend calls to external services still require
network access. Use `npx netlify dev` when connected Netlify CLI features are
needed; `npm run live` also remains connected.

Test mode defaults to local. Put `TEST_EMAIL`, `TEST_PASSWORD`, and optionally
`BASE_URL` in the gitignored `test-aipac/.env`. Those values override process
values in local mode. The local `.env` also accepts `USER_EMAIL` and
`USER_PASSWORD` as lower-priority aliases. If `BASE_URL` is unset, it defaults to
`http://localhost:4000`. Legacy `test-aipac/cypress.env.json`,
`TEST_USER_EMAIL`/`TEST_USER_PASSWORD`, `baseUrl`, and their `CYPRESS_`
aliases remain supported; `.env` takes precedence over the JSON file.
Use `TEST_ENV=ci` to use process environment variables without reading local
test environment files, even when running locally. `CI=true` or `CIRCLECI=true`
also selects this mode. For example, in PowerShell:

```powershell
$env:TEST_ENV = 'ci'
$env:BASE_URL = 'https://test--aipachub.netlify.app/'
$env:TEST_EMAIL = '<test account email>'
$env:TEST_PASSWORD = '<test account password>'
npm run test:api:integration
```

In CircleCI, set `BASE_URL` to the test deployment URL in the project environment
variables (or an attached context). The job uses only this configured value,
without a hard-coded URL or Netlify deployment lookup, and fails if it is unset
or empty. Set `TEST_EMAIL` and `TEST_PASSWORD` as secret project environment
variables (or attach a context containing them to the workflow job). Never commit credentials.
The integration suite contacts the live test deployment.

### PR version bump tags

The [PR bump workflow](../.github/workflows/pr-bump.yml) updates descriptions of
open PRs targeting `main` when they are opened, edited, reopened, or updated.
Save the generated summary in the PR description to trigger classification.
Same-repository PRs use the `pull_request` event, so the workflow can run once
it is merged into `main`, without promoting it to `prod`. The workflow definition
for this event comes from the PR merge revision; only trusted collaborators
should be allowed to push branches in this repository. Pushes to `main` also
update all open PRs targeting `main`, including existing, fork and Dependabot
PRs. Immediate updates when fork or Dependabot PRs change use
`pull_request_target`, which GitHub runs from the default branch, currently
`prod`; that path requires the workflow to be promoted there. Copilot's summary
button does not add the tag directly.
The workflow uses the keywords in
[Copilot instructions](../.github/copilot-instructions.md) and checks the
changed paths, including renamed files and PRs that also change non-API files.
Test files do not count as API changes, and clearly test-related sections and
clauses are excluded from keyword matching. Keyword matching is a heuristic over
the remaining title and description, not a compatibility analysis; unrelated
changes can still affect the result. If no keyword
matches an API change, the workflow warns and defaults to `bump:patch`.
Review the generated tag before merging.

To override a generated tag, remove the `<!-- aipac-auto-bump -->` marker and
edit the tag. A manually supplied tag is preserved. If a PR is retargeted away
from `main`, remove any generated tag manually. When a PR is merged into `main`,
the [version bump workflow](../.github/workflows/version-bump.yml) runs
`scripts/release.sh` using the merged PR's tag. It pushes a version commit and
Git tag; `bump:none` skips the increment, and a missing bump tag defaults to
patch. It does not run for ordinary pushes or closed, unmerged PRs. The
workflow runs independently of CircleCI, so use branch protection to require
the desired checks before merging. Its GitHub Actions token needs Contents write
and Pull requests read permissions, and repository rules must allow it to push
the unsigned release commit to `main` and create tags. Fork-originated PR
events can receive a read-only token, so they cannot increment the version
through this workflow without a separately configured trusted trigger.
The tag pushed with `GITHUB_TOKEN` does not trigger other GitHub Actions
workflows, including the GitHub Release workflow; npm publishing is separate.
The classifier checks out the trusted base revision, or the pushed `main`
revision, not PR-head code, and runs with PR write access.

### Secret scan before CircleCI tests

[Secret scan and CircleCI tests](../.github/workflows/secret-scan-circleci.yml)
installs the Gitleaks CLI and scans pull requests and pushes to every branch
(not tags). Checkout fetches the full history. The `trigger-circleci` job has
`needs: secret-scan`, so a failed or cancelled scan prevents the API request;
there is no `always()` or `continue-on-error` bypass.

Configure these in GitHub **Settings > Secrets and variables > Actions**:

| Secret | Requirement |
| --- | --- |
| `CIRCLE_TOKEN` | Required: a CircleCI personal API token from a dedicated account with access only to the required project wherever possible. |
| `GITHUB_TOKEN` | Automatically supplied by GitHub; do not create a separate secret or personal access token. |

Set the repository **variable** `CIRCLE_PIPELINE_DEFINITION_ID` to the CircleCI
pipeline definition ID. It is not a secret. The workflow uses the API v3
`POST /runs` endpoint to trigger that definition.

Least-privilege GitHub permissions are `contents: read` at workflow level,
plus `pull-requests: read` for the scan's PR-commit lookup. The CircleCI trigger
job uses `permissions: {}` and does not check out or execute repository code.
Gitleaks PR comments and SARIF artifact uploads are disabled; no
`pull-requests: write`, `security-events: write`, or other write permissions
are granted.

Fork PRs and Dependabot runs are scanned but do not trigger CircleCI because
they cannot use `CIRCLE_TOKEN`. Do not switch to `pull_request_target` to expose
credentials to fork code. Same-repository PRs trigger their head branch, not
GitHub's synthetic merge ref; pushes trigger the pushed branch. A branch with
an open PR can therefore produce both a push and a PR pipeline.

**Disable CircleCI's automatic branch push/PR triggers and any other automated
branch test triggers for this project before enabling this workflow.** Otherwise
CircleCI can start branch tests independently before the scan finishes. A
separate tag-only trigger is needed for npm releases; it runs tests without
this GitHub Actions scan, so protect release tags. Manual pipeline
triggers also bypass this gate and should be restricted to trusted operators.
The API selects the branch's current tip, not an immutable scanned SHA; if the
branch advances during the scan, it must be rescanned before manually relying
on that pipeline as validation of a particular revision.

The request explicitly sets `run_prod=false`, starting the `tests` workflow.
A missing token, HTTP error, or invalid/error pipeline response fails
the trigger job. Its success means CircleCI accepted the pipeline, not that
the test suite passed; inspect CircleCI's test status separately. Existing
`TEST_EMAIL` and `TEST_PASSWORD` remain CircleCI project secrets, not GitHub
secrets for this trigger.

### Manual CircleCI build

With `run_prod=false` (the default), a pipeline runs the test jobs in the
`tests` workflow on any branch. The `install-test-dependencies` job runs
`npm ci` once and shares `node_modules` through the workflow workspace. After
it succeeds, the test jobs can run concurrently, subject to CircleCI's
available concurrency. Automated runs should use the scan-gated GitHub Actions
workflow above, with CircleCI's independent automatic triggers disabled.

To run the production build, select **Trigger Pipeline** in CircleCI, select
the `main` branch, and set `run_prod` to `true`. This runs the test jobs in
parallel after the same dependency setup in the production workflow, followed
by production approval, promotion to `prod`, and the build. If dependency setup
fails, tests and production approval do not run. Setting `run_prod=true` on
another branch does not run any workflow.

The API can trigger the workflow with the CircleCI v2 pipeline endpoint
(replace the project slug if the project's VCS integration uses a different
slug):

```sh
curl --request POST \
  --url https://circleci.com/api/v2/project/gh/fjuza1/aIPACAPI/pipeline \
  --header "Circle-Token: ${CIRCLECI_TOKEN}" \
  --header 'content-type: application/json' \
  --data '{"branch":"main","parameters":{"run_prod":true}}'
```

The workflow runs the tests first, using `TEST_ENV=ci`, the configured
test deployment `BASE_URL`, and the CircleCI project's `TEST_EMAIL` and
`TEST_PASSWORD` secrets. After the tests finish, inspect the job and its test
results, then select **Approve** on `approve-prod-build` to continue, or
cancel the workflow. Approval is available whether tests pass or fail; a
failed test job remains failed and its outcome is visible after approval.

After approval, `promote-prod` merges the tested pipeline commit into `prod`
and pushes it. It fails if that commit is no longer on `main`, the merge
conflicts, or the push is rejected. Create the CircleCI context
`prod-promotion` and restrict it to this project, trusted users, and the `main`
branch. Add `GITHUB_TOKEN` to that context with **Contents: Read and write**
access to this repository; the read-only token used by `npm-release` is not
sufficient, and the automatic GitHub Actions token is not available in CircleCI.
Repository rules must permit the token's owner to push to `prod`. If the push
returns 403, check the token's repository selection and permissions, owner access,
and branch rules. If a push races another update, rerun the pipeline.

`build-prod` checks out the exact promoted commit, sets `NODE_ENV` and
`CONTEXT` to `production`, and packages the API function. It saves the result
as a CircleCI artifact. Function packaging does not load Netlify context
variables. The workflow does not deploy
to production, build a frontend, or package the edge function; no full
application build command is configured in this repository.

After `publish` succeeds, `create_release` downloads the parallel test jobs' JUnit XML
artifacts, groups results by each test's tags, lists failures, and creates or
updates a **draft** GitHub Release. It includes non-test commits since the
previous `v*` tag and open Dependabot alerts ordered by severity. Configure
`CIRCLE_TOKEN` in the restricted `prod-promotion` context with permission to
read this project's CircleCI workflow jobs and artifacts. `GITHUB_TOKEN` in
that context needs repository Contents read/write access and Dependabot alerts
read access. If its Dependabot request returns 403, configure the optional
`DEPENDABOT_TOKEN` with Dependabot alerts read access. The release job never
publishes a release.

This month's implementation scope is **skills and projects only**. Journey and certification schemas remain the future target, but their backend and UI work is deferred.

## Existing Collections

The database already contains `skills`, `projects`, `journey`, `certifications`, `list_levels`, `list_categories`, `list_types`, `file_whitelist`, and `folder_id_blacklist`. Keep these collections. Do not create replacement collections or copy their data this month.

`auditEvents` is the only new collection in this plan. For `skills` and `projects`, use one migration script to backfill the new fields on existing documents, resolve duplicate normalized names, then create indexes and apply validators with `collMod`. Do not apply a validator that requires new fields before the backfill completes.

### Lookup Catalogs And Upload Controls

Keep these existing collections as lookup catalogs (ciselniky); they are shared reference data, not separate microservices:

| Collection              | Purpose                                               | Current access path                                                    |
| ----------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| `list_categories`     | Allowed skill categories                              | `api/services/lists.mjs` and `api/validators/skills_validator.mjs` |
| `list_levels`         | Allowed skill levels                                  | `api/services/lists.mjs`                                             |
| `list_types`          | Allowed project types                                 | `api/services/lists.mjs`                                             |
| `file_whitelist`      | Allowed upload MIME types                             | `api/validators/dbx_validator.mjs`                                   |
| `folder_id_blacklist` | Dropbox destination paths where uploads are forbidden | `api/validators/dbx_validator.mjs`                                   |

`dbxFileValidator` must run before every Dropbox upload. It checks the MIME type against `file_whitelist`, rejects a destination path found in `folder_id_blacklist`, enforces the configured file-size limit, and checks the image-folder rule. The client must not bypass or decide these checks.

## Simple Structure

```mermaid
flowchart LR
    UI[Admin UI] --> API[api/app.mjs]
    UI --> Identity[Netlify Identity]
    API --> Identity
    API --> Skills[Skills modules]
    API --> Projects[Projects modules]
    API --> Journeys[Journey modules]
    API --> Certifications[Certification modules]
    API --> Mongo[(MongoDB)]
    API --> Dropbox[Dropbox]
```

Keep the current folders as domain boundaries:

| Domain          | Current location                      | This month                                                                    |
| --------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| Skills          | `api/services/skills/`              | Add standard fields, validation, and audit writes.                            |
| Projects        | `api/services/projects/`            | Add standard fields, validation, and audit writes.                            |
| Journeys        | `api/services/journeys/`            | Deferred.                                                                     |
| Certifications  | Existing`certifications` collection | Deferred.                                                                     |
| Lookup catalogs | `api/services/lists.mjs`            | Keep`list_categories`, `list_levels`, and `list_types` as-is.           |
| Upload controls | `api/validators/dbx_validator.mjs`  | Keep`file_whitelist` and `folder_id_blacklist` enforced for every upload. |
| Files           | `api/services/files/`               | Keep as-is unless a feature needs a change.                                   |

## Standard Record Fields

Apply this MongoDB `$jsonSchema` validator to skills and projects this month, alongside each collection's domain-specific fields. Apply it to journeys and certifications later.

```json
{
  "$jsonSchema": {
    "bsonType": "object",
    "required": [
      "createdAt",
      "updatedAt",
      "createdByUserId",
      "updatedByUserId"
    ],
    "properties": {
      "createdAt": { "bsonType": "date" },
      "updatedAt": { "bsonType": "date" },
      "createdByUserId": { "bsonType": "string" },
      "updatedByUserId": { "bsonType": "string" }
    }
  }
}
```

On create, the server writes creation and update timestamps with the authenticated user ID. The server gets user IDs from verified Netlify Identity claims. The browser never sends actor IDs or roles. MongoDB automatically creates `_id`, so clients do not provide it.

## Uniqueness

Make these values unique, ignoring case and surrounding whitespace:

| Collection         | User-facing value | Stored key          | Unique index option  |
| ------------------ | ----------------- | ------------------- | -------------------- |
| `skills`         | `name`          | `normalizedName`  | `{ unique: true }` |
| `projects`       | `name`          | `normalizedName`  | `{ unique: true }` |
| `projects`       | `levelNumber`   | `levelNumber`     | `{ unique: true }` |
| `certifications` | `title`         | `normalizedTitle` | `{ unique: true }` |

```javascript
db.skills.createIndex({ normalizedName: 1 }, { unique: true })
db.projects.createIndex({ normalizedName: 1 }, { unique: true })
db.projects.createIndex({ levelNumber: 1 }, { unique: true })
db.certifications.createIndex({ normalizedTitle: 1 }, { unique: true })
```

On create and update, the server derives `normalizedName` or `normalizedTitle` with `trim().toLowerCase()`. These are internal fields: the client submits `name` or `title`, never a normalized value. Create the listed unique index on the normalized field; that index is the authoritative duplicate check and returns a `409 Conflict` for names that differ only by casing or surrounding whitespace. Do not use a unique MongoDB index for journey events because similar events may be legitimate.

## Domain Schema Validators

These validators match the current data fields. Apply them in place to the existing collections together with the shared record validator from the previous section. Do not rename current fields such as `levelNumber`, `imgPath`, `year`, or `date_obtained` during this one-month delivery.

### Skills

```json
{
  "$jsonSchema": {
    "bsonType": "object",
    "required": ["name", "normalizedName", "level", "levelNumber", "category"],
    "properties": {
      "name": { "bsonType": "string", "minLength": 1 },
      "normalizedName": { "bsonType": "string", "minLength": 1 },
      "level": { "bsonType": "string", "minLength": 1 },
      "levelNumber": { "bsonType": "int", "minimum": 0 },
      "category": { "bsonType": "string", "minLength": 1 },
      "imgPath": { "bsonType": ["string", "null"] },
      "description": { "bsonType": ["string", "null"] }
    }
  }
}
```

### Projects

```json
{
  "$jsonSchema": {
    "bsonType": "object",
    "required": ["name", "normalizedName", "levelNumber", "description", "types"],
    "properties": {
      "name": { "bsonType": "string", "minLength": 1 },
      "normalizedName": { "bsonType": "string", "minLength": 1 },
      "levelNumber": { "bsonType": "int", "minimum": 0 },
      "description": { "bsonType": "string" },
      "types": {
        "bsonType": "array",
        "minItems": 1,
        "items": { "bsonType": "string" }
      },
      "url": { "bsonType": ["string", "null"] },
      "imgPath": { "bsonType": ["string", "null"] }
    }
  }
}
```

`levelNumber` is the current project display order. The existing unique `{ displayOrder: 1 }` plan becomes unique `{ levelNumber: 1 }` so it matches the current data without a rename.

### Journeys

```json
{
  "$jsonSchema": {
    "bsonType": "object",
    "required": ["year", "content"],
    "properties": {
      "year": { "bsonType": "string", "pattern": "^[0-9]{4}$" },
      "content": { "bsonType": "string", "minLength": 1 }
    }
  }
}
```

Keep `year` as a four-digit string this month because that is the current data format. A later migration may add a full date when the UI needs ordering inside a year.

### Certifications

```json
{
  "$jsonSchema": {
    "bsonType": "object",
    "required": [
      "platform",
      "title",
      "normalizedTitle",
      "instructor",
      "date_obtained",
      "date_started",
      "cert_url",
      "length"
    ],
    "properties": {
      "platform": { "bsonType": "string", "minLength": 1 },
      "title": { "bsonType": "string", "minLength": 1 },
      "normalizedTitle": { "bsonType": "string", "minLength": 1 },
      "instructor": { "bsonType": "string", "minLength": 1 },
      "date_obtained": { "bsonType": "string", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
      "date_started": { "bsonType": "string", "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
      "cert_url": { "bsonType": "string", "minLength": 1 },
      "length": { "bsonType": "string", "minLength": 1 }
    }
  }
}
```

Keep the current ISO date strings and human-readable `length` in this month. Converting dates to BSON dates and durations to minutes is deferred until the UI needs date arithmetic or duration filtering.

## Audit History

Add one shared `auditEvents` collection. Write one event after each successful create, update, delete, or restore of a skill, project, journey, or certification.

```json
{
  "$jsonSchema": {
    "bsonType": "object",
    "required": [
      "action",
      "actorUserId",
      "resourceType",
      "resourceId",
      "changedFields",
      "occurredAt"
    ],
    "properties": {
      "action": { "bsonType": "string" },
      "actorUserId": { "bsonType": "string" },
      "resourceType": {
        "bsonType": "string",
        "enum": ["skill", "project", "journey", "certification"]
      },
      "resourceId": { "bsonType": "objectId" },
      "changedFields": {
        "bsonType": "array",
        "items": { "bsonType": "string" }
      },
      "occurredAt": { "bsonType": "date" }
    }
  }
}
```

Keep this small in the first month: record the action, actor, target, field names, and time. Do not store full before/after snapshots yet. Never store passwords, tokens, cookies, or secrets.

Indexes: `{ resourceType: 1, resourceId: 1, occurredAt: -1 }` and `{ actorUserId: 1, occurredAt: -1 }`.

## Deletion

Records are deleted permanently (hard delete) when a user requests deletion. The delete operation removes the record from the database completely and cannot be restored. An audit event is written immediately before deletion to preserve a record of what was deleted and by whom.

Delete operations cannot be undone. Implement a confirmation dialog on the client to prevent accidental deletions. After deletion, the normalized name/title becomes available for reuse by new records.

## Four-Week Delivery Plan

### Week 1: Skills foundation

1. Add helpers for verified actor ID, timestamps, normalized text, and duplicate-key-to-409 handling.
2. Add standard fields and `normalizedName` to skill create/update operations.
3. Backfill existing skill documents, check for duplicate normalized names, then add the skills unique index.
4. Test duplicate handling.

### Week 2: Projects foundation

1. Apply the same standard fields and audit writes to projects.
2. Backfill existing project documents, check for duplicate normalized names and `levelNumber` values, then add unique indexes.
3. Add delete endpoint for projects (permanent removal).

### Week 3: Delete and audit API

1. Create `auditEvents` collection, indexes, and a small insert helper.
2. Add delete endpoint for skills and projects that writes an audit event before permanently removing the record.
3. Write audit events for all skill and project mutations (create, update, delete).
4. Test that deleted records no longer appear in list queries.

### Week 4: Testing and cleanup

1. Add focused tests for skill/project create, duplicate rejection, delete, and audit event creation.
2. Verify Netlify Identity authorization still blocks unauthenticated and reader write requests.
3. Run `npm run build`, manually test existing skill/project flows, and deploy.
4. Record deferred work: journeys, certifications, soft delete with restore (if needed), cross-device settings, and complete audit snapshots.

## Changes By File

| File or folder                   | Change                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `api/app.mjs`                  | Add skill/project delete route branches; pass verified user ID to mutations.          |
| `api/services/skills/`         | Add standard fields, uniqueness, delete, and audit calls.                             |
| `api/services/projects/`       | Add standard fields, uniqueness, delete, and audit calls.                             |
| `api/services/auditEvents.mjs` | Create small shared helper to insert audit events.                                    |
| `api/shared/helpers.mjs`       | Add only reusable MongoDB update/query helpers needed by the domains.                 |
| `api/validators/`              | Extend the existing skill and project validators.                                     |
| `api/playground/indexing/`     | Add a one-time, repeatable backfill/index migration for existing skills and projects. |

## Done When

1. Skills and projects can be created and updated with timestamps and actor IDs.
2. Skills and projects reject duplicates with `409`.
3. Each skill/project mutation (create, update, delete) produces one audit event.
4. Skills and projects can be permanently deleted and are removed from the database.
5. Existing login, dashboard, build, and deployment still work.

# aIPACAPI

## Releases

After tests pass on `main`, CircleCI finds the pull request merged at that
commit. Its description selects `bump:major`, `bump:minor`, or `bump:patch`;
missing tags default to patch. Direct commits without a matching merged pull
request are skipped. The job updates the npm version and pushes a release
commit and tag. GitHub Actions creates a GitHub Release from the pushed version
tag using generated release notes.

Configure these in CircleCI for the release job:

- Give the checkout Git credentials permission to push to `main` and create
  tags. Branch protection must allow the release identity to push.
- Under **Organization Settings > Contexts**, create `npm-release` and restrict
  it to this project, trusted users, and `main`. The release job alone uses
  this context; do not put release credentials in project-wide variables.
- In the context, set `GITHUB_TOKEN` to a GitHub token with read access to
  repository pull requests. Keep it separate from the GitHub Actions CircleCI
  token.

### npm trusted publishing

Publishing runs only in the `prod` workflow on `main` when you manually set
`run_prod=true` (the default is `false`). After approval, promotion and a
successful production build, it publishes the exact promoted commit as the
scoped package `@fjuza1/aipac-api` with `--access public`. Branch and tag runs
with `run_prod=false` do not publish. Each publish requires a package version
that has not already been published to npm. It uses CircleCI OIDC,
not an npm token. The package has a name, version, main entry point and
explicit file list; there is currently no build script.

Before enabling publishing:

1. The npm package must already exist and you must have maintainer access.
   `@fjuza1/aipac-api` has an existing version (`0.0.1`).
2. In npm package **Settings > Trusted Publishing**, add CircleCI with the
   CircleCI organization ID, project ID, pipeline definition ID and VCS origin
   `github.com/fjuza1/aIPACAPI`. Enable the `npm publish` action. Complete the
   first trusted publish within two days of creating the configuration.
3. Manually run the `main` pipeline with `run_prod=true` using the same
   pipeline definition. Keep automatic branch/PR triggers disabled so those
   runs continue to go through the secret scan. Ensure production pipelines have the same
   `BASE_URL`, `TEST_EMAIL` and `TEST_PASSWORD` needed by integration tests.
4. After confirming OIDC publishing works, remove any old `NPM_TOKEN` and
   `PUBLISH_NPM` settings and revoke unused npm publish tokens. Consider
   disallowing token-based publishing in npm package settings.

See [CircleCI's trusted publishing guide](https://circleci.com/docs/guides/deploy/deploy-to-npm-registry/).
CircleCI trusted publishing does not currently generate npm provenance.

If `main` advances during testing, the release job waits for the newer commit
to be released before applying its own bump; it fails after 30 minutes if that
does not happen. If publishing fails after the tag is pushed, correct the
configuration and rerun the failed publish job in the production workflow;
the original release job cannot push that release again.

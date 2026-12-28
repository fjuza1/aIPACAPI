# aIPACAPI

## Releases

Merges to `main` run tests only. CircleCI does not automatically bump the npm
version, create release commits or push tags. Manage package versions and
version tags manually. GitHub Actions creates a GitHub Release when a version
tag is pushed, using generated release notes.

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

If publishing fails, correct the configuration and rerun the failed publish
job in the production workflow.

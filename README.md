# aIPACAPI

## Releases

To publish a GitHub Release, include exactly one of `bump:major`, `bump:minor`,
or `bump:patch` in the pull request body before merging it into `main`. The
workflow updates the package versions, commits and tags them, and uses the PR
body as the release notes. PRs without a bump marker do not create a release;
conflicting bump levels fail the workflow.

The workflow uses the built-in `GITHUB_TOKEN` and does not publish to npm or
require an npm secret. Repository rules must allow GitHub Actions to push the
release commit and tag to `main`. If a push races another update to `main`, the
workflow fails safely and can be rerun.

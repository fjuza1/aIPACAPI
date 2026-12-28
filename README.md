# aIPACAPI

## npm releases

After the CircleCI tests pass on `main`, the release job finds the pull request
merged at that commit. Its description selects `bump:major`, `bump:minor`, or
`bump:patch`; missing tags default to patch. Direct commits without a matching
merged pull request are skipped. The job updates the npm version, pushes a
`[skip ci]` release commit and its tag, and optionally publishes the package.

Configure these in CircleCI:

- Give the checkout Git credentials permission to push to `main` and create
  tags. Branch protection must allow the release identity to push.
- Under **Organization Settings > Contexts**, create `npm-release` and restrict
  it to this project, trusted users, and `main`. The release job alone uses
  this context; do not put release credentials in project-wide variables.
- In the context, set `GITHUB_TOKEN` to a GitHub token with read access to
  repository pull requests. Keep it separate from the GitHub Actions CircleCI
  token.
- To enable npm publishing, set `PUBLISH_NPM` to `true` and set `NPM_TOKEN` in
  the context to an npm granular access token authorized to publish
  `@fjuza1/aipac-api` (including bypass of 2FA when required). Publishing is
  disabled by default.

Publishing uses the public npm registry and `--access public`. Check npm
package ownership and settings before enabling it. If `main` advances during
testing, the release job waits for the newer commit to be released before
applying its own bump; it fails after 30 minutes if that does not happen. If npm
publishing fails after the commit and tag were pushed, fix npm credentials,
check out the pushed release tag, and run `npm publish --access public`
manually; rerunning the original job cannot push that release again.
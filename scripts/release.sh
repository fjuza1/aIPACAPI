#!/usr/bin/env bash
set -euo pipefail

if [[ "${CIRCLE_BRANCH:-}" != "main" ]]; then
  echo "Release is only allowed on main." >&2
  exit 1
fi

: "${CIRCLE_SHA1:?CIRCLE_SHA1 is required}"
: "${GITHUB_TOKEN:?GITHUB_TOKEN is required to read merged pull requests}"

publish="${PUBLISH_NPM:-false}"
if [[ "$publish" != "true" && "$publish" != "false" ]]; then
  echo "PUBLISH_NPM must be true or false." >&2
  exit 1
fi
if [[ "$publish" == "true" ]]; then
  : "${NPM_TOKEN:?NPM_TOKEN is required when PUBLISH_NPM is true}"
fi

git fetch --tags origin main
if [[ "$(git rev-parse HEAD)" != "$CIRCLE_SHA1" || "$(git rev-parse origin/main)" != "$CIRCLE_SHA1" ]]; then
  echo "main has changed since this pipeline started; refusing to release an outdated commit." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Release checkout must be clean." >&2
  exit 1
fi

response="$(curl --fail-with-body --silent --show-error \
  --connect-timeout 10 --max-time 60 \
  --header "Authorization: Bearer ${GITHUB_TOKEN}" \
  --header 'Accept: application/vnd.github+json' \
  --header 'X-GitHub-Api-Version: 2022-11-28' \
  "https://api.github.com/repos/fjuza1/aIPACAPI/commits/${CIRCLE_SHA1}/pulls?per_page=100")"

bump="$(printf '%s' "$response" | node -e '
  let input = "";
  process.stdin.on("data", chunk => input += chunk);
  process.stdin.on("end", () => {
    try {
      const pulls = JSON.parse(input);
      if (!Array.isArray(pulls)) throw new Error("expected a pull request list");
      const merged = pulls.filter(pr => pr.merged_at && pr.merge_commit_sha === process.env.CIRCLE_SHA1 && pr.base?.ref === "main");
      if (merged.length > 1) throw new Error("multiple matching merged pull requests");
      if (merged.length === 0) {
        console.log("none");
        return;
      }
      const body = merged[0].body ?? "";
      if (typeof body !== "string") throw new Error("invalid pull request body");
      const tags = [...body.matchAll(/\bbump:(major|minor|patch)\b/gi)].map(match => match[1].toLowerCase());
      console.log(tags.includes("major") ? "major" : tags.includes("minor") ? "minor" : "patch");
    } catch (error) {
      console.error(`Unable to determine the release version: ${error.message}`);
      process.exitCode = 1;
    }
  });
')"

if [[ "$bump" == "none" ]]; then
  echo "No pull request merged into main for this commit; skipping release."
  exit 0
fi

echo "Bumping $bump version."
git config user.name "circleci-bot"
git config user.email "circleci-bot@users.noreply.github.com"
version="$(npm version "$bump" -m 'chore(release): %s [skip ci]')"
git push --atomic origin HEAD:refs/heads/main "refs/tags/${version}"

if [[ "$publish" == "true" ]]; then
  npm_config_userconfig="$(mktemp)"
  export npm_config_userconfig
  trap 'rm -f "$npm_config_userconfig"' EXIT
  printf '%s\n' '//registry.npmjs.org/:_authToken=${NPM_TOKEN}' > "$npm_config_userconfig"
  npm publish --registry=https://registry.npmjs.org/ --access public
else
  echo "npm publishing is disabled; set PUBLISH_NPM=true in CircleCI to enable it."
fi

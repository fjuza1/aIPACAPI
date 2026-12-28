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

if [[ "$(git rev-parse HEAD)" != "$CIRCLE_SHA1" ]]; then
  echo "Release checkout does not match this pipeline." >&2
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
      const tags = [...body.matchAll(/(?:^|\r?\n)[ \t]*bump:(major|minor|patch)[ \t]*(?=\r?\n|$)/gim)].map(match => match[1].toLowerCase());
      console.log(tags.includes("major") ? "major" : tags.includes("minor") ? "minor" : "patch");
    } catch (error) {
      console.error(`Unable to determine the release version: ${error.message}`);
      process.exitCode = 1;
    }
  });
')"

if [[ "$bump" == "none" ]]; then
  git push origin "$CIRCLE_SHA1:refs/tags/tested-no-release-$CIRCLE_SHA1"
  echo "No pull request merged into main for this commit; skipping release."
  exit 0
fi

echo "Bumping $bump version."
git config user.name "circleci-bot"
git config user.email "circleci-bot@users.noreply.github.com"

push_attempts=0
released=false
for attempt in {1..60}; do
  if [[ "$(git rev-parse --is-shallow-repository)" == "true" ]]; then
    git fetch --unshallow --tags origin main
  else
    git fetch --tags origin main
  fi
  if ! git merge-base --is-ancestor "$CIRCLE_SHA1" origin/main; then
    echo "Pipeline commit is no longer an ancestor of main." >&2
    exit 1
  fi
  if git log --first-parent --format=%B origin/main | grep -Fx "Release-for: $CIRCLE_SHA1" >/dev/null; then
    echo "This pipeline commit has already been released."
    exit 0
  fi
  if [[ "$(git rev-parse origin/main)" != "$CIRCLE_SHA1" ]] &&
     ! git tag --points-at origin/main | grep -Fx "tested-no-release-$(git rev-parse origin/main)" >/dev/null &&
     { ! git show -s --format=%B origin/main | grep -Ex 'Release-for: [0-9a-f]{40}' >/dev/null ||
       ! git tag --points-at origin/main | grep -Ex 'v[0-9]+\.[0-9]+\.[0-9]+' >/dev/null; }; then
    echo "Waiting for a tested release of the newer main commit (attempt $attempt/60)."
    if [[ "$attempt" != 60 ]]; then sleep 30; fi
    continue
  fi
  git reset --hard origin/main
  version="$(npm version "$bump" -m "chore(release): %s [skip ci]

Release-for: $CIRCLE_SHA1")"
  if git push --atomic origin HEAD:refs/heads/main "refs/tags/${version}"; then
    released=true
    break
  fi
  git tag -d "$version"
  push_attempts=$((push_attempts + 1))
  if [[ "$push_attempts" == 5 ]]; then
    echo "Unable to push release after $push_attempts attempts." >&2
    exit 1
  fi
done

if [[ "$released" != true ]]; then
  echo "Timed out waiting for a tested release of main." >&2
  exit 1
fi

if [[ "$publish" == "true" ]]; then
  npm_config_userconfig="$(mktemp)"
  export npm_config_userconfig
  trap 'rm -f "$npm_config_userconfig"' EXIT
  printf '%s\n' '//registry.npmjs.org/:_authToken=${NPM_TOKEN}' > "$npm_config_userconfig"
  npm publish --registry=https://registry.npmjs.org/ --access public
else
  echo "npm publishing is disabled; set PUBLISH_NPM=true in CircleCI to enable it."
fi

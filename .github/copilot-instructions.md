## Pull Request and GitHub Actions Summaries

When generating a pull request summary, pull request description, or GitHub Actions summary:

1. Summarize the changes clearly for reviewers.
2. Check whether the pull request modifies any files under `./api` (`api/...`).
3. Include a Semantic Versioning bump classification in GitHub Actions summaries and pull request summaries targeting `main`. At the very bottom, append exactly one of the following tags on its own line:
   - `bump:major` — if changes in `./api` break backwards compatibility, remove/rename public APIs, or alter required configs. Example keywords: breaking change, incompatible, remove, rename, required configuration.
   - `bump:minor` — if changes in `./api` add new backwards-compatible features or endpoints. Example keywords: feature, add, new endpoint, enhancement.
   - `bump:patch` — if changes in `./api` only fix bugs, refactor code, update docs, or tweak dependencies. Example keywords: fix, bug, regression, refactor, documentation, dependency.
   - `bump:none` — if no files under `./api` were modified (do not increment the version).
4. Evaluate the bump level based only on changes under `./api`; ignore changes outside `./api` when determining `major`, `minor`, or `patch`. Keywords are hints, not rules: consider the actual changes. If multiple levels apply, use the highest: `major` > `minor` > `patch`.
5. Omit bump tags from pull request summaries and descriptions targeting branches other than `main`.
6. Where a bump tag is required, do not omit it, replace it with prose, or place it in a code block.
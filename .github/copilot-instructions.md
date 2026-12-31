## Pull Request and GitHub Actions Summaries

When generating a pull request summary, pull request description, or GitHub Actions summary:

1. Summarize the changes clearly for reviewers.
2. Check whether the pull request modifies any files under `./api` (`api/...`).
3. Include a Semantic Versioning bump classification in every summary. At the very bottom, append exactly one of the following tags on its own line:
   - `bump:major` — if changes in `./api` break backwards compatibility, remove/rename public APIs, or alter required configs.
   - `bump:minor` — if changes in `./api` add new backwards-compatible features or endpoints.
   - `bump:patch` — if changes in `./api` only fix bugs, refactor code, update docs, or tweak dependencies.
   - `bump:none` — if no files under `./api` were modified (do not increment the version).
4. Evaluate the bump level based only on changes under `./api`; ignore changes outside `./api` when determining `major`, `minor`, or `patch`.
5. Do not omit the bump tag, replace it with prose, or place it in a code block.
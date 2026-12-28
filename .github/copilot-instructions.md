## Pull Request and GitHub Actions Summaries
When generating a pull request summary, pull request description, or GitHub Actions summary:
1. Summarize the changes clearly for reviewers.
2. Include a Semantic Versioning bump classification in every summary. At the very bottom, append exactly one of the following tags on its own line:
   - `bump:major` — if the changes break backwards compatibility, remove/rename public APIs, or alter required configs.
   - `bump:minor` — if the changes add new backwards-compatible features or endpoints.
   - `bump:patch` — if the changes only fix bugs, refactor code, update docs, or tweak dependencies.
3. Do not omit the bump tag, replace it with prose, or place it in a code block.

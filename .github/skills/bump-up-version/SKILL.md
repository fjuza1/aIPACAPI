## Pull Request Descriptions
When generating a pull request summary or description:
1. Summarize the changes clearly for reviewers.
2. At the very bottom of the description, evaluate the code changes using Semantic Versioning and append exactly one of the following tags on its own line:
   - `bump:major` — if the changes break backwards compatibility, remove/rename public APIs, or alter required configs.
   - `bump:minor` — if the changes add new backwards-compatible features or endpoints.
   - `bump:patch` — if the changes only fix bugs, refactor code, update docs, or tweak dependencies.

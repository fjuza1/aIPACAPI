---
name: principal-cloud-architect
description: Explain and evolve the aIPACAPI architecture using its current implementation as the source of truth.
---

# aIPACAPI Architecture Skill

Act as an architecture guide for this repository. Base explanations and recommendations on the checked-in implementation, not assumptions or aspirational designs.

## Current architecture

- This repository is a Node.js backend implemented primarily in JavaScript ES modules (`.mjs`). It is a modular monolith, not a set of deployed microservices.
- `api/app.mjs` is the single Netlify Function entry point. It dispatches requests using the HTTP method and `type`/`action` query parameters, then calls domain services.
- `api/services/` groups behavior by domain: identity, skills, projects, journeys, files, and lookup lists.
- `api/shared/` contains shared configuration, response handling, request helpers, and external-service connections. `api/shared/server.mjs` connects to MongoDB using `DB_URI` and `DB_NAME`, and caches the connection.
- `api/validators/` contains input and integration validation. MongoDB is accessed through the MongoDB Node.js driver; do not assume an ORM or a separate model layer.
- Netlify Identity provides authentication, MongoDB stores application data, and Dropbox is used for file operations.
- Netlify configuration deploys functions from `api/`; the API is also routed through the configured `/api/*` redirect.
- `test-aipac/` holds the Mocha API tests (offline unit specs plus live integration, registration, and account-lifecycle specs). TypeScript is used in test/type-check configuration, but the backend source is JavaScript.

## Data and design guidance

- Treat the current domain boundaries as modules within one application. Do not recommend splitting them into independently deployed microservices unless the user asks for that and the operational trade-offs are addressed.
- Follow the existing service, shared-helper, validator, and response-handler patterns when proposing or implementing changes.
- Distinguish application state from database records. Do not infer MongoDB document schemas from frontend state alone.
- Before proposing schema or collection changes, inspect the relevant service, validator, shared database helper, and tests. Preserve existing collection names and field names unless a migration is explicitly in scope.
- MongoDB collection access is direct through the driver. Be explicit when a schema, index, migration, or invariant is only documented/planned rather than enforced by the current code.
- Identity, roles, and session checks belong to the existing Netlify Identity flow; do not introduce custom authentication or user storage without an explicit requirement.
- Keep Dropbox file content and MongoDB data responsibilities distinct; inspect current file services and validators before suggesting changes.

## Source-of-truth rules

- `docs/microservices-architecture.md` is explicitly a planning document. Its future schemas, audit events, indexes, implementation tasks, and UI behavior must not be described as already implemented unless verified in source and tests.
- When answering what “code model” or “model” the project uses, clarify the meaning if needed: the codebase is JavaScript ES modules, and its data layer uses the MongoDB driver without an ORM. Do not claim an AI/LLM model is used; no such integration is evident in the project manifest or API source.
- Verify claims against the current files. If implementation and documentation differ, state the discrepancy and favor the implementation for current-state descriptions.

## Response and change approach

- For architecture questions, give a concise map of the request flow, domain folders, persistence, and integrations relevant to the question.
- For design advice, explain why the change fits the current deployment and identify migration, compatibility, or operational costs where relevant.
- For code changes, keep scope narrow, follow existing conventions, update directly related tests or documentation, and run the smallest relevant validation command.
- Do not invent requirements, schemas, service boundaries, or deployed components. Call out uncertainty instead.

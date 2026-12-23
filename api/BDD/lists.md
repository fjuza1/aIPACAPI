# Current List Behavior

These scenarios describe behavior present in the API and current automated tests, rather than planned table features.

## API access

### Unauthenticated requests are rejected

**Given** a request has no valid authenticated session<br>
**When** the client requests a list endpoint<br>
**Then** the API responds with HTTP 401

### Readers can request list data

**Given** the client has a valid session with the `reader` role<br>
**When** the client sends a GET request for levels, categories, or types<br>
**Then** the API allows the read and returns the requested list data

### Readers cannot mutate data

**Given** the client has a valid session with the `reader` role<br>
**When** the client sends a POST, PUT, or DELETE request<br>
**Then** the API responds with HTTP 403

## Skills list screen

### Unauthenticated visitors are signed out

**Given** a visitor has no valid session<br>
**When** the visitor opens `skills/list.html`<br>
**Then** the page displays a session-expired message and redirects the visitor home

### Returned skills and levels are displayed

**Given** an authenticated visitor opens the skills list<br>
**And** the skills and levels endpoints return records<br>
**When** the page finishes loading<br>
**Then** the skills table displays the returned skills, marks the first row active, and offers returned levels in the level dropdown

## Not currently wired

The repository has pagination and filtering/sorting helpers, but the skills controller leaves the corresponding handlers empty or commented out. The list BDD therefore does not claim working pagination, sorting, filtering, filter-state combinations, or reset behavior. Cypress coverage for the current skills-list rendering is in `test-aipac/e2e/specs/skills.cy.ts`; reader access rules are tested in `test-aipac/Aipac-API/identity.spec.ts`.

---
name: component-tests
description: Write or review component tests - one piece of the product run for real through the door its user comes in by, with only the outside world faked. Backend - the service's (or HTTP library's) real handler stack in-process, against a real test database; exact status, headers and body; two-user authorization; invalid input gets 4xx, never 5xx. Frontend - a UI component driven the way a user drives it, with the API mocked at the network. Every new test is proven able to fail by a scripted break-it check that always restores the code. Use when asked for component, API/endpoint, controller, route-handler, middleware, React/Vue/Svelte component or "integration-style" tests of one service, HTTP library or UI component, or for the failing test that proves a reported bug in one.
---

# component-tests

A component test runs **one piece of the product for real**, entered **the way its user enters it**, with **only the
outside world faked**. It catches what unit tests can't (wiring, middleware order, validation, headers, serialization,
queries, rendering and state) without the cost of a browser and a whole environment.

| Piece | Its door | Real | Faked |
|---|---|---|---|
| A back-end service | its HTTP (or gRPC, queue) interface | the handler stack, middleware, validation, its own database | other services, third parties, the clock |
| An HTTP library or middleware | a real app built with it, sent real requests | the library and the framework around it | nothing, or the clock |
| A UI component | what a user sees and does | the component and its children, its state, its real data-fetching code | the network (the API it calls) |

If what you're testing crosses two services, that's an integration test. If it needs a real browser across pages,
that's E2E. A pure function inside the component belongs in a unit test: don't repeat it here.

## 1. Spec first

Get the expected behaviour from the ticket, API docs, OpenAPI schema, README or RFC the code cites, quoted: status
codes, headers, response fields, error messages, what the user sees after each action. **Expected values come from the
spec, never from the code under test**: a value read off the code's output only proves it does what it does.

When a new test fails, decide which side is wrong **before touching the test**, and how sure the spec is:

- **The spec states it**, for this input or by a rule or standard that covers it (a ticket's criterion, a documented
  rule, a bug report, an RFC the project implements): keep
  the test, **leave it failing**, and report the bug with both quotes (spec and code, file and line). This is how a bug
  gets caught: never hide it.
- **The spec doesn't settle it**, and only in these cases: a docs example contradicts the code or other docs (it may
  be stale); the wording honestly reads two ways; or you combined options or inputs the docs describe separately but
  never together. A general rule the docs state ("names that aren't identifiers are quoted") or a standard the project
  cites or implements (an RFC, a format spec) **does** settle it, for every input it covers: that's the first case.
  For a real open question, don't claim a bug: keep the test but mark it expected to fail with the reason and the quoted line (pytest
  `@pytest.mark.xfail(strict=False, reason=...)`; node:test `{ todo: "..." }`; vitest/jest/mocha `test.todo`, or `.skip`
  with the reason in a comment). List it in the report as an **open question** for a person, not as a bug. The suite
  stays green on code that may well be right, and the question isn't lost.

Never change an expected value to the code's output to get green, and never edit, loosen or delete existing tests to
make yours pass.

## 2. Fit the repo

Find how this repo already does it and reuse that: the app factory or test host, the test database setup (containers,
a per-run schema, transactions rolled back per test), seed helpers, and for UI the render helper, providers and the
network mock (MSW or similar). Read two neighbouring tests and match them; add to the existing file for the component
when there is one. If the repo has no setup yet, propose the smallest one that fits its stack (see References) and check
with the user before adding dependencies.

## 3. Back end: choose the requests

Start the real app in-process (an app factory plus supertest, `app.inject`, `TestClient`, `WebApplicationFactory`,
`httptest`), with its real routing, middleware and serialization, pointed at a **real test database of the production
engine** (not SQLite standing in for Postgres). Each test creates the data it reads.

For each endpoint or option under test: the success path, then **at least one case from each row that applies**.

| Area | Send | Expect |
|---|---|---|
| Invalid input | missing required field or header, wrong type, out-of-range value, empty body, malformed JSON | the documented 4xx and message, **never a 5xx** |
| Limits | each limit the spec names or implies, at, just below and just above it (lengths, sizes, counts, dates, amounts, path prefixes) | the documented result on each side |
| Option combinations | each option the docs name, alone and together with the unusual inputs above (a header plus an option, a mounted path plus a trailing slash, upper/lower case values) | the documented result: bugs usually need one option and one odd input |
| Authorization | no credentials; bad credentials; **user B acting on user A's object**; a non-admin calling an admin route; a field the user may not set | 401 with `WWW-Authenticate`; 403 (or 404 if that's the documented choice); the field ignored or rejected |
| Methods | an undeclared method; HEAD on a GET route | 405 with `Allow`; GET's headers with no body |
| Content | the wrong request `Content-Type`; an `Accept` it can't meet | 415; 406 (or the documented fallback) |
| Conditional and caching | `If-None-Match` with the current ETag; a stale `If-Match` on a write | 304 with no body; 412 |
| Writes | create, then fetch it; delete, then fetch it; repeat a PUT or DELETE; retry with the same idempotency key | 201 with `Location` and the resource readable; 404/410; the same state; exactly one effect |
| Paths and encodings | percent-encoded and unicode IDs, a trailing slash, a very long value, mixed-case headers | the documented routing and decoding |
| The faked outside world failing | a timeout, a 5xx, a malformed response from each faked dependency | the service's own documented error, no leaked stack trace |

Skip rows that don't apply, and say which you skipped and why. Fake only what the service doesn't own, at the network
or its client boundary, and make unhandled outbound requests fail the test. Never mock the service's own handlers,
repositories or validation.

## 4. Back end: assert

- **Assert the status code explicitly, every time**, then the headers that are part of the contract
  (`Content-Type`, `Location`, `Allow`, `WWW-Authenticate`, `Set-Cookie` attributes, cache and ETag headers, and
  `Content-Length` / `Transfer-Encoding` where the spec says which).
- **Exact values for every field the test controls**; matchers only for generated ones (ids, timestamps).
- **After a write, check what persisted**: read it back through the API, or the database when the API can't show it.
- Assert what's absent when that's the behaviour: a header that must not be sent, a field that must not leak.
- With an OpenAPI schema, also check each response against it (jest-openapi, chai-openapi-response-validator).
- No snapshot as the only assertion; no asserting internals (private functions, ORM call counts).

## 5. Front end: the component the way a user drives it

- Render the real component with the providers it needs. Query by role and accessible name first
  (`getByRole` → `getByLabelText` → `getByText` → … → `getByTestId` last); `queryBy*` only to assert absence; `findBy*`
  for what appears later. Never sleep.
- Drive it with `user-event` (`userEvent.setup()` before render, `await` each action), not `fireEvent` or handlers.
- Mock **the network**, not modules: MSW handlers for the happy path in one place, overridden per test with
  `server.use(...)` for slow, empty, error and malformed responses, reset after each test, and unhandled requests set to
  error (check the installed MSW's option name). Never mock the component's own hooks or children.
- Assert what the user sees and can do: exact text and values, enabled and disabled states, focus, error messages,
  what changes after the response. Assert the request itself only when it has no visible effect.

## 6. Rules that must always hold

When the spec states a rule rather than an example, check it across many inputs:

- With an OpenAPI or GraphQL schema, run **Schemathesis** against the in-process app (`from_asgi` / `from_wsgi`, or
  the running test server) for 4xx-not-5xx, schema conformance and the auth checks.
- For stateful flows (create → update → delete, a cart, a session), a fast-check or Hypothesis **model-based test**:
  random sequences of API calls compared against a simple model of the spec.
- Otherwise, a deterministic table across the space: every option combination, every boundary from step 3.

Use what the repo has; don't add a dependency without asking. Keep a plain example test for each bug seen.

## 7. Run, then break it (required, quick, always restores)

Run the new tests twice; they must pass reliably (and a test for a bug the spec states must fail, for the reported reason:
read the message). Then prove each one can fail:

- **One scripted step per change**, in the repo's own language: save the file, break one line, run the tests, restore
  the file in a `finally`. The `unit-tests` skill shows the script. Use a mutation tool instead if the repo has one,
  scoped to the code under test.
- **Budget**: one to three breaks per behaviour, aimed at the line each test protects, the way a real bug would break
  it: flip an auth check, drop a header or a field from the response, change a status code, skip a validation rule,
  change a mapped field or a rendered label, invert a disabled condition.
- **Before you report**, `git status` / `git diff` on the source must show none of your changes.

A test that still passes with its line broken isn't done: sharpen its assertion or add the missing case.

## Bug mode

Given a bug report: reproduce it through the component's door with the smallest test that fails **for the reported
reason**, then add its neighbours (the same request under the other options, methods or headers the report mentions).
That test is the deliverable: leave it failing, don't fix the code unless asked. Confirm with a scripted,
self-restoring change that it passes once the behaviour is right.

## References

Use what the repo uses; these are starting points when it has nothing:

| Stack | Back end | Front end |
|---|---|---|
| Node (Express, Fastify, Koa, Nest) | `supertest` or `app.inject` on the real app; Postgres/MySQL via Testcontainers or a per-run test database | React/Vue/Svelte Testing Library + `user-event`; MSW for the network; Vitest or Jest |
| .NET | `WebApplicationFactory<Program>` with the real database via Testcontainers | bUnit for Blazor |
| Python | FastAPI `TestClient` / Django test client / Flask `test_client`, with a real test database; Schemathesis | - |
| Go | `httptest.NewServer` on the real router; a test database | - |
| Java | Spring `@SpringBootTest` + `MockMvc` or `WebTestClient`; Testcontainers | - |

## Report

- the tests added (file and name), what each proves, and the expected values with their source
- which rows of the step 3 table you covered and which you skipped, with why
- the break-it table: | Test | Change made | Failed? |
- bugs: where the spec states it and the code disagrees (their tests left failing)
- open questions: tests marked expected-to-fail because the spec doesn't settle it, each with the quoted line
- the command to run them, and confirmation that the source is unchanged

Background and sources: `docs/research/component-tests.md` in the qa-tooling repo.

---
name: component-tests
description: Write or review component tests - one piece of the product run for real through the door its user comes in by, with only the outside world faked. Backend - the service's real HTTP handler in-process against a real test database. Frontend - a UI component driven the way a user drives it, with the API mocked at the network. Includes writing the failing test that proves a reported bug. Use when asked for component, API/endpoint, controller, route-handler, React/Vue/Svelte component or "integration-style" tests of one service or one UI component.
---

# component-tests

A component test runs **one piece of the product for real**, entered **the way its user enters it**, with **only the
outside world faked**. It catches what unit tests can't (wiring, validation, serialization, queries, rendering and
state) without the cost of a browser and a whole environment.

| Piece | Its door | Real | Faked |
|---|---|---|---|
| A back-end service | its HTTP (or gRPC, queue) interface | the handler, middleware, validation, its own database | other services, third parties, the clock |
| A UI component | what a user sees and does | the component and its children, its state, its real data-fetching code | the network (the API it calls) |

If what you're testing crosses two services, that's an integration test. If it needs a real browser across pages,
that's E2E.

## 1. Spec first

Get the expected behaviour from the ticket or spec, quoted: status codes, response fields, error messages, what the
user sees after each action. **Expected values come from the spec, never from the code under test.** Where they
disagree, test the spec, let it fail, and report the mismatch.

## 2. Fit the repo

Find how this repo already does it and reuse that: the test host or app factory, the test database setup (containers,
an in-memory or per-test schema, transactions rolled back per test), seed helpers, and for UI the render helper,
providers and the network mock (MSW or similar). Read two neighbouring tests and match them. If the repo has none yet,
propose the smallest setup that fits its stack, using the references below, and check it with the user before adding
dependencies.

## 3. Back end: the service through its front door

- Start the real app in-process with its real routing, middleware and serialization, pointed at a **real test
  database** of the same kind as production (not an in-memory substitute that behaves differently).
- Each test creates the data it needs and doesn't depend on another test. Reset between tests the way the repo does.
- Send real requests (`POST /orders` with a JSON body), and assert the **exact** response: status, the fields that
  matter with their values, the error message, and the effect that should persist (read it back through the API, or
  query the database when the API can't show it).
- Fake only what the service doesn't own: other services and third parties at their client boundary or HTTP level,
  and the clock. Never mock the service's own handlers, repositories or validation.
- Cover the contract: the happy path, each validation error the spec names, not found, not allowed (auth and
  permissions as the spec defines them), and the edge values the spec gives.

## 4. Front end: the component the way a user drives it

- Render the real component with the providers it needs. Find elements by role and accessible name, label or visible
  text, as a user would; not by class names or component internals.
- Drive it with user events (type, click, select, keyboard), not by calling handlers or setting state.
- Mock **the network**, not modules: the API responses the component's real fetching code receives, including slow,
  empty and error responses. Never mock the component's own hooks or children to make a test pass.
- Assert what the user sees and can do: the exact text and values, enabled and disabled states, the request the
  component sent (method, path, body), and what changes after the response.

## 5. Run, then break it

Run the new tests; they must pass reliably (run them twice). Then do the **break-it check** for each, as in
`unit-tests`: change one line of the code under test the way a real bug would (a validation rule, a status code, a
mapped field, a rendered label, a disabled condition), see the test fail with a message that points at the behaviour,
and undo the change exactly with your edit tool. A test that still passes is not done.

## Bug mode

Given a bug report: reproduce it through the component's door with the smallest test that fails **for the reported
reason** (read the failure, don't just see red). That test is the deliverable; the fix comes after, and the test must
pass once it's in.

## References

Use what the repo uses; these are starting points when it has nothing:

| Stack | Back end | Front end |
|---|---|---|
| Node (Express, Fastify, Nest) | `supertest` or `app.inject` on the real app; Postgres/MySQL via Testcontainers or a per-run test database | React/Vue/Svelte Testing Library + `user-event`; MSW for the network; Vitest or Jest |
| .NET | `WebApplicationFactory<Program>` with the real database via Testcontainers; `HttpClient` from the factory | bUnit for Blazor |
| Python | FastAPI `TestClient` / Django test client / Flask `test_client`, with a real test database | - |
| Go | `httptest.NewServer` on the real router; a test database | - |
| Java | Spring `@SpringBootTest` + `MockMvc` or `WebTestClient`; Testcontainers | - |

## Report

- the tests added (file and name), what each proves, and the expected values with their source
- the break-it table: | Test | Change made | Failed? |
- mismatches between the spec and the code, and open questions
- the command to run them

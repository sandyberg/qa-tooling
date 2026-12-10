---
name: integration-tests
description: Write or review integration tests across services - act through one service's API and assert the effect through another's, against running services, with nothing mocked. Use when asked for integration, cross-service, contract-in-practice or "does A actually update B" tests, or when a bug only shows up between services (events not consumed, IDs not mapped, a field dropped in transit).
---

# integration-tests

An integration test proves **two (or more) real services work together**: act through one service's public API, then
assert the effect through **another** service's public API, against running services, with nothing mocked between
them. It catches what each service's own tests can't: a field dropped between them, an event published but not
consumed, IDs that don't map, a timeout nobody handles.

Use it for the seams. Logic inside one service belongs in its unit and component tests (`unit-tests`,
`component-tests`); whole user journeys in a browser belong in `e2e-tests`.

## 1. Name the seam

From the ticket or spec, write down: the action (which service, which call), the effect (which other service, what
it should show), and how the effect travels (direct call, event or queue, shared store, a scheduled job). Quote the
expected values. If you can't name two services and the path between them, it's not an integration test.

## 2. Find the running system

Read how this repo runs its services together: `docker-compose`/`compose.yaml`, a dev environment script, Testcontainers
setups, Kubernetes manifests for a test namespace, or URLs of a shared test environment in config. Get each service's
base URL from config or environment variables, never hard-coded hosts. Reuse the repo's existing API clients and auth
helpers. Never point at production.

## 3. Write the test

- **Act** through the first service's public API (HTTP, gRPC, publishing the event it accepts), as its real client
  would, with test data the test creates and names uniquely (a run id in names or emails).
- **Assert** through the second service's public API: read back the order, the balance, the notification, the search
  result. Assert exact values from the spec, and that the effect belongs to *this* test's data (the id you created).
- **Asynchronous effects**: poll the second service with a deadline (for example every 250 ms for up to 15 s) until
  the expected state appears; fail with the last state seen. Never a fixed sleep. Pick the deadline from the spec or
  the system's documented lag, and say so.
- **Unhappy seams** the spec names: the downstream service rejects the data, a duplicate event, an out-of-order
  update. Test each one the spec cares about, not every theoretical one.
- **Clean up** what the test created, through the APIs, so tests can run again and in parallel.
- Nothing mocked between the services under test. A third party outside the system (payments, email) may be replaced
  by its sandbox or a stub *the environment* provides; say which in the test.

## 4. Run, then break it

Run the tests against the running services; they must pass twice in a row. Then do the **break-it check**: break the
seam the way a real bug would (drop or rename a field the second service reads, stop publishing the event, change an
ID mapping, or stop the consumer), run the test, see it fail with a message that names the missing effect, and undo
the break exactly. A test that still passes is not done.

## 5. Sort failures

| Kind | Looks like |
|---|---|
| **Environment** | a service isn't up, health checks fail, a queue or database is unreachable, test data from setup is missing |
| **Test** | the test reads the wrong record, its deadline is shorter than the documented lag, its data collides with another run |
| **Product bug** | the action succeeded but the effect never arrives, arrives wrong, or arrives twice |

Report product bugs with the action, the expected effect from the spec, and what the second service showed. Never
make a product bug pass by lengthening the deadline past what the spec allows.

## Report

- the tests added (file and name), the seam each covers (service A action → service B effect), and the expected values
  with their source
- how to start the services and run the tests
- the break-it table: | Test | Break made | Failed? |
- mismatches between the spec and the system, and open questions

---
name: integration-tests
description: Write or review integration tests across services - act through one service's API and assert the effect through another's, against running services, with nothing mocked between them. Polls async effects with a deadline (never sleeps), checks "must not happen" over a window, covers duplicates, out-of-order delivery, retries with idempotency keys and timeouts that actually succeeded, uses values that expose field and unit mapping bugs, tags every request with a correlation ID, and proves each test can fail by breaking the seam. Use when asked for integration, cross-service, contract-in-practice or "does A actually update B" tests, or when a bug only shows up between services (events not consumed, IDs not mapped, a field dropped in transit, a duplicate effect).
---

# integration-tests

An integration test proves **two (or more) real services work together**: act through one service's public API, then
assert the effect through **another** service's public API, against running services, with nothing mocked between
them. It catches what each service's own tests can't: a field dropped or converted wrongly between them, an event
published but not consumed or consumed twice, IDs that don't map, a timeout nobody handles.

Use it for the seams, and keep few of them. Logic inside one service belongs in its unit and component tests
(`unit-tests`, `component-tests`); whole user journeys in a browser belong in `e2e-tests`. Don't re-test business rules
here: test that the services cooperate.

## 1. Name the seam

From the ticket, spec or API contract, write down: the action (which service, which call), the effect (which other
service, what it should show), and how the effect travels (direct call, event or queue, shared store, a scheduled job)
with its documented delivery guarantees and lag. Quote the expected values: **they come from the spec, never from
running the system and copying what it returns.** If you can't name two services and the path between them, it's not
an integration test.

Check every endpoint, field and parameter name against the API spec or the running service before using it.

## 2. Find the running system, and check it's ready

Read how this repo runs its services together: `compose.yaml` (with healthchecks and `depends_on: condition:
service_healthy`), a dev environment script, Testcontainers setups (with an explicit wait strategy per service), a
test namespace, or URLs of a test environment in config. Get each base URL from config or environment variables:
no hard-coded hosts or ports, no `latest` image tags. Reuse the repo's API clients and auth helpers. Never point at
production.

**Before the suite, run a readiness check** against every service the tests touch and stop with a clear environment
error if one is down, instead of letting every test time out.

Look at the existing integration tests before copying them: don't copy fixed sleeps, order-dependent reads or shared
records.

## 3. Choose the scenarios

The happy path through the seam, then each of these that the spec or the transport makes possible:

| Scenario | Do | Expect |
|---|---|---|
| **Mapping and units** | send values that expose a wrong conversion: a non-round amount (`1234.56`), a non-default currency or unit, a non-UTC timestamp near midnight or a DST change, non-ASCII text, an optional field set and one left out | the exact values on the other side |
| **Duplicate delivery** | deliver the same event or message twice (the transport is at-least-once unless documented otherwise) | exactly one effect |
| **Out of order** | deliver an update before its create, or two updates in reverse | the documented final state |
| **Retry with an idempotency key** | send the same request twice with the same key; then the same key with different parameters | one effect and an equivalent response; then the documented rejection |
| **Timeout that succeeded** | make the downstream call slow enough that the caller times out but the work completes | no duplicate effect after the caller retries |
| **Downstream rejects** | data the second service refuses (validation, not found, permission) | the first service's documented handling: rollback, compensating action, error status |
| **Must not happen** | an action that must not reach the second service (a cancelled order, a filtered event) | the second service unchanged **for the whole window** (see 4), not just at one instant |
| **Version skew** | the changed service against the neighbour's version currently in production, when the environment allows | the seam still works |

Say which rows you skipped and why.

## 4. Write each test

- **Act** through the first service's public API as its real client would, with data the test creates and names
  uniquely (a run id in names, emails and keys). Never rely on seed rows another test can change, on "the latest
  record", on global counts, or on the order of an unordered result: match by your own ids.
- **Send a correlation ID** (the system's trace or request-id header) on every request and put it in every failure
  message.
- **Assert through the second service's public API**, never the first service's response alone: a 200 from A is not
  evidence that B changed. Assert exact values from the spec, on the records with your ids.
- **Asynchronous effects: poll with a deadline**, never a fixed sleep. Poll every 100–250 ms up to a deadline taken
  from the spec or the documented lag (say which), using the language's helper if the repo has one (Awaitility
  `untilAsserted`, `expect.poll`/`toPass` in Playwright, `tenacity`, or a small loop). On timeout, fail with the last
  value seen, the deadline and the correlation ID; don't swallow errors while polling without recording them.
- **"Must not happen"**: wait the documented lag (or a stated window) while checking the condition stays true
  throughout (Awaitility `during`), then assert.
- A third party outside the system (payments, email) may be replaced by its sandbox or a stub *the environment*
  provides; say which in the test. Nothing between the services under test is mocked.
- **Clean up** what the test created, through the APIs, and make a failed cleanup loud. Tests must be able to run again
  and in parallel.

## 5. Run, then break the seam

Run the new tests at least twice, and in parallel with each other if the runner allows; reject any that isn't
reliably green (or reliably red, for a test that shows a bug: leave that failing, don't skip it). Then prove each can
fail: **break the seam the way a real bug would**, run the test, see it fail with a message that names the missing or
wrong effect, and undo the break.

- Breaks that fit a seam: stop the consumer; drop or rename a field the second service reads; change a unit or
  currency conversion; publish the event twice; change an ID mapping; turn the feature flag off.
- Make every break **self-restoring**: a script that applies it and undoes it in a `finally` (for code, as in
  `unit-tests`; for a stopped container, `docker compose start` in the `finally`).
- Before you report, check the source is unchanged (`git diff`) and every service you stopped is back up and healthy.

## 6. Sort failures

| Kind | Looks like |
|---|---|
| **Environment** | the readiness check fails, connection refused or DNS errors, a container exited, a queue or database unreachable, setup data missing, the failure goes away on a rerun with no change |
| **Test** | the test reads the wrong record or relies on order, its deadline is shorter than the documented lag, its data collides with another run |
| **Product bug** | the action succeeded but the effect never arrives, arrives wrong, or arrives twice |

Report product bugs with the action, the correlation ID, the expected effect from the spec and what the second
service showed. Never make a product bug pass by lengthening the deadline past what the spec allows, and never weaken,
skip or delete an existing assertion or timeout to get green.

## Report

- the tests added (file and name), the seam each covers (service A action → service B effect), and the expected values
  with their source
- the scenarios from step 3 covered and skipped, with why
- how to start the services and run the tests (the command and its output)
- the break-it table: | Test | Break made | Failed? | Restored? |
- mismatches between the spec and the system, and open questions

Background and sources: `docs/research/integration-tests.md` in the qa-tooling repo.

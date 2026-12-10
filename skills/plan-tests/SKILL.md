---
name: plan-tests
description: List the tests a branch's change owes - which kind (unit, component, integration, story, E2E), where each goes, what it must assert, and which already exist or are missing. Use when asked "what tests does this change need?", "plan tests for this branch/PR", before writing tests for a change, or in bug mode ("what test proves this bug?") to pick the one failing test that reproduces a bug.
---

# plan-tests

Answer one question: **what tests does this change owe, and which are missing?** The output is a plan, not test code.
To write the tests, hand each row to the matching skill (`unit-tests`, and the others in this plugin as they land).

## 1. Read the change

1. Find the base: the branch the user names, else the PR's base (`gh pr view --json baseRefName`), else
   `git merge-base HEAD origin/main` (or `origin/master`).
2. `git diff --stat <base>...HEAD`, then read the diff. Ignore formatting-only, generated and lock-file changes.
3. Find the spec: the ticket the branch or commits name (read it with the tracker tool you have, such as Jira or
   GitHub Issues), the PR description, linked docs. **The spec says what's right; the code says what was done.** If
   there is no spec, say so and list what you'd assume, as questions.

## 2. Learn how this repo tests

Before deciding anything, look at what exists: test runners and configs (`package.json` scripts, `vitest`/`jest`/
`playwright` configs, `pytest.ini`/`pyproject.toml`, `*.csproj` test projects, `go test`), where tests live and how
they're named, and the helpers and fixtures they use. A plan that puts tests where this repo doesn't is wrong even if
the tests are good. Note kinds this repo doesn't have yet instead of assuming them.

## 3. List behaviours, not lines

Turn the diff into **behaviours a user or caller could notice**: "orders of $50.00 or more ship free", "SAVE10 is
rejected when the flag is off", "the sign-in error reads 'Invalid email or password.'". One changed line can carry
several behaviours; a refactor can carry none. For each behaviour, write the expected result **from the spec**, quoted.
When the code disagrees with the spec, list it as a **mismatch** and plan the test for the spec's value: never encode
the code's value as expected.

## 4. Pick the lowest kind that can prove it

| Kind | Use when the behaviour... |
|---|---|
| **unit** | is logic in one function or class: calculations, rules, parsing, formatting, boundaries |
| **component** | needs one piece run for real through its user's door: an endpoint with its real handler and test database, or a UI component driven like a user with the network mocked |
| **integration** | is an effect across services: act through one service's API, assert through another's |
| **story** | is a visual state of a UI component (Storybook or similar, if the repo has it) |
| **E2E** | is a user journey across pages that only holds together in a real browser; keep these few |

Prefer the lowest kind that would fail if the behaviour broke. Add an E2E only for a journey a lower test can't
cover. A boundary in the spec ("$50 or more") owes cases just under, at, and just over it.

## 5. Check what already exists

For each behaviour, search the tests for the function, route, component or message. For each match, ask: **would this
test fail if the behaviour broke?** A test that asserts something truthy, computes its expected value the same way the
code does, or mocks the thing under test doesn't count. Mark each behaviour:

- **covered**: a test exists and would catch it (name the test)
- **weak**: a test exists but couldn't fail (say why)
- **missing**

Behaviours the change removed: list tests to delete or change.

## 6. Output

Lead with one sentence: how many tests the change owes and how many are missing. Then a table:

| # | Behaviour (from the spec) | Kind | Where | Must assert | Status |
|---|---|---|---|---|---|
| 1 | Free shipping at $50.00 | unit | `test/cart.test.mjs` | `shipping(50.00)` is `0` | missing |

Then, if any: **Mismatches** (spec vs code, each with the quote and the file and line), **Questions** (where the spec
is silent), and **Kinds this repo doesn't have** (for example "no component tests yet; the nearest place to add one
is...").

Keep it lean: a small change owes a few tests. Don't pad the plan with tests of the framework, getters, or constants.

## Bug mode

Given a bug report instead of a branch: find the code path the report describes, and pick **the one test** that
reproduces it at the lowest kind that can. Give its kind, where it goes, the exact input, the expected result (from
the spec or the report), and the wrong result the bug produces today. When the user wants the test written, write it
with `unit-tests` (or the matching skill) and run it: it must **fail for the reported reason** before any fix.

---
name: unit-tests
description: Write or review unit tests that would catch a bug, not just raise coverage - expected values from the spec, never from the code under test; one exact assertion per behaviour; and a required break-it check that proves each new test fails when the line it protects is broken. Use when asked to write, add, fix or review unit tests, to cover a function or a change with tests, or to write the failing test for a bug. Works with any runner (vitest, jest, node:test, pytest, xUnit/NUnit, go test).
---

# unit-tests

A unit test earns its place only if it **would fail when the behaviour it names breaks**. Coverage is a side effect,
never the goal. Every new test is proven with a break-it check before it's done.

## Write mode

### 1. Find the spec before reading the implementation closely

Get the expected behaviour from the ticket, the acceptance criteria, the PR description, docs, or the user. Quote it.
**Expected values come from the spec, never from the code under test.** If you work out an expected value by running
or reading the implementation, the test can only prove the code does what it does. Where the spec is silent, ask, or
write down the behaviour you're assuming as an open question in your report; don't guess silently.

When the spec and the code disagree, write the test for the spec. It will fail: report it as a **mismatch** (quote
both, with the file and line) and don't change the expected value to make it pass. Don't fix the code unless asked.

### 2. Fit the repo

Find the runner and conventions: where tests live, file naming, assertion style, helpers and fixtures. Read two or
three neighbouring tests and match them. Put new tests next to the ones for the same unit. Use the repo's command to
run one file or one test:

| Runner | Run one test |
|---|---|
| node:test | `node --test path/to/file.test.mjs --test-name-pattern "name"` |
| vitest | `npx vitest run path/to/file -t "name"` |
| jest | `npx jest path/to/file -t "name"` |
| pytest | `pytest path/to/test_file.py -k name` |
| .NET (xUnit/NUnit) | `dotnet test --filter "FullyQualifiedName~Name"` |
| go | `go test ./pkg/... -run TestName` |

### 3. Choose the cases

For the behaviour in front of you:

- the main case, with exact values from the spec
- **boundaries** the spec names: just under, exactly at, just over ("$50 or more" means 49.99, 50.00, 50.01)
- empty, missing and malformed input, where the unit can receive them
- each error the spec names, with its exact message or type
- for a bug: the input from the report

Skip tests of the language or framework, trivial getters, and constants. Fewer sharp tests beat many loose ones.

### 4. Write each test

- **One behaviour per test**, named for the behaviour and the expected result: `shipping is free at exactly $50.00`.
- **Assert the exact outcome**: `equal(shipping(50), 0)`, `deepEqual(result, { ok: false, message: "..." })`, the exact
  error type and message. Not `ok(result)`, not "doesn't throw", not `length > 0` when the length is known.
- **Write expected values as literals** from the spec (`"$55.98"`, `0`, `"Invalid email or password."`). Don't
  compute them with the same formula, constant or helper the code uses: if the code's constant is wrong, a test that
  reads it is wrong in the same way. Reference a constant only when the spec itself defines the value by that name.
- **Money and decimals**: assert what the user sees (the formatted string) or compare with an explicit tolerance;
  `49.99 + 24.99` as an expected value bakes floating-point error into the test.
- **Fake only true boundaries**: time, randomness, network, filesystem. Fix them to known values. Never mock the unit
  under test or its own internal helpers.
- No conditionals or loops that could skip the assertion. A snapshot is never the only assertion.

### 5. Run them

Run the new tests. A test of existing, correct behaviour must pass. A test for a bug (or a mismatch) must fail, and
fail for the reported reason: read the failure message, don't just see red.

### 6. Break-it check (required)

For **each** new test, prove it can fail:

1. Make the smallest change to the line the test protects that breaks the behaviour the way a real bug would: flip a
   comparison (`>=` to `>`), shift a boundary, drop a rounding or formatting call, return early, change a message.
2. Run that test and confirm it **fails** with a message that points at the behaviour.
3. Undo the change exactly. Run `git diff` on the file to confirm it matches its state before the check. Never use
   `git checkout` or `git stash` on a file that already had uncommitted changes; reverse your own edit instead.

Make the changes with your edit tool, one at a time; don't write helper scripts or files outside the repo for this.

A test that still passes with the line broken is not done: strengthen its assertion, or delete it. For a test that
must fail today (a bug or a mismatch), the check runs the other way: apply the fix or the spec's value, confirm the
test passes, then undo.

### 7. Report

- the tests added (file and name) and what each proves, with its expected value and where that value came from
- the break-it table: | Test | Change made | Failed? |
- mismatches between the spec and the code, and open questions
- the command to run them

## Review mode

When asked to review existing tests, check each one: **could it fail?** Flag, with the line:

- an expected value computed by the code under test, or by the same formula or constant
- assertions that are truthy-only, "doesn't throw", or a snapshot alone
- the unit under test (or its internals) mocked
- no assertion, or an assertion inside a branch, loop or `catch` that may not run
- several behaviours in one test, so a failure doesn't say what broke
- floating-point values compared exactly when the spec talks in rounded money
- tests of the framework or of constants

Run the break-it check on the most important ones and report the results in the same table. Suggest the stronger
assertion for each weak test; rewrite them only if asked.

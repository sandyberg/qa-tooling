---
name: unit-tests
description: Write or review unit tests that would catch a bug, not just raise coverage - expected values from the spec, never from the code under test; boundaries on both sides of every limit; property-based tests where the spec states a rule that must always hold (round-trips, "same as", invariants); and a quick scripted break-it check that proves each new test can fail and always restores the code. Use when asked to write, add, fix or review unit tests, to cover a function or a change with tests, to reproduce or prove a reported bug with a failing test, or to turn an issue or bug report into a test. Works with any runner (vitest, jest, node:test, tape, mocha, pytest, xUnit/NUnit, go test).
---

# unit-tests

A unit test earns its place only if it **would fail when the behaviour it names breaks**. Coverage is a side effect,
never the goal. Every new test is proven able to fail before it's done, and the code is left exactly as it was.

## Write mode

### 1. Find the spec before reading the implementation closely

Get the expected behaviour from the bug report, ticket, acceptance criteria, PR description, docs or the user. Quote
it. **Expected values come from the spec, never from the code under test.** A value worked out by running or reading
the implementation can only prove the code does what it does: such tests "act like a checksum" and catch nothing.
Where the spec is silent, write the assumption down as an open question; don't assert it as if the spec said it.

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

### 2. Fit the repo

Find the runner and conventions: where tests live, file naming, assertion style, helpers, fixtures, any rule about
which test files may exist (some repos check that each test file maps to a source file). Read two or three
neighbouring tests and match them. Add to the existing file for the unit when there is one. Run one file or test:

| Runner | Run one test |
|---|---|
| node:test | `node --test path/to/file.test.mjs --test-name-pattern "name"` |
| vitest | `npx vitest run path/to/file -t "name"` |
| jest | `npx jest path/to/file -t "name"` |
| tape | `npx tape path/to/file.js` |
| mocha | `npx mocha path/to/file.js -g "name"` |
| pytest | `python -m pytest path/to/test_file.py -k name` |
| .NET (xUnit/NUnit) | `dotnet test --filter "FullyQualifiedName~Name"` |
| go | `go test ./pkg/... -run TestName` |

### 3. Choose the cases

Bugs cluster at edges and in combinations, not in the middle of the happy path. For the behaviour in front of you:

- **Partitions**: each kind of valid input the spec distinguishes, and each kind of invalid one (empty, missing,
  wrong type, malformed), where the unit can receive it.
- **Every boundary, from both sides**: at the limit, just below and just above it. That includes limits the spec only
  implies: the first and last item, the last day of a year or month (and of a leap year), the value just under a unit
  change (999 999 bytes before 1 MB), the lowest version in a range including its prereleases, the maximum size of a
  number, an empty string or list. A test only in the middle of a range ("1.2.5" for "~1.2") can't see a wrong bound.
- **Options and their combinations**: each option the spec names, alone and combined with the inputs above. Bugs
  often need one option plus one unusual input.
- **Rules that must always hold** (see 4): when the spec says "A is the same as B", "parse(stringify(x)) gives back x",
  "behaves like the built-in", "never returns more than n", test the rule across many inputs, not one example.
- Each error the spec names, with its exact type and message.
- For a bug report: the exact input from the report first, then its neighbours (the same input under the other
  options or modes the report mentions).

Skip tests of the language or framework, trivial getters and constants.

### 4. Write each test

- **One behaviour per test**, named for the behaviour and the expected result: `shipping is free at exactly $50.00`.
- **Assert the exact outcome**: `equal(shipping(50), 0)`, `deepEqual(result, { ok: false, message: "..." })`, the
  exact error type and message. Not `ok(result)`, not "doesn't throw", not `length > 0` when the length is known.
- **Expected values are literals from the spec** (`"$55.98"`, `0`, `"1.0 MB"`). Don't compute them with the formula,
  constant or helper the code uses; if that's wrong, the test is wrong in the same way.
- **Types matter when the spec says so**: if the spec says "returns an integer", check it's an int (or an instance of
  the type the spec allows), not only `== 2` (`2.0 == 2` passes on the bug).
- **Money and decimals**: assert what the user sees (the formatted string) or compare with an explicit tolerance.
- **Fake only true boundaries**: time, randomness, network, filesystem, the time zone. Fix them to known values. Never
  mock the unit under test or its own helpers.
- No conditionals or loops that could skip an assertion. A snapshot is never the only assertion.

**Rules that must always hold: property-based tests.** When the spec states a rule rather than an example, check the
rule against generated inputs. The strongest properties, in order:

1. **Against a reference or model**: a documented equivalence ("`~1.2` is the same as `1.2.x`"), the built-in it
   mirrors (`range`, `round`, `URLSearchParams`), or a simpler slow version you can write from the spec.
2. **Round-trip / metamorphic**: `parse(stringify(x))` equals `x`; adding a day then subtracting it returns the date;
   scaling an input scales the output.
3. **Invariants**: output sorted, never longer than n, always within the bounds. Weakest alone; pair with 1 or 2.

Use the repo's property-testing library if it has one (fast-check, Hypothesis, jqwik, FsCheck, gopter, `testing/quick`)
and keep its defaults (around 100 examples, a fixed or printed seed, shrinking on). Don't add a dependency without
asking: without one, loop over a deterministic table that sweeps the space and includes every boundary from step 3
(each version from `1.2.0-0` to `1.3.0`, every day of 2023 and 2024, sizes 10^k - 1, 10^k and 10^k + 1). Keep a plain
example test for each bug you've seen, so it stays pinned whatever the generator picks.

### 5. Run them

Run the new tests. A test of existing, correct behaviour must pass. A test for a bug the spec states must fail, and
fail for the reported reason: read the failure message, don't just see red.

### 6. Break-it check (required, quick, always restores)

Prove each new test can fail by breaking the line it protects and watching it go red. Keep it cheap:

- **Use a mutation tool if the repo has one** (Stryker, mutmut, PIT, cosmic-ray), scoped to the changed function or
  lines and the new tests only. A surviving mutant means a test needs a sharper assertion or a new case.
- **Otherwise, one scripted step per change**, in the repo's own language, that saves the file, breaks one line, runs
  the tests and restores the file in a `finally`, then confirms the restore. For example:

  ```
  node -e 'const fs=require("fs"),{execSync}=require("child_process");const f="lib/parse.js",s=fs.readFileSync(f,"utf8");try{fs.writeFileSync(f,s.replace("a >= b","a > b"));try{execSync("npx tape test/parse.js",{stdio:"pipe"});console.log("STILL PASSES")}catch{console.log("FAILS (good)")}}finally{fs.writeFileSync(f,s)}'
  ```

  The Python version uses `try`/`finally` with `pathlib.Path.read_text`/`write_text` and `subprocess.run`.
- **Budget**: one to three breaks per behaviour, aimed at the line each test protects (flip a comparison, shift a
  bound by one, drop a rounding or formatting call, return early, change a message). Several breaks can run in one
  script. Don't break every line of the file.
- **Before you report**, run `git status` / `git diff` on the source files: they must show none of your changes. If
  they do, restore them from your saved copy (or reverse your edit); never `git checkout`/`git stash` a file that had
  changes before you started.

A test that still passes with its line broken isn't done: sharpen its assertion, add the missing case, or delete it.
For a test that must fail today (a bug the spec states), the check runs the other way: apply the spec's value or the fix
in the same scripted, self-restoring way, confirm the test passes, and let the script put the code back.

### 7. Report

- the tests added (file and name) and what each proves, with its expected value and where that value came from
- property tests: the rule, the generator or table, and the number of examples
- the break-it table: | Test | Change made | Failed? |
- bugs: where the spec states it and the code disagrees (their tests left failing)
- open questions: tests marked expected-to-fail because the spec doesn't settle it, each with the quoted line
- the command to run them, and confirmation that the source is unchanged

## Review mode

When asked to review existing tests, check each one: **could it fail?** Flag, with the line:

- an expected value computed by the code under test, or by the same formula or constant
- assertions that are truthy-only, "doesn't throw", or a snapshot alone
- the unit under test (or its internals) mocked
- no assertion, or an assertion inside a branch, loop or `catch` that may not run
- boundaries tested on one side only, or only mid-range values for a range
- a documented rule ("same as", round-trip) checked with a single example
- several behaviours in one test, so a failure doesn't say what broke
- floating-point values compared exactly when the spec talks in rounded money

Run the break-it check (step 6) on the most important ones and report the results in the same table. Suggest the
stronger assertion or missing case for each weak test; rewrite them only if asked.

Background and sources: `docs/research/unit-tests.md` in the qa-tooling repo.

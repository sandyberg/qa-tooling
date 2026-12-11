---
name: audit
description: Audit a whole repo cold, in one of two modes. Test-suite mode - where would a bug get past this repo's tests? Finds code nothing protects, tests that can't fail, and boundaries or options never checked, and proves each finding with a one-line break the suite doesn't catch. Bug-hunt mode - where is the code already wrong? Checks the code against its documented behaviour and proves each bug with a probe that shows the wrong result. Use when asked to audit, assess or review a repo's tests or test quality, "how good are these tests?", "what isn't tested?", "where are the gaps?", to find bugs in a codebase or library, or before relying on or taking over an unfamiliar repo. Read-only on the source; works with any runner.
---

# audit

Two questions about a repo you haven't seen, answered with proof:

- **Test-suite mode** (default): *where would a bug get past these tests?*
- **Bug-hunt mode**: *where is the code already wrong?* Use it when the user asks for bugs, not tests.

Both modes report **only what they proved**. A suspicion you couldn't prove goes in a short separate list, labelled
as such. Neither mode changes the source or the tests: every break and probe is scripted, restores what it touched,
and is checked with `git status` before you report. To write the tests a finding calls for, hand it to `unit-tests`
(or the matching skill) afterwards.

## 1. Map the repo (both modes)

1. **How it tests**: runner, config, where tests live, the test command (`package.json` scripts, `pytest.ini`/
   `pyproject.toml`, `go test`, `*.csproj`). Run the whole suite once. Note the time and any failing or flaky tests:
   a suite that's already red can't prove anything about a break, so scope around those tests or say so.
2. **What it promises**: the spec, in this order: README and docs, the standards it follows (an RFC the code cites),
   type definitions, doc comments, the changelog. **The spec says what's right; the code says what was done.** Quote it.
3. **The public surface**: exported functions, routes, CLI commands, options. Read the source as a list of
   **behaviours a caller could notice**, each tied to a file and line range.
4. If `git` history is there, `git log --stat -20` shows where change (and so risk) is concentrated.

Rank the behaviours by risk before going deep: parsing and formatting of outside input, money and units, limits and
ranges, options that change behaviour, error paths, anything security-relevant. A small library deserves a look at
every exported behaviour; a large repo gets the top of the ranking, and the report says what was left out.

## 2. Test-suite mode

### Check the checks first

Before hunting for gaps, prove the suite's assertions can fail at all. Pick two or three tests that look strong. In each
one, change one expected value to something wrong (in a scripted, self-restoring way, as in the break-it check), and
run that test. **If it still passes, the assertion mechanism itself is broken**, and every test that uses it protects
nothing. Common causes:
- a helper that returns a boolean instead of throwing (the `deep-equal` package, a home-made `isEqual`, `expect(x)`
  with no matcher);
- a promise that's never awaited or returned;
- a `catch` that swallows the assertion error;
- a test the runner never collects (wrong file pattern, `it.skip`, a `describe` with no tests).

Report it as finding #1, with the number of tests affected (`grep -c` the helper). Then check every source line those
tests were meant to cover.

### Find candidates

For each behaviour, find the tests that exercise it (search by function, option, message, route; use a coverage
report if the repo has one), then ask **would any test fail if this broke?** Candidates, roughly by how often they
hide bugs:

- **Boundaries checked on one side, or not at all**: `<` vs `<=`, the first/last item, the size just under and over
  a limit, empty input, zero, negatives. A range tested only mid-way can't see a wrong bound.
- **Options and branches no test takes**: each `if`, option and early `return`; options combined with unusual inputs.
- **Error paths**: thrown errors and returned error values whose type, code or message no test pins.
- **Weak assertions**: truthy-only, "doesn't throw", snapshot alone, expected values computed with the code's own
  constants or helpers, the unit under test mocked, assertions inside a branch or loop that may not run.
- **Values nobody checks**: fields of a returned object that no test reads, a property on a result array, a
  formatted string where tests only check the number.
- **Spec rules checked with one example**: "same as", round-trips, "never more than n".

### Prove each one: the break-it check

A candidate becomes a **finding** only when a deliberate one-line break of the source **passes the whole suite**.

- **Use a mutation tool if the repo already has one** (Stryker, mutmut, PIT, cosmic-ray), scoped to the files you're
  auditing. A surviving mutant is a proven finding; group survivors by behaviour. Don't add a tool without asking.
- **Otherwise, script it** in the repo's own language: save the file, apply one break, run the suite, restore the file
  in a `finally`, confirm the restore. Several breaks can run in one script, one at a time. For example:

  ```
  node -e 'const fs=require("fs"),{execSync}=require("child_process");const f="index.js",s=fs.readFileSync(f,"utf8");
  const breaks=[["start > end","start >= end"],["size - 1","size"]];
  try{for(const[a,b]of breaks){if(!s.includes(a)){console.log("NOT FOUND",a);continue}fs.writeFileSync(f,s.replace(a,b));
  try{execSync("npm test",{stdio:"pipe"});console.log("SURVIVES",a,"->",b)}catch{console.log("caught",a,"->",b)}}}
  finally{fs.writeFileSync(f,s)}'
  ```

  The Python version uses `try`/`finally` with `pathlib.Path.read_text`/`write_text` and `subprocess.run`.
- **Pick breaks a real bug would look like**: flip or loosen a comparison, shift a bound by one, drop a call
  (rounding, trimming, lower-casing, escaping), swap two arguments, return early, return an empty result, change a
  default, delete a branch. One to three per candidate, aimed at its line.
- **A break that changes nothing a caller could notice isn't a finding** (an equivalent mutant: reordering a pure
  sort key that's never tied, a cache that only affects speed). If you can't say what a caller would see go wrong,
  drop it.
- Breaks that the suite catches are good news: count them, they show what *is* protected.

### What a finding says

- **Where**: file and line (or a short range) of the source nothing protects.
- **Behaviour**: what a caller would see go wrong, in their terms.
- **Proof**: the break that survived (`a >= b` → `a > b`, suite still green).
- **Why it got through**: no test reaches it / the test only checks one side / the assertion is truthy-only (name the
  test and line).
- **The test that would catch it**: kind, where it goes, input, expected value **from the spec** (quoted). If the spec
  is silent, say so: that's a question, not a finding.

## 3. Bug-hunt mode

Look where bugs live, and test each suspicion against the spec, never against your reading of the code:

- **Spec rules the code doesn't follow**: each documented rule, RFC clause, type signature and README example,
  checked against the code that implements it. README examples are free test cases: run them.
- **Edges**: the boundaries and empty/zero/negative/huge inputs from test-suite mode, half-way rounding, unit
  roll-over (999.5 kB), leap days and month ends, time zones, non-ASCII and mixed case, whitespace and tabs, repeated
  or duplicate keys, the maximum size of a number.
- **Options in combination**: each option with each unusual input; options the docs say interact.
- **Paths that should agree but don't**: two functions or branches that do similar work differently, `parse` and
  `format` that don't round-trip, sync vs async variants, a fast path and a slow path.
- **Error handling**: what happens on malformed input; whether the documented error (or return value) comes back.
- Recently changed code, `TODO`/`FIXME`/`XXX`, and open issues if you can read them.

**Prove each one with a probe**: a throwaway command (`node -e`, `python -c`, a scratch file outside the repo) that
calls the public API with the exact input and prints the result. A **bug** is confirmed only when the observed result
differs from what the spec says, and you can quote the spec. If the spec doesn't decide it, it's a **question**. A
crash or hang on valid input is a bug even if the spec is silent.

For each bug: where (file and line), the exact input, the expected result with the quote it comes from, the actual
result, and how bad it is for a caller. Offer to turn each into a failing test with `unit-tests`; don't fix the code
unless asked.

## 4. Report

Lead with one sentence: what you audited, how many findings (or bugs) you proved, and the most serious one. Then:

| # | Where | Behaviour at risk | Proof | Why it got through / expected vs actual | Test that would catch it |
|---|---|---|---|---|---|
| 1 | `src/shipping.js:12` | an order of exactly $50.00 would be charged shipping | `total >= 50` → `total > 50` survives | tests use $20 and $80 only | unit: `shipping(50.00)` is `0` (ticket: "orders of $50.00 or more ship free") |

Then, if any: **Unproven suspicions** (one line each, why you couldn't prove it), **Questions** (where the spec is
silent), **What's well protected** (the breaks the suite caught, briefly), and **Not audited** (files or behaviours
you skipped and why). Finish with the commands you ran and confirmation that `git status` shows the source and tests
unchanged.

When the user asks for the findings as a file or in a given format, write exactly that format with the same rules:
proven findings only, each pointing at the source line nothing protects.

Report **every** proven finding and no guesses: a proven finding is never padding, and a guess always is. In a small
library, go through every exported behaviour and every option before you stop. Don't report style, naming, coverage
percentages, or missing tests for trivial getters and constants.

Background and sources: `docs/research/unit-tests.md` (mutation testing, test smells, LLM-written test failures) in
the qa-tooling repo.

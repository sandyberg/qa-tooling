# Feature test coverage and test-gap analysis: research for an agent skill

Scope: assessing a whole repo by feature (which kinds of test reach each feature, which tests it still owes) and
turning the gaps into prioritised work items. Researched 2026-12-19. Every claim links the page it was read from; lines
marked **(inference)** are my synthesis. For the test pyramid, the trophy and which kind of test to pick, see the
sources already in [`integration-tests.md`](integration-tests.md) and [`unit-tests.md`](unit-tests.md); the skill
reuses `plan-tests`' kinds and its "lowest kind that would fail" rule rather than defining new ones.

## What the sources say

**Coverage numbers say what's untested, not what's tested well.** Google's coverage guidance: code coverage "does not
guarantee that the covered lines or branches have been tested correctly, it just guarantees that they have been
executed by a test"; "a lot of the value of code coverage data is to highlight not what's covered, but what's not
covered"; and "more important than the percentage of lines covered is human judgment over the actual lines of code
(and behaviors) that aren't being covered (analyzing the gaps in testing) and whether this risk is acceptable or not."
It names mutation testing as the better check of whether covered lines are adequately asserted
([Google Testing Blog, Code Coverage Best Practices, 2020](https://testing.googleblog.com/2020/08/code-coverage-best-practices.html)).

**The testing a piece of code needs depends on risk, not a target.** The same post: the level of testing "should be a
function of (a) business impact/criticality of the code; (b) how often you will need to touch/change the code; (c) how
much longer you expect the code to live, its complexity, and domain variables", and "make sure that frequently changing
code is covered" ([same](https://testing.googleblog.com/2020/08/code-coverage-best-practices.html)).

**Coverage from broad tests is incidental.** "While unit tests have high correlation between executed and evaluated
code, some of the coverage from integration tests and end-to-end tests is incidental and not deliberate"
([same](https://testing.googleblog.com/2020/08/code-coverage-best-practices.html)).

**Feature and behaviour coverage, E2E for critical journeys, and field feedback.** Google's "How Much Testing is
Enough?" lists: a solid base of unit tests; "don't skimp on integration testing" (integration tests are faster and more
reliable than end-to-end tests because they have fewer dependencies); end-to-end testing for **Critical User Journeys**;
and besides code coverage, **feature coverage** ("identifying the committed features in a particular release and
creating tests for their implementation") and **behavior coverage** (identifying the CUJs and creating tests for them):
"understanding your 'uncovered' features and behaviors can be a useful metric in your understanding of the risks." It
also says outages and bugs from the field should become action items that fill "the testing gap as early as possible"
in the qualification process ([Google Testing Blog, 2021](https://testing.googleblog.com/2021/06/how-much-testing-is-enough.html)).

**Untested changes carry more defects; closing every gap isn't the goal.** Test Gap Analysis "reveals code changes that
have not been tested on any of your (manual or automated) test stages". The vendor reports, from a study with one
client over two releases, that "over 50% of the changes were not tested" and that those changes had "a 5x higher defect
probability". It also states the method's limits: it does not "assess the quality of your tests", and "closing all
Test Gaps should never be a goal in itself" ([Teamscale, Test Gap Analysis](https://teamscale.com/test-gap-analysis)).
This is a vendor page; I could not read the underlying study.

## Rules the skill takes from this

1. **Never mark a cell covered from a file name or a coverage number.** Read the test and say what it asserts; a test
   that runs the code without an assertion that could fail is thin. (Google 2020.)
2. **Rank by business impact and change frequency**: money, permissions, data loss and user-visible flows first, then
   code that changes often (git churn). (Google 2020.)
3. **A bug fix with no test is a gap to close first**: the field already showed the bug, and nothing stops it coming
   back. (Google 2021 on field feedback; Teamscale on untested changes.) **(inference)** for reading fix commits from
   `git log` as the field-feedback signal when no tracker is available.
4. **An E2E or integration test passing through a rule doesn't cover the rule's unit cell.** (Google 2020, incidental
   coverage.)
5. **Assess by feature, with E2E reserved for critical user journeys** and integration tests for seams between
   services. (Google 2021.)
6. **Owe only what a likely bug could slip through**; no "add more tests everywhere". (Teamscale; Google 2020 on
   low-value tests.)

## Any stack: where the runners look (added 2026-12-19)

The skill's stack table rests on each runner's own rule for what counts as a test; a file outside those rules never
runs, however it's named:

- **Node's test runner** runs, by default, `**/*.test.{cjs,mjs,js}`, `**/*-test.*`, `**/*_test.*`, `**/test-*.*`,
  `**/test.*` and `**/test/**/*.{cjs,mjs,js}` (and the TypeScript equivalents); "alternatively, one or more glob
  patterns can be provided" (`node --test "**/*.test.js" "**/*.spec.js"`)
  ([Node.js, Test runner](https://nodejs.org/api/test.html)).
- **pytest**: `python_files` defaults to `["test_*.py", "*_test.py"]`; `testpaths` "sets list of directories that
  should be searched for tests when no specific directories, files or test ids are given"
  ([pytest, Configuration reference](https://docs.pytest.org/en/stable/reference/reference.html));
  `--doctest-modules` executes "doctests directly from docstrings of your classes and functions"
  ([pytest, doctest](https://docs.pytest.org/en/stable/how-to/doctest.html)).
- **Go**: a test file has "a name ending in "_test.go""; an `Example` function's concluding `Output:` comment "is
  compared with the standard output of the function when the tests are run", and examples without one "are compiled
  but not executed" ([Go, package testing](https://pkg.go.dev/testing)).
- **Maven Failsafe** (integration tests) includes `**/IT*.java`, `**/*IT.java` and `**/*ITCase.java` by default
  ([Failsafe, Inclusions and Exclusions](https://maven.apache.org/surefire/maven-failsafe-plugin/examples/inclusion-exclusion.html)).

Rules the skill takes from this:

7. **Detect the stack and read its collection rules before judging any folder.** A doctest or a checked `Example` is a
   unit test when the runner collects it; a test in a folder no rule matches covers nothing. **(inference)** for the
   other stacks in the table (Ruby's `TestTask`, .NET test projects), from the same principle.
8. **Coverage data may prove a gap, never a test.** Google's "highlight not what's covered, but what's not covered"
   and "some of the coverage ... is incidental" (above) give the one-way rule: lines no test executes are evidence of
   a gap; executed lines are not evidence of a test. Seen in the real-repo eval: after its assertions were stripped,
   one library's localisation module still showed 100% line coverage, and a function with no tests left showed 75%,
   executed only by benchmarks.
9. **"Feature" depends on the repo's shape** **(inference)**: public API areas in a library (where E2E doesn't apply
   and the API is the door), commands and their side effects in a CLI, per package in a monorepo.

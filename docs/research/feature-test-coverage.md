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

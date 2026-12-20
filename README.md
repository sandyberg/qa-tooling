# qa-tooling

`qa-tools`, a Claude Code plugin of test-writing and QA workflow skills, with evals that measure each skill against
plain Claude. Every skill works on its own in any repo. [QA Desk](https://github.com/sandyberg/qa-desk) builds on it.

The test-writing skills share one rule: tests that catch bugs, not tests that raise coverage.

| Skill | What it does |
|---|---|
| `build-test-cases` | Turns a ticket (acceptance criteria, comments, code, flags) into lean QA test cases with exact steps and WHAT TO CHECK, in QA Desk's format (`test-case.schema.json`): UI or API. A tester approves them. |
| `triage-failure` | Decides what a failed run means: part of the ticket (send it back), a separate bug (draft one), or a test or environment problem. A tester approves before Jira changes. |
| `plan-tests` | Reads a branch's diff and the ticket, and lists the tests the change owes: kind (unit, component, integration, story, E2E), where each goes, what it must assert, and which exist, are weak, or are missing. Bug mode picks the one failing test that proves a bug. |
| `tag-fix-versions` | Reads a release's commit range in git (tag or deploy to the one before it), finds the tickets that really shipped (reverts and earlier work left out), and proposes the Jira fix versions they're missing. Never removes a version; Jira changes only after a person approves. |
| `find-test-accounts` | Finds accounts in the test environment that fit a case's account line ("signed in, cart empty, no saved address"), proves each with the rows that show it, warns about near misses (locked, soft-deleted data), and says how to create one when none fits. Read-only; never production; never prints secrets. |
| `unit-tests` | Writes or reviews unit tests, or the failing test that proves a reported bug. Expected values come from the spec, never from the code under test; every limit tested at, below and above; property-based tests where the spec states a rule (round-trips, "same as"); a required, scripted **break-it check** proves each new test fails when the line it protects is broken, and always restores the code. |
| `component-tests` | One service or UI component run for real through its user's door (the HTTP API against a real test database; a component driven like a user with the network mocked). Only the outside world is faked. |
| `integration-tests` | Act through one service's API and assert the effect through another's, against running services, nothing mocked between them. Polls for async effects with a deadline, never sleeps. |
| `e2e-tests` | Playwright tests that fail when the feature breaks: role and label locators, web-first assertions on exact values, data each test owns, only third parties mocked, failures sorted into environment, test and app bugs. |
| `audit` | Audits a repo cold. Test-suite mode finds where a bug would get past the tests (code nothing protects, tests that can't fail), each finding proven by a one-line break the suite doesn't catch. Bug-hunt mode checks the code against its docs and proves each bug with a probe. Read-only. |
| `feature-test-coverage` | Maps a whole repo's features (from its routes, pages, services, CLI commands and docs) to the kinds of test that reach them, marks each feature and kind covered (the test and what it asserts), thin (why it can't catch the likely bug), missing (the search that found nothing) or not needed, and turns the tests each feature owes into work items in risk order: a readable page plus `test-coverage.json` for a tracker. Read-only; creates tickets only when asked and confirmed. |

Every test-writing skill gets its expected values from the spec, never from the code, and proves each new test can fail
(the break-it check).

Evals: [`evals/`](evals/README.md) runs each case with and without the plugin and reports the difference. The
[real-bugs eval](evals/real-bugs/README.md) uses real fixes from public projects: the agent's tests must fail on the
bug and pass on the fix, with no LLM judge. The [audit eval](evals/audit/README.md) grades audits of public repos
against mutation testing. The skills' rules come from cited research in [`docs/research/`](docs/research).

## Install

```
/plugin marketplace add sandyberg/qa-tooling
/plugin install qa-tools@qa-tooling
```

Or from a clone, for one session: `claude --plugin-dir path/to/qa-tooling`.

## Example

Asked for unit tests for "orders of $50.00 or more ship free" on the demo shop (whose code says $75), `unit-tests`
wrote seven tests with literal expected values from the ticket. Three fail, and it reported the $50 vs $75 mismatch
instead of changing them to pass. It showed the existing tests couldn't catch a wrong threshold or fee (they compare
against the code's own constants), ran a break-it table over seven one-line changes, and flagged that the cart page
formats money without two decimals. About 2 minutes and $0.65 on a Claude subscription login.

## Setup each repo can add

Skills work with no setup. A repo can tune them with files in `.qa/`:

| File | Used by | What it holds |
|---|---|---|
| `.qa/testing-strategy.md` | build-test-cases | The team's rules for test cases (replaces the default) |

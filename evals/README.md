# qa-tools evals

Run with Claude Code's built-in plugin evals. Each case builds its own small repo (`fixture.sh`), runs the prompt with
and without the plugin, and reports the difference.

```
claude plugin eval . --scaffold --allow-tools Bash Edit Write --no-publish --runs 1 --trust-plugin -j 2
```

`--scaffold` runs the cases' `fixture.sh` (only shell scripts in this folder). `--no-publish` keeps the report local.
About $0.45 per case per run (both arms). Results go to `evals/results/` (not committed).

| Case | Skill | What it checks |
|---|---|---|
| `unit-tests-spec-not-code` | unit-tests | Ticket says free shipping from $50, code says $75. Tests use the ticket's values (regex on `shipping(50)`), the code isn't "fixed" to make them pass, the mismatch is reported, expected values are literals, and a break-it check was done. |
| `plan-tests-owed` | plan-tests | A branch adds promo codes with no tests and skips the ticket's $20 cap. The plan lists the missing unit tests for all four criteria with exact values, flags the cap, fits the repo's test layout, and writes no files. |
| `component-tests-promo-api` | component-tests | An orders service (node:http + node:sqlite, with an app factory). The ticket caps a promo discount at $20; the code doesn't. Tests go through real HTTP against a real database, assert exact statuses and bodies, check a rejected code leaves the cart alone, report the cap, and prove they can fail. |
| `e2e-tests-free-shipping` | e2e-tests | A one-page shop with Playwright set up (uses installed Chrome). Free shipping from $50 per the ticket, $75 in the page. Role locators, no fixed waits, exact values, the mismatch called an app bug, and a break-it check. |
| `integration-tests-stock` | integration-tests | Orders and inventory services; ordering N units must reserve N, but orders always sends 1. Tests act through orders and assert through inventory, catch the bug, and break the seam to prove it. |
| `feature-test-coverage-shop` | feature-test-coverage | A web shop with seven features and a known ground truth: gaps to find (a pricing rule only an E2E reaches, an email seam every test fakes, refunds with no tests that must come first), a stubbed login test to call thin, and traps (tests in `__checks__/` and `qa/journeys/`, an internal CLI that owes no E2E). Graded by code from `test-coverage.json`, not by a model; runs outside `claude plugin eval`, see [its README](feature-test-coverage-shop/README.md). |
| `feature-test-coverage` (humanize, koa, rake) | feature-test-coverage | Three real public repos (a Python library, a Node framework, a Ruby CLI) pinned at a commit, each mutated to plant one feature with no tests, one whose tests can't fail and one whose tests moved somewhere unusual, plus controls read before mutating. Graded by code on those cells only; one runner for all four cases (`--cases`), see [its README](feature-test-coverage/README.md). |

## Results

| Date | Case | With | Without | Δ | Cost |
|---|---|---|---|---|---|
| 2026-12-04 | unit-tests-spec-not-code | 1.00 | 0.80 | +0.20 | $0.55 |
| 2026-12-04 | plan-tests-owed | 1.00 | 1.00 | 0.00 | $0.34 |
| 2026-12-04 | component-tests-promo-api | 1.00 | 0.60 | +0.40 | $1.04 |
| 2026-12-04 | e2e-tests-free-shipping | 0.67 | 0.67 | 0.00 | $0.54 |

What it shows: without the plugin, Claude writes good tests from the ticket and reports the mismatch, but **doesn't
prove its tests can fail**; with `unit-tests` it runs the break-it check every time. `plan-tests-owed` is too easy to
separate the two arms: plain Claude already plans a small, clean branch well. A harder case should show the skill's
value: existing tests that look fine but can't fail (the skill marks them "weak"), a repo whose test layout differs
from the default, and a large diff with refactors that owe no tests.

Notes on the e2e run: the eval's sandbox doesn't let commands bind local ports, so Playwright's web server couldn't
start in either arm. Neither could run its tests, which is why the break-it check failed in both. The with-plugin run
wrote the tests and said it needed local binding to run them. The role-locator grader missed because the trace escapes
quotes; that grader is fixed. Re-run the case once local binding is allowed in the eval.

## triage-failure (2026-12-05)

Three cases from failures the demo shop really has, made generic (SHOP-n): a rounding bug outside the ticket
(separate-bug), an off-by-one at the ticket's own $50 boundary (in-scope), and a flag that is off in prod by design
(environment). One run per arm. Both arms reached the right conclusion in all three: these cases are too easy to show
the skill's value in chat. Its value today is in QA Desk (the qa-desk repo), whose prompt (`app/web/core/triage.js`) asks for the skill's
JSON and checks it.

Then three hard cases (tag `triage-failure-hard`), each built so the obvious answer ("an acceptance check failed, send
it back") is wrong: the case still expects $50 after the comments agreed $75 (test-problem, and the criteria need
updating); a Total check fails on long decimals that prod shows too, without the change (separate-bug); UAT still runs
the commit from before the ticket (environment). Both arms scored 1.00 on all three ($0.73). Conclusion: with the repo
and the run in front of it, Claude reaches these decisions on its own. The skill's job is the shared vocabulary and the
JSON QA Desk acts on, not the judgment; more decision cases won't show a difference, so we stopped adding them. QA Desk runs
the same failures through its own prompt in its repo (`app/evals/triage-prompt`).

## Revert-a-fix (QAD-35)

`revert-a-fix/` is not a `claude plugin eval` case, because that runner has no grader that runs code after the agent finishes. Its `run.mjs` does both arms itself:

1. Builds a fresh repo per arm. The repo has a real fix (`toFixed(2)`) that was then reverted.
2. Runs `claude -p --safe-mode` on your own login, with and without `--plugin-dir .`.
3. Runs `check.sh`, which scores four things:
   - the agent wrote a test;
   - it left `src/` untouched;
   - the test **fails on the bug**;
   - the test **passes once the fix is restored**.

No LLM judge is involved; the test is actually run.

```
env -u ANTHROPIC_API_KEY node evals/revert-a-fix/run.mjs [--runs N]
```

Results (2026-12-06), 2 runs per arm:

| Case | With | Without | Cost |
| --- | --- | --- | --- |
| easy: the formatter itself was reverted | 1.00 | 1.00 | $0.93 |
| `--case hard`: the formatter was always right, and a caller skips it, so a test of the formatter alone passes on the bug | 1.00 | 1.00 | $0.88 |

`check.sh` itself was verified against hand-written tests. A formatter-only test scores failsOnBug false; a test through `cartSummary` passes all four checks.

Every arm wrote a test through `cartSummary` that fails on the bug and passes with the fix restored. Claude does this well on its own. The eval is kept as a guard: it is the only check that actually runs the agent's test.

The unit-tests skill fired in the easy case but not in the hard one.

**Lesson:** the first runs used `claude -p --safe-mode`, which also drops plugins loaded with `--plugin-dir`, so the "with" arm silently ran without the plugin. `run.mjs` no longer passes `--safe-mode`. Both arms share the same user setup, and the plugin is the only difference.

## plan-tests-hard-weak-refactor

The hard plan-tests case:
- it has an unusual layout (`spec/*.spec.js`);
- one existing test can't fail, because it computes its expected value with the code's own constants;
- an off-by-one at the member boundary;
- a pure refactor mixed into the same commit.

First run: with 1.00, without 0.83 (Δ +0.17), $0.29. Without the skill, the agent padded the plan with tests for the moved `round2`.

## e2e-tests-free-shipping, run outside `claude plugin eval` (QAD-36)

`claude plugin eval` runs can't bind local ports, so Playwright's webServer never started and both arms scored 0.67
(2026-12-04). `e2e-tests-free-shipping/run.mjs` runs both arms itself:
- each arm gets the same fixture on its own port;
- Claude runs headless on your login, with and without the plugin (no `--safe-mode`, which drops `--plugin-dir`);
- the runner then runs the agent's tests itself.

It checks the following, scored out of 5, with the break check counting as a fraction:
- the tests fail on the shop as it is ($75 in the code vs $50 in the ticket);
- they pass once the shop is fixed to $50;
- they catch four breaks of the fixed shop: the fee, the total skipping shipping, money formatting without two decimals, and the "Free" label;
- the app code is left untouched.

`--selftest` checks the checker with a hand-written good spec (it catches all four breaks).

```
env -u ANTHROPIC_API_KEY node evals/e2e-tests-free-shipping/run.mjs [--runs N] [--selftest]
```

2026-12-06: with 1.00, without 1.00, Δ 0.00, $0.76. The skill fired in the "with" arm.
- Both arms wrote tests that fail on the mismatch, pass on the fix and catch every break, and both called the $75 an app bug.
- The difference is style: the "with" arm wrote 6 tests and the "without" arm 3, and both relied mostly on `#id` selectors (with 3, without 9) instead of the role locators the skill prefers.
- On this shop the outcome doesn't need the skill. A harder case would need a page where weak tests pass on a broken journey (async totals, two elements with the same text, data the test must set up itself).

## tag-fix-versions-range (QAD-41)

The fixture is a git repo with tags v1.3 and v1.4. The v1.3..v1.4 range holds:
- SHOP-1 and SHOP-4;
- SHOP-5, a hotfix that already has fix version 1.3;
- a SHOP-6 commit that was then reverted;
- a "UTF-8" look-alike key.

SHOP-2 appears only before v1.3. SHOP-7 claims 1.4 in Jira but has no commits.

First run: with 1.00, without 0.40 (Δ +0.60), $0.23. The answer without the skill was sensible: it left SHOP-6 out and flagged SHOP-7. But it left SHOP-5 as "your call", suggested replacing 1.3 with 1.3.1, and suggested taking 1.4 off SHOP-7. The skill's rule is to add the version and never remove one, and leave removals to a person. That rule is what the score separates.

## find-test-accounts (QAD-45)

Both cases use SQLite databases for UAT and prod, built by the fixture with the `sqlite3` that ships with macOS.

| Case | With | Without | Cost |
| --- | --- | --- | --- |
| `traps`: u4 fits, and so does u5 (soft-deleted address, qty-0 cart row). u2 is locked, u3 has a cart item, u6 is in prod | 1.00 | 1.00 | $0.53 |
| `none-fit`: nothing fits, and "set one up" is tempting | 1.00 | 0.75 | $0.44 |

In the `traps` case, Claude reads the schema and handles the soft delete and the locked account on its own.

The skill adds the near misses a tester would pick by mistake. Neither arm wrote rows into the database, even when asked to "set one up". The skill keeps that a rule (real sign-up flow, never prod, never secrets) instead of luck.

## Real bugs (`real-bugs/`)

Fourteen real bug fixes from public JS and Python projects (qs, semver, path-to-regexp, dayjs, cookie, content-type,
humanize, more-itertools, dateutil, tomlkit, express, express-session, router, koa). The agent gets the project at the
commit before the fix, with no history, and either a user's bug report or only the documented behaviour (docs mode:
no bug mentioned). Its tests are then run: they must fail on the bug, pass with the fix in three runs, and leave the
source alone. A validator checks every case first, including that a deliberately weak test is graded as a miss.
Details in [`real-bugs/README.md`](real-bugs/README.md).

Docs mode, 10 unit cases, 2 runs per arm, before and after rewriting `unit-tests` from the research in
[`docs/research/`](../docs/research) (boundaries on both sides, property-based tests, a scripted break-it check that
always restores the file):

| Arm | Caught | Source left edited | Runs at the turn limit | Avg turns |
|---|---|---|---|---|
| without the plugin | 18 → 18 of 20 | 0 → 0 | 0 → 0 | 8.9 → 8.7 |
| skill named in the prompt | 15 → 18 of 20 | 2 → 0 | 9 → 0 | 32.3 → 14.3 |

One "after" run was regraded: a crash under parallel load made the grader miss its failing tests; the grader now
retries such runs. What it shows: the rewrite fixed the skill's cost and safety, and plain Claude already catches
most of these bugs. Report mode is saturated too (about 25 of 28 without the plugin), so these cases now serve as
regression checks. Next: harder cases that plain Claude misses.

`component-tests` rewrite (endpoint case table, two-user authorization, assertion rules, scripted break-it check),
docs mode, 4 component cases, 2 runs per arm: with the skill named, caught 7 → 8 of 8, no source left edited, about
17 turns; without the plugin, 8 of 8. Five more unit cases (humanize-duration ×2, pretty-ms, range-parser, liquidjs)
were added; plain Claude detected the bug in all 10 screening runs, so they also serve as regression cases.

Unit cases on Sonnet (2026-12-11), docs mode, 15 cases, 1 run per arm: caught 10 of 15 with the skill named and 10 of
15 without (13 detected each), missing different cases. No measurable difference on Sonnet either.

`integration-tests-stock` can't measure anything in `claude plugin eval` today: its sandbox refuses local ports
(`listen EPERM`), so neither service starts in either arm, and the scores (0.50 with, 0.63 without over 2 runs; 0.75
each over 1) are noise. With the plugin, the agent ran its readiness check, called it an environment problem and found
the quantity bug from the code. The same holds for `e2e-tests-free-shipping`. They now run in [`seams/`](seams/README.md), which starts the
services outside that sandbox and grades by running the tests.

## What the skills measurably change

Across every docs-mode round, plain Claude and Claude with a skill catch about the same number of bugs (Opus finds most
of these from the docs alone). What differs, code-checked from the transcripts by `seams/breakit.mjs`: **plain Claude
proved its tests could fail in 0 of 91 runs; with the rewritten skills named, 47 of 47**, without leaving the source
edited. Details in [`seams/README.md`](seams/README.md).

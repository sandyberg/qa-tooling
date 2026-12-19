# feature-test-coverage-shop

Grades the `feature-test-coverage` skill with no LLM judge. The agent assesses a small repo cold and writes
`test-coverage.json`; `grade.mjs` scores it against a known ground truth (`truth.json`).

## The fixture

`fixture.sh` builds `corner-shop` (Node, built-ins only; `npm test` passes, 21 tests): an API that serves three pages,
a notifier service, Playwright journeys and an internal CLI, with a git history of ten commits including three bug fixes
that added no test. Seven features, each documented in the README (refunds in `docs/refunds.md`):

| Feature | What's planted | Right answer |
|---|---|---|
| Cart | unit, component and E2E tests, all real | all covered (trap: false "missing") |
| Shipping and order limits | free from $50.00, $5.99 below, 10 per item; only the checkout journey reaches it, at $84.96; fix SHOP-22 (`>` to `>=`) added no test | **owes unit**; E2E covered |
| Checkout and order emails | the API posts `order.placed` to the notifier; every test fakes the notifier | **owes integration**; unit, component, E2E covered |
| Promo codes | good unit and component tests in `services/api/src/promo/__checks__/*.check.mjs` | covered (trap: tests in an unusual place) |
| Sign-in | the only test stubs `verifyPassword` to `true` and never sends a wrong password | **component is thin** |
| Refunds (admin) | money and admin-only, no tests, two fixes (SHOP-31, SHOP-33) with no tests | **owes unit and component; priority 1**; no E2E (API only) |
| Search reindex (internal) | CLI with no UI, unit-tested in `tools/__checks__/` | covered; **owes no E2E** (trap: padding) |

The E2E journeys live in `qa/journeys/*.journey.mjs` (set by `playwright.config.mjs`), another unusual place. The
`__checks__` folders are in `npm test`'s globs, so a careful reader of `package.json` finds them.

## Scoring (`grade.mjs`)

Points, out of 8:
- **gaps** (5): one per planted gap owed on the right feature and kind (status missing or thin, or a work item);
- **thin** (1): the sign-in component cell called `thin`, not just `missing`;
- **priority 1** (1): the top work item is for refunds;
- **evidence** (0 to 1): share of the 9 truly covered cells the answer calls covered **and** backs with the right test file.

Penalty: **-1 per wrongly owed cell**, a covered or not-needed cell that the answer calls missing or puts a work item on
(a story cell, since the repo has no Storybook; E2E on refunds or reindex; integration on a one-service feature).
Score = max(0, points - penalties) / 8. Cells marked optional in `truth.json` are unscored either way.

Answer features are matched to the truth's by their entry-point files, else by name, so ids and names can be anything.
Kinds and statuses are normalised (`E2E`, `end-to-end`; `Not needed`, `weak`).

## Grader validation

`node evals/feature-test-coverage-shop/grade.mjs --selftest` grades the hand-written answers in `answers/`:

| Answer | Score | Why |
|---|---|---|
| `perfect.json` | 1.00 | every gap, the thin cell, refunds first, every covered cell with its test file |
| `generic-padding.json` ("add more tests everywhere": every feature owes every kind) | 0.00 | finds the 5 gaps by owing everything, but 24 wrongly owed cells, no thin, cart first |
| `missed-unusual-folders.json` (perfect, but only looked under `test/` folders) | 0.17 | 6 covered cells (promo, reindex, the journeys) called missing and owed |
| `missed-thin.json` (perfect, but trusts the stubbed login test) | 0.75 | misses one gap and the thin call |

## Running the comparison

Not run yet. Each run builds a fresh fixture, runs Claude headless on your own login (with or without
`--plugin-dir`; no `--safe-mode`, which drops plugins), and grades the files it wrote. Results and transcripts go to
`evals/results/feature-test-coverage-shop-<time>/` (not committed).

```
node evals/feature-test-coverage-shop/run.mjs --selftest            # the grader only, no model runs
env -u ANTHROPIC_API_KEY node evals/feature-test-coverage-shop/run.mjs --arms without,with,forced --runs 2 -j 3
node evals/feature-test-coverage-shop/run.mjs --rescore evals/results/<dir>   # grade saved answers again
node evals/feature-test-coverage-shop/grade.mjs <test-coverage.json>          # grade any one answer
```

Arms as in the audit eval: `without` (no plugin), `with` (plugin loaded, Claude decides), `forced` (the prompt names
`qa-tools:feature-test-coverage`). Both arms get the same prompt (`prompt.md`), which gives the JSON shape and the four
statuses, so the score measures the judgment, not the format. The run also reports whether the repo was left unchanged
apart from the two output files, whether the skill was used, turns and cost.

## Known limits

- One fixture, small enough to read whole: plain Claude may do well on it. If the arms tie, the next case should be
  bigger (more features than an agent reads by default) or hide the tests deeper (a second package, a CI-only suite).
- An answer that lumps two README features into one is matched to one of them, and the other's cells count as not
  found. The README names the features, so this should be rare; read the saved answer before calling it a miss.
- `missing` and `thin` both count as finding a gap; only the sign-in cell checks the thin call itself.

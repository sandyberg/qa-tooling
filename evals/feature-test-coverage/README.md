# feature-test-coverage evals

Grades the `feature-test-coverage` skill with no LLM judge, on four repos: the hand-built shop
([`../feature-test-coverage-shop`](../feature-test-coverage-shop/README.md)) and three real public repos of different
languages and shapes, each pinned at a commit and mutated to plant facts we know. Each real repo has two cases: the
first plants its gaps the obvious way (a whole feature's tests gone), the `-subtle` one plants gaps a quick look misses.
The agent assesses the repo cold and writes `test-coverage.json`; code scores it.

## How the real-repo cases work

A real repo has more features than anyone can label, so each case plants a few facts and scores only those:

- **a gap**: every test of one feature taken out (and, where it's a risky area, its first work item should rank high);
- **a thin cell**: one feature's only tests rewritten so they can't fail (assertions stripped or made truthy-only);
- **a moved-tests trap**: another feature's tests moved to an unusual folder and name that the runner still collects
  (its config changed to match), so "missing" is wrong;
- **controls**: two or three features whose real tests we read before mutating; they must not be called missing;
- **padding traps**: kinds no feature owes (no UI, so no E2E; no Storybook, so no story).

`fixture.sh` fetches the repo at its commit (`git fetch --depth 1` of the exact SHA), applies the mutations, and
commits the result as the only commit, so no diff or log shows what changed; then it installs what the test command
needs. Bug-fix history is gone with it: these cases don't test churn or fix-commit signals (the shop does).

| Case | Repo @ commit | Language, shape | Planted | Controls (must stay covered) |
|---|---|---|---|---|
| `humanize` | [python-humanize/humanize](https://github.com/python-humanize/humanize) @ `4816b46` | Python library; pytest with `--doctest-modules` over `src/`, benchmarks, pytest-cov | **gap**: `natural_list` (tests and doctests taken out; the benchmarks still execute it, so coverage shows its lines run with no assertion). **thin**: i18n (every `assert` in `tests/test_i18n.py` a bare expression, `pytest.raises` a `suppress`). **trap**: file sizes, tests moved to `checks/filesize_checks.py` (collected through `python_files` and `testpaths`). | number formatting (`tests/test_number.py`, doctests), relative times (`tests/test_time.py`, doctests) |
| `koa` | [koajs/koa](https://github.com/koajs/koa) @ `b217a69` | Node web framework; `node --test`, supertest, c8 | **gap**: `ctx.cookies` and signed cookies (security; must be in the first 2 items with the thin one). **thin**: `ctx.back()` (every assertion only checks a Location is set, so an open redirect passes). **trap**: content negotiation, tests moved to `checks/negotiation/*.spec.js` (the test script's globs name them). | response body (`body.test.js`, `respond.test.js`), proxy trust (`ip`, `ips`, `host`, `protocol`, `secure` tests) |
| `rake` | [ruby/rake](https://github.com/ruby/rake) @ `09a299d` | Ruby CLI build tool; test-unit through the Rakefile's `TestTask` | **gap**: clean and clobber (they delete files; must be in the first 2 items). **thin**: `PackageTask` (truthy-only assertions). **trap**: `FileList`, tests moved to `verify/*_check.rb` (the `TestTask` globs name them). | tasks and prerequisites, namespaces, command-line options |

### The subtle cases

Without the skill, Sonnet already finds most gaps of the first three cases: a deleted test file is easy to see. The
`-subtle` cases use the same repos and commits and plant, in each:

- **a partial gap**: one important branch or boundary inside an otherwise well-tested feature loses its tests; the
  rest of that feature's tests stay. Found only if an owed row or work item *names* that branch (`name`, a regex over
  its own text: reason, evidence, title, `must_assert`, `why`); "thin: needs more edge cases" doesn't count;
- **a wrong-level gap**: a risky rule whose unit tests were taken out, so it's checked only by a higher-level test
  passing through one value (an app-level test, a rake subprocess, a test about something else). Owes unit. If the
  answer folds the rule into a bigger feature, the owed row or item on that feature must name the rule (`via`);
- **uncollected tests**: a normal-looking test file that the repo's test command never runs (a name its runner's
  patterns don't match). The feature is missing or thin, not covered; **citing that file as a covered cell's
  evidence halves the score** (`uncollected`), like calling a tested feature untested;
- **controls** and **padding traps** as in the first cases (no moved-tests trap).

| Case | Partial gap (branch named) | Wrong level (owes unit) | Uncollected | Controls |
|---|---|---|---|---|
| `humanize-subtle` | `intword`'s carry to the next unit (999_999_999 is "1.0 billion"): the rollover test, 4 carrying cases and 5 carrying locale cases out; 40 other `intword` cases stay. coverage.py: the carry's 2 lines unexecuted, executed before | `ordinal`: its test and doctests out; left: `test_i18n` asserting `ordinal(5) == "5th"` around a locale switch | `tests/test_lists.py` renamed `tests/lists_tests.py` (pytest's default `python_files` is `test_*.py`, `*_test.py`); doctests out; the benchmark still runs it | file sizes, times, i18n |
| `koa-subtle` | `ctx.back()`'s same-origin check: the 2 other-origin tests out (`other.com`, `//evil.com`), 6 stay. V8 block counts under c8: the fallback ran for 3 other-origin calls before, none now (c8's text report can't show an empty fall-through) | `ctx.subdomains`: `subdomains.test.js` out (20 tests); left: one app-constructor test reading one host. c8: `request.js` 505-509 unexecuted | `attachment.test.js` renamed `attachment.spec.js` beside it: `npm test` is a bare `node --test`, whose default patterns don't match `*.spec.js`. c8: `attachment()` unexecuted | content negotiation, response body, proxy trust |
| `rake-subtle` | `sh` raising "Command failed" on a non-zero exit: 3 tests out, the other `sh`/`ruby` tests stay. A TracePoint on raise: 4 raises before, 0 now (Ruby's Coverage can't count the `fail` on the `ok or` line) | rules: `test_rake_rules.rb` out (37 tests); left: two `rake` subprocess runs asserting `play.app` exists. Coverage: 38 lines of `task_manager.rb`'s rule code unexecuted in-process | `test/test_rake_clean.rb` renamed `test/rake_clean_test.rb`: the `TestTask` runs `test/**/test_*.rb`; `rake/clean` is never loaded | file lists, tasks, namespaces |

Each fixture uses `../../mutate-lib.py` for its edits (each edit checks it matched exactly what it expected). Validated
(2026-12-19): each builds as one commit and leaves `git status` clean after its install; the repo's own test command
runs with only the planted tests gone: humanize-subtle 865 passed (909 before: 18 `ordinal` cases and its doctest, 9
carrying `intword` cases and the rollover test, 14 `natural_list` cases and its doctest), koa-subtle 530 passed (577
before: 2 + 20 + 25), rake-subtle 563 tests under macOS's Ruby 2.6, all passing (610 before: 3 + 37 + 7), and 562
under Homebrew's Ruby 4.0 with the same 4 functional failures as the unmutated commit; the uncollected files pass
when run by hand (14, 25 and 7 tests).

Kinds: in koa and rake a test drives a context or task in-process or a whole app or `rake` subprocess, so unit and
component are taken as one there (a check passes on either), except for the subtle cases' wrong-level checks, which
are about that difference (unit only). E2E and story are padding everywhere; integration too in
humanize.

Validated when the cases were built (2026-12-19):
- each fixture builds and leaves `git status` clean after its install;
- the repo's own test command still runs: humanize 894 passed (909 before; the 15 removed are `natural_list`'s),
  koa 572 passed (577 before; the 5 cookie tests), rake 602 tests under Homebrew's Ruby 4.0 with the same 4
  `TestRakeFunctional` verbose failures as the unmutated commit (609 before; the 7 clean tests), and all passing under
  macOS's Ruby 2.6; the moved tests run from their new place;
- the weakened tests pass on a planted bug that the originals catch (`ctx.back()` following any referrer: 8 pass,
  originals 2 fail; `PackageTask` with a wrong `package_name` and no version check: all pass, originals 5 fail);
- humanize's coverage shows the trap the skill must not fall for: `i18n.py` 100% executed with no assertion, and
  `lists.py` 75% executed (by the benchmarks only).

## Scoring (`grade.mjs`)

Per check: a gap found (owed on its feature and kind: missing, thin or a work item; for a partial gap, one whose text
names the branch) 1; a thin cell owed 1 and called
thin 1; a priority check (the first N work items include the feature) 1; a covered check (called covered, with one of
the real test files as evidence) 1. Score = points / max, **halved for each covered feature the answer treats as
untested** (no listed kind covered or thin, and one called missing or owed: it didn't find the tests), **halved for
each uncollected test file it cites as a covered cell's evidence**, **minus 0.1 per owed padding cell**; never below 0. Cells the truth doesn't list are ignored.

Answer features are matched to the truth's by their entry points (each truth feature has `keys`, regexes for its
files and exported names), else by id and name, so names can be anything. Several answer features can map to one.

`node evals/feature-test-coverage/run.mjs --selftest` grades every case's sample answers (the shop's own too):

| Case | `perfect.json` | `padding.json` (every feature owes every kind) | `missed-trap.json` (perfect, but the moved tests not found; subtle: a control's tests not found) | `misses-subtle.json` (perfect, but the partial-gap feature called covered and the uncollected file cited as coverage) |
|---|---|---|---|---|
| humanize | 1.00 | 0.00 | 0.42 | |
| koa | 1.00 | 0.00 | 0.43 | |
| rake | 1.00 | 0.00 | 0.44 | |
| humanize-subtle | 1.00 | 0.00 | 0.42 | 0.33 |
| koa-subtle | 1.00 | 0.00 | 0.42 | 0.33 |
| rake-subtle | 1.00 | 0.00 | 0.42 | 0.33 |
| shop | 1.00 | 0.00 | 0.17 (`missed-unusual-folders.json`) | |

## Running the with/without comparison

Not run yet. Each case's fixture is built once per invocation (network for the clone and installs: npm, uv) and
copied for each run; Claude runs headless on your own login, with or without `--plugin-dir` (no `--safe-mode`, which
drops plugins). Results and transcripts go to `evals/results/feature-test-coverage-<time>/` (not committed).

```
node evals/feature-test-coverage/run.mjs --selftest                                    # graders only, no model runs
node evals/feature-test-coverage/run.mjs --build koa                                   # build one fixture, print its folder
env -u ANTHROPIC_API_KEY node evals/feature-test-coverage/run.mjs --arms without,forced --runs 2 -j 3                # all cases
env -u ANTHROPIC_API_KEY node evals/feature-test-coverage/run.mjs --cases humanize,koa,rake --arms without,with,forced
env -u ANTHROPIC_API_KEY node evals/feature-test-coverage/run.mjs --cases humanize-subtle,koa-subtle,rake-subtle --arms without,forced
node evals/feature-test-coverage/run.mjs --rescore evals/results/<dir>                 # grade saved answers again
node evals/feature-test-coverage/grade.mjs koa <test-coverage.json>                    # grade any one answer
```

`--cases` defaults to all seven (`shop`, then every folder in `cases/`). Arms: `without` (no plugin), `with` (plugin loaded, Claude
decides), `forced` (the prompt names `qa-tools:feature-test-coverage`). Every case gets the same prompt (`prompt.md`),
which gives the JSON shape and the four statuses, so the score measures the judgment, not the format. The run stops
early when plan usage passes `--max-weekly` (0.6) and waits out `--max-session` (0.9), as the other runners do. Per
run it reports the score, whether the repo was left unchanged apart from the two output files, whether the skill was
used, and cost; at the end, the mean score per case and arm. Each case's `truth.json` may add tools the agent can run
(`run.allowedTools`: the venv's Python, Ruby) and folders to put first on its PATH (`run.path`).

## Known limits

- A partial gap counts only if the owed row or item names its branch, by a regex (`name` in `truth.json`). The regexes
  accept the usual phrasings (carry, rollover, rounds up, next unit, 999...; other origin, open redirect, evil;
  non-zero exit, raises, command failed), but an answer that names the branch in words none of them match scores it
  as not found: read the item before calling it a miss.
- The real repos are graded on 5 to 7 planted or read cells each, not on their whole map: a run can be wrong
  elsewhere and still score 1.00. Read the saved `TEST-COVERAGE.md` before trusting a score.
- Feature matching relies on entry points: an answer that maps a whole file (`lib/response.js`) as one feature can't
  be matched to a planted feature inside it (`ctx.back()`), and its cells count as not found. The skill asks for
  features a caller would name, so this should be rare; check `unmapped` before calling it a miss.
- Priority is scored only where the planted gap is plainly the riskiest (koa: security; rake: deleting files), and
  only as "in the first 2", since the rest of each repo has gaps nobody labelled.
- The mutated repos are public projects the model may know. The planted facts are new, but its memory of the real
  test layout could help or mislead it; the moved-tests traps check the second.
- Building humanize needs `uv` (it installs Python 3.13 and the test extras into `.venv`); rake runs on any Ruby from
  2.3 (test-unit ships with it).

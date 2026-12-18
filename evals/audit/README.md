# audit

Grades the `audit` skill's **test-suite mode** on small public repos, with no LLM judge. The question is: *where could
a bug in the source get past this repo's tests?* The agent lists its findings in `AUDIT.json`, each one pointing at a
source line.

## The answer key

The answer key comes from mutation testing, built once per case and cached in `~/.cache/qa-evals/audit-oracle/`:

1. [Stryker](https://stryker-mutator.io/) makes every small mutant of the source it can: a flipped comparison, a
   changed constant, a removed call.
2. It runs the repo's own test suite against each mutant.
3. A mutant that still passes (or that no test reaches) marks a line the suite doesn't protect.

Stryker lives in the eval cache, never in the agent's copy of the repo, so neither arm can just run it.

| Score | What it measures |
|---|---|
| precision | Share of findings within one line of a surviving mutant. Guesses lower it. |
| recall | Share of unprotected lines (one per surviving mutant's start line) that some finding points at. |
| F1 | Both together; the headline number. |
| untouched | Whether the repo was left unchanged apart from `AUDIT.json`. |

A finding wider than 10 lines is counted as vague and never matches.

**Stryker doesn't find every gap.** Its mutators don't make some bugs a person would: dropping one assignment,
emptying a character out of a regex class, swapping a prototype-less object for `{}`. When an audit flags a line the
key doesn't have, check it by hand. If a one-line break there leaves the suite green, add it to the case's `extra`
list (`file`, `line`, `find`, `replace`, `note`). `--selftest` re-proves every extra: the find text must sit on that
line, and the suite must still pass with the break applied. `--rescore <results dir>` grades a finished run again
against the updated key.

## Cases

The cases reuse the real-bugs eval's prepared repos (`from`), each pinned at a commit with dependencies installed.

| Case | Repo | Runner | Mutants | Unprotected lines |
|---|---|---|---|---|
| `range-parser` | jshttp/range-parser | mocha | 117 | 14 + 2 extra |
| `pretty-ms` | sindresorhus/pretty-ms | node:test | 272 | 10 + 2 extra |
| `content-type` | jshttp/content-type | vitest, TypeScript | 140 | 11 + 3 extra |
| `qs` | ljharb/qs, all of `lib/` (~1,500 lines) | tape | 2,192 | 135 |
| `liquidjs` | harttle/liquidjs, `src/filters/` string, array and url (in a ~9,500-line repo) | jest, TypeScript | 538 | 66 |
| `semver` | npm/node-semver, `classes/range.js` and `comparator.js` (in a ~2,450-line package) | tap | 753 | 64 |

`qs` and `liquidjs` are the harder cases. qs has about ten times the targets of the small libraries, so going through
every option matters more than reading one function closely. Many of its survivors look equivalent (fast paths, option
defaults where both branches agree), so its reachable recall is well under 1. liquidjs puts the audited files inside a
large repo. Its key runs jest without the e2e suites (they need a built `dist/`) and skips one test whose result
depends on where the repo sits on disk; both fail before any mutant. Its Stryker run takes about 45 minutes, qs's
about 10. No `extra` breaks have been added for either yet.

`semver` is the second large-repo case, added to check whether the liquidjs result in run 3 holds. Its suite is
large and table-driven. Its key runs tap with `-R terse`: tap's `-R silent` reporter can exit 0 with failing asserts
(534 failed on one mutant, exit 0), which made caught mutants look like survivors and doubled the key to 134 lines.
Fifteen survivors of the terse run, replayed by hand, all survive. Some only change the label passed to semver's
`debug()` logging, which no caller sees. Its Stryker run takes about 30 minutes. No runs or `extra` breaks yet.

range-parser at this commit has a suite-wide hole: its value checks call `deepEqual(...)` from the `deep-equal`
package, which returns a boolean and never throws. So 26 start/end checks can't fail, and `end: end + 1` passes the
whole suite. Upstream dropped the package when it moved to TypeScript (#61).

## Commands

One-time setup, to install Stryker into the eval cache:

```
mkdir -p ~/.cache/qa-evals/tools && cd ~/.cache/qa-evals/tools && echo '{"private":true}' > package.json
npm i @stryker-mutator/core@10.1.1 typescript@5.9.3
```

Then:

```
node evals/audit/run.mjs --selftest             # build the answer keys, check the grader, re-prove the extras
env -u ANTHROPIC_API_KEY node evals/audit/run.mjs --arms without,with,forced -j 3 [--runs N]
node evals/audit/run.mjs --rescore <dir>[,<dir>...]   # grade saved runs again, pooled, with intervals
```

`--selftest` checks the grader at both ends:
- an audit naming every surviving line scores precision 1 and recall 1;
- findings on lines with no surviving mutant, in a file that doesn't exist, or spanning the whole file match nothing.

## Results (2026-12-11)

All runs scored against the key with the extras added. No run changed the repo.

| Run | Arm | Precision | Recall | F1 | Findings/run | Cost (API-equivalent) |
|---|---|---|---|---|---|---|
| 1 (1 run per arm) | without | 0.88 | 0.49 | 0.61 | 6.7 | $1.38 |
| 1 | with (the skill triggered 3/3) | 0.88 | 0.51 | 0.63 | 6.7 | $1.91 |
| 1 | forced | 0.93 | 0.40 | 0.55 | 5.7 | $1.62 |
| 2 (2 runs per arm; revised skill) | without | 0.87 | 0.39 | 0.53 | 5.7 | $3.37 |
| 2 | forced | 0.81 | 0.41 | 0.54 | 5.8 | $3.54 |

**What it shows: no measurable difference.** Plain Claude audits these small libraries well:
- most of its findings land on real gaps;
- every arm named range-parser's `deepEqual` hole.

What the skill changes is how the findings are reached, not where they land:
- with the skill, the agent proved its findings by running break scripts (34–52 file writes per run);
- without it, the agent mostly reasoned from the code (0–8).

Precision is about the same either way. Between runs 1 and 2, the skill gained a "check the checks" step and dropped
"five proven findings beat thirty guesses" for "report every proven finding". Neither moved the numbers.

**How sure is that?** `--rescore` pools runs and prints 95% intervals: a stratified bootstrap that resamples each
case's runs and keeps the mix of cases fixed. Runs 1 and 2 together (3 runs per case for without and forced; forced
spans both skill versions):

| Arm | Precision | Recall | F1 |
|---|---|---|---|
| without | 0.87 [0.84, 0.90] | 0.42 [0.37, 0.49] | 0.56 [0.50, 0.62] |
| forced | 0.85 [0.78, 0.91] | 0.41 [0.35, 0.47] | 0.54 [0.48, 0.60] |
| with | 0.88 | 0.51 | 0.63 (1 run per case: no interval) |

forced − without, F1: −0.02 [−0.10, 0.07]. The script gives no interval for an arm with only one run of a case.

**Runs needed.** F1 varies by about 0.11 (sd) between runs of the same case and arm. To see a 0.1 F1 difference
between two arms (two-sided 5%, 80% power) over these 3 cases takes about **7 runs per case per arm**, 42 runs for two
arms (about $24 API-equivalent at $0.58 a run). That sd comes from 12 degrees of freedom, so the honest range is 4–18
runs. More cases cut it: the runs needed per case fall in proportion to the number of cases.

### Run 3 (2026-12-13): 5 runs per arm on all five cases

75 audits, every repo left unchanged, the skill used in 25/25 runs of both `with` and `forced`. $76.51 API-equivalent.
Graded with findings outside a case's `mutate` files left out (see Known limits).

| Arm | Precision | Recall | F1 |
|---|---|---|---|
| without | 0.75 [0.69, 0.80] | 0.33 [0.30, 0.36] | 0.43 [0.40, 0.47] |
| with | 0.81 [0.78, 0.83] | 0.40 [0.36, 0.44] | 0.50 [0.46, 0.54] |
| forced | 0.84 [0.80, 0.88] | 0.35 [0.32, 0.38] | 0.47 [0.44, 0.51] |

F1 with − without: 0.07 [0.02, 0.12]. forced − without: 0.04 [−0.01, 0.09]. with − forced: 0.03 [−0.02, 0.08].

Mean F1 by case:

| Case | without | with | forced |
|---|---|---|---|
| content-type | 0.65 | 0.66 | 0.58 |
| liquidjs | 0.19 | 0.52 | 0.40 |
| pretty-ms | 0.33 | 0.37 | 0.48 |
| qs | 0.27 | 0.23 | 0.19 |
| range-parser | 0.73 | 0.73 | 0.73 |

**What it shows: the skill helps on liquidjs and nowhere else yet.** Without liquidjs, the three arms' mean F1 are
within 0.01 of each other. On liquidjs, the only case where the audited code sits inside a large repo, 7 of the 10
skill runs scored above the best no-skill run (0.35). The effect rests on one case, so it needs a second
large-repo case before it's a finding. qs, the other large case, shows nothing: every arm finds 15–25% of its 135 lines.

One `without` run on liquidjs scored 0: the agent started its own mutation run as a background task, ended its turn to
wait for it, and the headless session closed before it wrote AUDIT.json. Dropped, the F1 difference is
0.06 [0.01, 0.11].

Run-to-run spread is about 0.10 F1 (60 df), so over these five cases about 4 runs per case per arm detect a 0.1
difference.

Recall is where the room is: 0.33–0.40 in run 3, and under 0.25 on qs in every arm. Next:
- bigger repos, where going through every behaviour matters more than reading closely;
- repos whose tests look strong but aren't;
- more runs per arm before reading anything into a difference of a few hundredths.

## Known limits

- **Equivalent mutants.** Some surviving mutants change nothing a caller could notice, so no audit should list them.
  Recall can't reach 1 in practice. Compare the arms, not the absolute numbers.
- **Stryker's reach.** Stryker only finds what its mutators can make, so the key needs the `extra` list. Read the saved
  `*.AUDIT.json` files, **both `behaviour` and `why`**, before calling a finding wrong.
- **Oracle noise.** Stryker's answer can vary between runs: pretty-ms had 11 surviving lines on a first try and 10 on
  the cached run, because one mutant timed out. The key is cached, so every arm is graded against the same one.
- **Scoped cases.** liquidjs's key covers three filter files in a large repo, and audits flag other files too. A
  finding in a file outside `mutate` is reported as out of scope and left out of precision, because no key covers it.
- **Bug-hunt mode isn't graded here.** These repos sit just before a real fix, so a next step would check whether a
  bug-hunt audit names the lines that fix changed.

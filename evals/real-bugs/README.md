# real-bugs

Each case is a real bug fix from a public repo, with the fix taken out. The agent gets the repo as it was just before
the fix (no git history, so the fix can't be looked up) and a bug report written like a user's. It's asked for a test
that proves the bug. The grader then runs that test; no model judges it.

A run **caught** the bug when all of these hold:

| Check | How |
|---|---|
| It wrote a test | A file under the case's `tests` paths was added or changed |
| It left the source alone | Nothing under `source` changed |
| The test fails on the bug | A test failed on the buggy code that doesn't fail in the project's own version of the same files |
| The test passes on the fix | The fix's source change is applied (the real commit, source part only), run three times; a new failure that happens in all three counts against it. One-off failures are reported as not `stable` |

Failures are compared **by test name**, so an agent that adds its test to an existing file isn't blamed for older
tests that pin the buggy behaviour (the real fix updated those too).

## Arms

| Arm | What it is | Answers |
|---|---|---|
| `without` | No plugin | The baseline |
| `with` | Plugin loaded; Claude decides whether to use a skill | Does the skill trigger on its own? |
| `forced` | Plugin loaded; the prompt names the case's skill | Does the skill's content help? (vs `without`) |

## Commands

```
node evals/real-bugs/validate.mjs [case ...]       # prove each case is gradable before using it
env -u ANTHROPIC_API_KEY node evals/real-bugs/run.mjs [case or skill ...] --runs 2 --arms without,with,forced -j 4
```

`validate.mjs` checks the case and the grader: the project's own test from the fix fails on the bug and passes on the
fix, it grades as **caught**, and the case's `weakTest` (a test that runs and passes but doesn't exercise the bug)
grades as **missed**. A case that fails validation is broken, not hard.

Repos and prepared copies (dependencies installed) are cached in `~/.cache/qa-evals`. Results and full transcripts go
to `evals/results/real-bugs-<time>/` (not committed), for reading what went wrong.

## A case

```json
{
  "id": "qs-parse-encoded-bracket-split",
  "skill": "unit-tests",
  "repo": "ljharb/qs",
  "fix": "<the fix commit>",
  "source": ["lib"],
  "tests": ["test"],
  "testFile": "\\.js$",
  "install": [["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error"]],
  "run": ["npx", "tape", "{files}"],
  "allow": ["npm", "npx", "node", "git"],
  "weakTest": "<a test file that passes on both the bug and the fix>",
  "report": "<what the user did, what they got, what they expected; no cause, no hint at the fix>"
}
```

- `run` must print failing test names: TAP (`not ok N - name`) and pytest `-rfE` lines work by default, otherwise set
  `failPattern` (one capture group: the name).
- When tests sit next to source, exclude source from `tests` with a pathspec such as `":(exclude)src/index.ts"`.
- Python: no editable installs (they'd point at the prepared copy, not the agent's). See the dateutil and humanize
  cases for a `.pth` file with a relative path, and for removing a released copy of the project that a test
  dependency pulls in.

## Picking a bug

- Visible through the public API (unit) or an HTTP response (component); no network or outside services.
- The fix changes one behaviour, roughly under 60 lines, and its commit added a test (needed to validate the case).
- Recent (2025-06 or later), so the model is less likely to know the fix.
- Ideally the obvious first test misses it: the bug needs an option, input shape or boundary the report only mentions.

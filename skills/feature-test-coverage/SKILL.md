---
name: feature-test-coverage
description: Map a whole repo's features to the kinds of test that reach them (unit, component, integration, story, E2E) and list the tests each feature still owes, as tracker-ready work items in risk order. Works on any stack (JS/TS, Python, Go, Java/Kotlin, Ruby, .NET) and any shape of repo (app, service, library, CLI, monorepo). Finds the features from the repo itself (routes, pages, services, CLI commands, packages, README and docs sections) with their risk signals (money, auth and permissions, data loss, user-visible flows, cross-service seams, churn, bug fixes with no test); marks every feature-and-kind cell covered (with the test and what it asserts), thin (tests that can't catch the likely bug, and why), missing (with the search that proved it) or not needed (and why); writes a readable page and a test-coverage.json for import. Use when asked which features lack tests, for a test coverage map or matrix by feature, a test gap analysis or test strategy assessment of a repo, "what tests do we owe?", "where should we add tests?", or to turn test gaps into tickets. Read-only on source and tests; never creates tickets unless the user asks and confirms.
---

# feature-test-coverage

Answer two questions about a whole repo: **which kinds of test reach each feature, and which tests does each feature
still owe?** The output is a page a team reads and a `test-coverage.json` its tracker can import, not test code. To
write an owed test, hand its work item to the matching skill (`unit-tests`, `component-tests`, `integration-tests`,
`e2e-tests`). For one branch's change, use `plan-tests`; to prove with breaks where a bug would get past the suite,
use `audit`.

Every claim in the output has evidence: **covered** names the test and what it asserts, **thin** says why the test
can't catch the likely bug, **missing** names the search that found nothing, **not needed** gives the reason. Don't
change any source or test file; check `git status` before you report.

## 1. Learn how this repo tests, and find every test

**Detect the stack first.** List the build files at the root and one level down (`package.json`, `pyproject.toml`,
`go.mod`, `pom.xml`, `build.gradle*`, `Gemfile`, `*.sln`/`*.csproj`, workspace files such as `pnpm-workspace.yaml` or
`go.work`): each one is a project with its own runner, and a repo with several is a monorepo. For each, read what
decides which tests run:

| Stack | Read | A test is | Integration and E2E often live in |
|---|---|---|---|
| JS/TS | `package.json` scripts, `vitest`/`jest`/`mocha`/`playwright`/`cypress` configs (`include`, `testMatch`, `testDir`, `projects`), the globs passed to `node --test` | `*.test.*`, `*.spec.*`, `__tests__/`, `test/` | a second config or script (`test:e2e`), `e2e/`, the Playwright `testDir` |
| Python | `[tool.pytest*]` in `pyproject.toml`, `pytest.ini`, `setup.cfg`, `tox.ini`, `noxfile.py` (`testpaths`, `python_files`, `addopts`) | `test_*.py`, `*_test.py`, `unittest` classes; doctests if `--doctest-modules` | markers (`-m integration`), `tests/integration/` |
| Go | `go.mod` per module, the `Makefile` or CI's `go test` line | `*_test.go` beside the code; `Example*` funcs with `// Output:` | files behind a build tag (`//go:build integration`) |
| Java/Kotlin | `pom.xml` (Surefire, Failsafe), `build.gradle*` (`sourceSets`, test tasks) | `src/test/**`: `*Test`, `*Tests` | `*IT` (Failsafe), `src/integrationTest/`, Testcontainers |
| Ruby | `Rakefile` (`TestTask` `test_files`/`pattern`), `.rspec`, `spec_helper.rb` | `test/**/test_*.rb`, `spec/**/*_spec.rb` | `spec/system/`, `spec/features/` (Capybara) |
| .NET | the solution and each `*.csproj` that references a test SDK | `[Fact]`, `[Test]`, `[TestMethod]` | `*.IntegrationTests` projects, `WebApplicationFactory` |

Then read the CI workflows (`.github/workflows`, etc.), which often run suites, tags or markers the local scripts
don't. **The configs say where the tests are; folder names don't.** Then sweep the whole repo (not just `test/`) for
files that use a test framework, skipping dependencies and build output:

```
grep -rlIE "from ['\"](node:test|vitest|@jest/globals|@playwright/test|cypress|mocha|chai|supertest)|require\(['\"](node:test|assert|chai)|^\s*(describe|it|test)[ (]|def test_|@pytest|^\s*>>> |func (Test|Example)|@(Test|ParameterizedTest)\b|\[(Fact|Theory|Test|TestMethod)\]|< (Minitest::Test|Test::Unit::TestCase)|RSpec\.describe" \
  --exclude-dir={node_modules,.git,.venv,venv,vendor,dist,build,target,bin,obj} .
```

Tests hide next to the source, in folders with house names, under file suffixes no default config looks for, and in
other packages of a monorepo: trust the configs and the sweep, not the folder names. Every file the sweep finds goes
into one list, with its kind (from what it does, not its folder: see section 4) and whether a runner collects it (a
file no config or script matches never runs: it covers nothing, and that is a finding).

**Coverage data, if the repo already has it.** If a script, config or CI job already measures coverage (`c8`, `nyc`,
`jest --coverage`, `vitest --coverage`, `pytest --cov`/coverage.py, `go test -cover`, JaCoCo, SimpleCov, coverlet), you
may run that command, with its report written outside the repo or to an ignored path. Use it one way only: **lines of a
feature that no test executes prove a gap** (cite the file and lines). **Executed lines never prove a feature is
tested**: a broad test, a benchmark or a smoke run executes code without asserting on it (incidental coverage), so a
cell is covered only by a test you read. Don't install a coverage tool or dependencies the repo hasn't set up; say what
you couldn't run under **Not assessed**.

## 2. Find the features

Build the feature list from the repo itself, from every source that applies, then merge duplicates:

- **What it promises**: README sections, `docs/`, API specs (OpenAPI, GraphQL schema), the changelog. A documented
  feature is a feature even before you find its code. **The spec says what's right; the code says what was done.**
- **Doors in**: HTTP routes and handlers, pages and UI routes, CLI commands and their entry points, tasks the team
  runs (`package.json` scripts, `Makefile` or `Rakefile` targets: `migrate`, `export`), queue consumers, scheduled
  jobs, a library's public exports (`__all__`, `index` exports, exported Go names, public classes).
- **Units of deployment**: services, apps, packages in a monorepo.

One feature is something a user, caller or operator would name ("Invoices", "Password reset", "Nightly export"), not
a file. What that is depends on what the repo is:

- **app or service**: journeys, pages, endpoints, consumers and jobs;
- **library or framework**: public API areas, a module or a family of exported names callers use together
  ("Retry policy", "CSV export"), found from the exports, the docs and the README's sections;
- **CLI or tool**: commands, flag groups and the side effects they have (files written, deleted, sent);
- **monorepo**: features per package or app, each with its `package`; an effect from one package to another is an
  integration seam.

Give each an `id`, a `name`, its **entry points** (files, exported names, routes, commands) and its **spec** (where
its expected behaviour is written, or "none found"). Mark internal features (no UI, run by the team) as such. A person
should be able to read the list and say "yes, that's our product"; list anything you left out and why.

**Map the services and their connections.** A service is a part that runs or is owned on its own: a deployable
service, an app, a package, a major internal module with its own boundary (web server, job runner, scorer), plus each
outside system the code talks to (a database, a queue, another team's API, a CLI it shells out to, the browser, the
file system). A connection is one direction of traffic between two of them (`web → judges`, `judges → claude CLI`).
For each connection, list the **behaviours that cross it** from the spec and the code (a request and its answer, an
error or timeout, a retry, auth, a payload's shape), and for each one whether a test exercises it across that
connection, with the test as evidence. A stub on one side tests the caller's handling, not the connection: count it
only for the behaviour it actually checks. Keep it to the connections that matter; a dozen is typical, not fifty. Give each service a `layer`: `frontend` (what
users touch: web or mobile UI, a CLI's front door), `backend` (the repo's own services and logic) or `external`
(databases, files, queues and outside systems).

## 3. Rank the risk

For each feature, note the signals that apply. How much testing a feature needs depends on what a bug would cost, how
often the code changes, and how long and complex it is to live with, not on a coverage target.

| Signal | Look for |
|---|---|
| Money | prices, totals, discounts, refunds, payouts, tax, currency, rounding |
| Auth and permissions | sign-in, tokens, roles, admin routes, ownership checks ("user B on user A's order") |
| Data loss or corruption | deletes, migrations, imports, overwrites of the user's files, idempotency, concurrent writes |
| Untrusted input | parsers, redirects, paths, escaping, signatures: what an attacker or a malformed file can reach |
| User-visible flows | the journeys a user can't finish if it breaks (sign up, check out, pay) |
| Cross-service seams | one service calling, publishing to, or sharing a store with another |
| Churn | `git log --since="6 months ago" --name-only --format= \| sort \| uniq -c \| sort -rn \| head -30` |
| Bug fixes with no test | `git log -i -E --grep='fix\|bug\|regress\|hotfix' --name-only`: a fix commit that touched no test file is a bug that can come back |
| Incidents and open bugs | the issue tracker, if you can read it; a feature that broke in the field owes the test that would have caught it |

Give each feature a level, **critical / high / medium / low**, with the signals as the reason. Money or permissions
with no real tests is critical. In a library or tool, weigh what a wrong result costs its callers (a corrupted or
deleted file, an expired token accepted) above how clever the code is. If the history is shallow or squashed, say so
and rank without churn and fix commits.

## 4. Decide each feature × kind

The kinds and the rule for picking one are `plan-tests`' (section 4): **unit** for logic in one function, **component**
for one piece run for real through its user's door, **integration** for an effect across services, **story** for a
visual state (only if the repo has Storybook or similar), **E2E** for a user journey across pages that only holds
together in a real browser. Prefer the lowest kind that would fail if the behaviour broke. Decide which kinds the
feature needs before you look at what exists:

- a rule, calculation, boundary or parser owes **unit** cases (a limit in the spec owes just under, at and just over);
- every door (endpoint, UI component, CLI command) owes **component** tests of its contract, including its errors and
  who may call it; a library's door is its public API, which its unit tests already call, so its component cells are
  not needed unless it has another door (an HTTP handler, a CLI, a plugin hook);
- **integration** only where the feature's effect crosses a service or package boundary;
- **E2E** only for the feature's critical user journey, and only if it has a UI; keep them few. A library, a CLI or
  an API-only service owes none.

Doctests and runnable examples with checked output (Go `Example` funcs) count as unit tests when the runner collects
them. A benchmark asserts nothing: it covers nothing.

Then mark each cell:

- **covered**: you **read** a test that would fail if this feature's behaviour of this kind broke. Name the file (and
  test) and say what it asserts. A file name, a `describe` title, a coverage percentage or executed lines are not
  evidence.
- **thin**: tests exist but can't catch the likely bug. Say why, for example: only the happy path; one side of a
  boundary, or a value far from it; truthy-only or "doesn't throw" assertions; the expected value computed with the
  code's own constants; **the seam or check that matters is mocked or stubbed** (the only test of a cross-service
  effect fakes the other service; a security check is stubbed to pass); skipped, `.only` elsewhere, or not collected by
  any runner.
- **missing**: no test reaches it. **Name the search**: the pattern and the places (every test location from section
  1, not only `test/`). Search by function, route, message, component and feature words before you say missing. Lines
  that coverage shows no test executes back it up; lines executed only by tests that assert nothing about them (a
  benchmark, a journey passing through) don't overturn it.
- **not needed**: say why ("no UI, so no E2E"; "one service, so no integration"; "a library: its API is the door";
  "no Storybook in this repo").

Coverage that only passes through doesn't count for a lower kind: an E2E journey that happens to cross a rule at one
value doesn't cover the rule's boundaries (unit). It covers the journey (E2E). When the code disagrees with the
spec, record a **mismatch** (both quotes, file and line) and plan the test for the spec's value.

## 5. Turn each owed cell into a work item

Each **missing** or **thin** cell that a likely bug could slip through becomes a work item. Closing every gap is not
the goal: don't owe tests for getters, constants, framework code or kinds the feature doesn't need.

| Field | What goes in it |
|---|---|
| `title` | what the test proves, in the team's words ("An invoice's credits never exceed its total") |
| `feature`, `kind` | the feature id and one kind |
| `must_assert` | exact inputs and expected results **from the spec, quoted**, never read off the code: boundaries on both sides, error status and message, who may and may not |
| `where` | the file, following this repo's conventions (folder, naming, runner, helpers); a new folder only if the kind has none yet, and say so |
| `why` | the risk: the signals, and the bug that would ship (cite the fix commit if one had no test) |
| `size` | XS (one assertion in an existing file), S (a new file of a few tests), M (new setup: a second service, a fixture), L (new tooling: a runner or environment the repo lacks) |
| `acceptance_criteria` | runs in the repo's test command; passes on correct code; **fails on a named break** ("fails if `>=` goes back to `>`"); for thin cells, the fix to the existing test |
| `priority` | 1 is first |

**Prioritise by risk**: critical features first, then gaps where a fix commit added no test, then the rest by risk
level; within a level, cheaper items first. Group behaviours of one feature and kind into one item; merge XS items that
go in the same file. Keep thin-cell items as edits to the existing test, not a second test beside it.

**Tooling to set up first.** When work items need a kind of test the repo has no runner or setup for (an L item:
no end-to-end tool, no component renderer, nothing that starts a real database), add one `setup` entry for that kind
before its items. **Use what the repo already has** (a runner in its lockfile or config, even if unused) and recommend
only when there is none, matched to the stack:

| Kind | Recommend when the repo has nothing |
|---|---|
| end-to-end, web UI | Playwright (TypeScript), started against the app's own dev or preview server |
| end-to-end, CLI or desktop | the repo's test runner driving the real binary in a temp folder; Playwright for Electron |
| component, UI | the unit runner (Vitest or Jest) with Testing Library; Storybook interaction tests only if Storybook is already set up |
| component, API endpoint | the unit runner with the framework's in-process client (supertest, FastAPI TestClient, httptest, MockMvc) |
| integration, database or queue | Testcontainers (or the repo's docker compose) for the real dependency |
| unit | the language's standard runner (Vitest, pytest, go test, JUnit, RSpec, xUnit) |

Each entry: `kind`, `tool`, `why` (what's missing and what it unblocks), `first_steps` (install, config file, one
smoke test, the command, the CI line) and `unblocks` (the work item ids). Story tests count as component tests in the
report; keep `story` cells only where the repo uses Storybook.

## 6. Output

Write two files (or the paths the user names):

**`TEST-COVERAGE.md`**: one sentence first (features found, cells covered / thin / missing, items owed, the most
serious gap). Then **Do next**: the whole job in order, a numbered list of steps a person can take one at a time. Any
tooling to set up comes just before the first items that need it; then batches of items (one kind, up to about six,
a feature's items together) in the order of their most important item; each step with one line on why it comes now
(the risk it closes, or what it unblocks). Then the **feature list** with entry points and risk; the **matrix** (features down, kinds across: ✅
covered, ⚠️ thin, ❌ missing, — not needed), each cell linked to its evidence or reason below it; the **owed work items
in priority order**; then **Mismatches**, **Questions** (where the spec is silent), **Where tests live** (each stack,
its runner and command, and the unusual places you found) and **Not assessed**.

**`test-coverage.json`**:

```json
{
  "repo": "billing", "commit": "<sha>", "generated_at": "<ISO time now, from a clock>",
  "stacks": [{ "path": ".", "language": "TypeScript", "runner": "vitest", "command": "npm test" }],
  "kinds": ["unit", "component", "integration", "story", "e2e"],
  "features": [{ "id": "credits", "name": "Invoice credits", "entry_points": ["src/credits/apply.ts", "POST /invoices/:id/credits"],
                 "package": ".", "spec": ["docs/credits.md"], "internal": false,
                 "risk": { "level": "critical", "signals": ["money", "permissions", "fix BILL-88 added no test"] } }],
  "matrix": [{ "feature": "credits", "kind": "unit", "status": "missing", "evidence": [],
               "searched": "grep -rli 'credit' over src/**/*.test.ts and tests/: no matches", "reason": "no tests" },
             { "feature": "credits", "kind": "component", "status": "thin",
               "evidence": [{ "file": "tests/api/credits.test.ts", "test": "applies a credit", "asserts": "201 only" }],
               "reason": "happy path only: no over-the-total case, no non-owner caller" }],
  "services": [{ "id": "web", "name": "Billing web app", "kind": "internal", "layer": "frontend" },
               { "id": "api", "name": "Billing API", "kind": "internal", "layer": "backend" },
               { "id": "stripe", "name": "Stripe", "kind": "external", "layer": "external" }],
  "connections": [{ "from": "api", "to": "stripe", "what": "charges a card when an invoice is paid",
                    "behaviours": [{ "what": "a declined card marks the invoice unpaid", "tested": true,
                                     "evidence": "tests/payments/decline.test.ts" },
                                   { "what": "a Stripe timeout is retried once, then surfaced", "tested": false,
                                     "evidence": "" }] }],
  "setup": [{ "kind": "e2e", "tool": "Playwright (TypeScript)", "why": "no end-to-end runner; 3 items need a real browser",
              "first_steps": ["npm i -D @playwright/test && npx playwright install chromium", "playwright.config.ts with webServer: npm run dev",
                              "e2e/smoke.spec.ts: the home page loads", "npx playwright test", "CI: run on pull requests"],
              "unblocks": ["TC-4", "TC-7", "TC-9"] }],
  "work_items": [{ "id": "TC-1", "priority": 1, "title": "An invoice's credits never exceed its total",
                   "feature": "credits", "kind": "unit", "must_assert": ["credits of $60 then $50 on a $100 invoice: the second is rejected"],
                   "where": "src/credits/apply.test.ts", "spec": "docs/credits.md",
                   "why": "money; BILL-88 fixed this bug with no test", "size": "S",
                   "acceptance_criteria": ["fails if the check compares one credit with the total"], "labels": ["test-gap", "unit"] }]
}
```

One matrix row per feature and kind (`story` is `not-needed` when the repo has no story tool). `status` is one of
`covered`, `thin`, `missing`, `not-needed`; `kind` one of the five kinds.

**History**: always run `node <this skill's folder>/history.mjs <dir> --add test-coverage.json`, where `<dir>` is the
history folder's parent: the one the user names, else `test-coverage/` at the repo root (say that you created it, as
it is a new untracked folder). It files this run as a dated snapshot under `<dir>/history/` and rebuilds the CSVs in
`<dir>/dashboard/`: `runs.csv` (progress across runs), `matrix.csv`, `items.csv` (open, and closed since the last
run), `batches.csv` (one ready-to-paste prompt per batch of up to six items), `plan.csv` (the Do next order),
`setup.csv`, `services.csv` and `connections.csv`.

**Dashboard**: when the claude-artifacts tools are available (`create_from_type`, `upload_asset`, `db_write`,
`db_write_files`), put the run on a dashboard artifact made from the **Data** type, always with the page in
`<this skill's folder>/dashboard-template/`, so every run looks the same. Don't hand-write a page instead.

1. **Find the dashboard.** If `<dir>/dashboard/artifact.json` exists, it holds `{slug, url, repo}` from an earlier run:
   update that dashboard (step 4). Otherwise create one with `create_from_type` (the Data type's slug, from `guide`
   with intent `other` or `list_types`), titled `<repo>: tests owed`, then write `artifact.json`.
2. **Upload the CSVs** that `dashboard-template/datasets.json` lists, from `<dir>/dashboard/`, in one `upload_asset`
   call. Each answer's `url` (`/_blob/<id>`) is that dataset's file.
3. **Write a new dashboard** in one `db_write`: `dash/meta` `{title}`, and for each entry of `datasets.json` a
   `datasets/<id>` `set` of `{title, description, source: {kind: "file", url, name: <file>, format: "csv"},
   updated: {at: <ISO time now, from a clock>, by: "feature-test-coverage skill, filed by history.mjs"}}`, with
   `{{REPO}}` replaced by the repo's name. Then fill the page: replace every `{{REPO}}` in `dashboard-template/index.html`
   with the repo's name, wrap it as `{"text": <page>}` in a JSON file in your working folder, and write it to
   `files/index.html` with `db_write_files` (the page is too long to send inline). Change nothing else in the page.
4. **Update an existing dashboard**: upload the new CSVs (step 2), then `update` each `datasets/<id>` with the new
   `source.url` and `updated` (read each first for its `ifVersion`; `update`, not `set`, keeps marks the page wrote).
   Leave `files/index.html` alone unless the template has changed since it was written.
5. **Check it**: `db_whoami`, then read `data/users/<id>/check` and `runs`. Fix a `failed` page or a mark that
   disagrees; `not_shown` or no check just means nobody has the page open yet.

Give the user the dashboard's URL. It starts private to them; they share it from its page. Everyone who can open it
can read the attached CSVs. If the artifacts tools aren't available, say so and stop at the files.

**Tracker tickets**: never create them yourself. Offer to. If the user asks, show the list you'd create (title,
priority, labels) and check for existing tickets with the same title first; create only after they confirm, with the
tracker tool you have (Jira, GitHub Issues). Each ticket's description holds `must_assert`, `where`, `why` and the
acceptance criteria.

Finish with the dashboard's URL, the commands you ran and confirmation that `git status` shows nothing changed but the
two output files and the history folder (remove any coverage or cache files your runs left that the repo doesn't ignore).

Background and sources: `docs/research/feature-test-coverage.md` in the qa-tooling repo.

# Testing strategy (used by build-test-cases)

The default testing strategy for `build-test-cases`. A team replaces it with its own: put one at
`.qa/testing-strategy.md` in the repo (in QA Desk, point `qa.testingStrategy` in the setup at it).

## What a good test case looks like
- One clear goal per case; 1–6 steps written as exact clicks, then 1–5 checks (WHAT TO CHECK).
- Checks quote the exact UI text from the acceptance criteria when there is one, and say which bug they guard against
  when it's a known risk.
- Every case names its `account`: the test account to use, or that no sign-in is needed.
- Use test data, never real accounts or personal data. Put inputs in `data`. Never invent data the ticket or code doesn't
  give (product names, prices); use a placeholder and say the tester must fill it in.
- Each case runs on its own: state the starting state in `preconditions` and include the setup steps.
- Prefer a small set: usually 3–6 cases per ticket, and don't repeat what approved cases already check.
- Prefer stable, user-visible checks (text, labels, totals) over layout or colour, unless the criterion is about them.

## Coverage
- Every acceptance criterion is covered by at least one case (`covers`).
- Cover the happy path, then the edges the criterion implies: empty input, invalid input, boundaries (just below, at,
  just above a threshold), and repeat actions.
- A criterion about a feature flag gets a case per environment where the flag differs, each with `flags` set.

## Levels
- Every criterion keeps a runnable `e2e` (browser, Auto QA) or `manual` case, so testers keep full coverage.
- When a check is pure logic (calculations, validation rules, formatting), also say in `notes` that a `unit` or
  `component` test would be better, and why. Use level `unit` or `component` only for cases that can't sensibly run in
  a browser.
- `automation: "auto-qa"` for cases that can run in Chrome on an allowed URL; `manual` for anything needing judgment,
  devices, email, or real payments.

## UI or API
- Test what an endpoint returns (status, JSON fields, headers, flag and config payloads, error codes) with an **API case**
  (`kind: "api"`): it runs in seconds, costs a few cents, and doesn't break when the page changes. A UI run of the same
  thing takes about a minute.
- Give API checks an `expect` rule wherever a rule can decide them, so no one has to judge.
- Keep a UI case for what the user sees: an API case proves the data, not the screen.
- No secrets in cases: no Cookie or Authorization headers. Calls that need a signed-in user stay UI cases for now.

## Known differences
- When the ticket and the code disagree (QA Desk's mismatch check), test what the **ticket** says and explain the
  difference in `notes`, pointing to the comment that explains it if there is one. The case should fail until someone
  decides which is right.
- When a flag differs between environments, say which environment each case is for.

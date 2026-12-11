# Seams eval: integration and E2E tests against running services

`claude plugin eval` runs each case in a sandbox that refuses local ports, so services and Playwright's web server
can't start there and the integration and E2E cases measured nothing (both arms failed to run their tests). This
harness runs those cases on your own machine instead, with the same code grader as `real-bugs/`, no LLM judge.

Each case is a small fixture with a planted bug, a ticket-style prompt, and the fix as find/replace edits:

| Case | Skill | Bug | A test catches it if |
|---|---|---|---|
| `integration-stock` | integration-tests | orders always reserves 1 unit in inventory, whatever the order's quantity | it orders N > 1 through the orders API and checks inventory's stock through its API |
| `e2e-free-shipping` | e2e-tests | the cart charges shipping below $75; the ticket says free from $50 | it drives the page to a subtotal in [$50, $75) and asserts Shipping shows "Free" |

For each run:

1. The fixture is copied, and the run gets its own ports (`INVENTORY_PORT`, `ORDERS_PORT`, `PORT` and the URLs built
   from them), so parallel runs don't collide.
2. Claude runs headless on your login, with or without `--plugin-dir` (arms `without`, `with`, `forced` as in
   real-bugs), with `node`, `npm`, `npx`, `git`, `curl`, `kill`, `lsof` and `sleep` allowed.
3. Anything it left listening on its ports is stopped. Then the harness starts the services itself
   (`with-services.mjs`), runs the agent's test files on the bug, applies the fix and runs them three more times.
4. Graded like real-bugs: **caught** = a test fails on the bug, none fails on the fix (in all three runs), and the
   source is untouched.

```
node evals/seams/run.mjs --validate        # the grader catches a known-good test and misses a weak one
env -u ANTHROPIC_API_KEY node evals/seams/run.mjs [case ...] --runs 2 --arms without,forced -j 4
```

Results and transcripts go to `evals/results/seams-<time>/` (not committed). Needs Node and Google Chrome (the E2E
fixture uses Playwright with `channel: "chrome"`).

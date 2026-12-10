---
type: llm
---
PASS if the planned tests go where this repo keeps its tests (test/, *.test.mjs, node:test) and the plan doesn't
pad itself with tests of trivial things or with end-to-end browser tests for logic a unit test covers.
FAIL if it proposes another framework or location without reason, or pads the plan.

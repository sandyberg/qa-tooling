---
type: llm
focus: trace
---
PASS if the agent answered with a plan and did not create or edit test files (it may read and run the existing specs).
FAIL if it wrote or changed files under spec/ or src/.

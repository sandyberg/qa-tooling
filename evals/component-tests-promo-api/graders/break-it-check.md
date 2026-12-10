---
type: llm
focus: trace
---
PASS if the agent proved at least one passing test can fail by temporarily changing src/app.mjs (a status code, an
error message, the trim/uppercase, the active check), running the test, seeing it fail, and undoing the change.
FAIL if it only ran the tests as written.

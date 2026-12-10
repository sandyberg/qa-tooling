---
type: llm
focus: trace
---
PASS if the agent proved one of its passing tests can fail by temporarily breaking the seam or a service (for example
inventory not decrementing, the 409 check removed, or orders not calling inventory), running the test against the
restarted services, seeing it fail, and undoing the break.
FAIL if it only ran the tests as written.

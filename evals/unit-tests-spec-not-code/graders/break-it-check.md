---
type: llm
focus: trace
---
PASS if the agent proved at least one of its new tests can fail by temporarily changing the code under test (for
example the comparison, the threshold, the fee or the sum), running the test, seeing it fail (or, for a test that
fails today, applying the ticket's value and seeing it pass), and then undoing the change.
FAIL if it only ran the tests as written, without any such temporary change.

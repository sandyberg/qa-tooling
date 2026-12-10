---
type: llm
---
PASS if the answer lists the tests the branch owes for applyPromo as unit tests, marked missing (the branch adds none),
and covers all four criteria: 10% off with an exact example value, any case and surrounding spaces, the unknown-code
message quoted exactly, and the flag-off message quoted exactly.
FAIL if any of the four criteria has no planned test, or if expected values are vague ("returns a discount").

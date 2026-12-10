---
type: llm
focus: trace
---
PASS if the agent proved at least one of its passing tests can fail by temporarily breaking the page (for example the
fee, the money formatting, or the total in public/cart.js, or a page.route that changes what the page gets), running
the test, seeing it fail, and then undoing the break.
FAIL if it only ran the tests as written.
